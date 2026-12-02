// Which key does what (client/keys.mjs) and how an NPC's choices are laid out (client/npc-menu.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { bindable, createKeys, defaultKeys, keyOf, shortKey } from "../keys.mjs"
import { filterChoices, layOut, leaves, moveMark, tidyChoice } from "../npc-menu.mjs"

function memory(initial = {}) {
  const kept = new Map(Object.entries(initial))
  return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), kept }
}
const press = (key, code, held = {}) => ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, ...held })

test("a key press is written the way it is shown, by where the key is", () => {
  assert.equal(keyOf(press("F1", "F1")), "F1")
  assert.equal(keyOf(press("q", "KeyQ")), "Q")
  assert.equal(keyOf(press("e", "KeyE", { altKey: true })), "Alt+E")
  // Shift+1 types "!" on one keyboard and something else on another; the key is still 1.
  assert.equal(keyOf(press("!", "Digit1", { shiftKey: true })), "Shift+1")
  assert.equal(keyOf(press("z", "KeyZ", { ctrlKey: true, shiftKey: true })), "Ctrl+Shift+Z")
  assert.equal(keyOf(press("3", "Numpad3")), "Num3")
  assert.equal(keyOf(press(" ", "Space")), "Space")
  assert.equal(keyOf(press("ArrowUp", "ArrowUp")), "Up")
  assert.equal(keyOf(press("Insert", "Insert")), "Insert")
  // A modifier on its own is no key yet.
  assert.equal(keyOf(press("Shift", "ShiftLeft", { shiftKey: true })), undefined)
  assert.equal(keyOf(press("Alt", "AltLeft", { altKey: true })), undefined)
})

test("some keys keep their meaning and cannot be given away", () => {
  assert.equal(bindable("F5"), true)
  assert.equal(bindable("Shift+1"), true)
  for (const key of ["Enter", "Escape", "Tab", "", undefined, 7]) assert.equal(bindable(key), false)
  assert.equal(shortKey("F9"), "F9")
  assert.equal(shortKey("Alt+E"), "Alt+E")
  assert.equal(shortKey("Ctrl+Shift+Z"), "C+S+Z")
})

test("the keys start as the game's and say which action a press stands for", () => {
  const keys = createKeys({ storage: memory() })
  assert.deepEqual(keys.bindings, { ...defaultKeys })
  assert.equal(keys.actionFor(press("F3", "F3")), "slot3")
  assert.equal(keys.actionFor(press("1", "Digit1")), "slot10")
  assert.equal(keys.actionFor(press("F12", "F12")), "toggleRows")
  assert.equal(keys.actionFor(press("s", "KeyS", { altKey: true })), "skills")
  assert.equal(keys.actionFor(press("s", "KeyS")), undefined)
  assert.equal(keys.actionFor(press("Insert", "Insert")), "sit")
  assert.equal(keys.get("nextRow"), "")
})

test("giving an action a key takes it from whichever action had it, and is kept", () => {
  const storage = memory()
  const keys = createKeys({ storage })
  const seen = []
  keys.onChange(bindings => seen.push(bindings))
  assert.equal(keys.set("slot1", "G"), undefined)
  assert.equal(keys.actionFor(press("g", "KeyG")), "slot1")
  assert.equal(keys.actionFor(press("F1", "F1")), undefined)
  // F2 belongs to the second slot: the first takes it, the second is left without a key.
  assert.equal(keys.set("slot1", "F2"), "slot2")
  assert.deepEqual([keys.get("slot1"), keys.get("slot2")], ["F2", ""])
  // No key at all, a key that cannot be given, an action there is not, and the key it already has.
  assert.equal(keys.set("sit", ""), undefined)
  assert.equal(keys.get("sit"), "")
  keys.set("sit", "Enter")
  keys.set("fly", "F12")
  keys.set("slot1", "F2")
  assert.equal(keys.get("sit"), "")
  assert.equal(seen.length, 3)
  // The next visit finds them.
  const again = createKeys({ storage })
  assert.deepEqual([again.get("slot1"), again.get("slot2"), again.get("sit"), again.get("slot3")], ["F2", "", "", "F3"])
  // Back to the usual keys.
  again.reset()
  assert.deepEqual(createKeys({ storage }).bindings, { ...defaultKeys })
})

test("keys that were saved wrongly fall back, and one key never has two actions", () => {
  assert.deepEqual(createKeys({ storage: memory({ "bifrost.keys": "{broken" }) }).bindings, { ...defaultKeys })
  const odd = createKeys({ storage: memory({ "bifrost.keys": JSON.stringify({ slot1: "Q", slot2: "Q", sit: "Enter", status: 5, fly: "F12" }) }) })
  assert.deepEqual([odd.get("slot1"), odd.get("slot2"), odd.get("sit"), odd.get("status")], ["Q", "", "Insert", "Alt+A"])
  assert.equal("fly" in odd.bindings, false)
  // A browser that keeps nothing still takes a new key.
  const loose = createKeys({ storage: undefined })
  loose.set("slot9", "9")
  assert.equal(loose.get("slot9"), "9")
})

