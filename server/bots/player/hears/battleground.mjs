// @ts-check
// What a bot hears of its battleground: the sides, the score, and its place in a queue.
import { mapProperty } from "../../../../client/state.mjs"
import { isBattlegroundMap } from "../../battle.mjs"
import { between } from "../../random.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function outOfQueue(bot, event, now) {
  if (!isBattlegroundMap(bot.map)) {
    bot.queue = "idle"
    bot.assignment = undefined
    // Leaving a queue keeps a character out of every queue for a minute (SC_ENTRY_QUEUE_APPLY_DELAY).
    const rest = bot.leavingSince ? between(70000, 120000, bot.random) : between(3000, 8000, bot.random)
    bot.leavingSince = 0
    bot.nextQueueAt = Math.max(bot.nextQueueAt, now + rest)
  }
}

/** @type {import("../../bot.mjs").Hears} */
export const battleground = {
  mapProperty(bot, event) {
    bot.siege = event.property === mapProperty.siege
  },
  camp(bot, event) {
    if (event.id === bot.accountId) bot.camp = event.camp
    if (event.camp) bot.camps.set(event.id, event.camp)
    else bot.camps.delete(event.id)
  },
  campHealth(bot, event) {
    bot.teamHealth.set(event.id, { hp: event.hp, maxHp: event.maxHp })
  },
  campPosition(bot, event) {
    if (event.position) bot.teamPositions.set(event.id, { position: event.position, job: event.job, name: event.name })
    else bot.teamPositions.delete(event.id)
  },
  battlegroundScore(bot, event) {
    const { crew } = bot
    if (isBattlegroundMap(bot.map)) crew.scoreNews(bot.map, event.lion, event.eagle)
  },
  battlegroundApplied(bot, event, now) {
    const { crew } = bot
    if (event.result === "accepted" || event.result === "duplicate") {
      if (bot.queue !== "waiting") crew.queuedFor(event.name)(bot.plan.name)
      bot.queue = "waiting"
      bot.queueSince = now
    } else {
      bot.queue = "idle"
      bot.assignment = undefined
      bot.nextQueueAt = now + 60000
      // "reconnect" is the queue saying a match is being called in just now; it is not worth a line.
      if (event.result !== "reconnect") crew.log(`${bot.plan.name} could not queue for ${event.name}: ${event.result}.`)
    }
  },
  battlegroundQueue(bot, event) {
    if (bot.plan.role === "battleground" && event.waiting > 0) {
      bot.session.battlegroundAnnounce("queue", event.name, event.waiting)
    }
  },
  battlegroundReady(bot, event) {
    const { crew } = bot
    if (bot.plan.role === "battleground") bot.session.battlegroundAnnounce("ready", event.name)
    // Accept the call to enter at a human pace, well inside rAthena's 20 seconds.
    bot.queue = "entering"
    crew.later(() => bot.session.battlegroundAnswer(true, event.name, event.lobby), between(800, 4000, bot.random))
  },
  battlegroundCancelled: outOfQueue,
  battlegroundQueueEnded: outOfQueue,
}
