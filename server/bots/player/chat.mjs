// @ts-check
// A bot among people: greetings, invitations, what it answers in public, party and guild chat and to a whisper, and
// the orders its party gives it.
import { memoryGreeting } from "../../world/life.mjs"
import { isBattlegroundMap } from "../battle.mjs"
import { listBuffs, readBuffRequest, shareBuffs } from "../buffs.mjs"
import { consumables, emotes } from "../builds.mjs"
import { emperiumSpots, parseGuildOrder } from "../castles.mjs"
import { findItem } from "../combat.mjs"
import { distance } from "../navigation.mjs"
import { between, pick } from "../random.mjs"
import { isCastleMap } from "../siege.mjs"
import { lines, parseCommand, socialReply } from "../social.mjs"
import { canGive, excuse, helpWhisperer, knowsBuff, onBuffRequest, orderBuffs, shareOf } from "./help.mjs"
import { face } from "./walking.mjs"
import { endErrand } from "./errands.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function greet(bot, unit) {
  const { crew } = bot
  if (bot.plan.role === "battleground") return
  if (crew.names.has(unit.name) || crew.greeted.has(unit.name) || bot.plan.role === "hunter" || withParty(bot)) return
  if (!bot.position || !unit.to || distance(bot.position, unit.to) > 10 || bot.random() > 0.55) return
  if (!crew.pacerFor(bot.map).take(bot.plan.name)) return
  crew.greeted.add(unit.name)
  crew.later(() => {
    if (withParty(bot)) return
    face(bot, unit.to)
    bot.session.emote(emotes.music)
    bot.say(pick(lines.greetings, bot.random).replace("%s", unit.name))
  }, between(1200, 3500, bot.random))
}

/**
 * A player's guild invitation: a bot in no guild joins and fights for it in the War of Emperium. Battleground
 * bots fight for whichever team the queue gives them, so they stay out of guilds as they do of parties.
 * @param {Bot} bot
 */
export function onGuildInvite(bot, event) {
  const { crew } = bot
  const accept = bot.plan.role !== "battleground" && !bot.guildId
    && (!crew.guilds?.isBotGuild(event.guildId) || (!bot.companion?.owner && !bot.companion?.pending && !bot.party))
  bot.session.guildReply(event.guildId, accept)
  // rAthena's guild_member_added sends belonginfo before its cached member position is always ready.
  // Ask for confirmed guild information after the join rather than treating an accepted invite as proof.
  if (accept) crew.later(() => {
    bot.session.guildMenu()
    bot.session.guildPage(0)
  }, 1000)

  if (accept) crew.later(() => bot.say(pick(lines.guildJoin, bot.random)), between(1500, 3500, bot.random))
}

/** @param {Bot} bot */
export function onPartyInvite(bot, event) {
  const { crew } = bot
  // Battleground bots fight for whichever team the queue gives them, so they stay out of parties.
  if (bot.plan.role === "battleground") {
    bot.session.partyReply(event.partyId, false)
    return
  }
  // A hunting party of bots this bot was asked into (`#leadParty`).
  if (bot.invitedTo && event.name === bot.invitedTo && bot.errand?.kind === "member") {
    bot.invitedTo = undefined
    if (bot.party) bot.session.partyLeave()
    bot.session.partyReply(event.partyId, true)
    crew.later(() => bot.session.emote(emotes.ok), between(500, 1500, bot.random))
    return
  }
  // Any other invitation is a player's: it comes before a hunt with bots.
  if (bot.errand?.kind === "party" || bot.errand?.kind === "member") endErrand(bot)
  // Accept party invites from players! If already in a party, leave the old one only if leader is offline.
  if (bot.party) {
    const leader = partyLeader(bot)
    if (leader && leader.online && !crew.names.has(leader.name)) {
      bot.session.partyReply(event.partyId, false)
      return
    }
    bot.session.partyLeave()
  }
  bot.session.partyReply(event.partyId, true)
  bot.partyOrder = "follow"
  bot.stance = "balanced"
  bot.wake()
  crew.later(() => {
    if (!bot.party) return
    bot.session.emote(emotes.ok)
    if (crew.partyPacer.take(bot.plan.name)) bot.partySay(pick(lines.partyJoin, bot.random))
  }, between(700, 1800, bot.random))
}

