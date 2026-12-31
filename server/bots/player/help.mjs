// @ts-check
// Buffs a player asks a bot for (../buffs.mjs reads the request): who can give them, who does, and the turns a bot
// takes to cast them.
import { buffOrder, listBuffs, shareBuffs } from "../buffs.mjs"
import { skills, wear } from "../builds.mjs"
import { buffsLeft, findItem, orderedBuff, partyAllies, visibleMonsters } from "../combat.mjs"
import { distance } from "../navigation.mjs"
import { between } from "../random.mjs"
import { forbiddenInCastle, isCastleMap } from "../siege.mjs"
import { handleCommand, withParty } from "./chat.mjs"
import { combatContext, executeAction } from "./actions.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Whether this bot has one of the buffs players ask for: it knows it, its owner allows it and so does the map.
 * @param {Bot} bot
 */
export function knowsBuff(bot, buff) {
  return bot.learnedSkills.has(buff.skill) && !(isCastleMap(bot.map) && forbiddenInCastle.has(buff.skill)) && !bot.companion?.settings?.disabledSkills?.includes(buff.skill)
}

/**
 * Whether it can cast that buff now: it has the SP and the bottle for it, and for a song an instrument or a whip in hand.
 * @param {Bot} bot
 */
export function canGive(bot, buff) {
  return knowsBuff(bot, buff) && bot.sp >= buff.sp && (!buff.item || Boolean(findItem(bot.inventory, buff.item)))
    && (buff.reach !== "song" || [...bot.inventory.values()].some(item => item.equipped & wear.rightHand))
}

/**
 * What to say to a request this bot gives nothing of: the buff is not its own, or it cannot cast it just now.
 * @param {Bot} bot
 */
export function excuse(bot, request) {
  return shareBuffs(request, [{ knows: buff => knowsBuff(bot, buff) }]).size ? "I can't right now, sorry." : "I don't have that one, sorry."
}

/**
 * What this bot casts of a request when `helpers` share it out (bots/buffs.mjs `shareBuffs`).
 * @param {Bot} bot
 * @param {any} request
 * @param {Bot[]} helpers
 */
export function shareOf(bot, request, helpers) {
  const shares = shareBuffs(request, helpers.map(other => ({ bot: other, knows: buff => canGive(other, buff) })))
  return [...shares].find(([helper]) => helper.bot === bot)?.[1] ?? []
}

/**
 * Takes an order on, up to a few at a time, each with twenty seconds of its own to be cast in. The same again while it waits, or within three seconds, is one.
 * @param {Bot} bot
 */
export function orderBuffs(bot, buffs, options) {
  const now = Date.now()
  const same = order => order.askerId === options.askerId && order.buffs.length === buffs.length && buffs.every(buff => order.buffs.includes(buff))
  if (bot.buffOrders.length >= 4 || bot.buffOrders.some(same) || (bot.lastBuffOrder && now - bot.lastBuffOrderAt < 3000 && same(bot.lastBuffOrder))) return
  bot.lastBuffOrder = buffOrder(buffs, { until: now + 20000 * (bot.buffOrders.length + 1), ...options })
  bot.lastBuffOrderAt = now
  bot.buffOrders.push(bot.lastBuffOrder)
  bot.wake()
}

/**
 * Whether this bot can stop for a player outside its party.
 * @param {Bot} bot
 */
export function freeToHelp(bot) {
  return !bot.dead && !bot.session.idle && Boolean(bot.position) && !withParty(bot) && !bot.errand && !bot.guildOrder
    && !bot.busyDialog && !bot.marketOpen && !bot.worldTrade && bot.plan.role !== "battleground"
    && !isCastleMap(bot.map) && Date.now() - bot.lastHitAt > 5000
}

/**
 * The buffs of a request this bot can put on someone outside its party.
 * @param {Bot} bot
 */
export function forStranger(bot, request) {
  return shareOf(bot, request, [bot]).filter(buff => buff.reach === "anyone" || buff.reach === "song")
}

/**
 * Takes up a request for buffs in public chat. A party's own bots answer its members; anyone else gets the bot they
 * name, or the free one nearby that knows the most of what they ask for. Every bot that hears a line comes here, so
 * the first to hear it decides for all. Returns whether the line needs no other answer.
 * @param {Bot} bot
 */
