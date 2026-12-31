// The Options window (client/ui/options.mjs) over the real key, sound and display stores: giving an action its key,
// the volumes, and the interface skins of the host's install.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node, tell } from "./support/page.mjs"

// A list knows its options.
Object.defineProperty(Node.prototype, "options", { get() { return this.children } })

const { createAudio } = await import("../audio.mjs")
const { createDisplay } = await import("../display.mjs")
const { createKeys } = await import("../keys.mjs")
const { createOptions } = await import("../ui/options.mjs")
const { ui } = await import("../strings.mjs")

const letter = name => ({ key: name.toLowerCase(), code: `Key${name}` })

function open({ skins } = {}) {
  const kept = new Map()
  const storage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) }
  const stores = { audio: createAudio({ storage }), display: createDisplay({ storage }), keys: createKeys({ storage }) }
  const win = createOptions({ ...stores, skins })
  win.open()
  const rows = win.root.querySelectorAll("div").filter(node => node.className === "key-row")
  const keyButton = action => rows.find(row => row.children[0].textContent === ui.keys.actions[action]).children[1]
  // Presses a key and says whether the window kept it from the game.
  const press = key => {
    let taken = false
    tell("keydown", { target: {}, stopImmediatePropagation() { taken = true }, ...key })
    return taken
  }
  const field = (tag, label) => win.root.querySelectorAll(tag).find(node => node.attributes["aria-label"] === label)
  const change = (node, type, value) => { Object.assign(node, value); node.listeners[type][0]({ target: node }) }
  const note = () => win.root.querySelectorAll("div").find(node => node.className === "key-options").children[0].textContent
  return { ...stores, win, keyButton, press, field, change, note, again: () => createKeys({ storage }) }
}

test("an action takes the next key pressed, also from the action that had it, and keeps it on the next visit", () => {
  const { keyButton, press, note, again } = open()
  assert.equal(press({ key: "e", code: "KeyE", altKey: true }), false, "a key belongs to the game until an action is clicked")
  keyButton("sit").click()
  assert.equal(keyButton("sit").textContent, ui.keys.press)
  press({ key: "Alt" })
  assert.deepEqual([keyButton("sit").textContent, note()], [ui.keys.press, ui.keys.hint], "Alt alone is the beginning of a key")
  assert.ok(press({ ...letter("E"), altKey: true }))
  assert.deepEqual(["sit", "inventory"].map(action => keyButton(action).textContent), ["Alt+E", ui.keys.none])
  assert.equal(note(), ui.keys.taken("Alt+E", ui.keys.actions.inventory))
  assert.equal(press(letter("X")), false)
  assert.equal(again().get("sit"), "Alt+E")
})

test("Esc leaves an action its key, Backspace takes the key away, and Enter stays the chat's", () => {
  const { win, keys, keyButton, press, note } = open()
  keyButton("skills").click()
  press({ key: "Enter" })
  assert.equal(note(), ui.keys.reserved("Enter"))
  assert.equal(keyButton("skills").textContent, ui.keys.press, "it still waits for a key it can have")
  press({ key: "Escape" })
  assert.equal(keyButton("skills").textContent, "Alt+S")
  assert.ok(win.isOpen, "Esc was the answer, not the window's end")
  keyButton("skills").click()
  press({ key: "Backspace" })
  assert.equal(keyButton("skills").textContent, ui.keys.none)
  assert.equal(keys.get("skills"), "")
})

test("closing the window or turning to another part gives the keyboard back to the game", () => {
  const { win, keys, keyButton, press } = open()
  const part = name => win.root.querySelectorAll("button").find(node => node.dataset.part === name)
  for (const leave of [() => win.close(), () => part("sound").click()]) {
    win.open()
    keyButton("skills").click()
    assert.equal(document.documentElement.dataset.binding, "true")
    leave()
    assert.equal(press(letter("X")), false)
    assert.equal(document.documentElement.dataset.binding, undefined)
  }
  assert.equal(keys.get("skills"), "Alt+S")
})

test("a volume follows its slider, and silence leaves the volumes as they were", () => {
  const { audio, win, field, change } = open()
  change(field("input", ui.sound.music), "input", { value: "25" })
  assert.equal(audio.volumes.music, 0.25)
  assert.ok(win.root.querySelectorAll("span").some(node => node.textContent === "25%"))
  const mute = win.root.querySelectorAll("label").find(node => node.children[1].textContent === ui.sound.mute).children[0]
  change(mute, "change", { checked: true })
  assert.deepEqual([audio.volumes.muted, audio.volumes.music], [true, 0.25])
})

test("the skins of the install can be chosen where it has some, except in the Night look, which draws its own", async () => {
  const choice = game => game.field("select", ui.display.skin)
  const label = game => game.win.root.querySelectorAll("label").find(node => node.children[1] === choice(game))
  const bare = open()
  const game = open({ skins: Promise.resolve([{ name: "Moonlight" }]) })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([label(bare).hidden, label(game).hidden], [true, false])
  assert.equal(choice(game).disabled, true)
  game.change(game.field("select", ui.display.theme), "change", { value: "original" })
  assert.equal(choice(game).disabled, false)
  game.change(choice(game), "change", { value: "Moonlight" })
  assert.equal(game.display.settings.skin, "Moonlight")
})
