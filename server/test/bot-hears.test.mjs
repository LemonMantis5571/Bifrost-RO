// What a bot makes of each kind of event (server/bots/player/hears/), beyond what the crew's tests go through.
import assert from "node:assert/strict"
import { test } from "node:test"
import { battleground } from "../bots/player/hears/battleground.mjs"
import { belongings } from "../bots/player/hears/belongings.mjs"
import { company } from "../bots/player/hears/company.mjs"
import { fight } from "../bots/player/hears/fight.mjs"
import { own } from "../bots/player/hears/own.mjs"
import { surroundings } from "../bots/player/hears/surroundings.mjs"

const kinds = { battleground, belongings, company, fight, own, surroundings }
/** A bot with only what a test needs. */
const bot = (/** @type {any} */ has = {}) => /** @type {any} */ ({ plan: { name: "Bot" }, crew: {}, random: () => 0.5, ...has })

test("each event has one handler, and a handler that reads the event takes it", () => {
  const seen = new Map()
  for (const [kind, handlers] of Object.entries(kinds)) {
    for (const [name, act] of Object.entries(handlers)) {
      assert.ok(!seen.has(name), `${name} is in ${seen.get(name)} and in ${kind}`)
      seen.set(name, kind)
      // Browsers have a global called `event`, which the type checker knows, so it finds nothing wrong with a handler
      // that forgot to take it; Node has none, and the handler fails.
      const [, takes, does] = /^[^(]*\(([^)]*)\)([^]*)$/.exec(act.toString().replace(/\/\/.*$/gm, ""))
      if (/\bevent\b/.test(does)) assert.match(takes, /\bevent\b/, `${kind}.${name}`)
    }
  }
})

test("a bot in training keeps the stats and points it is told, and others do not", () => {
  const novice = bot({ plan: { career: {} }, training: { skillPoints: 1 } })
  own.stats(novice, { type: "stats", str: 5, statPoints: 48 }, 0)
  assert.deepEqual(novice.training, { type: "stats", skillPoints: 1, str: 5, statPoints: 48 })
  const veteran = bot()
  own.stats(veteran, { type: "stats", str: 90 }, 0)
  assert.equal(veteran.training, undefined)
})

test("a bot taken out of a queue rests before the next one, longer when it left by itself", () => {
  const waiting = bot({ map: "prontera", queue: "waiting", assignment: "Flavius", leavingSince: 0, nextQueueAt: 0 })
  battleground.battlegroundQueueEnded(waiting, {}, 1000)
  assert.equal(waiting.queue, "idle")
  assert.equal(waiting.assignment, undefined)
  assert.ok(waiting.nextQueueAt > 1000 && waiting.nextQueueAt <= 9000)
  const leaving = bot({ map: "prontera", queue: "waiting", assignment: "Flavius", leavingSince: 900, nextQueueAt: 0 })
  battleground.battlegroundCancelled(leaving, {}, 1000)
  assert.ok(leaving.nextQueueAt >= 71000)
  assert.equal(leaving.leavingSince, 0)
  // Called into the battle: its place in the queue is over, but not its part in the match.
  const playing = bot({ map: "bat_c01", queue: "entering", assignment: "KVM", nextQueueAt: 0 })
  battleground.battlegroundQueueEnded(playing, {}, 1000)
  assert.equal(playing.assignment, "KVM")
})
