// Windows that hold the player on the server: a list to choose from (Magnifier, crafting), an NPC's conversation and
// a shop. Each must tell the server when it closes without an answer, and none may stay after the server ended it.
import assert from "node:assert/strict"
import { test } from "node:test"

// A small stand-in for the DOM: enough for el(), createWindow() and what the windows here draw.
class Node {
  constructor(tag) {
    Object.assign(this, { tag, children: [], textContent: "", className: "", dataset: {}, attributes: {}, listeners: {}, hidden: false, offsetWidth: 100, offsetHeight: 100, offsetLeft: 0, offsetTop: 0 })
    this.style = { setProperty() {} }
    this.classList = { add() {}, remove() {}, toggle() {} }
  }
  get childElementCount() { return this.children.length }
  setAttribute(name, value) { this.attributes[name] = value }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
  append(...nodes) { this.children.push(...nodes.flat().filter(Boolean)) }
  replaceChildren(...nodes) { this.children = nodes.filter(Boolean) }
  querySelectorAll(tag) { return this.children.flatMap(child => (child instanceof Node ? [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)] : [])) }
  querySelector(tag) { return this.querySelectorAll(tag)[0] }
  scrollIntoView() {}
  focus() {}
  click() { for (const handler of this.listeners.click ?? []) handler({ target: this, preventDefault() {}, stopPropagation() {} }) }
}
globalThis.HTMLInputElement = class {}
globalThis.HTMLTextAreaElement = class {}
globalThis.HTMLSelectElement = class {}
globalThis.innerWidth = 1280
globalThis.innerHeight = 800
globalThis.document = {
  createElement: tag => new Node(tag), createDocumentFragment: () => new Node("fragment"), getElementById: () => null,
  addEventListener() {}, body: new Node("body"), documentElement: new Node("html"),
}
globalThis.addEventListener = () => {}

const { nothingChosen, craftArrows, identifyItem, makeItem, refineWeapon, repairItem } = await import("../protocol.mjs")
const { GameState } = await import("../state.mjs")
const { createCrafting } = await import("../ui/crafting.mjs")
const { createIdentifyWindow } = await import("../ui/inventory.mjs")
const { createNpcWindow } = await import("../ui/npc.mjs")
const { createShop } = await import("../ui/shop.mjs")

const me = 2000001
// Lets the windows finish drawing: they wait for the items' names first.
const drawn = () => new Promise(resolve => setTimeout(resolve, 5))

function game() {
  const state = new GameState()
  state.reset(me)
  state.apply({ type: "map", map: "prontera", position: { x: 1, y: 1 } })
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return true } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }), entity: () => undefined }
  return { state, session, sent, locale, assets: undefined }
}
const button = (win, text) => win.root.querySelectorAll("button").find(node => node.textContent === text)

test("the packets for choosing nothing carry what rAthena takes for a cancel", () => {
  assert.deepEqual([...identifyItem(nothingChosen.index)], [0x78, 0x01, 0xff, 0xff])
  assert.deepEqual([...craftArrows(nothingChosen.item)], [0xae, 0x01, 0, 0, 0, 0])
  assert.deepEqual([...makeItem(nothingChosen.item)], [0x8e, 0x01, ...new Array(16).fill(0)])
  assert.deepEqual([...refineWeapon(nothingChosen.index)], [0x22, 0x02, 0xff, 0xff, 0, 0])
  assert.deepEqual([...repairItem({ index: nothingChosen.index, id: nothingChosen.item }).subarray(0, 4)], [0x66, 0x0b, 0xff, 0xff])
})

test("closing the Magnifier's list without choosing tells the server, and an answered list sends nothing more", async () => {
  const { state, session, sent, locale, assets } = game()
  state.items.set(5, { index: 5, id: 1201, count: 1 })
  const win = createIdentifyWindow({ state, locale, assets, session })
  state.apply({ type: "identifyList", indices: [5] })
  await drawn()
  assert.ok(win.isOpen)
  win.close()
  assert.deepEqual(sent, [["identifyItem", nothingChosen.index]])

  sent.length = 0
  state.apply({ type: "identifyList", indices: [5] })
  await drawn()
  state.apply({ type: "itemIdentified", index: 5, ok: true })
  await drawn()
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [])
})

