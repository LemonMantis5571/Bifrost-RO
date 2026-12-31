// The keys that work in the whole page (client/game/keyboard.mjs): what each does, and when they are the typed text's.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node, tell as press } from "./support/page.mjs"
import { parts } from "./support/parts.mjs"

for (const name of ["HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement"]) globalThis[name] ??= /** @type {any} */ (class {})
const { listenToKeys } = await import("../game/keyboard.mjs")
const { createKeys } = await import("../keys.mjs")
const { ui } = await import("../strings.mjs")

const calls = [], hints = {}, pictures = []
const hud = { chatFocused: false, root: { hidden: false }, setShortcuts() {}, focusChat: () => calls.push("chat"), send: line => calls.push(["send", line]) }
const windows = new Proxy({}, { get: (_, name) => ({ setHint: key => { hints[name] = key }, toggle: () => calls.push(name), macro: n => `macro ${n}`, isOpen: false }) })
const keys = createKeys()
const { parts: made, state, told } = parts({ windows, keys, takeScreenshot: whole => pictures.push(whole) })
made.game.hud = hud
listenToKeys(made)

const key = (code, more = {}) => ({ code, key: code, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, repeat: false, target: new Node("canvas"), preventDefault() {}, ...more })
/** What the key set for an action looks like when pressed. */
const pressed = action => {
  const [last, ...modifiers] = keys.bindings[action].split("+").reverse()
  return key(last, Object.fromEntries(modifiers.map(name => [`${name.toLowerCase()}Key`, true])))
}

test("a window's key opens and closes it, and the window says which key that is", () => {
  calls.length = 0
  press("keydown", pressed("inventory"))
  assert.deepEqual(calls, ["inventory"])
  assert.equal(hints.inventory, keys.bindings.inventory)
})

test("a character without a cart is told so, and opens none", () => {
  calls.length = 0
  press("keydown", pressed("cart"))
  assert.deepEqual([calls, told], [[], [ui.cart.none]])
  state.cart = /** @type {any} */ ({})
  press("keydown", pressed("cart"))
  assert.deepEqual(calls, ["cart"])
})

test("keys do nothing before the game, in the chat and in a field", () => {
  calls.length = 0
  hud.root.hidden = true
  press("keydown", pressed("inventory"))
  hud.root.hidden = false
  hud.chatFocused = true
  press("keydown", pressed("inventory"))
  hud.chatFocused = false
  press("keydown", { ...pressed("inventory"), target: new HTMLInputElement() })
  assert.deepEqual(calls, [])
  press("keydown", key("Enter"))
  assert.deepEqual(calls, ["chat"])
})

test("Print Screen takes its picture when the key is let go", () => {
  press("keydown", pressed("screenshot"))
  assert.deepEqual(pictures, [])
  press("keyup", pressed("screenshot"))
  press("keyup", pressed("screenshotWindows"))
  assert.deepEqual(pictures, [false, true])
})
