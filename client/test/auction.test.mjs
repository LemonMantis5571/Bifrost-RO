// The Auction House window (client/ui/auction.mjs): searching, bidding, the player's own auctions and putting an item
// up. The packets are tested in commerce.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { auctionAnswer, createAuction } = await import("../ui/auction.mjs")

const words = ui.auction
const money = ui.shop.price
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
const fire = (node, type, event = {}) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, preventDefault() {}, stopPropagation() {}, ...event }) }
// What typing in a field, or choosing in a list, does in a browser.
function enter(field, value) {
  field.value = value
  fire(field, "input")
  fire(field, "change")
}
const lot = (auctionId, over = {}) => ({ auctionId, id: 1201, count: 1, identified: true, seller: "Bob", buyer: "", price: 1000, buyNow: 0, expires: 0, ...over })

async function open() {
  const state = new GameState()
  state.reset(2000001)
  for (const [index, id, over] of [[2, 1201], [3, 909, { count: 7 }], [4, 1201, { equipped: 2 }], [5, 1201, { identified: false }]]) {
    state.items.set(index, { index, id, count: 1, kind: 5, identified: true, equipped: 0, ...over })
  }
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) }
  const win = createAuction({ state, locale, assets: undefined, session })
  state.apply({ type: "auctionOpen", flag: 0 })
  await drawn()
  const buttons = text => win.root.querySelectorAll("button").filter(node => node.textContent === text)
  const field = label => win.root.querySelectorAll("input").find(node => node.attributes["aria-label"] === label)
  const show = async (items, pages = 1) => { state.apply({ type: "auctionResults", pages, count: items.length, items }); await drawn() }
  const press = async text => { buttons(text)[0].click(); await drawn() }
  return { state, win, sent, buttons, field, show, press }
}

test("the broker's window lists the auctions at once, and searches them by name, by number and page by page", async () => {
  const { win, sent, field, show, press } = await open()
  assert.ok(win.isOpen)
  assert.deepEqual(sent, [["auctionSearch", { type: 0, auctionId: 0, text: "", page: 1 }]])
  // rAthena searches a name as type 4 and an auction's number as type 5 (clif_parse_Auction_search).
  enter(win.root.querySelector("select"), "4")
  enter(field(words.query), " knife ")
  fire(field(words.query), "keydown", { key: "Enter" })
  assert.deepEqual(sent.at(-1), ["auctionSearch", { type: 4, auctionId: 0, text: "knife", page: 1 }])
  await show([lot(88)], 2)
  await press("›")
  assert.deepEqual(sent.at(-1), ["auctionSearch", { type: 4, auctionId: 0, text: "knife", page: 2 }])
  await show([lot(89)], 2)
  const before = sent.length
  await press("›")
  assert.equal(sent.length, before, "the second page is the last")
  enter(win.root.querySelector("select"), "5")
  enter(field(words.query), "88")
  await press(words.search)
  assert.deepEqual(sent.at(-1), ["auctionSearch", { type: 5, auctionId: 88, text: "", page: 1 }])
})

test("a bid starts above the price, and an auction with a Buy Now price can be bought at it", async () => {
  const { sent, buttons, field, show, press } = await open()
  await show([lot(88, { price: 1000, buyNow: 5000 }), lot(89)])
  sent.length = 0
  await press(words.bid)
  enter(field(words.bid), "2500")
  await press(words.bid)
  await press(`${words.buyNow} (${money(5000)})`)
  assert.deepEqual(sent, [["auctionBid", 88, 1001], ["auctionBid", 88, 2500], ["auctionBid", 88, 5000]])
  assert.equal(buttons(`${words.buyNow} (${money(0)})`).length, 0)
})

test("the player's own auction is cancelled while nobody has bid, and ended early once somebody has", async () => {
  const { sent, buttons, show, press } = await open()
  sent.length = 0
  await press(words.tabs.selling)
  await show([lot(88), lot(89, { buyer: "Eve" })])
  assert.equal(buttons(words.bid).length, 0, "nobody bids on their own")
  await press(words.cancel)
  await press(words.close)
  await press(words.tabs.buying)
  assert.deepEqual(sent, [["auctionMyInfo", 0], ["auctionCancel", 88], ["auctionClose", 89], ["auctionMyInfo", 1]])
})

