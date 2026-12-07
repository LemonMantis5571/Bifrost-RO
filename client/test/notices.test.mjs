// Notices the map server sends on its own, combos, weddings, PvP places, battle mode and the World Map. The
// packets are built by hand as rAthena's clif.cpp writes them at PACKETVER 20220406 (clif_skill_teleportmessage,
// clif_item_damaged, clif_combo_delay, clif_bladestop, clif_wedding_effect, clif_divorced, clif_class_change,
// clif_changeoption2, clif_gospel_info, clif_mvp_noitem and clif_pvpset).
import assert from "node:assert/strict"
import { test } from "node:test"
import { comboGraceMs, createComboGate, nextInCombo } from "../combos.mjs"
import { battleKeys, createKeys } from "../keys.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, doridori, lengths, setFavorite } from "../protocol.mjs"
import { boxStyle, placeLine } from "../ui/worldmap.mjs"

function frame(id, size, fill = () => {}) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  fill(data, bytes)
  return bytes
}

const frames = [
  frame(0x0189, 4, data => data.setUint16(2, 2, true)),
  frame(0x02bb, 8, data => { data.setUint16(2, 0x0002, true); data.setUint32(4, 2000009, true) }),
  frame(0x01d2, 10, data => { data.setUint32(2, 2000009, true); data.setUint32(6, 640, true) }),
  frame(0x01d1, 14, data => { data.setUint32(2, 2000009, true); data.setUint32(6, 110000001, true); data.setUint32(10, 1, true) }),
  frame(0x01ea, 6, data => data.setUint32(2, 2000009, true)),
  frame(0x0205, 26, (data, bytes) => bytes.set(new TextEncoder().encode("Freya"), 2)),
  frame(0x01b0, 11, data => { data.setUint32(2, 110000001, true); data.setUint32(7, 1002, true) }),
  frame(0x028a, 18, data => { data.setUint32(2, 110000001, true); data.setInt32(6, 0x0002, true); data.setUint32(10, 30, true) }),
  frame(0x0215, 6, data => data.setUint32(2, 0x17, true)),
  frame(0x010d, 2),
  frame(0x019a, 14, data => { data.setUint32(2, 2000009, true); data.setUint32(6, 3, true); data.setUint32(10, 10, true) }),
]

test("the map server's notices decode with what they carry", () => {
  const events = frames.map(bytes => decodeMapPacket(bytes[0] | (bytes[1] << 8), bytes))
  assert.deepEqual(events, [
    { type: "mapRefused", reason: 2 },
    { type: "equipDamaged", location: 0x0002, id: 2000009 },
    { type: "comboDelay", id: 2000009, delay: 640 },
    { type: "bladeStop", source: 2000009, target: 110000001, active: true },
    { type: "wedding", id: 2000009 },
    { type: "divorced", name: "Freya" },
    { type: "spriteChange", id: 110000001, job: 1002 },
    { type: "optionChange", id: 110000001, option: 0x0002 },
    { type: "skillMessage", message: 0x17 },
    { type: "mvpNoItem" },
    { type: "pvpRank", id: 2000009, rank: 3, total: 10 },
  ])
})

test("the notices are framed at rAthena's lengths", () => {
  const stream = new PacketStream(lengths.map)
  const all = Uint8Array.from(frames.flatMap(bytes => [...bytes]))
  assert.deepEqual([...stream.push(all)].map(f => [f.id, f.bytes.length]), frames.map(bytes => [bytes[0] | (bytes[1] << 8), bytes.length]))
})

test("a combo window marks the skills that may follow the last one, as Pre-Renewal rAthena allows", () => {
  assert.deepEqual(nextInCombo(263), [272]) // Triple Attack -> Chain Combo
  assert.deepEqual(nextInCombo(272), [273]) // Chain Combo -> Combo Finish
  assert.deepEqual(nextInCombo(273), [370, 371, 271]) // Combo Finish -> Tiger Knuckle Fist, Chain Crush Combo, Asura Strike
  assert.deepEqual(nextInCombo(371), [271, 370]) // Chain Crush Combo -> Asura Strike, Tiger Knuckle Fist
  assert.deepEqual(nextInCombo(5), [])
})

