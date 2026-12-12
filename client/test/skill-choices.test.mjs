// Skills that ask the player to choose: Auto Spell, Weapon Refine, Weapon Repair, Change Cart (and the cart
// it shows) and the Star Gladiator's Feeling and Hatred. The packets are laid out as rAthena's clif.cpp writes and reads them at
// PACKETVER 20220406 (clif_autospell, clif_item_refine_list, clif_item_repair_list, clif_feel_req,
// clif_starskill and the matching clif_parse_ functions). The bytes are built by hand.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, changeCart, lengths, refineWeapon, repairItem, smithClose, smithRefine, smithSelect, saveStarPlace, selectAutoSpell } from "../protocol.mjs"
import { cartSprite } from "../render/look.mjs"

function frame(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  fill(data, bytes)
  return bytes
}

const autoSpells = (...skills) => frame(0x0afb, 4 + 4 * skills.length, data => {
  data.setUint16(2, 4 + 4 * skills.length, true)
  skills.forEach((id, n) => data.setUint32(4 + 4 * n, id, true))
})

// One entry per item: [index, item id, refine], at the entry size of each list.
const itemList = (id, size, refineAt, ...items) => frame(id, 4 + size * items.length, (data, bytes) => {
  data.setUint16(2, 4 + size * items.length, true)
  items.forEach(([index, itemId, refine], n) => {
    const at = 4 + size * n
    data.setInt16(at, index, true)
    data.setUint32(at + 2, itemId, true)
    data.setUint32(at + (refineAt === 6 ? 7 : 6), 4001, true) // a card, which is not read
    bytes[at + refineAt] = refine
  })
})

test("Auto Spell's list of spells decodes, and the choice goes back as a 4-byte skill id", () => {
  assert.deepEqual(decodeMapPacket(0x0afb, autoSpells(11, 14, 19)), { type: "autoSpellList", skills: [11, 14, 19] })
  assert.deepEqual([...selectAutoSpell(19)], [0xce, 0x01, 19, 0, 0, 0])
})

test("Weapon Refine's and Weapon Repair's item lists decode, and each choice goes back as rAthena reads it", () => {
  const refine = decodeMapPacket(0x0221, itemList(0x0221, 23, 6, [5, 1201, 4], [9, 1501, 0]))
  assert.deepEqual(refine, { type: "refineList", items: [{ index: 5, id: 1201, refine: 4 }, { index: 9, id: 1501, refine: 0 }] })
  assert.deepEqual([...refineWeapon(5)], [0x22, 0x02, 5, 0, 0, 0])

  const repair = decodeMapPacket(0x0b65, itemList(0x0b65, 24, 22, [3, 2301, 7]))
  assert.deepEqual(repair, { type: "repairList", items: [{ index: 3, id: 2301, refine: 7 }] })
  const reply = repairItem(repair.items[0])
  const data = new DataView(reply.buffer)
  assert.equal(reply.length, 26)
  assert.deepEqual([data.getUint16(0, true), data.getInt16(2, true), data.getUint32(4, true), reply[24]], [0x0b66, 3, 2301, 7])
})

test("Change Cart and the Star Gladiator's places are written as rAthena's packet table reads them", () => {
  assert.deepEqual([...changeCart(3)], [0xaf, 0x01, 3, 0])
  assert.deepEqual([...saveStarPlace(1)], [0x54, 0x02, 1])
})

test("the Star Gladiator's question and messages decode with the map, job or monster they name", () => {
  assert.deepEqual(decodeMapPacket(0x0253, Uint8Array.of(0x53, 0x02, 2)), { type: "starPlaceAsk", star: 2 })
  const star = frame(0x020e, 32, (data, bytes) => {
    bytes.set(new TextEncoder().encode("Poring"), 2)
    data.setUint32(26, 1002, true)
    bytes[30] = 1
    bytes[31] = 10
  })
  assert.deepEqual(decodeMapPacket(0x020e, star), { type: "starSkill", name: "Poring", monster: 1002, star: 1, result: 10 })
})