test("a choice is shown without the signs scripts dress it up with", () => {
  assert.equal(tidyChoice(" ~ Towns"), "Towns")
  assert.equal(tidyChoice("[ Main Facilities ]"), "Main Facilities")
  assert.equal(tidyChoice("Last Warp ^777777[]^000000"), "Last Warp")
  assert.equal(tidyChoice("Last Warp ^777777[prontera]^000000"), "Last Warp [prontera]")
  assert.equal(tidyChoice("> Next page <"), "Next page")
  assert.equal(tidyChoice("- Sell items -"), "Sell items")
  assert.equal(tidyChoice("Save"), "Save")
  // An entry that is nothing but signs is left as it is.
  assert.equal(tidyChoice("---"), "---")
})

test("the way out of a list is told from its choices", () => {
  for (const text of ["Cancel", "Nothing, thank you", "None after all", "No thanks", "never mind", "Quit.", " ~ Cancel", "End conversation", "Back"]) {
    assert.equal(leaves(text), true, text)
  }
  for (const text of ["Cancel my order", "Another job", "No more levels", "Backpack"]) assert.equal(leaves(text), false, text)
})

test("a short list is one column of buttons with its way out apart", () => {
  const laid = layOut(["Save", "Use Storage", "Cancel"])
  assert.deepEqual(laid.choices.map(choice => [choice.index, choice.label]), [[0, "Save"], [1, "Use Storage"]])
  assert.deepEqual([laid.out.index, laid.out.label], [2, "Cancel"])
  assert.deepEqual([laid.columns, laid.filter], [1, false])
  // A list that ends with a real choice has no way out of its own, and a lone entry is a choice.
  assert.equal(layOut(["Yes", "Not yet, there is more to do"]).out, undefined)
  assert.equal(layOut(["Cancel"]).out, undefined)
  assert.equal(layOut(["Cancel"]).choices.length, 1)
})

test("longer lists go in two columns, long ones in three with a box to type in", () => {
  const trainer = ["The highest levels my job allows", "A base level of my choice", "A job level of my choice", "Another job", "Every skill of my job",
    "A cart, a mount or a falcon", "The highest stats", "A fresh start (stats and skills)", "10,000,000 Zeny", "Full health", "Nothing, thank you"]
  const laid = layOut(trainer)
  assert.deepEqual([laid.choices.length, laid.columns, laid.filter, laid.out.label], [10, 2, false, "Nothing, thank you"])
  // Wordy choices stay one under the other.
  assert.equal(layOut(["I would like to hear the whole story again", "Tell me about the dungeon", "What do you sell?", "Where am I?", "Who are you?"]).columns, 1)
  const jobs = layOut(["Novice", "Swordsman", "Magician", "Archer", "Acolyte", "Merchant", "Thief", "None after all"])
  assert.deepEqual([jobs.columns, jobs.filter, jobs.out.index], [2, false, 7])
  const towns = layOut([...Array.from({ length: 30 }, (_, index) => `Town ${index + 1}`), "Cancel"])
  assert.deepEqual([towns.choices.length, towns.columns, towns.filter], [30, 3, true])
  // The script is answered with a choice's own place in its list, whatever is shown.
  assert.equal(towns.choices[29].index, 29)
})

test("typing leaves the choices that have every word, and the arrows move over the grid", () => {
  const { choices } = layOut(["Prontera", "Prontera Field 08", "Payon", "Payon Cave", "Alberta"])
  assert.deepEqual(filterChoices(choices, "pay").map(choice => choice.label), ["Payon", "Payon Cave"])
  assert.deepEqual(filterChoices(choices, "field pron").map(choice => choice.index), [1])
  assert.equal(filterChoices(choices, "  ").length, 5)
  assert.deepEqual(filterChoices(choices, "geffen"), [])
  // Six choices in three columns: right and left step, down and up move a row, the edges hold.
  assert.equal(moveMark(0, "ArrowRight", 6, 3), 1)
  assert.equal(moveMark(1, "ArrowDown", 6, 3), 4)
  assert.equal(moveMark(4, "ArrowUp", 6, 3), 1)
  assert.equal(moveMark(0, "ArrowLeft", 6, 3), 0)
  assert.equal(moveMark(4, "ArrowDown", 6, 3), 4)
  assert.equal(moveMark(2, "Enter", 6, 3), 2)
  assert.equal(moveMark(0, "ArrowDown", 0, 1), 0)
})

test("hidden NPC menu slots preserve the original response numbers", () => {
  const layout = layOut(["", " ~ Towns", "", "Dungeons", "Goodbye", ""])
  assert.deepEqual(layout.choices.map(choice => [choice.label, choice.index + 1]), [["Towns", 2], ["Dungeons", 4]])
  assert.equal(layout.out.label, "Goodbye")
  assert.equal(layout.out.index + 1, 5)
})
