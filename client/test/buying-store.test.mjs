// The buying store windows (client/ui/buying-store.mjs): the player's own store that buys, another player's store to
// sell into, and the Store Catalog of the Universal Catalog items. The packets are tested in commerce.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createBuyingBrowser, createBuyingStore, createSearchStore } = await import("../ui/buying-store.mjs")

const words = ui.buying
const money = ui.shop.price
const names = { 501: "Red Potion", 909: "Jellopy", 1201: "Knife" }
const buyer = 2000002
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
// What typing in a field does in a browser: every key is an input, and leaving the field is the change.
function enter(field, value) {
  field.value = value
  for (const type of ["input", "change"]) for (const handler of field.listeners[type] ?? []) handler({ target: field })
}

// A character with Jellopy, Red Potions, a Knife and one more stack that is not identified in the bag.
function game(create, extra) {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "parameter", values: { zeny: 5000 } })
  for (const [index, id, count, over] of [[2, 909, 8], [3, 501, 5], [4, 1201, 1, { kind: 5 }], [5, 909, 4, { identified: false }]]) {
    state.items.set(index, { index, id, count, kind: 0, identified: true, equipped: 0, ...over })
  }
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: names[id] }) }
  const win = create({ state, locale, assets: undefined, session, ...extra })
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const fields = label => win.root.querySelectorAll("input").filter(node => node.attributes["aria-label"] === label)
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  // The names of the items listed, in their order.
  const wares = () => win.root.querySelectorAll("div").filter(node => node.className === "name").map(node => node.textContent)
  return { state, win, sent, button, fields, texts, wares }
}

test("a store opens for stackable items the player carries, each with a price, within the Zeny there is", async () => {
  const { state, sent, button, fields, wares } = game(createBuyingStore)
  state.apply({ type: "buyingSetup", slots: 1 })
  await drawn()
  assert.deepEqual(wares(), ["Red Potion", "Jellopy"], "gear does not stack, so no store buys it")
  enter(fields(words.name)[0], " Potions wanted ")
  button(words.open).click()
  assert.deepEqual(sent, [], "nothing is asked for yet")
  enter(fields(words.price)[0], "40")
  enter(fields(words.amount)[0], "100")
  enter(fields(words.price)[1], "5")
  enter(fields(words.zenyLimit)[0], "9000")
  button(words.open).click()
  assert.deepEqual(sent, [["buyingStoreOpen", "Potions wanted", 5000, [{ id: 501, amount: 100, price: 40 }]]], "one kind, as the skill allows")
})

test("closing the window gives up a store that is not open yet, and an open one counts down what it still buys", async () => {
  const { state, win, sent, button, texts, wares } = game(createBuyingStore)
  state.apply({ type: "buyingSetup", slots: 2 })
  win.close()
  assert.deepEqual(sent, [["buyingStoreCancel"]])

  sent.length = 0
  state.apply({ type: "buyingOpened", zenyLimit: 5000, items: [{ id: 501, count: 10, price: 40 }, { id: 909, count: 3, price: 5 }] })
  state.apply({ type: "buyingUpdate", id: 501, amount: 4, zeny: 160, zenyLimit: 4840 })
  state.apply({ type: "buyingUpdate", id: 909, amount: 3, zeny: 15, zenyLimit: 4825 })
  await drawn()
  assert.deepEqual(wares(), ["Red Potion"])
  assert.ok(texts("div").includes(words.remaining(6)))
  assert.deepEqual(texts("li"), [words.buyLine("Red Potion", 4, money(160)), words.buyLine("Jellopy", 3, money(15))])
  assert.ok(texts("span").includes(words.budgetLeft(money(4825))))
  win.close()
  assert.deepEqual(sent, [], "the store stays open behind its window")
  win.open()
  await drawn()
  button(words.close).click()
  assert.deepEqual(sent, [["buyingStoreClose"]])
  assert.equal(win.isOpen, false)
})