/** @param {Bot} bot */
export function llmContext(bot) {
  return {
    name: bot.plan.name,
    job: bot.plan.job,
    level: bot.plan.level ?? 85,
    map: bot.map,
    role: bot.plan.role,
    inParty: Boolean(withParty(bot)),
    inBattleground: isBattlegroundMap(bot.map),
    summary: bot.life?.memories?.slice(-2).map(m => `${m.kind}${m.map ? ` in ${m.map}` : ""}`).join(", "),
  }
}

/** @param {Bot} bot */
export function onGuildChat(bot, event) {
  const { crew } = bot
  if (!bot.guildId || bot.plan.role === "battleground") return
  const order = parseGuildOrder(event.text, bot.plan.name, [...crew.names])
  if (!order) {
    const stripped = event.text.includes(" : ") ? event.text.slice(event.text.indexOf(" : ") + 3).trim() : event.text.trim()
    const speaker = event.text.includes(" : ") ? event.text.slice(0, event.text.indexOf(" : ")).trim() : "Guildmate"
    if (!crew.names.has(speaker) && crew.llmConfig.enabled && stripped && (stripped.toLowerCase().includes(bot.plan.name.toLowerCase()) || bot.random() < 0.25)) {
      crew.llm.ask({ bot: llmContext(bot), speaker, text: stripped, channel: "guild" }).then(reply => {
        if (reply && !crew.stopping && crew.partyPacer.take(bot.plan.name)) bot.session.guildSay(bot.plan.name, reply)
      }).catch(() => {})
    }
    return
  }
  if (order.action === "cancel") {
    if (bot.guildOrder?.automatic || crew.guilds?.isBotGuild(bot.guildId)) bot.declinedWar = true
    bot.guildOrder = undefined
  } else if (order.action === "retreat") {
    bot.guildOrder = { action: "retreat", map: "prontera", point: { x: 156, y: 185 } }
  } else {
    const sender = [...bot.units.values()].find(unit => unit.name === order.sender && unit.guildId === bot.guildId)
    const previousMap = order.action === "rally" && sender ? bot.map : bot.guildOrder?.map
    const map = order.map ?? previousMap ?? (sender ? bot.map : undefined)
    const point = order.point ?? (order.action === "rally" ? sender?.position : emperiumSpots[map])
    if (!isCastleMap(map) || !point || (order.action === "rally" && !order.point && map !== bot.map)) {
      bot.session.guildSay(bot.plan.name, "Use siege <castle>, defend <castle>, rally <castle> <x> <y>, retreat, or cancel.")
      return
    }
    bot.guildOrder = { action: order.action, map, point: { ...point } }
  }
  bot.route = undefined
  bot.target = undefined
  if (bot.position && !bot.dead) bot.session.move(bot.position.x, bot.position.y)
  if (bot.sitting) bot.session.sit(false)
  if (crew.partyPacer.take(bot.plan.name)) bot.session.guildSay(bot.plan.name, bot.guildOrder
    ? `${bot.guildOrder.action}: ${bot.guildOrder.map}.` : "Guild order cancelled.")
  crew.log(`${bot.plan.name}: guild order ${order.action}${bot.guildOrder ? ` ${bot.guildOrder.map}` : ""}.`)
  bot.wake()
}

/** @param {Bot} bot */
export function onPartyChat(bot, event) {
  const { crew } = bot
  if (event.accountId === bot.accountId) return
  const sender = bot.party?.members.get(event.accountId)
  if (sender && crew.names.has(sender.name)) return
  // Orders are the leader's; a buff anyone in the party may ask for.
  const cmd = parseCommand(event.text, [...crew.names])
  if (cmd && (cmd.action === "buff" || event.accountId === partyLeader(bot)?.accountId)) {
    if (cmd.targetBot && cmd.targetBot.toLowerCase() !== bot.plan.name.toLowerCase()) return
    handleCommand(bot, cmd, sender?.name)
    return
  }
  if (!crew.llmConfig.enabled) return
  const stripped = event.text.includes(" : ") ? event.text.slice(event.text.indexOf(" : ") + 3).trim() : event.text.trim()
  const speaker = sender?.name || (event.text.includes(" : ") ? event.text.slice(0, event.text.indexOf(" : ")).trim() : "Teammate")
  const mentionsMe = stripped.toLowerCase().includes(bot.plan.name.toLowerCase())
  if (stripped && (mentionsMe || bot.random() < 0.35)) {
    crew.llm.ask({ bot: llmContext(bot), speaker, text: stripped, channel: "party" }).then(reply => {
      if (reply && !crew.stopping && (mentionsMe || crew.partyPacer.take(bot.plan.name))) bot.partySay(reply)
    }).catch(() => {})
  }
}

