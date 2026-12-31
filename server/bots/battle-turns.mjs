// @ts-check
// Battleground bots take turns. Every few seconds each queue is sent the bots it wants (battle.mjs queueWants:
// one short of a match while it waits for a player, then enough to fill both teams once a match is on), chosen
// by their part in a team and by who played longest ago (chooseForQueue). A line that waits a long time for a
// player lets one bot go now and then, so the faces in the queue and the lobby keep changing.
import { battlegroundQueues, chooseForQueue, isBattlegroundMap, queueWants } from "./battle.mjs"

/** How long a bot waits in a line without a player before it may let another take its place. */
const rotateAfterMs = 6 * 60000

/**
 * Returns what looks after the queues, to be called every few seconds.
 * @param {import("./bot.mjs").Bot[]} bots
 */
export function battlegroundTurns(bots) {
  const rotatedAt = new Map()
  return function fillQueues() {
    const now = Date.now()
    const online = bots.filter(bot => bot.map && !bot.session.idle)
    const ours = new Set(online.map(bot => bot.accountId))
    for (const queue of battlegroundQueues) {
      const playing = online.filter(bot => queue.maps.includes(bot.map))
      const lined = online.filter(bot => bot.assignment === queue.name && !queue.maps.includes(bot.map))
      const players = new Set()
      for (const bot of playing) {
        for (const [id, camp] of bot.camps) if (camp && !ours.has(id)) players.add(id)
      }
      const wants = queueWants(queue, { playing: playing.length, lined: lined.length, players: players.size })
      if (wants > 0) {
        const free = online.filter(bot => !isBattlegroundMap(bot.map) && !bot.assignment && bot.queue === "idle"
          && !bot.leavingSince && now >= bot.nextQueueAt)
        const picked = chooseForQueue(free.map(bot => ({ bot, group: bot.plan.group, playedAt: bot.playedAt })), wants)
        for (const { bot } of picked) bot.assignment = queue.name
        continue
      }
      if (playing.length || now - (rotatedAt.get(queue.name) ?? 0) < 90000) continue
      const longest = lined.filter(bot => bot.queue === "waiting" && now - bot.queueSince > rotateAfterMs)
        .sort((a, b) => a.queueSince - b.queueSince)[0]
      if (longest) {
        rotatedAt.set(queue.name, now)
        longest.leavingSince = now
        longest.session.battlegroundLeave(queue.name)
      }
    }
  }
}