test("a seller sells no more than is wanted, carried and paid for, from the stack in the bag", async () => {
  const { state, win, sent, button, fields } = game(createBuyingBrowser)
  const visit = async zenyLimit => { state.apply({ type: "buyingList", owner: buyer, storeId: 31, zenyLimit, items: [{ id: 909, count: 100, price: 50 }, { id: 501, count: 2, price: 10 }, { id: 1202, count: 1, price: 10 }] }); await drawn() }
  await visit(300)
  assert.ok(win.isOpen)
  assert.ok(fields(words.amount)[2].disabled, "nothing of that kind is in the bag")
  button(words.sell).click()
  enter(fields(words.amount)[0], "99")
  button(words.sell).click()
  assert.deepEqual(sent, [], "eight of them cost more than the store has left")
  enter(fields(words.amount)[0], "4")
  enter(fields(words.amount)[1], "5")
  button(words.sell).click()
  assert.deepEqual(sent, [["buyingStoreSell", buyer, 31, [{ index: 2, id: 909, amount: 4 }, { index: 3, id: 501, amount: 2 }]]])
  assert.equal(win.isOpen, false)

  await visit(5000)
  enter(fields(words.amount)[0], "99")
  button(words.sell).click()
  assert.deepEqual(sent.at(-1), ["buyingStoreSell", buyer, 31, [{ index: 2, id: 909, amount: 8 }]], "the unidentified stack is not sold")
})

test("the catalog searches stores for an item's number between two prices, and says why nothing came of it", async () => {
  const { state, sent, button, fields, texts } = game(createSearchStore, { worldApi: { request: async () => ({ entries: [] }) } })
  state.apply({ type: "searchStoreOpen", kind: 0, uses: 10 })
  await drawn()
  const search = async text => { enter(fields(ui.searchStore.itemQuery)[0], text); button(ui.searchStore.search).click(); await drawn() }
  enter(fields(ui.searchStore.minPrice)[0], "10")
  enter(fields(ui.searchStore.maxPrice)[0], "500")
  await search("sofa")
  assert.deepEqual(sent, [], "a search for no item does not cost one of the catalog's")
  assert.ok(texts("p").includes(ui.searchStore.noMatch))
  await search(" 909 ")
  assert.deepEqual(sent, [["searchStore", { searchType: 0, minPrice: 10, maxPrice: 500, items: [909] }]])
  state.apply({ type: "searchStoreFailed", reason: 2 })
  await drawn()
  assert.ok(texts("p").includes(ui.searchStore.failed[2]))
  assert.ok(!texts("p").includes(ui.searchStore.noMatch))
  // e_searchstore_failure: 3 is a search too soon after the last, 4 a store that has closed since.
  assert.match(ui.searchStore.failed[3], /Wait/)
  assert.match(ui.searchStore.failed[4], /store/)
})

test("the catalog finds an item by its name, which it looks up in the Atlas", async () => {
  const asked = []
  const request = async path => { asked.push(path); return { entries: [{ kind: "item", id: 501, name: "Red Potion" }, { kind: "item", id: 502, name: "Red & Blue" }] } }
  const { state, sent, button, fields } = game(createSearchStore, { worldApi: { request } })
  state.apply({ type: "searchStoreOpen", kind: 0, uses: 10 })
  await drawn()
  enter(fields(ui.searchStore.itemQuery)[0], " red & ")
  button(ui.searchStore.search).click()
  await drawn()
  assert.deepEqual(asked, ["search?q=red%20%26&kind=item&offset=0"])
  assert.deepEqual(sent, [["searchStore", { searchType: 0, minPrice: 0, maxPrice: 0, items: [501, 502] }]])
  enter(fields(ui.searchStore.minPrice)[0], "10")
  button(ui.searchStore.search).click()
  await drawn()
  assert.deepEqual(sent.at(-1), ["searchStore", { searchType: 0, minPrice: 10, maxPrice: 99990000, items: [501, 502] }], "or the server would take the 10 for the highest price")
})

test("a store the catalog found is located, more are asked for while there are more, and closing ends the search once", async () => {
  const { state, win, sent, button, texts, wares } = game(createSearchStore)
  const found = (owner, id) => ({ owner, storeId: owner + 1, id, title: "Loot", amount: 3, price: 40 })
  state.apply({ type: "searchStoreOpen", kind: 0, uses: 10 })
  state.apply({ type: "searchStoreResults", firstPage: true, nextPage: true, uses: 9, items: [found(71, 501)] })
  await drawn()
  assert.ok(texts("span").includes(ui.searchStore.usesLeft(9)))
  button(ui.searchStore.locate).click()
  button(ui.searchStore.nextPage).click()
  assert.deepEqual(sent, [["searchStoreClick", 71, 72], ["searchStoreNextPage"]])
  state.apply({ type: "searchStoreResults", firstPage: false, nextPage: false, uses: 9, items: [found(81, 909)] })
  await drawn()
  assert.deepEqual(wares(), ["Red Potion", "Jellopy"])
  assert.equal(button(ui.searchStore.nextPage), undefined)

  sent.length = 0
  button(ui.shop.close).click()
  assert.deepEqual(sent, [["searchStoreClose"]])
  assert.equal(win.isOpen, false)
  assert.equal(state.searchStore, undefined)
})
