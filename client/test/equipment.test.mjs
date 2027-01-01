// The Equipment window (client/ui/inventory.mjs): letting go of the falcon, the Peco Peco or the cart.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { takeOff } = await import("../protocol.mjs")
const { ui } = await import("../strings.mjs")
const { createEquipment } = await import("../ui/inventory.mjs")

const me = 2000001, words = ui.equipment
const riding = 27, falcon = 28

function open() {
  document.querySelectorAll?.(".notice").forEach(node => node.remove())
  const state = new GameState()
  state.reset(me)
  const sent = [], requests = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }), jobName: job => `Job ${job}` }
  const win = createEquipment({ state, locale, assets: undefined, session, requests, onInspect() {}, onShare() {}, onNotice() {} })
  const button = win.root.querySelectorAll("button").find(node => /take-off/.test(node.className))
  const status = (id, on) => state.apply({ type: "statusEffect", status: id, id: me, on, total: 9999, remaining: 9999 })
  const cart = () => state.apply({ type: "cartInfo", count: 0, max: 100, weight: 0, maxWeight: 80000 })
  // The card that asks, and a press on one of its buttons.
  const asked = () => document.body.querySelectorAll("div").filter(node => /^notice /.test(node.className)).at(-1)
  const press = label => asked().querySelectorAll("button").find(node => node.textContent === label).click()
  return { state, sent, requests, button, status, cart, asked, press }
}

test("the button is there only with something to let go of, and names it", () => {
  const { button, status, cart, state } = open()
  assert.equal(button.hidden, true)
  cart()
  assert.equal(button.hidden, false)
  assert.equal(button.textContent, words.takeOff.cart)
  status(falcon, true)
  assert.equal(button.textContent, words.takeOff.falcon, "the server lets go of the falcon before the cart")
  status(falcon, false)
  state.apply({ type: "cartOff" })
  assert.equal(button.hidden, true)
  status(riding, true)
  assert.equal(button.textContent, words.takeOff.riding)
})

test("letting go is asked first, and only a yes reaches the server", () => {
  const { button, status, sent, asked, press } = open()
  status(riding, true)
  button.click()
  assert.equal(asked().querySelector("p").textContent, words.takeOffAsk.riding)
  press(words.takeOffKeep)
  assert.deepEqual(sent, [])
  button.click()
  press(words.takeOff.riding)
  assert.deepEqual(sent, [["takeOff"]])
})

test("the question goes with what it asked about, and when the character leaves the game", () => {
  const { button, status, sent, asked, requests } = open()
  const before = asked()
  status(falcon, true)
  button.click()
  assert.notEqual(asked(), before)
  status(falcon, false)
  assert.equal(asked(), before, "the falcon is gone, so there is nothing left to answer")
  status(falcon, true)
  button.click()
  requests.at(-1).dismiss()
  assert.equal(asked(), before)
  assert.deepEqual(sent, [])
})

test("the message is the one rAthena takes (clif_parse_RemoveOption)", () => {
  assert.deepEqual([...takeOff()], [0x35, 0x0b, 0])
})
