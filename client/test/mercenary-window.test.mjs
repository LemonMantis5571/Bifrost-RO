// The mercenary window (client/ui/mercenary.mjs): the orders the chosen mode gives by itself, its skills, and letting
// the mercenary go. mercenary.test.mjs has the packets.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { preferences } = await import("../preferences.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createMercenary } = await import("../ui/mercenary.mjs")

const now = 1_700_000_000_000
const monster = { id: 77, kind: 5, name: "Poring" }

// A player at 50,50 with a hired mercenary beside them.
function hire(t, over = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now })
  preferences.restore({})
  const state = new GameState()
  state.reset(1)
  state.map = "prt_fild08"
  state.position = { x: 50, y: 50 }
  const sent = [], aimed = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return true } })
  const win = createMercenary({ state, session, locale: { skill: () => undefined }, assets: undefined, onCastSkill: skill => aimed.push(skill.id) })
  state.apply({ type: "mercInfo", gid: 9, name: "Mina", level: 20, hp: 900, maxHp: 1000, sp: 100, maxSp: 100, expires: now / 1000 + 1800, ...over })
  state.entities.set(9, { id: 9, kind: 9, to: { x: 51, y: 50 } })
  win.open()
  const buttons = (node = win.root) => node.querySelectorAll("button")
  const press = (label, node) => buttons(node).find(button => button.textContent === label).click()
  // The orders given in the next `seconds` seconds.
  const orders = seconds => { sent.length = 0; t.mock.timers.tick(seconds * 1000); return sent.splice(0) }
  const appears = (at, own = {}) => state.entities.set(monster.id, { ...monster, to: at, ...own })
  return { win, state, sent, aimed, press, orders, appears }
}
const modes = ui.mercenary.modes

test("the mode decides what a mercenary goes for: far, near or nothing", t => {
  const { press, orders, appears } = hire(t)
  appears({ x: 58, y: 50 })
  assert.deepEqual(orders(1), [], "it starts out defending, and eight cells off is no threat")
  press(modes.aggressive)
  assert.deepEqual(orders(1), [["homunAttack", 9, 77, true]])
  assert.deepEqual(orders(2), [], "one order is enough for a while")
  press(modes.passive)
  appears({ x: 51, y: 51 })
  assert.deepEqual(orders(5), [])
  press(modes.defensive)
  assert.deepEqual(orders(1), [["homunAttack", 9, 77, true]])
})

test("nobody is given orders while the player lies dead or once the mercenary is gone", t => {
  const { state, orders, appears } = hire(t)
  appears({ x: 51, y: 51 })
  state.self.dead = true
  assert.deepEqual(orders(3), [])
  state.self.dead = false
  assert.equal(orders(1).length, 1)
  state.apply({ type: "vanish", id: 9, reason: 0 })
  assert.deepEqual(orders(10), [])
})

test("a skill is used in a fight only once it is ticked, and the tick is kept", t => {
  const { win, state, press, aimed, orders, appears } = hire(t)
  state.apply({ type: "mercSkills", skills: [
    { id: 8201, kind: 1, level: 5, sp: 12, range: 1, name: "BASH" }, { id: 8202, kind: 0, level: 3, sp: 0, range: 0, name: "MASTERY" }, { id: 8203, kind: 1, level: 0, sp: 9, range: 1, name: "UNLEARNED" },
  ] })
  appears({ x: 52, y: 50 })
  assert.ok(orders(4).every(([what]) => what === "homunAttack"))
  const ticks = win.root.querySelectorAll("input")
  assert.equal(ticks.length, 1, "neither the passive skill nor the one it has not learned")
  for (const change of ticks[0].listeners.change) change({ target: { checked: true } })
  assert.deepEqual(orders(1), [["useSkill", 8201, 5, 77]])
  assert.deepEqual(JSON.parse(preferences.getItem("bifrost.mercenary.ai")).autoSkills, { 8201: true })
  press(ui.mercenary.use)
  assert.deepEqual(aimed, [8201], "by hand, the player aims it")
})

test("its attack speed is shown as players count it, not as the delay the server sends", t => {
  const { win } = hire(t, { aspd: 700 })
  const row = win.root.querySelectorAll("div").find(node => node.children.length === 2 && node.children[0].textContent === "ASPD")
  assert.equal(row.children[1].textContent, "130")
})

test("a mercenary is let go only when the question is answered with OK", t => {
  const { sent, press } = hire(t)
  press(ui.mercenary.dismiss)
  press(ui.dialog.cancel, document.body)
  press(ui.mercenary.dismiss)
  t.mock.timers.tick(60_000)
  assert.ok(!sent.some(([what]) => what === "mercDismiss"), "nor by leaving the question unanswered")
  press(ui.mercenary.dismiss)
  press(ui.dialog.ok, document.body)
  assert.deepEqual(sent.filter(([what]) => what === "mercDismiss"), [["mercDismiss"]])
})

test("the contract's time runs down in the open window, and at its end the window says nobody is hired", t => {
  const { win, state } = hire(t)
  const shows = text => ["span", "p"].some(tag => win.root.querySelectorAll(tag).some(node => node.textContent === text))
  assert.ok(shows("30 min left"))
  t.mock.timers.tick(20 * 60_000)
  assert.ok(shows("10 min left"))
  state.apply({ type: "vanish", id: 9, reason: 0 })
  assert.ok(shows(ui.mercenary.none))
})