export function onBuffRequest(bot, event, speaker) {
  const heard = bot.crew.hearBuffRequest(event)
  if (!heard.request) return false
  const { request, named } = heard
  if (bot.party?.members.has(speaker.id)) {
    if (named && named !== bot.plan.name) return true
    handleCommand(bot, { action: "buff", targetBot: named, raw: heard.line }, speaker.name)
    return true
  }
  heard.handled ??= findHelper(bot, request, speaker, named)
  return heard.handled
}

/**
 * Has the best bot near a player outside its party cast what they ask for. False when none here can.
 * @param {Bot} bot
 */
export function findHelper(bot, request, speaker, named) {
  const { crew } = bot
  const near = crew.population.onMap(bot.map).filter(other => other.position && distance(other.position, speaker.position) <= 9)
  // Their own party's bots have heard them too.
  if (!named && near.some(other => other.party?.members.has(speaker.id) && shareOf(other, request, [other]).length)) return true
  const helper = near.filter(other => (!named || other.plan.name === named) && freeToHelp(other))
    .map(other => ({ bot: other, count: forStranger(other, request).length }))
    .filter(({ count }) => count)
    .sort((a, b) => b.count - a.count || distance(a.bot.position, speaker.position) - distance(b.bot.position, speaker.position))[0]?.bot
  if (!helper) return false
  const buffs = forStranger(helper, request)
  orderBuffs(helper, buffs, { askerId: speaker.id })
  if (crew.pacerFor(bot.map).take(helper.plan.name)) crew.later(() => helper.say(`${listBuffs(buffs)}, coming up!`), between(400, 900, bot.random))
  return true
}

/**
 * Takes up a whispered request from someone outside the party, and returns the answer.
 * @param {Bot} bot
 */
export function helpWhisperer(bot, request, asker) {
  const buffs = forStranger(bot, request)
  if (!buffs.length) {
    const own = shareOf(bot, request, [bot])
    return own.length ? `I can only cast ${listBuffs(own)} for my own party. Send me an invite!` : excuse(bot, request)
  }
  if (!freeToHelp(bot)) return "I can't right now, sorry."
  if (!asker?.position || distance(asker.position, bot.position) > 9) return "Come and stand by me, then ask again."
  orderBuffs(bot, buffs, { askerId: asker.id })
  return `${listBuffs(buffs)}, coming up!`
}

/**
 * The order this bot is casting, once those that are done or out of time are put away.
 * @param {Bot} bot
 */
export function openBuffOrder(bot, ctx) {
  for (; bot.buffOrders.length; bot.buffOrders.shift()) {
    const order = bot.buffOrders[0]
    if (ctx.now >= order.until) continue
    if (order.coats || bot.pendingMark?.order === order || buffsLeft({ ...ctx, buffOrder: order }, partyAllies(ctx)).length) return order
  }
  return undefined
}

/**
 * Keeps a bot that plays a song for someone outside its party where it stands until the encore is over, and ends
 * the song then: left to its routine it would walk off playing. False when it plays none, or has a fight on.
 * @param {Bot} bot
 */
export function playOn(bot, now) {
  if (!bot.encoreUntil || visibleMonsters(combatContext(bot, now, bot.position), 7).length) return false
  const performing = now < bot.performingUntil
  if (performing && now < bot.encoreUntil) return true
  bot.encoreUntil = 0
  if (performing && bot.learnedSkills.has(skills.adaptation)) executeAction(bot, { type: "useSkill", skill: skills.adaptation, level: 1, targetId: bot.accountId, tag: "cancelSong" }, now)
  return performing
}

/**
 * Casts what someone outside the party asked for. False when there is nothing (left) to cast.
 * @param {Bot} bot
 */
export function serveBuffOrder(bot, now) {
  if (!bot.position || bot.dead) return false
  if (!bot.buffOrders.length) return playOn(bot, now)
  const ctx = combatContext(bot, now, bot.position)
  if (!ctx.buffOrder) return playOn(bot, now)
  const action = now >= bot.castingUntil && orderedBuff(ctx, partyAllies(ctx))
  if (action) executeAction(bot, action, now)
  return true
}
