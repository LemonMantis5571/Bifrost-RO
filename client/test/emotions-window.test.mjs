// The Emotions window (client/ui/emotions.mjs): what a face sends, and the chat shortcuts the player writes there.
// emotions.test.mjs has the commands and numbers behind them.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { defaultMacros, readMacros } = await import("../emotions.mjs")
const { preferences } = await import("../preferences.mjs")
const { ui } = await import("../strings.mjs")
const { createEmotions } = await import("../ui/emotions.mjs")

function open() {
  const shown = []
  const bound = new Map(defaultMacros.map((_, slot) => [`macro${slot + 1}`, `Alt+${(slot + 1) % 10}`]))
  const listeners = []
  const keys = { get: name => bound.get(name), onChange: listener => listeners.push(listener) }
  const win = createEmotions({ assets: { bytes: async () => undefined }, keys, onEmote: id => shown.push(id) })
  win.open()
  const fields = () => win.root.querySelectorAll("input")
  // Writes a shortcut as a player does: the browser reports a change when the field is left.
  const write = (slot, value) => {
    const field = fields()[slot]
    field.value = value
    for (const change of field.listeners.change) change()
  }
  const rebind = (name, key) => { bound.set(name, key); for (const listener of listeners) listener() }
  const lines = () => fields().map(field => field.value)
  return { win, shown, fields, write, rebind, lines }
}

test("a face shows the emotion of its own command, by the number the server knows", () => {
  const { win, shown } = open()
  const face = command => win.root.querySelectorAll("button").find(node => node.attributes["aria-label"] === command)
  for (const command of ["/!", "/lv2", "/otl", "/desp"]) face(command)?.click()
  assert.deepEqual(shown, [0, 14, 57], "one face for an emotion, under the first of its commands")
})

test("a shortcut the player writes is kept and sent, and leaves the others as they were", () => {
  const { win, write } = open()
  write(2, "  @warp prontera ")
  write(3, "")
  assert.deepEqual([1, 2, 3, 4].map(win.macro), [defaultMacros[1], "@warp prontera", "", defaultMacros[4]])
  assert.deepEqual(readMacros().slice(1, 5), [defaultMacros[1], "@warp prontera", "", defaultMacros[4]], "also at the next visit")
  assert.equal(win.macro(10), "", "there is no eleventh")
})

test("keys typed in a shortcut's field do not reach the game", () => {
  const { fields } = open()
  let stopped = 0
  for (const key of fields()[0].listeners.keydown) key({ key: "F1", stopPropagation: () => stopped++ })
  assert.equal(stopped, 1)
})

test("a new key and the settings the host kept show in the open window", () => {
  const { win, rebind, lines } = open()
  const labels = () => win.root.querySelectorAll("span").filter(node => node.className === "key").map(node => node.textContent)
  rebind("macro1", "Ctrl+G")
  rebind("macro2", "")
  assert.deepEqual(labels().slice(0, 3), ["Ctrl+G", ui.emotions.noKey, "Alt+3"])
  preferences.restore({ "bifrost.macros": JSON.stringify(["/gg", "hello"]) })
  assert.deepEqual(lines().slice(0, 3), ["/gg", "hello", ""])
  assert.equal(win.macro(0), "/gg")
})
