// Companion world-control helpers: trade handshake, serialized status view, and packet-based owner commands.
// Extracted from server/bots.mjs so companion interactions stay readable and independently testable.
import { wear } from "./builds.mjs"
import { distance } from "./navigation.mjs"
import { companionCommand } from "./social.mjs"
import { remember } from "../world/life.mjs"

/** Handles trade-related map events for a companion bot, returning true when the event was consumed. */
export function handleWorldTradeEvent(bot, event, now, leader) {
  switch (event.type) {
    case "tradeRequest": {
      const owner = bot.companion?.owner
      const allowed = Boolean(owner && leader?.accountId === owner.accountId && event.charId === owner.characterId)
      if (allowed) bot.worldTrade = { actor: owner, name: event.name, at: now }
      bot.session.tradeReply(allowed)
      return true
    }
    case "tradeReply":
      if (bot.worldTrade && event.result === 3 && now - bot.worldTrade.at < 30000) {
        if (bot.worldTrade.index) bot.session.tradeAdd(bot.worldTrade.index, bot.worldTrade.count)
        bot.session.tradeLock()
      } else {
        bot.worldTrade = undefined
      }
      return true
    case "tradeItem":
      if (bot.worldTrade) bot.session.tradeLock()
      return true
    case "tradeItemAck":
      if (bot.worldTrade && event.result !== 0) {
        bot.session.tradeCancel()
        bot.worldTrade = undefined
      }
      return true
    case "tradeLocked":
      if (bot.worldTrade && !event.self && now - bot.worldTrade.at < 30000) {
        bot.session.tradeCommit()
      }
      return true
    case "tradeCancelled":
      bot.worldTrade = undefined
      return true
    case "tradeDone":
      if (event.ok && bot.worldTrade && bot.life) {
        remember(bot.life, { kind: "trade", who: bot.worldTrade.name, map: bot.map }, now)
      }
      bot.worldTrade = undefined
      return true
    default:
      return false
  }
}

/** Builds the read-only snapshot published to the Field Journal for an online bot. */
export function buildWorldView(bot, leader) {
  if (bot.session.idle || !bot.map) return undefined
  const equipped = [...bot.inventory.values()]
    .filter(item => item.equipped && item.equipped !== wear.arrow)
    .map(item => ({ id: item.id, refine: item.refine ?? 0, location: item.equipped }))
  return {
    id: bot.plan.username,
    name: bot.plan.name,
    job: bot.job.name,
    jobId: bot.look?.job ?? bot.job.id,
    archetype: bot.job.archetype,
    level: bot.plan.level,
    look: bot.look ? { ...bot.look } : undefined,
    equipped,
    map: bot.map,
    position: bot.position,
    accountId: bot.accountId,
    leaderAccountId: leader?.accountId,
    hp: bot.hp,
    maxHp: bot.maxHp,
    sp: bot.sp,
    maxSp: bot.maxSp,
    dead: bot.dead,
    guild: bot.guildId ? bot.guildName : undefined,
    guildId: bot.guildId || undefined,
    goal: bot.life?.goal,
    temperament: bot.life?.temperament,
    skills: [...bot.learnedSkills].map(([id, value]) => ({
      id,
      level: typeof value === "number" ? value : value.level,
    })),
    inventory: bot.companion?.owner ? [...bot.inventory.values()] : undefined,
  }
}

/** Executes a host-side companion command purely through the bot's ordinary game packets. */
export function applyWorldCommand(bot, command, leader, onOrder) {
  if (bot.plan.role === "battleground") throw new Error("Battleground bots are not recruitable")
  const actor = bot.units.get(command.actor.accountId)
  if (["order", "recruit", "trade", "returnItem", "equip", "unequip"].includes(command.action)
    && leader?.accountId !== command.actor.accountId) {
    throw new Error("The companion must be in your party, with you leading")
  }
  if (command.action === "bench" || command.action === "release") {
    if (bot.party && Date.now() - (bot.worldLeaveAt ?? 0) > 3000) {
      bot.worldLeaveAt = Date.now()
      bot.session.partyLeave()
    }
    bot.partyOrder = "follow"
    return "Returned to an independent routine"
  }
  if (command.action === "settings") return "Combat preferences saved"
  // The order's own word stands for the line a player would have typed: "buff" is read for which buffs it asks.
  if (command.action === "order") {
    const order = companionCommand(command.order, bot.plan.name)
    if (!order) throw new Error("Unknown order")
    onOrder(order, leader.name)
    return "Order received"
  }
  if (command.action === "equip" || command.action === "unequip") {
    const item = bot.inventory.get(command.index)
    if (!item) throw new Error("The item is no longer in this bag")
    if (command.action === "unequip") bot.session.unequip(item.index)
    else if (item.location) bot.session.equip(item.index, item.location)
    else throw new Error("This item is not equipment")
    return "Equipment request sent; the server checks class and level requirements"
  }
  if (command.action === "trade" || command.action === "returnItem") {
    if (!actor?.position || !bot.position || distance(actor.position, bot.position) > 2) {
      throw new Error("Stand within two cells of the companion")
    }
    let item
    if (command.action === "returnItem") {
      item = bot.inventory.get(command.index)
      if (!item || item.count < command.count) {
        throw new Error("The companion no longer carries that amount")
      }
      if (item.equipped) {
        throw new Error("Unequip that item through the companion's gear controls first")
      }
    }
    bot.worldTrade = { actor: command.actor, index: item?.index, count: command.count, at: Date.now(), name: leader.name }
    bot.session.tradeRequest(command.actor.accountId)
    return "Accept the normal trade window to exchange supplies"
  }
  return "Companion updated"
}
