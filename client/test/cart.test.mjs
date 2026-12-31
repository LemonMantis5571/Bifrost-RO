// The Cart window (client/ui/cart.mjs): taking out, putting in, and following what the server says is in the cart. How
// many of an item move is asked by main.mjs, which gets the item from here.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createCart } = await import("../ui/cart.mjs")

const words = ui.cart
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
// Something done to a node, with what is dragged where it is a drag; tells whether the node takes it.
function fire(node, type, payload) {
  let taken = false
  const event = { target: node, dataTransfer: { types: ["application/x-bifrost"], getData: () => JSON.stringify(payload) }, preventDefault() { taken = true }, stopPropagation() {} }
  for (const handler of node.listeners[type] ?? []) handler(event)
  return taken
}

// An open cart with Jellopy and potions in it.
async function open() {
  const state = new GameState()
  state.reset(2000001)
  const calls = []
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) }
  const win = createCart({
    state, locale, assets: undefined, onTake: item => calls.push(["take", item.index]), onPut: index => calls.push(["put", index]),
    onTakeFromStorage: index => calls.push(["from storage", index]),
  })
  state.apply({ type: "cartInfo", count: 2, max: 100, weight: 1259, maxWeight: 80000 })
  state.apply({ type: "cartAdded", item: { index: 3, id: 501, count: 5, kind: 0, identified: true } })
  state.apply({ type: "cartAdded", item: { index: 2, id: 909, count: 30, kind: 0, identified: true } })
  win.open()
  await drawn()
  const slots = () => win.root.querySelectorAll("div").filter(node => node.attributes.role === "listitem")
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  return { state, win, calls, slots, texts }
}

test("a double click takes an item out, and what is dragged from the bag or the storage goes in", async () => {
  const { win, calls, slots } = await open()
  fire(slots()[1], "dblclick")
  assert.ok(fire(win.root, "dragover", { kind: "item", index: 8 }))
  fire(win.root, "drop", { kind: "item", index: 8 })
  assert.ok(fire(win.root, "dragover", { kind: "stored", index: 4 }))
  fire(win.root, "drop", { kind: "stored", index: 4 })
  assert.deepEqual(calls, [["take", 3], ["put", 8], ["from storage", 4]])
  assert.equal(fire(win.root, "dragover", { kind: "carted", index: 2 }), false, "an item of the cart is there already")
  fire(win.root, "drop", { kind: "carted", index: 2 })
  assert.equal(calls.length, 3)
})

test("the window follows the cart: its items, how many kinds it holds and what it weighs", async () => {
  const { state, slots, texts } = await open()
  const shown = () => slots().map(node => node.attributes["aria-label"])
  assert.deepEqual(shown(), ["Item 909 ×30", "Item 501 ×5"])
  assert.ok(texts("span").includes(words.count(2, 100, 125, 8000)), "the server counts weight in tenths")
  state.apply({ type: "cartRemoved", index: 2, amount: 10 })
  state.apply({ type: "cartRemoved", index: 3, amount: 5 })
  await drawn()
  assert.deepEqual(shown(), ["Item 909 ×20"])
  state.apply({ type: "cartRemoved", index: 2, amount: 20 })
  await drawn()
  assert.deepEqual(shown(), [])
  assert.ok(texts("p").includes(words.empty))
})

test("the window goes with the cart, and stays shut while a cart nobody looks at fills", async () => {
  const { state, win } = await open()
  state.apply({ type: "cartOff" })
  assert.equal(win.isOpen, false)
  state.apply({ type: "cartInfo", count: 1, max: 100, weight: 10, maxWeight: 80000 })
  await drawn()
  assert.equal(win.isOpen, false)
})