/** @param {Bot} bot */
export function onWhisper(bot, event) {
  const { crew } = bot
  if (crew.names.has(event.from)) return
  const cmd = parseCommand(event.text, [...crew.names])
  const member = cmd?.action === "buff" && [...bot.party?.members.values() ?? []].some(m => m.name === event.from)
  if (cmd && bot.party && (member || event.from === partyLeader(bot)?.name)) {
    handleCommand(bot, cmd, event.from, true)
    return
  }
  if (cmd?.action === "buff") {
    const asker = [...bot.units.values()].find(unit => unit.kind === 0 && unit.name === event.from)
    bot.session.whisper(event.from, helpWhisperer(bot, readBuffRequest(event.text, crew.names), asker))
    return
  }
  if (cmd?.action === "help") {
    bot.session.whisper(event.from, lines.helpReply)
    return
  }
  const fallback = () => (bot.life && memoryGreeting(bot.life, event.from)) || socialReply(event.text, bot.plan.name, bot.plan.job, bot.random)
  if (crew.llmConfig.enabled) {
    crew.llm.ask({ bot: llmContext(bot), speaker: event.from, text: event.text, channel: "whisper" }).then(reply => {
      const text = reply || fallback()
      if (text && !crew.stopping) bot.session.whisper(event.from, text)
    }).catch(() => {
      const text = fallback()
      if (text && !crew.stopping) bot.session.whisper(event.from, text)
    })
    return
  }
  const reply = fallback()
  if (reply) {
    crew.later(() => bot.session.whisper(event.from, reply), between(800, 2000, bot.random))
  }
}

/** @param {Bot} bot */
export function onPublicChat(bot, event) {
  const { crew } = bot
  const speaker = bot.units.get(event.id)
  if (!speaker || speaker.kind !== 0 || crew.names.has(speaker.name)) return
  if (!bot.position || !speaker.position || distance(bot.position, speaker.position) > 7) return
  if (onBuffRequest(bot, event, speaker) || withParty(bot)) return
  const mentionsMe = event.text.toLowerCase().includes(bot.plan.name.toLowerCase())
  if (!mentionsMe && bot.random() > 0.35) return
  if (crew.llmConfig.enabled) {
    if (!crew.pacerFor(bot.map).take(bot.plan.name)) return
    const stripped = event.text.includes(" : ") ? event.text.slice(event.text.indexOf(" : ") + 3).trim() : event.text.trim()
    crew.llm.ask({ bot: llmContext(bot), speaker: speaker.name, text: stripped, channel: "public" }).then(reply => {
      const text = reply || socialReply(event.text, bot.plan.name, bot.plan.job, bot.random)
      if (!text || crew.stopping || withParty(bot)) return
      face(bot, speaker.position)
      bot.say(text)
    }).catch(() => {})
    return
  }
  const reply = socialReply(event.text, bot.plan.name, bot.plan.job, bot.random)
  if (!reply || !crew.pacerFor(bot.map).take(bot.plan.name)) return
  crew.later(() => {
    if (withParty(bot)) return
    face(bot, speaker.position)
    bot.say(reply)
  }, between(1000, 2600, bot.random))
}

