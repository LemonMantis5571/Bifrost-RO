// The combo window (client/game/combos.mjs): it opens with the hit of the skill that caused it, which rAthena sends just
// after it, and by itself when that hit never comes.
import assert from "node:assert/strict"
import { test } from "node:test"
import { me, parts } from "./support/parts.mjs"

const { createCombos } = await import("../game/combos.mjs")
const { comboGraceMs, nextInCombo } = await import("../combos.mjs")

const tripleAttack = 263, chainCombo = 272

function game(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const clock = { now: 1000 }
  t.mock.method(performance, "now", () => clock.now)
  const windows = []
  const { parts: made } = parts({ comboGate: { open: (skills, delay) => windows.push([skills, delay]) }, skillbar: { showCombo: (skills, ms) => windows.push(["bar", skills, ms]) } })
  const hears = createCombos(made)
  return { windows, hear: event => hears[event.type]?.(event), pass: ms => { clock.now += ms; t.mock.timers.tick(ms) } }
}

test("the window follows the hit that comes after it, and its delay counts from when it was told", t => {
  const { windows, hear, pass } = game(t)
  hear({ type: "attack", source: me, skill: tripleAttack })
  hear({ type: "comboDelay", id: me, delay: 900 })
  assert.deepEqual(windows, [])
  pass(40)
  hear({ type: "attack", source: me, skill: chainCombo })
  const next = nextInCombo(chainCombo)
  assert.ok(next.length)
  assert.deepEqual(windows, [[next, 860], ["bar", next, 860 + comboGraceMs]])
  pass(1000)
  assert.equal(windows.length, 2, "it opens once")
})

test("without that hit the window follows the last skill the character used", t => {
  const { windows, hear, pass } = game(t)
  hear({ type: "attack", source: me, skill: tripleAttack })
  hear({ type: "comboDelay", id: me, delay: 900 })
  pass(250)
  assert.deepEqual(windows[0], [nextInCombo(tripleAttack), 650])
})

test("another player's combo opens nothing", t => {
  const { windows, hear, pass } = game(t)
  hear({ type: "comboDelay", id: me + 1, delay: 900 })
  hear({ type: "attack", source: me + 1, skill: tripleAttack })
  pass(1000)
  assert.deepEqual(windows, [])
})
