// Whose turn it is in the battleground queues (server/bots/battle-turns.mjs), and what the host's terminal hears of it
// (server/bots/battle-news.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { battlegroundQueues, queueWants } from "../bots/battle.mjs"
import { createBattleNews } from "../bots/battle-news.mjs"
import { battlegroundTurns } from "../bots/battle-turns.mjs"

const minute = 60000
const queue = battlegroundQueues[0]
const stands = (n, more = {}) => {
  const left = []
  return {
    plan: { name: `Bot ${n}`, group: "front" }, accountId: n, map: "prontera", session: { idle: false, battlegroundLeave: name => left.push(name) }, left,
    camps: new Map(), queue: "idle", assignment: undefined, leavingSince: 0, nextQueueAt: 0, playedAt: 0, queueSince: 0, ...more,
  }
}

test("each queue is sent as many as it wants, and nobody who is offline, resting or already in a line", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 * minute })
  const free = Array.from({ length: 80 }, (_, n) => stands(n + 1))
  const others = [stands(101, { session: { idle: true } }), stands(102, { nextQueueAt: 101 * minute }), stands(103, { leavingSince: 99 * minute }), stands(104, { queue: "waiting" })]
  battlegroundTurns(/** @type {any} */ ([...others, ...free]))()
  for (const { name } of battlegroundQueues) {
    const wanted = queueWants(battlegroundQueues.find(one => one.name === name), {})
    assert.equal(free.filter(bot => bot.assignment === name).length, wanted, name)
  }
  assert.ok(others.every(bot => bot.assignment === undefined))
})

test("the one that waited longest lets another take its place, one at a time", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 100 * minute })
  const wanted = queueWants(queue, {})
  const lined = Array.from({ length: wanted }, (_, n) => stands(n + 1, { assignment: queue.name, queue: "waiting", queueSince: (90 + n / 100) * minute }))
  // The other queues have their bots, so that the newcomer is for this one.
  const elsewhere = battlegroundQueues.slice(1).flatMap((other, q) => Array.from({ length: queueWants(other, {}) }, (_, n) => stands(1000 * (q + 1) + n, { assignment: other.name, queue: "waiting", queueSince: 100 * minute })))
  const bots = [...lined, ...elsewhere]
  const left = () => lined.filter(bot => bot.left.length).map(bot => bot.accountId)
  const turns = battlegroundTurns(/** @type {any} */ (bots))
  turns()
  turns()
  assert.deepEqual(left(), [1])
  // The server takes it out of the line, and another stands in for it.
  Object.assign(lined[0], { assignment: undefined, queue: "idle", leavingSince: 0, nextQueueAt: 110 * minute })
  const newcomer = stands(500)
  bots.push(newcomer)
  turns()
  assert.equal(newcomer.assignment, queue.name)
  t.mock.timers.tick(2 * minute)
  turns()
  assert.deepEqual(left(), [1, 2])
})

test("a whole team that enters is one line, a single bot in a queue none, and a score is told once", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const lines = []
  const { queuedFor, enteredFor, scoreNews } = createBattleNews(line => lines.push(line))
  for (const name of ["A", "B", "C", "A"]) enteredFor(queue.maps[0])(name)
  queuedFor(queue.name)("D")
  t.mock.timers.tick(5000)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^3 battleground bots went into /)
  scoreNews(queue.maps[0], 1, 0)
  scoreNews(queue.maps[0], 1, 0)
  scoreNews(queue.maps[0], 1, 1)
  assert.equal(lines.length, 3)
})
