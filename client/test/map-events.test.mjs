import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { decodeMapPacket, text } from "../map-events.mjs"
import { PacketStream, chatMessage, lengths } from "../protocol.mjs"

// A real rAthena session start (PACKETVER 20220406) for a fresh Novice standing in Prontera.
const capture = new Uint8Array(readFileSync(new URL("./fixtures/map-login.bin", import.meta.url)))
const events = []
for (const frame of new PacketStream(lengths.map).push(capture)) {
  const event = decodeMapPacket(frame.id, frame.bytes)
  if (event) events.push(event)
}
const of = type => events.filter(event => event.type === type)

test("a session start decodes to the same game state the server reported", () => {
  assert.equal(of("changeMap")[0].map, "prontera.gat")
  const stats = Object.assign({}, ...of("stats"))
  assert.equal(stats.statusPoints, 48)
  assert.equal(stats.str, 1)
  assert.equal(stats.costs.str, 2)
  assert.equal(Object.assign({}, ...of("parameter").map(event => event.values)).maxSp > 0, true)
  assert.match(of("chat")[1].text, /^Welcome to rAthena/)
})

test("inventory and equipment lists keep ids, kinds and equip locations", () => {
  const [normal, equip] = of("inventoryItems")
  assert.equal(normal.equip, false)
  assert.equal(normal.items.length, 1)
  assert.equal(equip.equip, true)
  assert.deepEqual(equip.items.map(item => [item.id, item.location]), [[1201, 2], [2301, 16]])
})

test("the skill list names skills by their AEGIS name and flags the ones that can be raised", () => {
  const [{ skills }] = of("skills")
  assert.deepEqual(skills.map(skill => [skill.id, skill.name, skill.level]), [[1, "NV_BASIC", 0]])
})

test("nearby NPCs are decoded with their view ids and positions", () => {
  const npcs = of("entity")
  assert.equal(npcs.length, 7)
  assert.ok(npcs.every(npc => npc.kind === 6 && !npc.walking))
  const guide = npcs.find(npc => npc.name === "Guide#01prontera")
  assert.deepEqual(guide.to, { x: 154, y: 187 })
  assert.equal(guide.job, 105)
})

test("server text is read as a single-byte code page, not UTF-8", () => {
  assert.equal(text(Uint8Array.of(0x43, 0x61, 0x66, 0xe9, 0)), "Café")
  const request = chatMessage("Tester", "Hi")
  assert.equal(request[0], 0xf3)
  assert.equal(new DataView(request.buffer).getUint16(2, true), request.length)
})

test("the quest list carries ids, state and hunting progress", () => {
  // The quest packet a real rAthena sent for quest 1100 with 7 of 20 Zerom hunted.
  const bytes = Uint8Array.from(Buffer.from(
    "f8094300010000004c04000001000000000000000001" + "00e0c810000c0000009a04000000000000070014005a65726f6d" + "00".repeat(19), "hex"))
  const event = decodeMapPacket(0x09f8, bytes)
  assert.equal(event.type, "quests")
  assert.deepEqual(event.quests, [{ id: 1100, active: true, expires: 0, objectives: [{ monster: "Zerom", count: 7, max: 20 }] }])
  assert.deepEqual(decodeMapPacket(0x02b4, Uint8Array.of(0xb4, 0x02, 0xe9, 0x03, 0, 0)), { type: "questRemoved", id: 1001 })
})

test("equip and unequip results carry the item index and the slot it moved to", () => {
  assert.deepEqual(decodeMapPacket(0x0999, Uint8Array.of(0x99, 0x09, 2, 0, 2, 0, 0, 0, 0, 0, 0)), { type: "equipResult", index: 2, location: 2, ok: true })
  assert.deepEqual(decodeMapPacket(0x099a, Uint8Array.of(0x9a, 0x09, 2, 0, 2, 0, 0, 0, 1)), { type: "unequipResult", index: 2, location: 2, ok: false })
})

test("every kind of numbered server message is framed and decoded, with its value or skill", () => {
  // 0x0291 is the one a real rAthena sent when an NPC was clicked during another conversation (message 1923).
  const packets = [
    [0x0291, [0x91, 0x02, 0x83, 0x07]],
    [0x09cd, [0xcd, 0x09, 0x74, 0x01, 0xff, 0x00, 0x00, 0x00]],
    [0x07e2, [0xe2, 0x07, 0x46, 0x07, 0x07, 0x00, 0x00, 0x00]],
    [0x07e6, [0xe6, 0x07, 0xbe, 0x09, 0x26, 0x06, 0x00, 0x00]],
  ]
  const frames = [...new PacketStream(lengths.map).push(Uint8Array.from(packets.flatMap(([, bytes]) => bytes)))]
  assert.deepEqual(frames.map(frame => frame.id), packets.map(([id]) => id))
  assert.deepEqual(frames.map(frame => decodeMapPacket(frame.id, frame.bytes)), [
    { type: "clientMessage", id: 1923 },
    { type: "clientMessage", id: 372 },
    { type: "clientMessage", id: 1862, value: 7 },
    { type: "clientMessage", id: 1574, skill: 2494 },
  ])
})

test("the notice that an item was used says who used it", () => {
  // ZC_USE_ITEM_ACK: index 4 (+2), item 501, account 2000002, 3 left, worked.
  const bytes = Uint8Array.of(0xc8, 0x01, 0x06, 0x00, 0xf5, 0x01, 0x00, 0x00, 0x82, 0x84, 0x1e, 0x00, 0x03, 0x00, 0x01)
  assert.equal(lengths.map.get(0x01c8), bytes.length)
  assert.deepEqual(decodeMapPacket(0x01c8, bytes), { type: "itemUsed", index: 6, id: 501, user: 2000002, remaining: 3, ok: true })
})
