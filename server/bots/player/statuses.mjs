// @ts-check
// What a bot remembers of who has which buff or debuff, and of what it ran out of: the server's word for it, and a
// guess for a buff it has just cast, taken back when the cast is cut off or refused.
import { isBattlegroundMap } from "../battle.mjs"
import { givenKey, outOfSightBuffs } from "../buffs.mjs"
import { efst } from "../builds.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

// How long the map server has to answer a request for a skill: both run on the host, and a party turn lasts 450 ms.
const buffAnswerMs = 400

/**
 * Notes a status the server put on a unit or took off it.
 * @param {Bot} bot
 * @param {number} id
 * @param {number} statusId
 * @param {boolean} on
 * @param {number} [remaining] how long it lasts, in milliseconds, when the server said so
 */
export function setStatus(bot, id, statusId, on, remaining) {
  let table = bot.statuses.get(id)
  if (!table) {
    table = new Map()
    bot.statuses.set(id, table)
  }
  if (!on) {
    table.delete(statusId)
  } else {
    const until = remaining && remaining > 0 && remaining !== 9999 ? Date.now() + remaining : Infinity
    table.set(statusId, until)
  }
}

/**
 * Forgets the statuses of a unit that left this bot's sight: nothing tells it any more when they end, and the
 * tables of every monster and player ever met piled up. A teammate keeps the buffs that last wherever it goes
 * (buffs.mjs outOfSightBuffs), as the server does not name those again when it comes back.
 * @param {Bot} bot
 */
export function forgetStatuses(bot, id, now) {
  const known = bot.statuses.get(id)
  if (!known) return
  const teammate = bot.party?.members.has(id) || (bot.camp !== 0 && bot.camps.get(id) === bot.camp)
  const kept = teammate ? outOfSightBuffs(known, now) : undefined
  if (kept?.size) bot.statuses.set(id, kept)
  else bot.statuses.delete(id)
}

/**
 * A skill the server refused for want of an item (a gemstone, arrows) waits until an item comes into the bag,
 * as a player stops pressing it. A battleground bot gets its supplies back between matches
 * (rathena/npc/bifrost_bg_supplies.txt).
 * @param {Bot} bot
 */
export function holdUntilRestocked(bot, skill) {
  bot.cooldowns.set(skill, Infinity)
}

/** @param {Bot} bot */
export function restocked(bot) {
  for (const [skill, until] of bot.cooldowns) if (until === Infinity) bot.cooldowns.delete(skill)
}

/**
 * The status a cast was counted on to give, taken back when the cast is cut off or refused: a Devotion that
 * never landed left its teammate marked as guarded for 75 seconds, so no Crusader tried it again.
 * @param {Bot} bot
 */
export function takeBackMark(bot) {
  const mark = bot.pendingMark
  if (!mark) return
  bot.pendingMark = undefined
  if (mark.status !== undefined) setStatus(bot, mark.targetId, mark.status, false)
  if (mark.status === efst.performing) bot.performingUntil = 0
  mark.order?.given.delete(givenKey(mark.skill, mark.targetId))
  if (mark.guards && isBattlegroundMap(bot.map)) bot.crew.teamPlanFor(bot.map, bot.camp).guarded.delete(mark.targetId)
}

/**
 * Counts a buff as given when the bot asks for it, and takes that back when the server does not take the request.
 * rAthena answers every skill it takes with a cast packet, an instant one too (unit_skilluse_id2), but refuses one
 * inside the caster's act delay without a word: clif_skill_fail is silent about USESKILL_FAIL_SKILLINTERVAL unless
 * @showdelay is on. The act delay is the caster's attack motion (unit_set_attackdelay), about the length of a
 * turn, so Increase AGI right after an instant Blessing was refused nearly every time and yet counted as given for
 * four minutes. A request refused three times over is let be for ten seconds, so that the others get their turn.
 * @param {Bot} bot
 */
export function markBuff(bot, action) {
  const last = bot.pendingMark
  if (last && !last.taken) takeBackMark(bot)
  const key = givenKey(action.skill, action.targetId)
  bot.unanswered = bot.unanswered?.key === key ? { key, count: bot.unanswered.count + 1 } : { key, count: 1 }
  const mark = bot.pendingMark = {
    skill: action.skill, targetId: action.targetId, status: action.tracksStatus, guards: Boolean(action.guards),
    order: action.ordered ? bot.buffOrders[0] : undefined, taken: false,
  }
  mark.order?.given.add(key)
  if (mark.status !== undefined) setStatus(bot, mark.targetId, mark.status, true, action.statusMs)
  bot.crew.later(() => {
    if (bot.pendingMark !== mark || mark.taken) return
    if (bot.unanswered.count < 3) return takeBackMark(bot)
    bot.pendingMark = undefined
    bot.unanswered = undefined
    // hasStatus counts a buff as gone four seconds before it ends.
    if (mark.status !== undefined) setStatus(bot, mark.targetId, mark.status, true, 14000)
  }, buffAnswerMs)
}

/**
 * The server took the buff just asked for; once it has `landed`, nothing can cut it off any more.
 * @param {Bot} bot
 */
export function confirmMark(bot, landed = false) {
  bot.unanswered = undefined
  if (landed) bot.pendingMark = undefined
  else bot.pendingMark.taken = true
}

/**
 * Whether a skill's effect is this bot's own although the packet names its target as the source, as rAthena does for
 * Kyrie Eleison (clif_skill_nodamage(target, *target) in skills/acolyte/kyrieeleison.cpp). Missed, the bot never
 * learned of the two seconds of delay after it, and the server refused its next casts.
 * @param {Bot} bot
 */
export function namedForTarget(bot, event) {
  const sent = bot.lastSkillSent
  return event.source === event.target && sent?.skill === event.skill && sent.targetId === event.target
}
