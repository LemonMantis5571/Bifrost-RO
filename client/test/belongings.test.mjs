// What the chat says of the character's items (client/game/belongings.mjs), always by their names, which the client may
// have to fetch first.
import assert from "node:assert/strict"
import { test } from "node:test"
import { parts, turn } from "./support/parts.mjs"

const { createBelongings } = await import("../game/belongings.mjs")
const { ui } = await import("../strings.mjs")

function game() {
  const made = parts()
  // An item has a name only once it was prepared, as in the game.
  const known = new Set()
  Object.assign(made.parts.locale, {
    prepareItems: async ids => { for (const id of ids) known.add(id) },
    item: id => ({ id, name: known.has(id) ? `Item ${id}` : `Item #${id}` }),
  })
  made.parts.nameOf = id => made.parts.locale.item(id).name
  const hears = createBelongings(made.parts)
  return { ...made, hear: event => hears[event.type]?.(event) }
}

test("a found item is named with how many, but not while the storages are being tidied", async () => {
  const { parts: made, told, hear } = game()
  const event = { type: "itemAdded", item: { index: 2, id: 909, count: 3, refine: 0, cards: [] } }
  hear(event)
  await turn()
  assert.deepEqual(told, [ui.combat.obtained("Item 909", 3)])
  made.game.tidying = { stop: false }
  hear(event)
  await turn()
  assert.equal(told.length, 1)
})

test("the MVP's reward is named, or said to be missing", async () => {
  const { told, hear } = game()
  hear({ type: "mvpItem", itemId: 607 })
  await turn()
  hear({ type: "mvpNoItem" })
  assert.deepEqual(told, [ui.notices.mvpItem("Item 607"), ui.notices.mvpNoItem])
})

test("damaged gear is named by where it is worn, and is some gear when the client does not know which", async () => {
  const { state, told, hear } = game()
  state.items.set(3, { index: 3, id: 1101, count: 1, equipped: 2 })
  hear({ type: "equipDamaged", location: 2 })
  await turn()
  hear({ type: "equipDamaged", location: 16 })
  assert.deepEqual(told, [ui.notices.equipDamaged("Item 1101"), ui.notices.equipDamagedSome])
})

test("a card put into gear is told with both names; one that failed says so and makes no sound", async () => {
  const { state, told, sounds, hear } = game()
  state.items.set(3, { index: 3, id: 1101, count: 1, equipped: 0, refine: 0, cards: [4001, 0, 0, 0] })
  hear({ type: "cardCompounded", ok: false })
  assert.deepEqual([told, sounds], [[ui.inventory.compoundFailed], []])
  hear({ type: "cardCompounded", ok: true, equipIndex: 3, cardIndex: 4 })
  await turn()
  assert.equal(told.length, 2)
  assert.match(told[1], /Item 4001/)
  assert.match(told[1], /Item 1101/)
  assert.equal(sounds.length, 1)
})

test("a shop closes after a sale and stays open after a purchase or a refusal", () => {
  const { opened, told, hear } = game()
  hear({ type: "shopResult", action: "buy", result: 0 })
  hear({ type: "shopResult", action: "sell", result: 1 })
  hear({ type: "shopResult", action: "sell", result: 0 })
  assert.deepEqual(opened, [["shop", "renew"], ["shop", "renew"], ["shop", "close"]])
  assert.deepEqual(told, [ui.shop.buyResults[0], ui.shop.sellFailed, ui.shop.sold])
})