/** @param {Bot} bot */
export function handleCommand(bot, cmd, fromName, viaWhisper = false) {
  const { crew } = bot
  const now = Date.now()
  const reply = text => {
    if (viaWhisper && fromName) bot.session.whisper(fromName, text)
    else if (crew.partyPacer.take(bot.plan.name) || cmd.targetBot) bot.partySay(text)
  }
  switch (cmd.action) {
    case "follow":
      bot.partyOrder = "follow"
      bot.portalRequested = false
      if (bot.sitting) bot.session.sit(false)
      bot.session.emote(emotes.ok)
      reply("Following!")
      break
    case "stay":
      bot.partyOrder = "stay"
      bot.portalRequested = false
      bot.session.emote(emotes.nod)
      reply("Holding position here.")
      break
    case "sit":
      bot.partyOrder = "sit"
      bot.portalRequested = false
      if (!bot.sitting) bot.session.sit(true)
      reply("Taking a seat.")
      break
    case "stand":
      bot.partyOrder = "stay"
      if (bot.sitting) bot.session.sit(false)
      bot.session.emote(emotes.ok)
      break
    case "portal":
      bot.partyOrder = "follow"
      bot.portalRequested = true
      if (bot.map === "prontera" || bot.map === "e_tower") bot.wantTower = true
      bot.session.emote(emotes.go)
      reply("Heading through the portal!")
      break
    case "tower":
      bot.partyOrder = "follow"
      bot.wantTower = true
      bot.portalRequested = true
      bot.session.emote(emotes.go)
      reply("On my way to Endless Tower!")
      break
    case "buff": {
      const request = readBuffRequest(cmd.raw, crew.names)
      const asker = [...bot.party.members.values()].find(member => member.name === fromName)
      if (!request || !asker) break
      const asked = cmd.targetBot || viaWhisper
      const helpers = asked ? [bot] : crew.bots.filter(other => other.map === bot.map && !other.dead && !other.session.idle && bot.party.members.has(other.accountId))
      const buffs = shareOf(bot, request, helpers)
      const coats = Boolean(bot.job.coats) && request.common
      if (buffs.length || coats) orderBuffs(bot, buffs, { askerId: asker.accountId, everyone: request.everyone, coats })
      if (!buffs.length) {
        if (coats) reply("Coating up!")
        // With nobody to cast it, the first bot that would otherwise have it says so for the party.
        else if (asked || (!shareBuffs(request, helpers.map(other => ({ knows: buff => canGive(other, buff) }))).size
          && [...shareBuffs(request, helpers.map(other => ({ bot: other, knows: buff => knowsBuff(other, buff) }))).keys()][0]?.bot === bot)) reply(excuse(bot, request))
      } else reply(request.common ? "Buffs coming right up!" : `${listBuffs(buffs)}, coming up!`)
      break
    }
    case "heal":
      bot.forceHealUntil = now + 8000
      if (bot.job.archetype === "support" || bot.job.name === "Monk" || bot.job.name === "Champion") reply("Healing now!")
      else if (bot.job.bottles) reply("Pitching potions now!")
      break
    case "res":
      bot.forceResUntil = now + 10000
      if (bot.job.archetype === "support") reply("Looking for fallen teammates!")
      break
    case "sp":
      bot.forceSpUntil = now + 8000
      if (bot.job.name === "Professor") reply("Sending SP your way!")
      break
    case "aggressive":
      bot.stance = "aggressive"
      bot.partyOrder = "follow"
      bot.session.emote(emotes.go)
      reply("Going all in!")
      break
    case "defensive":
      bot.stance = "passive"
      reply("Playing it safe, holding fire.")
      break
    case "reset":
      bot.wantTower = false
      bot.portalRequested = false
      if (bot.dead) {
        bot.session.respawn()
      } else {
        const bwing = findItem(bot.inventory, consumables.butterflyWing)
        if (bwing) bot.session.use(bwing.index)
      }
      reply("Heading back to Prontera.")
      break
    case "leave":
      reply(pick(lines.partyLeave, bot.random))
      crew.later(() => bot.session.partyLeave(), 600)
      break
    case "status": {
      const hpP = bot.maxHp ? Math.round((bot.hp / bot.maxHp) * 100) : 100
      const spP = bot.maxSp ? Math.round((bot.sp / bot.maxSp) * 100) : 100
      const pots = findItem(bot.inventory, consumables.whitePot)?.count ?? 0
      const gems = findItem(bot.inventory, consumables.blueGem)?.count
      const extra = gems !== undefined ? `, ${gems} gems` : ""
      const msg = `${bot.plan.job} | ${bot.map} | HP ${hpP}% SP ${spP}% | ${pots} pots${extra} (${bot.partyOrder}/${bot.stance})`
      if (viaWhisper && fromName) bot.session.whisper(fromName, msg)
      else bot.partySay(msg)
      break
    }
    case "help":
      reply(lines.helpReply)
      break
  }
  bot.wake()
}

/**
 * Whether this bot plays as part of its party right now: a player (not another bot) of the party is online.
 * A party whose players have all signed off leaves its bots to carry on alone until one comes back.
 * @param {Bot} bot
 */
export function withParty(bot) {
  if (!bot.party) return false
  for (const member of bot.party.members.values()) {
    if (member.online && member.accountId !== bot.accountId && !bot.crew.names.has(member.name)) return true
  }
  return false
}

/** @param {Bot} bot */
export function partyLeader(bot) {
  if (!bot.party) return undefined
  const members = [...bot.party.members.values()]
  return members.find(m => m.leader && !bot.crew.names.has(m.name))
    ?? members.find(m => !bot.crew.names.has(m.name) && m.online)
    ?? members.find(m => m.leader)
}

/** @param {Bot} bot */
export function chat(bot, chance = 0.25) {
  if (bot.random() < chance && bot.crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines[bot.plan.role], bot.random))
}
