import assert from "node:assert/strict"
import test from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { mapPacketLengths } from "../map-packets.mjs"
import { cartPut, cartTake, vendingBrowse, vendingBuy, vendingCancel, vendingClose, vendingOpen } from "../protocol.mjs"
import { GameState } from "../state.mjs"

const ascii = text => [...text].map(character => character.charCodeAt(0))
const u16 = value => [value & 0xff, value >> 8]
const u32 = value => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, value >>> 24]
const zeros = count => new Array(count).fill(0)
const packet = (id, body, variable = false) => Uint8Array.from([...u16(id), ...(variable ? u16(body.length + 4) : []), ...body])

test("cart and vending requests use the 20220406 layouts", () => {
  assert.deepEqual([...cartPut(7, 30)], [0x26, 0x01, 7, 0, 30, 0, 0, 0])
  assert.deepEqual([...cartTake(3, 2)], [0x27, 0x01, 3, 0, 2, 0, 0, 0])
  const shop = vendingOpen("Cheap Jellopy", [{ index: 2, amount: 50, price: 10 }, { index: 4, amount: 1, price: 1000 }])
  assert.equal(shop.length, 85 + 16)
  assert.deepEqual([...shop.subarray(0, 4)], [0xb2, 0x01, ...u16(101)])
  assert.equal(String.fromCharCode(...shop.subarray(4, 17)), "Cheap Jellopy")
  assert.equal(shop[84], 1)
  assert.deepEqual([...shop.subarray(85)], [2, 0, 50, 0, ...u32(10), 4, 0, 1, 0, ...u32(1000)])
  assert.deepEqual([...vendingCancel()], [0xb2, 0x01, 85, 0, ...zeros(81)])
  assert.deepEqual([...vendingClose()], [0x2e, 0x01])
  assert.deepEqual([...vendingBrowse(2000397)], [0x30, 0x01, ...u32(2000397)])
  assert.deepEqual([...vendingBuy(2000397, 1, [{ index: 2, amount: 5 }])], [0x01, 0x08, 16, 0, ...u32(2000397), ...u32(1), 5, 0, 2, 0])
})

test("the map server's cart and vending packets are decoded, and their lengths known", () => {
  const lengths = { 0x0121: 14, 0x0125: 8, 0x012b: 2, 0x012c: 3, 0x012d: 4, 0x0131: 86, 0x0132: 6, 0x0135: 7, 0x09e5: 18, 0x0a28: 3, 0x0b3d: -1, 0x0b40: -1, 0x0b45: 58 }
  for (const [id, length] of Object.entries(lengths)) assert.equal(mapPacketLengths.get(Number(id)), length)
  assert.deepEqual(decodeMapPacket(0x0121, packet(0x0121, [...u16(3), ...u16(100), ...u32(2400), ...u32(80000)])),
    { type: "cartInfo", count: 3, max: 100, weight: 2400, maxWeight: 80000 })
  const added = decodeMapPacket(0x0b45, packet(0x0b45, [...u16(2), ...u32(60), ...u32(909), 3, 1, 0, ...zeros(16), ...zeros(25), 0, 0]))
  assert.deepEqual(added.item, { index: 2, count: 60, id: 909, kind: 3, identified: true, damaged: false, cards: [0, 0, 0, 0], refine: 0, equipped: 0, location: 0 })
  assert.deepEqual(decodeMapPacket(0x0125, packet(0x0125, [...u16(2), ...u32(5)])), { type: "cartRemoved", index: 2, amount: 5 })
  assert.deepEqual(decodeMapPacket(0x012c, packet(0x012c, [1])), { type: "cartRefused", result: 1 })
  assert.deepEqual(decodeMapPacket(0x012b, packet(0x012b, [])), { type: "cartOff" })
  assert.deepEqual(decodeMapPacket(0x012d, packet(0x012d, u16(12))), { type: "vendingSetup", slots: 12 })
  const mine = decodeMapPacket(0x0b40, packet(0x0b40, [...u32(2000397), ...u32(10), ...u16(2), ...u16(50), 3, ...u32(909), 1, 0, ...zeros(16), ...zeros(25), 0, 0], true))
  assert.deepEqual(mine.items, [{ price: 10, index: 2, count: 50, kind: 3, id: 909, identified: true, damaged: false, cards: [0, 0, 0, 0], refine: 0 }])
  assert.deepEqual(decodeMapPacket(0x0a28, packet(0x0a28, [1])), { type: "vendingResult", result: 1 })
  assert.deepEqual(decodeMapPacket(0x09e5, packet(0x09e5, [...u16(2), ...u16(5), ...u32(150399), ...u32(0), ...u32(50)])), { type: "vendingSold", index: 2, amount: 5, zeny: 50 })
  assert.deepEqual(decodeMapPacket(0x0131, packet(0x0131, [...u32(2000397), ...ascii("Cheap Jellopy"), ...zeros(80 - 13)])), { type: "vendingSign", owner: 2000397, title: "Cheap Jellopy" })
  assert.deepEqual(decodeMapPacket(0x0132, packet(0x0132, u32(2000397))), { type: "vendingSignGone", owner: 2000397 })
  const goods = decodeMapPacket(0x0b3d, packet(0x0b3d, [...u32(2000397), ...u32(1),
    ...u32(25), ...u16(7), ...u16(2), 0, ...u32(512), 1, 0, ...zeros(16), ...zeros(25), ...u32(0), ...u16(0), 0, 0], true))
  assert.deepEqual(goods, { type: "vendingList", owner: 2000397, shopId: 1, items: [{ price: 25, count: 7, index: 2, kind: 0, id: 512, identified: true, damaged: false, cards: [0, 0, 0, 0], location: 0, refine: 0 }] })
  assert.deepEqual(decodeMapPacket(0x0135, packet(0x0135, [...u16(4), ...u16(1), 4])), { type: "vendingBuyFailed", index: 4, amount: 1, result: 4 })
})

