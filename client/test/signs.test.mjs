// The signs over people's heads (client/game/signs.mjs): which stand where, what a click on one does, and what the
// chat says of the player's own shop and room. The windows behind them have tests of their own.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { showSigns } = await import("../game/signs.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

const me = 2000001, bob = 2000002
const turn = () => new Promise(resolve => setImmediate(resolve))

function game() {
  const state = new GameState()
  state.reset(me)
  state.chooseCharacter({ name: "Me" })
  const signs = new Map(), told = [], sent = [], opened = []
  const scene = { onSign: async id => id, setSign: (id, sign) => (sign ? signs.set(id, sign) : signs.delete(id)) }
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const window = name => ({ open: () => opened.push(name) })
  showSigns(/** @type {any} */ ({
    state, scene, session, locale: { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) },
    tell: text => told.push(text), windows: { vending: window("vending"), buying: window("buying") },
  }))
  return { state, scene, signs, told, sent, opened }
}

test("a shop, a buying store and a chat room have their sign for as long as they are there", () => {
  const { state, signs } = game()
  state.apply({ type: "vendingSign", owner: bob, title: "Potions" })
  state.apply({ type: "chatRoom", id: 5, owner: 2000003, title: "Trade", limit: 10, users: 2, kind: 0 })
  assert.deepEqual(signs.get(bob), { kind: "shop", text: "Potions" })
  assert.deepEqual(signs.get(2000003), { kind: "room", closed: true, text: ui.chatRoom.sign("Trade", 2, 10) })
  state.apply({ type: "vendingSignGone", owner: bob })
  assert.equal(signs.has(bob), false)
})

test("the player's own room stands over whoever owns it now", () => {
  const { state, signs } = game()
  state.entities.set(bob, { id: bob, kind: 0, name: "Bob" })
  state.apply({ type: "chatRoom", id: 5, owner: bob, title: "Trade", limit: 10, users: 2, kind: 1 })
  state.apply({ type: "chatRoomEntered", id: 5, members: [{ name: "Bob", owner: true }, { name: "Me", owner: false }] })
  assert.deepEqual([...signs.keys()], [bob])
  state.apply({ type: "chatRoomRole", name: "Bob", owner: false })
  state.apply({ type: "chatRoomRole", name: "Me", owner: true })
  assert.deepEqual([...signs.keys()], [me])
})

test("a click looks into another's shop, opens the player's own, and asks for a closed room's password", async () => {
  const { state, scene, sent, opened } = game()
  state.apply({ type: "vendingSign", owner: bob, title: "Potions" })
  await scene.onSign(bob)
  assert.deepEqual(sent, [["vendingBrowse", bob]])
  state.apply({ type: "chatRoom", id: 5, owner: 2000003, title: "Trade", limit: 10, users: 2, kind: 0 })
  const asked = scene.onSign(2000003)
  const question = document.body.children.at(-1)
  question.querySelector("input").value = "secret"
  for (const handler of question.querySelector("form").listeners.submit) handler({ preventDefault() {} })
  await asked
  assert.deepEqual(sent.at(-1), ["chatRoomJoin", 5, "secret"])
  state.apply({ type: "vendingOpened", items: [] })
  await scene.onSign(me)
  assert.deepEqual(opened, ["vending"])
  assert.ok(question instanceof Node)
})

test("a shop that has sold everything closes, and the chat says what it sold", async () => {
  const { state, told, sent } = game()
  state.apply({ type: "vendingOpened", items: [{ index: 2, id: 501, count: 3, price: 40 }] })
  state.apply({ type: "vendingSold", index: 2, amount: 3, zeny: 120 })
  await turn()
  assert.deepEqual(sent, [["vendingClose"]])
  assert.equal(state.vending, undefined)
  assert.ok(told.includes(ui.vending.soldOut))
  assert.ok(told.includes(ui.vending.sold("Item 501", 3, ui.shop.price(120))))
})
