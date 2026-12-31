// The Storage window (client/ui/storage.mjs): taking out and putting in, the tabs of the account's storages, search
// and order, and closing. How many of an item move is asked by main.mjs, which gets the item from here; the packets
// and the tidying are tested in storage.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createStorage } = await import("../ui/storage.mjs")

const words = ui.storage
const names = { 501: "Red Potion", 502: "Orange Potion", 909: "Jellopy" }
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
const fire = (node, type, event = {}) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, preventDefault() {}, stopPropagation() {}, ...event }) }

function open(t, storages = 3) {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const state = new GameState()
  state.reset(2000001)
  const sent = [], calls = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { storages, prepareItems: async () => {}, item: id => ({ id, name: names[id] }) }
  const win = createStorage({
    state, locale, assets: undefined, session, onTidy: () => calls.push(["tidy"]), onNotice: text => calls.push(["notice", text]),
    onTake: item => calls.push(["take", item.index]), onStore: index => calls.push(["store", index]), onStoreFromCart: index => calls.push(["cart", index]),
  })
  // The storage as the server opens it: Jellopy first, then two potions.
  const arrives = async name => {
    state.apply({ type: "inventoryStart", inventory: 2, name })
    state.apply({ type: "inventoryItems", inventory: 2, items: [[1, 909], [2, 501], [3, 502]].map(([index, id]) => ({ index, id, count: 5, kind: 0, identified: true })) })
    state.apply({ type: "inventoryEnd", inventory: 2 })
    state.apply({ type: "storageCount", count: 3, max: 300 })
    await drawn()
  }
  const slots = () => win.root.querySelectorAll("div").filter(node => node.attributes.role === "listitem")
  const shown = () => slots().map(node => Number(node.dataset.itemId))
  const texts = tag => win.root.querySelectorAll(tag).filter(node => !node.hidden).map(node => node.textContent)
  const tab = number => win.root.querySelectorAll("button").find(node => node.attributes["aria-label"] === words.number(number))
  const drop = payload => fire(win.root, "drop", { dataTransfer: { types: ["application/x-bifrost"], getData: () => JSON.stringify(payload) } })
  return { state, win, sent, calls, arrives, slots, shown, texts, tab, drop }
}

test("a double click takes an item out, and what is dropped from the bag or the cart goes in", async t => {
  const { win, calls, arrives, slots, drop, texts } = open(t)
  await arrives("Storage 1")
  assert.ok(win.isOpen)
  assert.ok(texts("span").includes(words.count(3, 300)))
  fire(slots()[1], "dblclick")
  drop({ kind: "item", index: 8 })
  drop({ kind: "carted", index: 4 })
  drop({ kind: "stored", index: 1 })
  assert.deepEqual(calls, [["take", 2], ["store", 8], ["cart", 4]], "an item dropped where it lies already stays there")
})

test("while the storages are tidied the window takes no other order and stays open", async t => {
  const { win, sent, calls, arrives, slots, tab, drop, texts } = open(t)
  await arrives("Storage 1")
  win.setBusy(words.tidying.start)
  await drawn()
  fire(slots()[1], "dblclick")
  drop({ kind: "item", index: 8 })
  tab(2).click()
  win.close()
  assert.ok(win.isOpen)
  assert.ok(texts("p").includes(words.tidying.start))
  assert.deepEqual([calls, sent], [[], []])
  win.setBusy("")
  win.close()
  assert.deepEqual(sent, [["storageClose"]])
})

test("closing the window closes the storage on the server, and one the server closed is not closed again", async t => {
  const { state, win, sent, arrives } = open(t)
  await arrives("Storage 1")
  win.close()
  assert.deepEqual(sent, [["storageClose"]])
  state.apply({ type: "storageClosed" })
  await arrives("Storage 1")
  sent.length = 0
  state.apply({ type: "storageClosed" })
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [])
})

test("a tab changes to another storage without the window going away, and one that does not open is told", async t => {
  const { state, win, sent, calls, arrives, tab, texts } = open(t)
  await arrives("Storage 1")
  tab(1).click()
  assert.deepEqual(sent, [], "that one is open already")
  tab(2).click()
  assert.deepEqual(sent, [["storageClose"], ["storageOpen", 2]])
  state.apply({ type: "storageClosed" })
  assert.ok(win.isOpen)
  assert.ok(texts("p").includes(words.opening(2)))
  await arrives("Storage 2")
  assert.ok(texts("span").includes(words.number(2)))
  t.mock.timers.tick(5000)
  assert.deepEqual(calls, [])

  tab(3).click()
  state.apply({ type: "storageClosed" })
  t.mock.timers.tick(5000)
  assert.deepEqual(calls, [["notice", words.refused(3)]])
  assert.equal(win.isOpen, false)
})

test("the search finds an item by part of its name, and the order chosen puts them by name", async t => {
  const { win, arrives, shown, texts } = open(t)
  await arrives("Storage 1")
  assert.deepEqual(shown(), [909, 501, 502])
  const order = win.root.querySelector("select"), search = win.root.querySelector("input")
  order.value = "name"
  fire(order, "change")
  await drawn()
  assert.deepEqual(shown(), [909, 502, 501])
  search.value = " POTION"
  fire(search, "input")
  await drawn()
  assert.deepEqual(shown(), [502, 501])
  search.value = "poring card"
  fire(search, "input")
  await drawn()
  assert.deepEqual(shown(), [])
  assert.ok(texts("p").includes(words.noMatch))
})
