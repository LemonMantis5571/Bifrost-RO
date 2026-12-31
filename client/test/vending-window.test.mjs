// The two Vending windows (client/ui/vending.mjs): a merchant's own shop, from the cart to what it sold, and another
// player's shop to buy from. The packets and the state behind them are tested in vending.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createShopBrowser, createVending } = await import("../ui/vending.mjs")

const words = ui.vending
const money = ui.shop.price
const names = { 501: "Red Potion", 909: "Jellopy", 1201: "Knife" }
const vendor = 2000002
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
// What typing in a field does in a browser: every key is an input, and leaving the field is the change.
function enter(field, value) {
  field.value = value
  for (const type of ["input", "change"]) for (const handler of field.listeners[type] ?? []) handler({ target: field })
}

function game(create) {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "parameter", values: { zeny: 1000 } })
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: names[id] }) }
  const win = create({ state, locale, assets: undefined, session })
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const fields = label => win.root.querySelectorAll("input").filter(node => node.attributes["aria-label"] === label)
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  // The names of the items listed, in their order.
  const wares = () => win.root.querySelectorAll("div").filter(node => node.className === "name").map(node => node.textContent)
  return { state, win, sent, button, fields, texts, wares }
}

// A merchant who just used the Vending skill, with what lies in the cart.
async function merchant(slots) {
  const at = game(createVending)
  at.state.apply({ type: "cartInfo", count: 4, max: 100, weight: 0, maxWeight: 80000 })
  for (const [index, id, count, over] of [[2, 909, 30], [3, 501, 5], [4, 1201, 1, { identified: false }], [5, 1201, 1, { damaged: true }]]) {
    at.state.apply({ type: "cartAdded", item: { index, id, count, kind: id === 1201 ? 5 : 0, identified: true, damaged: false, ...over } })
  }
  at.state.apply({ type: "vendingSetup", slots })
  await drawn()
  return at
}

test("a shop opens with a name, what was picked from the cart and its prices, and not before", async () => {
  const { sent, button, fields, wares } = await merchant(3)
  assert.deepEqual(wares(), ["Jellopy", "Red Potion"], "rAthena sells nothing unidentified or broken")
  button(words.open).click()
  enter(fields(words.price)[0], "20")
  enter(fields(words.amount)[0], "99")
  button(words.open).click()
  assert.deepEqual(sent, [], "it has no name yet")
  enter(fields(words.name)[0], " Cheap loot ")
  enter(fields(words.price)[1], "0")
  button(words.open).click()
  assert.deepEqual(sent, [], "nothing is given away")
  enter(fields(words.price)[1], "45")
  button(words.open).click()
  assert.deepEqual(sent, [["vendingOpen", "Cheap loot", [{ index: 2, amount: 30, price: 20 }, { index: 3, amount: 5, price: 45 }]]])
})

test("a shop that opens or closes nearby leaves the one being set up as it is", async () => {
  const { state, fields } = await merchant(3)
  const [price] = fields(words.price)
  price.value = "12"
  state.apply({ type: "vendingSign", owner: vendor, title: "Potions" })
  await drawn()
  state.apply({ type: "vendingSignGone", owner: vendor })
  await drawn()
  assert.equal(fields(words.price)[0], price)
  assert.equal(price.value, "12")
})

test("no more kinds are put on sale than the Vending skill's level allows", async () => {
  const { sent, button, fields, texts } = await merchant(1)
  const tick = fields(words.sell)[0]
  tick.checked = true
  enter(tick, "on")
  await drawn()
  assert.ok(texts("span").includes(words.count(1, 1)))
  assert.ok(fields(words.sell)[1].disabled)
  enter(fields(words.price)[1], "45")
  enter(fields(words.price)[0], "20")
  enter(fields(words.name)[0], "Loot")
  button(words.open).click()
  assert.deepEqual(sent, [["vendingOpen", "Loot", [{ index: 2, amount: 30, price: 20 }]]])
})

test("closing the window gives up a shop that is not open yet, and leaves an open one running until it is closed", async () => {
  const { state, win, sent, button } = await merchant(3)
  win.close()
  assert.deepEqual(sent, [["vendingCancel"]])
  assert.equal(state.vending, undefined)

  sent.length = 0
  state.apply({ type: "vendingOpened", items: [{ index: 2, id: 909, count: 30, price: 20 }] })
  await drawn()
  win.close()
  assert.deepEqual(sent, [])
  assert.equal(state.vending.phase, "open")
  win.open()
  await drawn()
  button(words.close).click()
  assert.deepEqual(sent, [["vendingClose"]])
  assert.equal(win.isOpen, false)
})

test("the merchant sees what is left, what sold and what it earned", async () => {
  const { state, texts, wares } = await merchant(3)
  state.apply({ type: "vendingOpened", items: [{ index: 2, id: 909, count: 30, price: 20 }, { index: 3, id: 501, count: 5, price: 45 }] })
  state.apply({ type: "vendingSold", index: 2, amount: 10, zeny: 200 })
  state.apply({ type: "vendingSold", index: 3, amount: 5, zeny: 225 })
  await drawn()
  assert.deepEqual(wares(), ["Jellopy"])
  assert.ok(texts("div").includes(words.left(20)))
  assert.deepEqual(texts("li"), [words.saleLine("Jellopy", 10, money(200)), words.saleLine("Red Potion", 5, money(225))])
  assert.ok(texts("span").includes(words.earned(money(425))))
})

test("a buyer takes no more than the shop has and pays no more than there is Zeny for", async () => {
  const { state, win, sent, button, fields, texts } = game(createShopBrowser)
  const visit = async () => { state.apply({ type: "vendingList", owner: vendor, shopId: 31, items: [{ index: 2, id: 909, count: 30, price: 20 }, { index: 3, id: 501, count: 5, price: 450 }] }); await drawn() }
  state.apply({ type: "vendingSign", owner: vendor, title: "Cheap loot" })
  await visit()
  assert.ok(win.isOpen)
  button(words.buy).click()
  enter(fields(words.amount)[1], "99")
  assert.ok(texts("span").includes(words.total(money(2250), money(1000))))
  button(words.buy).click()
  assert.deepEqual(sent, [], "neither nothing nor what is too dear")
  enter(fields(words.amount)[1], "1")
  enter(fields(words.amount)[0], "3")
  button(words.buy).click()
  assert.deepEqual(sent, [["vendingBuy", vendor, 31, [{ index: 3, amount: 1 }, { index: 2, amount: 3 }]]])
  assert.equal(win.isOpen, false, "the server ends the visit with the purchase")

  await visit()
  assert.ok(button(words.buy).disabled, "the next visit starts with an empty basket")
  state.apply({ type: "vendingSignGone", owner: vendor })
  assert.equal(win.isOpen, false, "the merchant closed the shop")
})