test("battle mode lends Q to O and A to L to skill bar rows 3 and 4, and the player's own keys win", () => {
  const saved = new Map()
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const keys = createKeys({ storage })
  const press = (code, extra = {}) => keys.actionFor({ key: code.slice(-1).toLowerCase(), code, ...extra })
  assert.equal(press("KeyQ"), undefined)
  assert.equal(keys.setBattleMode(true), true)
  assert.equal(press("KeyQ"), "slot19")
  assert.equal(press("KeyL"), "slot36")
  assert.equal(press("KeyE", { altKey: true }), "inventory")
  assert.equal(keys.get("slot19"), "Q")
  keys.set("sit", "W")
  assert.equal(press("KeyW"), "sit")
  assert.equal(keys.get("slot20"), "")
  assert.equal(battleKeys.A, "slot28")
  keys.setBattleMode(false)
  assert.equal(press("KeyQ"), undefined)
  assert.equal(keys.get("slot19"), "")
})

test("the World Map places a box by its share of the picture and names a place with its levels", () => {
  assert.deepEqual(boxStyle([640, 512, 1280, 1024], 1280, 1024), { left: "50.000%", top: "50.000%", width: "50.000%", height: "50.000%" })
  assert.equal(placeLine("Prontera Field", "1"), "Prontera Field (Lv. 1)")
  assert.equal(placeLine("Prontera", ""), "Prontera")
})

test("an item moves to the favorites and back as rAthena's CZ_INVENTORY_TAB and ZC_INVENTORY_TAB write it", () => {
  // rAthena answers 0 for an item now among the favorites and 1 for one back on its normal tab.
  assert.deepEqual(decodeMapPacket(0x0908, frame(0x0908, 5, data => data.setUint16(2, 7, true))), { type: "favoriteItem", index: 7, favorite: true })
  assert.deepEqual(decodeMapPacket(0x0908, frame(0x0908, 5, (data, bytes) => { data.setUint16(2, 7, true); bytes[4] = 1 })), { type: "favoriteItem", index: 7, favorite: false })
  assert.deepEqual([...setFavorite(7, true)], [0x07, 0x09, 7, 0, 0])
  assert.deepEqual([...setFavorite(7, false)], [0x07, 0x09, 7, 0, 1])
  assert.deepEqual([...doridori()], [0xe7, 0x01])
  // The inventory lists carry the same mark in their Flag byte (PlaceETCTab).
  const normal = new Uint8Array(5 + 34)
  new DataView(normal.buffer).setUint16(0, 0x0b09, true)
  new DataView(normal.buffer).setUint16(2, normal.length, true)
  normal[5 + 33] = 0b11
  assert.equal(decodeMapPacket(0x0b09, normal).items[0].favorite, true)
})

test("a follower pressed before the combo window opens is sent when it opens, as rAthena's canact_tick wants", () => {
  let clock = 1000
  const timers = []
  const gate = createComboGate({ now: () => clock, schedule: (run, wait) => timers.push({ run, at: clock + wait }), cancel: () => {} })
  gate.open([272], 364)
  const sent = []
  assert.equal(gate.hold(273, () => sent.push(273)), false) // Combo Finish does not follow Triple Attack
  assert.equal(gate.hold(272, () => sent.push(272)), true)
  assert.deepEqual(timers.map(t => t.at), [1364])
  clock = 1364
  timers[0].run()
  assert.deepEqual(sent, [272])
  assert.equal(gate.hold(272, () => sent.push(272)), false) // the window is open: sent at once by the caller
  assert.equal(comboGraceMs, 300)
})