test("an item is put up only after the server took it, with the prices and the hours typed", async () => {
  const { state, win, sent, field, press } = await open()
  await press(words.tabs.register)
  const wares = win.root.querySelectorAll("div").filter(node => node.className === "ware")
  assert.equal(wares.length, 2, "what is worn or unidentified cannot be sold")
  sent.length = 0
  await press(words.register)
  enter(field(words.startPrice), "2000")
  enter(field(words.buyNowPrice), "9000")
  enter(field(words.hours), "72")
  wares[0].querySelector("button").click()
  assert.deepEqual(sent, [["auctionSetItem", 2, 1]])
  state.apply({ type: "auctionItemAdded", index: 2, failed: true })
  await drawn()
  await press(words.register)
  assert.equal(sent.length, 1, "the server refused that item")
  state.apply({ type: "auctionItemAdded", index: 2, failed: false })
  await drawn()
  await press(words.register)
  assert.deepEqual(sent.at(-1), ["auctionRegister", 2000, 9000, 48])
})

test("the item for an auction is out of the bag while it waits, and back once it is not put up after all", async () => {
  const { state, win, sent, press } = await open()
  await press(words.tabs.register)
  // The server's side: it takes one item, tells so, and gives the last one back when asked to (clif_additem).
  const take = async index => { state.apply({ type: "auctionItemAdded", index, failed: false }); await drawn() }
  const giveBack = async (index, id, kind) => { state.apply({ type: "itemAdded", item: { index, id, count: 1, kind, identified: true, equipped: 0 } }); await drawn() }
  const named = () => win.root.querySelectorAll("div").filter(node => node.className.startsWith("ware")).map(node => node.querySelector("button").textContent)
  state.items.get(3).kind = 3
  sent.length = 0
  await take(3)
  assert.equal(state.items.get(3).count, 6)
  assert.deepEqual(named(), [words.picked, words.pick, words.pick], "the one taken stands first, apart from the rest")

  win.root.querySelectorAll("button").filter(node => node.textContent === words.pick)[0].click()
  assert.deepEqual(sent, [["auctionCancelReg", 1], ["auctionSetItem", 2, 1]], "or the server would forget the first one")
  await giveBack(3, 909, 3)
  await take(2)
  assert.equal(state.items.get(3).count, 7)
  assert.equal(state.items.has(2), false)

  await press(words.tabs.search)
  await giveBack(2, 1201, 5)
  await press(words.tabs.register)
  assert.ok(state.items.has(2))
  assert.deepEqual(named(), [words.pick, words.pick])

  await take(2)
  state.apply({ type: "auctionResult", result: 1 })
  await drawn()
  assert.equal(state.items.has(2), false, "an item put up has left the bag")
  assert.deepEqual(named(), [words.pick])
})

test("an auction whose Buy Now price is not above its starting bid is not sent, and the window says why", async () => {
  const { state, win, sent, field, press } = await open()
  await press(words.tabs.register)
  state.apply({ type: "auctionItemAdded", index: 2, failed: false })
  await drawn()
  const hint = () => win.root.querySelectorAll("p").find(node => node.textContent === words.buyNowAbove)
  assert.ok(hint().hidden, "the prices offered first are fine")
  sent.length = 0
  enter(field(words.buyNowPrice), "1000")
  assert.equal(hint().hidden, false)
  await press(words.register)
  assert.deepEqual(sent, [], "the server would drop it without a word")
  enter(field(words.buyNowPrice), "1001")
  await press(words.register)
  assert.deepEqual(sent, [["auctionRegister", 1000, 1001, 12]])
})

test("the server's answers are told for what they are, and an item put up is not called a bid", async () => {
  const { state } = await open()
  const told = []
  state.on("auction", detail => { if (auctionAnswer(detail)) told.push(auctionAnswer(detail)) })
  const answer = result => state.apply({ type: "auctionResult", result })
  // clif_Auction_message: 1 a bid placed, 2 an auction cancelled, 3 one that has a bidder, 5 no Zeny for the fee.
  for (const result of [1, 2, 3, 5]) answer(result)
  assert.deepEqual(told, [words.results[1], words.results[2], words.results[3], words.results[5]])
  assert.match(told[0], /bid/)
  assert.match(told[1], /has been cancelled/)
  assert.match(told[3], /fee/)
  state.apply({ type: "auctionItemAdded", index: 2, failed: false })
  answer(1)
  assert.equal(told.at(-1), words.listed)
  state.apply({ type: "auctionEnded", result: 0 })
  assert.equal(told.at(-1), words.ended[0])
})

test("closing the window tells the server once, and one the server closed is not answered", async () => {
  const { state, win, sent, press } = await open()
  sent.length = 0
  await press(ui.shop.close)
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [["auctionCancelReg", 1]])
  state.apply({ type: "auctionOpen", flag: 0 })
  await drawn()
  assert.ok(win.isOpen)
  sent.length = 0
  state.apply({ type: "auctionOpen", flag: 1 })
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [])
})
