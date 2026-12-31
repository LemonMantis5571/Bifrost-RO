// The Trade window (client/ui/trade.mjs): waiting for the other player, offering Zeny and items, Ready, and the two
// ways a trade ends. How many of an item are offered is asked by main.mjs, which gets the item from here.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createTrade } = await import("../ui/trade.mjs")

const words = ui.trade
const partner = { name: "Bob", level: 60 }
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
// Something dragged over or dropped on a node; tells whether the node takes it.
function drag(node, type, payload) {
  let taken = false
  const event = { dataTransfer: { types: ["application/x-bifrost"], getData: () => JSON.stringify(payload) }, preventDefault() { taken = true } }
  for (const handler of node.listeners[type] ?? []) handler(event)
  return taken
}

// A trade this character asked for; with `accepted` false the other player has not answered yet.
async function open({ accepted = true } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "parameter", values: { zeny: 1000 } })
  state.items.set(5, { index: 5, id: 501, count: 10, kind: 0, identified: true })
  const sent = [], offered = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) }
  const win = createTrade({ state, locale, assets: undefined, session, onOffer: item => offered.push(item) })
  state.requestTrade(partner)
  if (accepted) state.apply({ type: "tradeReply", result: 3 })
  await drawn()
  const [theirs, mine] = win.root.querySelectorAll("div").filter(node => node.className === "side")
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const zeny = () => mine.querySelector("input")
  const offerZeny = amount => { const input = zeny(); input.value = amount; for (const handler of input.listeners.change) handler({ target: input }) }
  const slots = side => side.querySelectorAll("div").filter(node => node.attributes.role === "listitem").map(node => node.attributes["aria-label"])
  return { state, win, sent, offered, theirs, mine, button, zeny, offerZeny, slots }
}

test("a trade waits for the other player's answer: accepted it opens, turned down it closes and sends nothing", async () => {
  const { state, win, sent, button } = await open({ accepted: false })
  assert.ok(win.isOpen)
  assert.ok(win.root.querySelectorAll("p").some(node => node.textContent === words.waiting("Bob")))
  button(words.lock).click()
  assert.deepEqual(sent, [], "nothing can be agreed on yet")
  state.apply({ type: "tradeReply", result: 3 })
  await drawn()
  button(words.lock).click()
  assert.deepEqual(sent, [["tradeLock"]])

  const refused = await open({ accepted: false })
  refused.state.apply({ type: "tradeReply", result: 4 })
  await drawn()
  assert.equal(refused.win.isOpen, false)
  assert.deepEqual(refused.sent, [])
})

test("no more Zeny is offered than the player has, and none can be changed after Ready", async () => {
  const { state, sent, zeny, offerZeny, button } = await open()
  offerZeny("5000")
  await drawn()
  assert.deepEqual(sent, [["tradeAdd", 0, 1000]])
  assert.equal(Number(zeny().value), 1000, "the window shows what was offered")
  offerZeny("-5")
  assert.deepEqual(sent.at(-1), ["tradeAdd", 0, 0])
  state.apply({ type: "tradeLocked", self: true })
  await drawn()
  assert.equal(zeny(), undefined)
  assert.ok(button(words.lock).disabled)
})

test("the trade can be completed only once both sides are ready, and is sent once", async () => {
  const { state, win, sent, button } = await open()
  state.apply({ type: "tradeLocked", self: true })
  await drawn()
  button(words.commit).click()
  assert.deepEqual(sent, [])
  state.apply({ type: "tradeLocked", self: false })
  await drawn()
  button(words.commit).click()
  button(words.commit).click()
  assert.deepEqual(sent, [["tradeCommit"]])
  state.apply({ type: "tradeDone", ok: true })
  await drawn()
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [["tradeCommit"]], "a finished trade is not cancelled")
})

test("closing the window cancels the trade, once", async () => {
  const { state, win, sent, button } = await open()
  button(words.cancel).click()
  assert.deepEqual(sent, [["tradeCancel"]])
  assert.equal(state.trade, undefined)
  state.apply({ type: "tradeCancelled" })
  await drawn()
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [["tradeCancel"]])
})

test("an item from the bag dropped on the own side is offered, and lies there once the server took it", async () => {
  const { state, offered, theirs, mine, slots } = await open()
  assert.equal(drag(mine, "dragover", { kind: "stored", index: 5 }), false, "an item from the storage cannot be offered")
  drag(mine, "drop", { kind: "stored", index: 5 })
  assert.deepEqual(offered, [])
  assert.ok(drag(mine, "dragover", { kind: "item", index: 5 }))
  drag(mine, "drop", { kind: "item", index: 5 })
  assert.deepEqual(offered, [state.items.get(5)])

  state.offerToTrade(5, 3)
  await drawn()
  assert.deepEqual(slots(mine), [])
  state.apply({ type: "tradeItemAck", index: 5, result: 0 })
  state.apply({ type: "tradeItem", item: { id: 909, count: 2, identified: true } })
  await drawn()
  assert.deepEqual(slots(mine), ["Item 501 ×3"])
  assert.deepEqual(slots(theirs), ["Item 909 ×2"])

  state.apply({ type: "tradeLocked", self: true })
  assert.equal(drag(mine, "dragover", { kind: "item", index: 5 }), false, "nothing is added after Ready")
})