test("closing a crafting list without crafting tells the server, once and only when nothing was crafted", async () => {
  const { state, session, sent, locale, assets } = game()
  state.items.set(3, { index: 3, id: 909, count: 1 })
  const win = createCrafting({ state, locale, assets, session })
  await win.openArrowMaterials([909])
  win.close()
  assert.deepEqual(sent, [["craftArrows", nothingChosen.item]])

  sent.length = 0
  await win.openRecipes([{ itemId: 501, materials: [] }])
  win.close()
  assert.deepEqual(sent, [["makeItem", nothingChosen.item]])

  sent.length = 0
  await win.openArrowMaterials([909])
  button(win, "Craft").click()
  win.close()
  assert.deepEqual(sent, [["craftArrows", 909]])

  // A warp ends the list on the server by itself.
  sent.length = 0
  await win.openArrowMaterials([909])
  state.apply({ type: "changeMap", map: "geffen", position: { x: 1, y: 1 } })
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [])
})

for (const [how, event] of [
  ["dying", { type: "vanish", id: me, reason: 1 }],
  ["a change of map", { type: "changeMap", map: "geffen", position: { x: 1, y: 1 } }],
]) {
  test(`${how} ends a conversation that waits on Next, and an open shop`, async () => {
    const { state, session, sent, locale, assets } = game()
    const npc = createNpcWindow({ state, session, locale, assets })
    const shop = createShop({ state, locale, assets, session })
    state.apply({ type: "npcSay", id: 7, text: "Hello" })
    state.apply({ type: "npcNext", id: 7 })
    assert.ok(npc.isOpen)
    npc.close()
    assert.ok(npc.isOpen, "a page that waits on Next is not closed by the player")
    state.apply({ type: "shopChoice", id: 8 })
    await drawn()
    assert.ok(shop.isOpen)

    state.apply(event)
    await drawn()
    assert.equal(state.npc, undefined)
    assert.equal(npc.isOpen, false)
    assert.equal(shop.isOpen, false)
    assert.deepEqual(sent, [], "the server ended both itself")
  })
}

test("somebody else's death leaves the conversation alone", () => {
  const { state } = game()
  state.apply({ type: "npcSay", id: 7, text: "Hello" })
  state.apply({ type: "vanish", id: 99, reason: 1 })
  assert.equal(state.npc.lines.length, 1)
})

test("a shop asks for its goods again after a purchase, so the next one works", async () => {
  const { state, session, sent, locale, assets } = game()
  const shop = createShop({ state, locale, assets, session })
  const goods = { type: "shopBuy", items: [{ id: 501, price: 50, discount: 50 }] }
  state.apply({ type: "shopChoice", id: 8 })
  state.apply(goods)
  await drawn()
  shop.renew()
  assert.deepEqual(sent, [["shopDeal", 8, false]])
  state.apply(goods)
  await drawn()
  assert.ok(shop.isOpen)
  shop.renew()
  assert.deepEqual(sent.at(-1), ["shopDeal", 8, false], "the shop is still known after its goods came again")

  // Closed before the goods come: the late answer must not open the window again.
  shop.close()
  state.apply(goods)
  await drawn()
  assert.equal(shop.isOpen, false)
  assert.equal(state.shop, undefined)

  // The next visit is an ordinary one.
  state.apply({ type: "shopChoice", id: 8 })
  state.apply(goods)
  await drawn()
  assert.ok(shop.isOpen)
})

test("a shop opened by a script has no NPC to ask again, so its window closes after a purchase", async () => {
  const { state, session, sent, locale, assets } = game()
  const shop = createShop({ state, locale, assets, session })
  state.apply({ type: "shopBuy", items: [{ id: 501, price: 50, discount: 50 }] })
  await drawn()
  shop.renew()
  assert.equal(shop.isOpen, false)
  assert.deepEqual(sent, [["shopClose"]])
})
