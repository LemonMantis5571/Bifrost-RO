// What the player does with an item (client/game/items.mjs): a double click means something else while a trade, the
// storage, the cart or a letter is open, and an amount is asked for before a pile moves.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createItemActions } = await import("../game/items.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

const potion = { index: 2, id: 501, kind: 0, count: 5, equipped: 0 }
const sword = { index: 3, id: 1101, kind: 5, count: 1, equipped: 0, location: 2 }
const card = { index: 4, id: 4001, kind: 6, count: 1, equipped: 0 }
const turn = () => new Promise(resolve => setImmediate(resolve))

function game({ cartOpen = false, writing = false } = {}) {
  const state = new GameState()
  state.reset(2000001)
  const sent = [], told = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const later = /** @type {any} */ ({ tidying: undefined })
  const windows = { cart: { isOpen: cartOpen }, mail: { writing }, storage: { setBusy() {}, show() {} }, itemHistory: { show() {} } }
  const actions = createItemActions(/** @type {any} */ ({
    state, session, game: later, windows, nameOf: id => `Item ${id}`, tell: text => told.push(text), skillbar: { put() {} },
    locale: { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }), skill: id => ({ id, name: `Skill ${id}` }), storages: 1 },
  }))
  return { state, sent, told, actions, later }
}

/** Answers the question on screen: an amount, or nothing to cancel it. */
async function answer(amount) {
  await turn()
  const question = document.body.children.at(-1)
  if (amount === undefined) return question.querySelectorAll("button").find(button => button.textContent === ui.dialog.cancel).click()
  question.querySelector("input").value = amount
  for (const handler of question.querySelector("form").listeners.submit) handler({ preventDefault() {} })
}

test("a double click uses, wears, takes off or compounds, by what the item is", async () => {
  const { sent, actions } = game()
  await actions.activateItem(potion)
  await actions.activateItem({ ...sword, equipped: 2 })
  await actions.activateItem(card)
  assert.deepEqual(sent, [["use", 2], ["unequip", 3], ["cardTargets", 4]])
})

test("with the storage open a double click puts the item away, as many as the player says", async () => {
  const { state, sent, actions } = game({ cartOpen: true })
  state.storage = /** @type {any} */ ({ items: new Map() })
  state.cart = /** @type {any} */ ({ items: new Map() })
  const moving = actions.activateItem(potion)
  await answer(3)
  await moving
  assert.deepEqual(sent, [["storagePut", 2, 3]])
  await actions.activateItem(sword)
  assert.deepEqual(sent.at(-1), ["storagePut", 3, 1], "a single one is not asked about")
})

test("a cancelled question, worn gear and a storage closed meanwhile move nothing", async () => {
  const { state, sent, actions } = game()
  state.storage = /** @type {any} */ ({ items: new Map() })
  const cancelled = actions.storeItem(potion)
  await answer(undefined)
  await cancelled
  await actions.storeItem({ ...sword, equipped: 2 })
  await actions.dropItem({ ...sword, equipped: 2 })
  const late = actions.storeItem(potion)
  await turn()
  state.storage = undefined
  await answer(5)
  await late
  assert.deepEqual(sent, [])
})

test("nothing goes in or out by hand while the storages are being tidied, and a second press stops that", async () => {
  const { state, sent, actions, later } = game()
  state.storage = /** @type {any} */ ({ items: new Map() })
  later.tidying = { stop: false }
  await actions.storeItem(sword)
  await actions.takeFromStorage(sword)
  assert.deepEqual(sent, [])
  await actions.tidyAll()
  assert.equal(later.tidying.stop, true)
})

test("a slot of the skill bar aims a skill at the level set for it, and uses the spare item before the worn one", async () => {
  const { state, sent, told, actions, later } = game()
  const aimed = []
  later.controls = { aim: skill => aimed.push([skill.id, skill.level]) }
  await actions.useHotkey({ skill: true, id: 19, count: 5 })
  assert.deepEqual(told, [ui.skills.failed("Skill 19")])
  state.skills.set(19, /** @type {any} */ ({ id: 19, level: 3 }))
  await actions.useHotkey({ skill: true, id: 19, count: 5 })
  await actions.useHotkey({ skill: true, id: 19, count: 2 })
  assert.deepEqual(aimed, [[19, 3], [19, 2]])
  state.items.set(3, { ...sword, equipped: 2 })
  await actions.useHotkey({ id: 1101 })
  state.items.set(9, { ...sword, index: 9 })
  await actions.useHotkey({ id: 1101 })
  assert.deepEqual(sent, [["unequip", 3], ["equip", 9, 2]])
  await actions.useHotkey({ id: 501 })
  assert.equal(told.at(-1), ui.skillbar.missing("Item 501"))
  state.self.dead = true
  await actions.useHotkey({ skill: true, id: 19, count: 2 })
  assert.equal(aimed.length, 2)
})

test("a card goes only into gear that is not worn", () => {
  const { sent, actions } = game()
  actions.compoundDirect(card, { ...sword, equipped: 2 })
  actions.compoundDirect(potion, sword)
  assert.deepEqual(sent, [])
  actions.compoundDirect(card, sword)
  assert.deepEqual(sent, [["cardCompound", 4, 3]])
})
