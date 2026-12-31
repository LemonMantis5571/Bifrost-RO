// The skill bar (client/ui/skillbar.mjs): what its keys and slots use, how a skill or an item gets onto it, and
// where the bar stands. The server keeps the slots, so each change of one must reach it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node, tell } from "./support/page.mjs"

// The bar has a size and a place, and is dragged by its edge.
Object.assign(Node.prototype, {
  getBoundingClientRect() { return { left: Number.parseFloat(this.style.left), top: Number.parseFloat(this.style.top), width: 480, height: 60 } },
  setPointerCapture() {},
})
globalThis.requestAnimationFrame = () => {}

const { createKeys } = await import("../keys.mjs")
const { preferences } = await import("../preferences.mjs")
const { GameState } = await import("../state.mjs")
const { createSkillbar } = await import("../ui/skillbar.mjs")
const { ui } = await import("../strings.mjs")

const bash = 5, heal = 28, potion = 501
const skill = (id, count = 0) => ({ skill: true, id, count })
const item = id => ({ skill: false, id, count: 0 })

function game({ slots = {} } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "skills", replace: true, skills: [{ id: bash, level: 10, kind: 1 }, { id: heal, level: 1, kind: 16 }] })
  state.apply({ type: "hotkeys", tab: 0, keys: Array.from({ length: 38 }, (_, slot) => slots[slot] ?? { skill: false, id: 0, count: 0 }) })
  const saved = [], used = [], notices = []
  const pointer = {}
  const bar = createSkillbar({
    state, assets: undefined, keys: createKeys({ storage: undefined }),
    session: { setHotkey: (...args) => { saved.push(args) } },
    locale: { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }), skill: id => ({ id, name: `Skill ${id}` }) },
    onUse: key => used.push(key), onNotice: text => notices.push(text), pointedSkill: () => pointer.skill,
  })
  const nodes = bar.root.querySelectorAll("button").filter(node => node.className === "slot")
  const press = (key, event = {}) => tell("keydown", { key, code: "", target: {}, ...event })
  const on = (slot, type, event = {}) => { for (const handler of nodes[slot].listeners[type]) handler({ preventDefault() {}, ...event }) }
  // Drops what is dragged on a slot, as the browser hands it over.
  const drop = (slot, payload) => on(slot, "drop", { dataTransfer: { types: ["application/x-bifrost"], getData: () => JSON.stringify(payload) } })
  return { state, bar, saved, used, notices, pointer, nodes, press, on, drop }
}

test("a slot's key and a click on it use what the slot holds, but not while something is typed", () => {
  const { used, nodes, press } = game({ slots: { 0: skill(bash), 9: item(potion) } })
  press("F1")
  press("1", { code: "Digit1" })
  nodes[0].click()
  assert.deepEqual(used, [skill(bash), item(potion), skill(bash)])
  press("F2")
  nodes[1].click()
  press("1", { code: "Digit1", target: new HTMLInputElement() })
  assert.equal(used.length, 3, "an empty slot does nothing, and a digit typed in a field stays there")
})

test("what is dropped on a slot, or pointed at while the slot's key is pressed, is kept there by the server", () => {
  const { state, saved, used, pointer, press, drop } = game({ slots: { 0: skill(bash) } })
  drop(3, { kind: "item", id: potion })
  assert.deepEqual(saved, [[0, 3, item(potion)]])
  pointer.skill = { id: heal, level: 1 }
  press("F2")
  assert.deepEqual(saved.at(-1), [0, 1, skill(heal)])
  assert.deepEqual(used, [], "the key places the skill and does not cast it")
  saved.length = 0
  drop(3, { kind: "hotkey", slot: 0 })
  assert.deepEqual(saved, [[0, 0, item(potion)], [0, 3, skill(bash)]], "a slot dragged onto another changes places with it")
  assert.deepEqual([state.hotkeys[0], state.hotkeys[3]], [item(potion), skill(bash)])
})

test("a new skill takes the first free slot, one on the bar already keeps its own, and a full bar says so", () => {
  const taken = Array.from({ length: 36 }, (_, slot) => item(600 + slot))
  const { state, bar, saved, notices } = game({ slots: { ...taken, 1: undefined, 4: skill(heal) } })
  bar.put({ id: bash, name: "Bash" })
  bar.put({ id: heal, name: "Heal" })
  assert.deepEqual(saved, [[0, 1, skill(bash)], [0, 4, skill(heal)]])
  assert.equal(notices[0], ui.skillbar.placedKey("Bash", 2, "F2"))
  assert.equal(bar.put({ id: potion, name: "Red Potion", skill: false }), false)
  assert.equal(notices.at(-1), ui.skillbar.full)
  assert.equal(saved.length, 2)
  assert.equal(state.hotkeys.some(key => key?.id === potion), false)
})

test("the wheel sets the level a skill is cast at, and a right click empties a slot", () => {
  const { saved, on } = game({ slots: { 0: skill(bash), 1: skill(heal), 2: item(potion) } })
  on(0, "wheel", { deltaY: 100 })
  on(0, "wheel", { deltaY: 100 })
  on(0, "wheel", { deltaY: -100 })
  on(0, "wheel", { deltaY: -100 })
  assert.deepEqual(saved.map(([, slot, key]) => [slot, key.count]), [[0, 9], [0, 8], [0, 9], [0, 0]], "0 is always the highest level learned")
  saved.length = 0
  on(1, "wheel", { deltaY: 100 })
  assert.deepEqual(saved, [], "a skill of one level has no other")
  on(2, "contextmenu")
  assert.deepEqual(saved, [[0, 2, {}]])
})

test("the bar stays where it was dragged on the next visit, never off the screen, and a double click puts it back", () => {
  const { bar } = game()
  const place = root => [root.style.left, root.style.top]
  const drag = ({ root }, x, y) => {
    Object.assign(root.style, { left: "100px", top: "700px" })
    const grip = root.querySelectorAll("button").find(node => node.className === "grip")
    grip.listeners.pointerdown[0]({ button: 0, pointerId: 1, clientX: 110, clientY: 710, preventDefault() {} })
    grip.listeners.pointermove[0]({ clientX: x, clientY: y })
    grip.listeners.pointerup[0]({})
    return grip
  }
  Object.assign(bar.root, { offsetWidth: 480, offsetHeight: 60 })
  drag(bar, 310, 410)
  assert.deepEqual(place(bar.root), ["300px", "400px"])
  const next = game().bar
  Object.assign(next.root, { offsetWidth: 480, offsetHeight: 60 })
  tell("resize")
  assert.deepEqual(place(next.root), ["300px", "400px"])
  const grip = drag(next, 5000, 5000)
  assert.deepEqual(place(next.root), ["796px", "736px"])
  grip.listeners.dblclick[0]()
  assert.deepEqual(place(next.root), ["", ""])
  assert.equal(preferences.getItem("bifrost.skillbar"), null)

  // The host's copy of the settings, which knows of no place for the bar.
  drag(next, 310, 410)
  assert.ok(next.root.classList.contains("moved"))
  preferences.restore({})
  assert.deepEqual(place(next.root), ["", ""])
  assert.equal(next.root.classList.contains("moved"), false, "or the page would put it in the corner")
})
