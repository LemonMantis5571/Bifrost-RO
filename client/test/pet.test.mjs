// The pet window (client/ui/pet.mjs): the pet's figures as the server tells them, and what its buttons ask for.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { createPet } = await import("../ui/pet.mjs")
const { ui } = await import("../strings.mjs")

const petGid = 77
const buttonIn = (root, text) => root.querySelectorAll("button").find(node => node.textContent === text)
// Lets the window hear an answer: it waits for the question's promise.
const answered = () => new Promise(resolve => setImmediate(resolve))

function open(pet) {
  const state = new GameState()
  state.reset(2000001)
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  // An item has its name only once its part of the table is there, as in client/i18n.mjs.
  const loaded = new Set()
  const locale = { prepareItems: async ids => { for (const id of ids) loaded.add(id) }, item: id => ({ id, name: loaded.has(id) ? `Item ${id}` : `Unknown Item #${id}` }) }
  const win = createPet({ state, session, locale })
  if (pet) {
    state.apply({ type: "petState", kind: 0, id: petGid, value: 0 })
    state.apply({ type: "petInfo", name: "Poring", renamed: false, level: 12, hunger: 60, intimacy: 300, accessory: 0, job: 1002, ...pet })
  }
  win.open()
  const says = text => ["p", "span", "strong", "div"].some(tag => win.root.querySelectorAll(tag).some(node => node.textContent === text))
  return { state, win, sent, says, button: text => buttonIn(win.root, text) }
}

test("opening the window asks for the pet's figures afresh, and shows them as they come", () => {
  const { state, sent, says } = open({})
  assert.deepEqual(sent, [["petStatus"]])
  assert.ok(says("60 / 100"))
  state.apply({ type: "petState", kind: 2, id: petGid, value: 20 })
  assert.ok(says("20 / 100"))
  assert.ok(says(`${ui.pet.hunger} (${ui.pet.hungerLevel(20)})`))
})

test("feeding and performing are asked for at once, and the accessory can come off only while one is worn", () => {
  const { state, sent, button } = open({})
  sent.length = 0
  button(ui.pet.feed).click()
  button(ui.pet.perform).click()
  assert.equal(button(ui.pet.unequip), undefined)
  state.apply({ type: "petInfo", ...state.pet, accessory: 10013 })
  button(ui.pet.unequip).click()
  assert.deepEqual(sent, [["petFeed"], ["petPerform"], ["petUnequip"]])
})

test("what the pet wears is named, also when nothing else has loaded that item yet", async () => {
  const { says } = open({ accessory: 10013 })
  await answered()
  assert.ok(says("Item 10013"))
})

test("the pet goes back into its egg only after a yes, and the window then says that none is out", () => {
  const { state, sent, says, button } = open({})
  sent.length = 0
  button(ui.pet.returnEgg).click()
  buttonIn(document.body, ui.dialog.cancel).click()
  assert.deepEqual(sent, [])
  button(ui.pet.returnEgg).click()
  buttonIn(document.body, ui.dialog.ok).click()
  assert.deepEqual(sent, [["petReturn"]])
  state.apply({ type: "vanish", id: petGid, reason: 0 })
  assert.ok(says(ui.pet.none))
  assert.equal(button(ui.pet.feed), undefined)
})

test("a pet takes a new name once, and never an empty one", async () => {
  const { state, sent, button } = open({})
  sent.length = 0
  button(ui.pet.rename).click()
  const form = document.body.querySelector("form")
  const submit = () => form.listeners.submit[0]({ preventDefault() {} })
  submit()
  await answered()
  assert.deepEqual(sent, [])
  form.querySelector("input").value = "Jelly"
  submit()
  await answered()
  assert.deepEqual(sent, [["petRename", "Jelly"]])
  state.apply({ type: "petInfo", ...state.pet, name: "Jelly", renamed: true })
  assert.equal(button(ui.pet.rename), undefined)
})