const jellopy = { index: 2, id: 909, kind: 3, count: 60, identified: true }

test("the cart is listed, filled and emptied as the server says", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "inventoryStart", inventory: 1, name: "" })
  state.apply({ type: "inventoryItems", inventory: 1, equip: false, items: [jellopy] })
  state.apply({ type: "inventoryEnd", inventory: 1 })
  state.apply({ type: "cartInfo", count: 1, max: 100, weight: 600, maxWeight: 80000 })
  // A cart's list never touches the bag.
  assert.equal(state.items.size, 0)
  assert.equal(state.cart.items.get(2).count, 60)
  state.apply({ type: "cartAdded", item: { ...jellopy, count: 5 } })
  state.apply({ type: "cartAdded", item: { index: 3, id: 501, kind: 0, count: 20 } })
  state.apply({ type: "cartRemoved", index: 2, amount: 15 })
  state.apply({ type: "cartRemoved", index: 3, amount: 20 })
  assert.deepEqual([...state.cart.items.values()].map(item => [item.index, item.count]), [[2, 50]])
  assert.equal(state.cart.max, 100)
  state.apply({ type: "cartOff" })
  assert.equal(state.cart, undefined)
})

test("a merchant's shop goes from the Vending skill to open, sells and runs out", () => {
  const state = new GameState()
  state.reset(1)
  const details = []
  state.on("vending", detail => detail && details.push(detail))
  state.apply({ type: "vendingSetup", slots: 12 })
  assert.deepEqual(state.vending, { phase: "setup", slots: 12 })
  state.openingShop("Cheap Jellopy")
  state.apply({ type: "vendingOpened", items: [{ ...jellopy, count: 5, price: 10 }] })
  assert.equal(state.vending.title, "Cheap Jellopy")
  state.apply({ type: "vendingResult", result: 0 })
  state.apply({ type: "vendingSold", index: 2, amount: 3, zeny: 30 })
  state.apply({ type: "vendingSold", index: 2, amount: 2, zeny: 20 })
  assert.deepEqual(state.vending.items, [])
  assert.deepEqual(state.vending.sales, [{ id: 909, amount: 3, zeny: 30 }, { id: 909, amount: 2, zeny: 20 }])
  assert.deepEqual(details.map(detail => [detail.type, detail.soldOut]), [["setup", undefined], ["opened", undefined], ["sold", false], ["sold", true]])
  state.stopVending()
  assert.equal(state.vending, undefined)
  state.apply({ type: "vendingSetup", slots: 3 })
  state.apply({ type: "vendingResult", result: 1 })
  assert.equal(state.vending, undefined)
  assert.equal(details.at(-1).type, "failed")
})

test("shops nearby are signed, looked at, and gone with their owner or a new map", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "vendingSign", owner: 9, title: "Apples" })
  state.apply({ type: "vendingList", owner: 9, shopId: 4, items: [{ index: 2, id: 512, count: 7, price: 25 }] })
  assert.deepEqual(state.browsing, { owner: 9, shopId: 4, title: "Apples", items: [{ index: 2, id: 512, count: 7, price: 25 }] })
  state.apply({ type: "vendingSignGone", owner: 9 })
  assert.equal(state.browsing, undefined)
  assert.equal(state.shops.size, 0)
  state.apply({ type: "vendingSign", owner: 10, title: "Potions" })
  state.apply({ type: "vanish", id: 10, reason: 0 })
  assert.equal(state.shops.size, 0)
  state.apply({ type: "vendingSign", owner: 11, title: "Cards" })
  state.apply({ type: "changeMap", map: "payon.gat" })
  assert.equal(state.shops.size, 0)
})
