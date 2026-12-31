// The window of a character that has fallen (client/ui/death.mjs): it stays until the character is up again, gives
// the ways back, and tells what happened.
import assert from "node:assert/strict"
import { test } from "node:test"
import { tell } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { createDeathWindow } = await import("../ui/death.mjs")
const { ui } = await import("../strings.mjs")

const me = 2000001, baphomet = 501, token = 7621
const says = node => node.textContent + node.children.map(child => (typeof child === "string" ? child : says(child))).join(" ")

// The window waits for lost answers on a timer, so each test holds the clock.
function game(t, names = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 })
  const state = new GameState()
  state.reset(me)
  state.apply({ type: "map", map: "prt_maze03", position: { x: 1, y: 1 } })
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { skill: id => ({ id, name: { 85: "Lord of Vermilion" }[id] }), entity: () => undefined, ...names }
  const win = createDeathWindow({ state, session, locale, assets: undefined })
  const button = text => win.root.querySelectorAll("button").find(node => says(node).includes(text))
  return { state, win, sent, button, die: () => state.apply({ type: "vanish", id: me, reason: 1 }) }
}

test("a fallen character's window opens by itself and stays, whatever is pressed, until the character is up", t => {
  const { state, win, die } = game(t)
  assert.equal(win.isOpen, false)
  die()
  assert.ok(win.isOpen)
  win.closeButton.click()
  tell("keydown", { key: "Escape", target: {} })
  assert.ok(win.isOpen)
  // Another player's Resurrection.
  state.apply({ type: "revive", id: me })
  assert.equal(win.isOpen, false)
})

test("the way back to the save point is asked for once, and can be asked for again when no answer comes", t => {
  const { sent, button, die } = game(t)
  die()
  button(ui.death.respawn).click()
  button(ui.death.respawn).click()
  assert.deepEqual(sent, [["respawn"]])
  t.mock.timers.tick(4000)
  button(ui.death.respawn).click()
  assert.deepEqual(sent, [["respawn"], ["respawn"]])
})

test("a Token of Siegfried in the bag offers to stand up on the spot, and the last one used takes the offer away", t => {
  const { state, sent, button, die } = game(t)
  state.items.set(4, { index: 4, id: token, count: 2 })
  die()
  assert.equal(button(ui.death.reviveToken(2)).hidden, false)
  button(ui.death.reviveToken(2)).click()
  assert.deepEqual(sent, [["autoRevive"]])
  state.apply({ type: "itemRemoved", index: 4, count: 1 })
  assert.ok(button(ui.death.reviveToken(1)))
  state.apply({ type: "itemRemoved", index: 4, count: 1 })
  assert.equal(button(ui.death.reviveToken(1)).hidden, true)
})

test("the window names what struck the last blow, and the chat keeps it once for after the respawn", t => {
  const { state, win, die } = game(t)
  state.entities.set(baphomet, { id: baphomet, job: 1039, name: "Baphomet" })
  state.apply({ type: "attack", source: baphomet, target: me, damage: 400 })
  t.mock.timers.tick(12000)
  state.apply({ type: "attack", source: baphomet, target: me, damage: 9500, skill: 85 })
  die()
  const blow = win.root.querySelectorAll("div").find(node => node.className === "death-banner")
  for (const part of ["Baphomet", "Lord of Vermilion", "-9,500"]) assert.ok(says(blow).includes(part), part)
  for (const part of ["9,900", "12s"]) assert.ok(says(win.root).includes(part), part)
  // What the server says while the character lies there draws the window again.
  state.apply({ type: "parameter", values: { hp: 0 } })
  const lines = state.chat.filter(entry => entry.text.includes("Baphomet"))
  assert.equal(lines.length, 1)
  assert.ok(lines[0].text.includes("Lord of Vermilion: 9,500"))
})

test("a skill lying on the ground kills in the name of whoever cast it, also once they are out of sight", t => {
  const { state, die } = game(t)
  const wizard = 2000031, cell = 5191, storm = { type: "attack", source: cell, target: me, skill: 85 }
  state.entities.set(wizard, { id: wizard, job: 9, name: "Zyria" })
  state.apply({ type: "skillUnit", id: cell, creator: wizard, x: 1, y: 1, unit: 134 })
  state.apply({ ...storm, damage: 700 })
  state.entities.delete(wizard)
  state.apply({ ...storm, damage: 800 })
  die()
  assert.equal(state.deathRecap.killer.sourceId, wizard)
  assert.ok(state.chat.at(-1).text.includes("Killed by Zyria (Lord of Vermilion: 800"), state.chat.at(-1).text)
})

test("a killer nobody saw is not called a Novice", t => {
  const { state, die } = game(t, { entity: job => (job === 0 ? { name: "Novice" } : undefined) })
  state.apply({ type: "attack", source: 5191, target: me, damage: 800, skill: 85 })
  die()
  assert.ok(state.chat.at(-1).text.includes(`Killed by ${ui.death.unseen} (`), state.chat.at(-1).text)
})

test("the player's own ground skills count as damage dealt", t => {
  const { state } = game(t)
  state.apply({ type: "skillUnit", id: 5200, creator: me, x: 1, y: 1, unit: 134 })
  state.apply({ type: "attack", source: 5200, target: baphomet, damage: 900, skill: 85 })
  assert.equal(state.dealtTo(baphomet), 900)
  // The cell is gone, and its number may come back as somebody else's.
  state.apply({ type: "skillUnitGone", id: 5200 })
  state.apply({ type: "attack", source: 5200, target: baphomet, damage: 900, skill: 85 })
  assert.equal(state.dealtTo(baphomet), 900)
})
