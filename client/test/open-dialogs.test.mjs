// Windows that hold the player on the server: a list to choose from (Magnifier, crafting), an NPC's conversation and
// a shop. Each must tell the server when it closes without an answer, and none may stay after the server ended it.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { nothingChosen, cookItem, craftArrows, identifyItem, makeItem, refineWeapon, repairItem } = await import("../protocol.mjs")
const { decodeMapPacket } = await import("../map-events.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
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
  const session = new Proxy({}, { get: (own, name) => (name === "lastUsedItem" ? own[name] : (...args) => { sent.push([name, ...args]); return true }) })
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

// A crafting window over a stand-in for rAthena, which takes one answer from each list (clif_menuskill_clear).
function workshop(t, open) {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { state, session, sent, locale, assets } = game()
  const notices = []
  const win = createCrafting({ state, locale, assets, session, onNotice: text => notices.push(text) })
  const crafted = () => sent.filter(([name]) => ["craftArrows", "makeItem", "cookItem"].includes(name)).map(call => call.at(call[0] === "makeItem" ? 1 : -1))
  // Lets the pause pass, then the server's new list arrive if the window asked for one.
  const turn = () => {
    const before = sent.length
    t.mock.timers.tick(600)
    if (sent.slice(before).some(([name]) => name === "useSkill" || name === "use")) return open(win, state)
  }
  return { state, session, sent, win, notices, crafted, turn }
}

test("Craft \u00d75 uses the skill again for every item, because rAthena takes one choice from each list", async t => {
  const { state, sent, win, crafted, turn } = workshop(t, win => win.openArrowMaterials([909, 910]))
  state.items.set(3, { index: 3, id: 909, count: 9 })
  state.skills.set(147, { id: 147, level: 1 })
  await win.openArrowMaterials([909, 910])
  button(win, "\u00d75").click()
  for (let i = 0; i < 8; i++) await turn()
  assert.deepEqual(crafted(), [909, 909, 909, 909, 909])
  assert.deepEqual(sent.filter(([name]) => name === "useSkill"), new Array(4).fill(["useSkill", 147, 1, me]))

  // The list on show is answered, so another Craft asks for a new one first.
  assert.ok(win.isOpen)
  button(win, "Craft").click()
  await win.openArrowMaterials([909, 910])
  assert.equal(crafted().length, 6)
  win.close()
  assert.equal(crafted().length, 6, "nothing is left to cancel")
})

test("the skill is used again until the character's last one is over, which the server does not tell", async t => {
  const { state, sent, win, notices, crafted } = workshop(t, () => {})
  state.skills.set(228, { id: 228, level: 10 })
  const recipes = [{ itemId: 501, materials: [0, 0, 0] }]
  const uses = () => sent.filter(([name]) => name === "useSkill").length
  await win.openRecipes(recipes)
  button(win, "\u00d75").click()
  t.mock.timers.tick(550)
  assert.equal(uses(), 1)
  t.mock.timers.tick(550)
  assert.equal(uses(), 2, "no list came, so it is used again")
  await win.openRecipes(recipes)
  assert.equal(crafted().length, 2)
  t.mock.timers.tick(549)
  assert.equal(uses(), 2, "and not once more after its list came")
  // A server that never answers ends the batch.
  for (let i = 0; i < 10; i++) t.mock.timers.tick(550)
  assert.deepEqual(notices, ["Crafting stopped."])
  const asked = uses()
  for (let i = 0; i < 10; i++) t.mock.timers.tick(550)
  assert.equal(uses(), asked)
  assert.ok(!button(win, "Craft").disabled)
})

test("a kit is not used up on an empty list once the bag lacks what the last dish took", async t => {
  const { state, session, sent, win, notices, crafted } = workshop(t, () => {})
  session.lastUsedItem = 6
  state.items.set(6, { index: 6, id: 12125, count: 4 })
  state.items.set(7, { index: 7, id: 514, count: 6 })
  await win.openDishes(1, [12046])
  button(win, "\u00d75").click()
  state.items.get(7).count = 3
  t.mock.timers.tick(550)
  assert.deepEqual(sent.at(-1), ["use", 6], "three grapes are enough for another dish")
  await win.openDishes(1, [12046])
  state.items.delete(7)
  for (let i = 0; i < 10; i++) t.mock.timers.tick(550)
  assert.equal(crafted().length, 2)
  assert.equal(sent.filter(([name]) => name === "use").length, 1)
  assert.deepEqual(notices, ["Out of crafting materials."])
})

test("a hammer or kit makes one item each time, so a batch takes one of them for each", async t => {
  const { state, session, sent, win, crafted, turn } = workshop(t, (win, state) => {
    const tool = state.items.get(4)
    if (--tool.count <= 0) state.items.delete(4)
    return win.openRecipes([{ itemId: 1201, materials: [0, 0, 0] }])
  })
  session.lastUsedItem = 4
  state.items.set(4, { index: 4, id: 613, count: 2 })
  await win.openRecipes([{ itemId: 1201, materials: [0, 0, 0] }])
  button(win, "\u00d73").click()
  for (let i = 0; i < 5; i++) await turn()
  assert.deepEqual(crafted(), [1201, 1201, 1201])
  assert.deepEqual(sent.filter(([name]) => name === "use"), [["use", 4], ["use", 4]])
  assert.equal(win.isOpen, false, "with no hammer left, the window has nothing more to offer")
})

test("a batch ends when the materials run out, when the skill is refused and when the window closes", async t => {
  let list = [{ itemId: 501, materials: [0, 0, 0] }]
  const { state, sent, win, notices, crafted, turn } = workshop(t, win => win.openRecipes(list))
  state.skills.set(228, { id: 228, level: 10 })
  await win.openRecipes(list)
  button(win, "\u00d75").click()
  await turn()
  assert.equal(crafted().length, 2)
  list = []
  await turn()
  assert.equal(crafted().length, 2)
  assert.deepEqual(notices, ["Out of crafting materials."])
  win.close()
  assert.equal(crafted().length, 2, "an empty list waits for no answer")

  list = [{ itemId: 501, materials: [0, 0, 0] }]
  await win.openRecipes(list)
  button(win, "\u00d75").click()
  t.mock.timers.tick(600)
  win.skillFailed(228)
  t.mock.timers.tick(5000)
  assert.equal(crafted().length, 3)
  assert.ok(!button(win, "Craft").disabled)

  // Closed while a new list is on its way: the late one is declined and opens nothing.
  sent.length = 0
  button(win, "Craft").click()
  win.close()
  await win.openRecipes(list)
  assert.equal(win.isOpen, false)
  assert.deepEqual(crafted(), [nothingChosen.item])
})

test("a cooking kit's list is answered with its kind, and one without dishes is declined at once", async t => {
  const { state, session, sent, win, notices } = workshop(t, () => {})
  session.lastUsedItem = 6
  state.items.set(6, { index: 6, id: 12125, count: 1 })
  await win.openDishes(1, [12041])
  button(win, "Craft").click()
  assert.deepEqual(sent, [["cookItem", 1, 12041]])
  win.close()

  // rAthena waits for an answer even when nothing can be cooked (clif_cooking_list).
  sent.length = 0
  await win.openDishes(1, [])
  assert.deepEqual(sent, [["cookItem", 1, nothingChosen.item]])
  assert.equal(win.isOpen, false)
  assert.deepEqual(notices, ["You have nothing to craft with here."])
  assert.deepEqual([...cookItem(1, 12041)], [0x5b, 0x02, 1, 0, 0x09, 0x2f, 0, 0])
  assert.deepEqual(decodeMapPacket(0x025a, Uint8Array.of(0x5a, 0x02, 10, 0, 1, 0, 0x09, 0x2f, 0, 0)), { type: "cookingList", kind: 1, items: [12041] })
})

test("Create Elemental Converter lists what it makes, so an empty bag does not stop it", async t => {
  const { state, sent, win, crafted } = workshop(t, () => {})
  state.skills.set(1007, { id: 1007, level: 1 })
  await win.openArrowMaterials([12114, 12115])
  assert.ok(!button(win, "Craft").disabled)
  button(win, "\u00d75").click()
  t.mock.timers.tick(600)
  assert.deepEqual(crafted(), [12114])
  assert.deepEqual(sent.at(-1), ["useSkill", 1007, 1, me])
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

// The goods on offer, by name, and an amount typed for the last thing in the basket.
const ware = (win, name) => win.root.querySelectorAll("div").find(node => /^ware( |$)/.test(node.className) && node.querySelectorAll("div").some(part => part.textContent === name))
async function put(win, name, amount) {
  ware(win, name).click()
  await drawn()
  const field = win.root.querySelectorAll("input").filter(node => node.className === "input num").at(-1)
  field.value = amount
  for (const change of field.listeners.change) change({ target: field })
  await drawn()
}

test("clicking a ware stops at the most a shop sells at once, as typing an amount does", async () => {
  const { state, session, sent, locale, assets } = game()
  state.apply({ type: "parameter", values: { zeny: 1000000000 } })
  const shop = createShop({ state, locale, assets, session })
  const buy = async () => { ware(shop, "Item 501").click(); await drawn(); button(shop, ui.shop.confirmBuy).click(); await drawn(); return sent.at(-1).at(-1)[0].amount }
  for (const [event, most] of [
    [{ type: "shopBuy", items: [{ id: 501, price: 50, discount: 50, kind: 0 }] }, 30000],
    [{ type: "cashShopList", cashPoints: 100000, kafraPoints: 0, items: [{ id: 501, price: 10, discount: 10, kind: 0 }] }, 99],
    [{ type: "marketShopList", items: [{ id: 501, kind: 0, price: 50, qty: 7 }] }, 7],
  ]) {
    state.apply(event)
    await drawn()
    await put(shop, "Item 501", 1000000)
    assert.equal(await buy(), most, event.type)
  }
})

test("gear is bought one piece to a line, because the server gives a single piece for a line that asks for more", async () => {
  const { state, session, sent, locale, assets } = game()
  state.apply({ type: "parameter", values: { zeny: 1000000 } })
  const shop = createShop({ state, locale, assets, session })
  state.apply({ type: "shopBuy", items: [{ id: 501, price: 50, discount: 50, kind: 0 }, { id: 1201, price: 50, discount: 50, kind: 5 }] })
  await drawn()
  await put(shop, "Item 501", 3)
  await put(shop, "Item 1201", 2)
  button(shop, ui.shop.confirmBuy).click()
  await drawn()
  assert.deepEqual(sent, [["shopBuy", [{ id: 501, amount: 3 }, { id: 1201, amount: 1 }, { id: 1201, amount: 1 }]]])

  // No more of it than a bag has room for.
  await put(shop, "Item 1201", 5000)
  button(shop, ui.shop.confirmBuy).click()
  await drawn()
  assert.equal(sent[1][1].length, 100)

  state.apply({ type: "cashShopList", cashPoints: 1000, kafraPoints: 0, items: [{ id: 2201, price: 10, discount: 10, kind: 4 }] })
  await drawn()
  await put(shop, "Item 2201", 2)
  button(shop, ui.shop.confirmBuy).click()
  assert.deepEqual(sent[2], ["cashShopBuy", 0, [{ id: 2201, amount: 1 }, { id: 2201, amount: 1 }]])

  state.apply({ type: "marketShopList", items: [{ id: 1201, kind: 5, price: 50, qty: 2 }] })
  await drawn()
  await put(shop, "Item 1201", 2)
  button(shop, ui.shop.confirmBuy).click()
  assert.deepEqual(sent[3], ["marketShopBuy", [{ id: 1201, amount: 1 }, { id: 1201, amount: 1 }]])
})

test("a shop left with things in the basket does not put them in the next one", async () => {
  const { state, session, sent, locale, assets } = game()
  state.apply({ type: "parameter", values: { zeny: 1000000 } })
  const shop = createShop({ state, locale, assets, session })
  // Opened by a script, or a Cash Shop: neither asks first whether to buy or to sell.
  const offer = id => ({ type: "shopBuy", items: [{ id, price: 50, discount: 50, kind: 0 }] })
  state.apply(offer(501))
  await drawn()
  await put(shop, "Item 501", 3)
  shop.close()
  state.apply(offer(502))
  await drawn()
  assert.equal(button(shop, ui.shop.confirmBuy).disabled, true, "nothing is in the basket yet")
  await put(shop, "Item 502", 1)
  button(shop, ui.shop.confirmBuy).click()
  assert.deepEqual(sent, [["shopClose"], ["shopBuy", [{ id: 502, amount: 1 }]]])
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

test("a card that fits nothing in the bag still opens its window, which says what to take off", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { state, session, sent, locale, assets } = game()
  const places = { 4001: ["Right Hand"], 1202: ["Right Hand"], 2302: ["Armor"] }
  locale.item = id => ({ id, name: `Item ${id}`, slots: { 1202: 3, 2302: 1 }[id] ?? 0, locations: places[id] })
  state.items.set(7, { index: 7, id: 4001, count: 1, kind: 6 })
  state.items.set(6, { index: 6, id: 2302, count: 1, kind: 4, equipped: 16 })
  state.items.set(8, { index: 8, id: 1202, count: 1, kind: 5, equipped: 2 })
  const { createCardCompoundWindow } = await import("../ui/inventory.mjs")
  const win = createCardCompoundWindow({ state, locale, assets, session })
  state.startCardCompound(7)
  assert.equal(win.isOpen, false, "the server is still asked")
  t.mock.timers.tick(1000)
  for (let i = 0; i < 5; i++) await Promise.resolve()
  assert.ok(win.isOpen)
  assert.equal(win.root.querySelectorAll("button").filter(node => node.textContent === "Take off").length, 1, "only the weapon: the card does not go on armor")
  button(win, "Take off").click()
  assert.deepEqual(sent, [["unequip", 8]])

  // With the window open, another card waits for its own list instead of closing the question.
  state.items.set(9, { index: 9, id: 4002, count: 1, kind: 6 })
  state.startCardCompound(9)
  assert.equal(state.cardCompound?.cardIndex, 9)
})

test("a redraw gives the text cursor back to the field that was typed in", async () => {
  const { keepFocus } = await import("../ui/dom.mjs")
  const field = (name, own = {}) => ({ name, isConnected: true, focused: 0, focus() { this.focused++; document.activeElement = this }, setSelectionRange(from, to) { this.range = [from, to] }, ...own })
  let fields = []
  const page = { contains: node => fields.includes(node), querySelectorAll: () => fields }
  const old = field("title", { selectionStart: 3, selectionEnd: 5 })
  const fresh = field("title"), other = field("text")
  fields = [old]
  document.activeElement = old
  keepFocus(page, () => { old.isConnected = false; document.activeElement = document.body; fields = [other, fresh] })
  assert.equal(document.activeElement, fresh)
  assert.deepEqual(fresh.range, [3, 5])

  // Nothing is taken from a field elsewhere on the page.
  const chat = field("chat")
  document.activeElement = chat
  keepFocus(page, () => {})
  assert.equal(document.activeElement, chat)
  delete document.activeElement
})
