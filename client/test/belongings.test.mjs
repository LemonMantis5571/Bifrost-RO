// What the chat says of the character's items (client/game/belongings.mjs), always by their names, which the client may
// have to fetch first.
import assert from "node:assert/strict"
import { test } from "node:test"
import { parts, turn } from "./support/parts.mjs"

const { createBelongings } = await import("../game/belongings.mjs")
const { decodeMapPacket } = await import("../map-events.mjs")
const { lengths } = await import("../protocol.mjs")
const { ui } = await import("../strings.mjs")

function game() {
  const pictures = []
  const made = parts({ obtained: { show: item => pictures.push(item), hide: () => pictures.push(undefined) } })
  // An item has a name only once it was prepared, as in the game.
  const known = new Set()
  Object.assign(made.parts.locale, {
    prepareItems: async ids => { for (const id of ids) known.add(id) },
    item: id => ({ id, name: known.has(id) ? `Item ${id}` : `Item #${id}`, icon: `item/${id}.bmp` }),
  })
  made.parts.nameOf = id => made.parts.locale.item(id).name
  const hears = createBelongings(made.parts)
  return { ...made, pictures, hear: event => hears[event.type]?.(event) }
}

test("a found item is named with how many, but not while the storages are being tidied", async () => {
  const { parts: made, told, pictures, hear } = game()
  const event = { type: "itemAdded", item: { index: 2, id: 909, count: 3, refine: 0, cards: [] } }
  hear(event)
  await turn()
  assert.deepEqual(told, [ui.combat.obtained("Item 909", 3)])
  assert.deepEqual(pictures, [{ name: "Item 909", count: 3, picture: "item/909.bmp" }], "and shown with its picture")
  made.game.tidying = { stop: false }
  hear(event)
  await turn()
  assert.equal(told.length, 1)
  assert.equal(pictures.length, 1)
  hear({ type: "leftGame" })
  assert.equal(pictures.at(-1), undefined, "the next character does not see what this one found")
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

test("Weapon Repair says whether the item was mended", () => {
  const { told, hear } = game()
  assert.equal(lengths.map.get(0x01fe), 5)
  for (const result of [0, 1]) hear(decodeMapPacket(0x01fe, Uint8Array.of(0xfe, 0x01, 4, 0, result)))
  assert.deepEqual(told, [ui.notices.repaired, ui.notices.repairFailed])
})

test("a rented item says how long it stays, and that it is gone", async () => {
  const { told, hear } = game()
  const numbers = (id, size, fill) => {
    const bytes = new Uint8Array(size), data = new DataView(bytes.buffer)
    data.setUint16(0, id, true)
    fill(data)
    assert.equal(lengths.map.get(id), size)
    return decodeMapPacket(id, bytes)
  }
  for (const seconds of [7 * 86400, 86400 + 3600, 3660, 120, 59]) {
    hear(numbers(0x0298, 10, data => { data.setUint32(2, 5137, true); data.setUint32(6, seconds, true) }))
  }
  hear(numbers(0x0299, 8, data => { data.setUint16(2, 4, true); data.setUint32(4, 5137, true) }))
  await turn()
  assert.deepEqual(told, [
    "Your rented Item 5137 will disappear in 7 days.", "Your rented Item 5137 will disappear in 1 day and 1 hour.",
    "Your rented Item 5137 will disappear in 1 hour and 1 minute.", "Your rented Item 5137 will disappear in 2 minutes.",
    "Your rented Item 5137 will disappear in 59 seconds.", ui.notices.rentalEnded("Item 5137"),
  ])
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

test("what a party member picks up is told with its refine, and not yet identified gear stays a secret", async () => {
  const { state, told, hear } = game()
  assert.equal(lengths.map.get(0x0b67), 33)
  // ZC_ITEM_PICKUP_PARTY as clif_party_show_picker writes it.
  const pickUp = (accountId, { identified = 1, refine = 0 } = {}) => {
    const bytes = new Uint8Array(33), data = new DataView(bytes.buffer)
    data.setUint16(0, 0x0b67, true)
    data.setUint32(2, accountId, true)
    data.setUint32(6, 1201, true)
    bytes[10] = identified
    data.setUint32(12, 4001, true)
    data.setUint16(28, 2, true)
    bytes[30] = 5
    bytes[31] = refine
    return decodeMapPacket(0x0b67, bytes)
  }
  assert.deepEqual(pickUp(7, { refine: 7 }), {
    type: "partyPickUp", accountId: 7, item: { id: 1201, identified: true, damaged: false, cards: [4001, 0, 0, 0], location: 2, kind: 5, refine: 7 },
  })
  hear(pickUp(7))
  await turn()
  assert.deepEqual(told, [], "nobody of that number is in the party")
  state.apply({ type: "party", name: "Porings", members: [{ accountId: 2000001, name: "Me" }, { accountId: 7, name: "Bob" }] })
  hear(pickUp(7, { refine: 7 }))
  hear(pickUp(7, { identified: 0 }))
  await turn()
  assert.deepEqual(told, [ui.party.pickedUp("Bob", "+7 Item 1201"), ui.party.pickedUp("Bob", ui.tooltip.unidentified)])
})