test("the lists and the star messages are framed at rAthena's lengths", () => {
  const stream = Uint8Array.from([
    ...autoSpells(11), ...itemList(0x0221, 23, 6, [5, 1201, 4]), ...itemList(0x0b65, 24, 22, [3, 2301, 7]),
    0x53, 0x02, 0, ...frame(0x020e, 32, () => {}),
  ])
  const frames = [...new PacketStream(lengths.map).push(stream)]
  assert.deepEqual(frames.map(f => [f.id, f.bytes.length]), [[0x0afb, 8], [0x0221, 27], [0x0b65, 28], [0x0253, 3], [0x020e, 32]])
})

test("a merchant's cart type arrives as the Push Cart status's first value", () => {
  // ZC_EFST_SET_ENTER: account 2000003 comes into sight pushing cart 4 (EFST_ON_PUSH_CART, 673).
  const arrives = frame(0x0984, 28, data => {
    data.setUint32(2, 2000003, true)
    data.setUint16(6, 673, true)
    data.setUint32(8, 9999, true)
    data.setUint32(12, 9999, true)
    data.setInt32(16, 4, true)
  })
  assert.equal(decodeMapPacket(0x0984, arrives).value, 4)
  // ZC_MSG_STATE_CHANGE3: the character's own cart becomes cart 2.
  const changes = frame(0x0983, 29, (data, bytes) => {
    data.setUint16(2, 673, true)
    data.setUint32(4, 2000001, true)
    bytes[8] = 1
    data.setInt32(17, 2, true)
  })
  assert.deepEqual([decodeMapPacket(0x0983, changes).status, decodeMapPacket(0x0983, changes).value], [673, 2])
})

test("each cart type is drawn from the install's cart sprites, a baby's and a Super Novice's from their own", () => {
  const korean = (...points) => String.fromCodePoint(...points)
  const folder = korean(0xc774, 0xd329, 0xd2b8), cart = korean(0xc190, 0xc218, 0xb808), baby = korean(0xbca0, 0xc774, 0xbe44)
  const superNovice = korean(0xc288, 0xb178)
  assert.equal(cartSprite(0, 5), undefined)
  assert.deepEqual(cartSprite(1, 5), { sprite: `${folder}/${cart}` })
  assert.deepEqual(cartSprite(5, 10), { sprite: `${folder}/${cart}4` })
  assert.deepEqual(cartSprite(2, 4028), { sprite: `${folder}/${cart}1`, act: `${folder}/${baby}${cart}1` })
  assert.deepEqual(cartSprite(7, 4041), { sprite: `${folder}/${cart}6${baby}` })
  assert.deepEqual(cartSprite(3, 23), { sprite: `${folder}/${superNovice}${cart}` })
  assert.deepEqual(cartSprite(1, 4045), { sprite: `${folder}/${superNovice}${cart}`, act: `${folder}/${baby}${superNovice}${cart}` })
})

test("Weapon Refine's outcome decodes with the weapon it was for", () => {
  const bytes = frame(0x0223, 10, data => { data.setUint32(2, 1, true); data.setUint32(6, 1201, true) })
  assert.deepEqual(decodeMapPacket(0x0223, bytes), { type: "refineResult", result: 1, itemId: 1201 })
})

test("the NPC refiners quote four-byte material ids, prices and chances for the selected inventory index", () => {
  const bytes = frame(0x0aa2, 25, data => {
    data.setUint16(2, 25, true)
    data.setUint16(4, 23, true)
    data.setUint32(7, 985, true)
    data.setUint8(11, 100)
    data.setInt32(12, 2000, true)
    data.setUint32(16, 70000, true)
    data.setUint8(20, 90)
    data.setInt32(21, 3000, true)
  })
  assert.deepEqual(decodeMapPacket(0x0aa0, Uint8Array.of(160, 10)), { type: "smithOpen" })
  assert.deepEqual(decodeMapPacket(0x0aa2, bytes), { type: "smithMaterials", index: 23, materials: [
    { id: 985, chance: 100, price: 2000 }, { id: 70000, chance: 90, price: 3000 },
  ] })
  assert.deepEqual([...smithSelect(23)], [161, 10, 23, 0])
  assert.deepEqual([...smithRefine(23, 985)], [163, 10, 23, 0, 217, 3, 0, 0, 0])
  assert.deepEqual([...smithClose()], [164, 10])
  assert.deepEqual(decodeMapPacket(0x0188, Uint8Array.of(136, 1, 0, 0, 23, 0, 4, 0)),
    { type: "smithResult", index: 23, ok: true, refine: 4 })
})
