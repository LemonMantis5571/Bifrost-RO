// What is not there is left out of a window. A browser writes the word "null" for a null handed to replaceChildren,
// so the windows fill themselves with fill() (client/ui/dom.mjs), and the stand-in page does as the browser.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createAuction } = await import("../ui/auction.mjs")
const { createSearchStore } = await import("../ui/buying-store.mjs")
const { el, fill } = await import("../ui/dom.mjs")
const { createInspectWindow } = await import("../ui/inventory.mjs")
const { createParty } = await import("../ui/party.mjs")

const drawn = () => new Promise(resolve => setImmediate(resolve))
const textOf = node => (node instanceof Node ? node.textContent + node.children.map(textOf).join("") : String(node))
const session = new Proxy({}, { get: () => () => {} })
const locale = { prepareItems: async () => {}, item: id => ({ id, name: "Red Potion", description: [], slots: 0 }) }
const newState = () => {
  const state = new GameState()
  state.reset(2000001)
  return state
}

test("a node is filled with what is there, and lists among it are laid out flat", () => {
  const node = el("div", {}, "old")
  assert.equal(fill(node, "a", null, undefined, false, ["b", null], 0), node)
  assert.deepEqual(node.children, ["a", "b", "0"])
})

test("an item without card slots, a list without a next page and a player without a party say nothing of \"null\"", async () => {
  const item = createInspectWindow({ state: newState(), locale, assets: undefined, onCompoundCard() {}, onCompoundDirect() {} })
  item.show({ id: 501 }, { id: 501, count: 1, identified: true })

  const buyer = newState()
  const catalog = createSearchStore({ state: buyer, locale, assets: undefined, session, worldApi: undefined, onInspect() {} })
  buyer.apply({ type: "searchStoreOpen", kind: 0, uses: 10 })

  const bidder = newState()
  const auction = createAuction({ state: bidder, locale, assets: undefined, session, onInspect() {} })
  bidder.apply({ type: "auctionOpen", flag: 0 })
  bidder.apply({ type: "auctionResults", pages: 1, count: 1, items: [{ auctionId: 88, id: 501, count: 1, identified: true, seller: "Bob", buyer: "", price: 1000, buyNow: 0, expires: 0 }] })
  await drawn()
  const own = () => [...auction.root.querySelectorAll("button")].find(node => node.textContent === ui.auction.tabs.selling)

  const party = createParty({ state: newState(), locale, session, onWhisper() {}, onNotice() {} })
  party.open()
  for (const [name, win] of Object.entries({ item, catalog, auction, party })) {
    assert.ok(win.isOpen, name)
    assert.doesNotMatch(textOf(win.root), /null|undefined/, name)
  }
  own().click()
  await drawn()
  assert.doesNotMatch(textOf(auction.root), /null/)
})
