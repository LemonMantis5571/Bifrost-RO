import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { decodeMapPacket, text } from "../map-events.mjs"
import { PacketStream, chatMessage, homunRename, inspectEquipment, lengths, makeItem, setShowEquip } from "../protocol.mjs"
import { GameState, statusBadgesFor } from "../state.mjs"
import { createDisplay } from "../display.mjs"
import { bagCount, pickHomunculusStep } from "../homunculus-ai.mjs"
import { skillEffects, specialEffects } from "../skill-effects.mjs"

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

test("a changed map cell is decoded with its place, its new type and its map", () => {
  // Captured from rAthena on prt_fild08: a cell of an Ice Wall as the wall rises and as it ends (ZC_UPDATE_MAPINFO).
  const decode = hex => {
    const [frame] = new PacketStream(lengths.map).push(new Uint8Array(Buffer.from(hex, "hex")))
    return decodeMapPacket(frame.id, frame.bytes)
  }
  const place = { type: "cellChange", x: 170, y: 184, map: "prt_fild08.gat" }
  assert.deepEqual(decode("9201aa00b80005007072745f66696c6430382e6761740000"), { ...place, cellType: 5 })
  assert.deepEqual(decode("9201aa00b80000007072745f66696c6430382e6761740000"), { ...place, cellType: 0 })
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
  // Punctuation outside Latin-1 is sent in its plain form, and any other letter outside it as "?".
  const typed = chatMessage("A", "\u201cIt\u2019s up\u201d \u2014 go\u2026 \u2020")
  assert.equal(String.fromCharCode(...typed.subarray(4, -1)), "A : \"It's up\" - go... ?")
  const request = chatMessage("Tester", "Hi")
  assert.equal(request[0], 0xf3)
  assert.equal(new DataView(request.buffer).getUint16(2, true), request.length)
})

test("announcements drop rAthena's blue and War of Emperium markers, and blue ones stay blue", () => {
  const broadcast = message => {
    const body = [...Buffer.from(message, "latin1"), 0]
    return decodeMapPacket(0x009a, Uint8Array.of(0x9a, 0x00, (body.length + 4) & 0xff, (body.length + 4) >> 8, ...body))
  }
  assert.deepEqual(broadcast("ssssThe [Neuschwanstein] castle is currently unoccupied."),
    { type: "message", channel: "broadcast", text: "The [Neuschwanstein] castle is currently unoccupied." })
  assert.deepEqual(broadcast("blueThe server restarts in 5 minutes."),
    { type: "message", channel: "broadcast", text: "The server restarts in 5 minutes.", blue: true })
  assert.deepEqual(broadcast("Welcome to the event!"), { type: "message", channel: "broadcast", text: "Welcome to the event!" })

  const state = new GameState()
  state.apply(broadcast("blueThe server restarts in 5 minutes."))
  assert.equal(state.chat.at(-1).blue, true)
  assert.equal(state.chat.at(-1).text, "The server restarts in 5 minutes.")
})

test("the quest list carries ids, state and hunting progress", () => {
  // The quest packet a real rAthena sent for quest 1100 with 7 of 20 Zerom hunted.
  const bytes = Uint8Array.from(Buffer.from(
    "f8094300010000004c04000001000000000000000001" + "00e0c810000c0000009a04000000000000070014005a65726f6d" + "00".repeat(19), "hex"))
  const event = decodeMapPacket(0x09f8, bytes)
  assert.equal(event.type, "quests")
  assert.deepEqual(event.quests, [{ id: 1100, active: true, expires: 0, objectives: [{ hunt: 1100000, mob: 1178, monster: "Zerom", count: 7, max: 20 }] }])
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

test("ammo equip (0x013c), cast cancel (0x01b9), and action failure (0x013b) are decoded", () => {
  assert.deepEqual(decodeMapPacket(0x013c, Uint8Array.of(0x3c, 0x01, 5, 0)), { type: "ammoEquipped", index: 5 })
  assert.deepEqual(decodeMapPacket(0x01b9, Uint8Array.of(0xb9, 0x01, 0x01, 0x00, 0x02, 0x00)), { type: "castCancel", id: 0x00020001 })
  assert.deepEqual(decodeMapPacket(0x013b, Uint8Array.of(0x3b, 0x01, 0, 0)), { type: "actionFailure", reason: 0 })
})

test("cutins (0x01b3), spirit spheres (0x01d0/0x01e1/0x08cf), and special effects (0x01f3) are decoded", () => {
  const cutin = new Uint8Array(67)
  cutin[0] = 0xb3; cutin[1] = 0x01
  cutin.set(new TextEncoder().encode("kafra_01"), 2)
  cutin[66] = 2
  assert.equal(lengths.map.get(0x01b3), 67)
  assert.deepEqual(decodeMapPacket(0x01b3, cutin), { type: "cutin", name: "kafra_01", position: 2 })

  assert.equal(lengths.map.get(0x01d0), 8)
  assert.deepEqual(decodeMapPacket(0x01d0, Uint8Array.of(0xd0, 0x01, 0x01, 0x00, 0x02, 0x00, 5, 0)), { type: "spirits", id: 0x00020001, count: 5, kind: "spirit" })

  assert.equal(lengths.map.get(0x01e1), 8)
  assert.deepEqual(decodeMapPacket(0x01e1, Uint8Array.of(0xe1, 0x01, 0x01, 0x00, 0x02, 0x00, 10, 0)), { type: "spirits", id: 0x00020001, count: 10, kind: "coin" })

  assert.equal(lengths.map.get(0x08cf), 10)
  assert.deepEqual(decodeMapPacket(0x08cf, Uint8Array.of(0xcf, 0x08, 0x01, 0x00, 0x02, 0x00, 4, 0, 1, 0)), { type: "spirits", id: 0x00020001, count: 4, kind: "charm", element: 1 })

  assert.equal(lengths.map.get(0x01f3), 10)
  assert.deepEqual(decodeMapPacket(0x01f3, Uint8Array.of(0xf3, 0x01, 0x01, 0x00, 0x02, 0x00, 0x38, 0x01, 0, 0)), { type: "specialEffect", id: 0x00020001, effect: 312 })

  assert.equal(lengths.map.get(0x0229), 15)
  assert.deepEqual(decodeMapPacket(0x0229, Uint8Array.of(0x29, 0x02, 0x01, 0x00, 0x02, 0x00, 2, 0, 1, 0, 4, 0, 0, 0, 0)), { type: "stateChange", id: 0x00020001, opt1: 2, opt2: 1, option: 4 })
})

test("signs and the talkie box have the lengths rAthena sends at this version", () => {
  // A vending or buying shop's sign carries an 80-byte name (MESSAGE_SIZE); the talkie box 21 bytes since 2019-09-04.
  assert.equal(lengths.map.get(0x0131), 86)
  assert.equal(lengths.map.get(0x0814), 86)
  assert.equal(lengths.map.get(0x0191), 27)
  assert.deepEqual(decodeMapPacket(0x0191, Uint8Array.of(0x91, 0x01, 1, 0, 0, 0, ...Array.from("Hello", c => c.charCodeAt(0)), ...new Array(16).fill(0))), { type: "talkieBox", id: 1, text: "Hello" })
})

test("NPC menus retain empty slots so selecting a destination never answers another option", () => {
  const choices = new TextEncoder().encode(":Towns::Dungeons:Goodbye:\0")
  const bytes = new Uint8Array(8 + choices.length)
  const view = new DataView(bytes.buffer)
  view.setUint16(0, 0x00b7, true)
  view.setUint16(2, bytes.length, true)
  view.setUint32(4, 42, true)
  bytes.set(choices, 8)
  assert.deepEqual(decodeMapPacket(0x00b7, bytes).options, ["", "Towns", "", "Dungeons", "Goodbye", ""])
})

test("Sense (0x018c), crafting (0x018d/0x018f), showEquip (0x02da), View Equipment (0x0b37), and Homunculus packets decode and update GameState", () => {
  // 0x018c ZC_MONSTER_INFO (29B)
  const senseBuf = new Uint8Array(29)
  const sv = new DataView(senseBuf.buffer)
  sv.setUint16(0, 0x018c, true)
  sv.setInt16(2, 1002, true) // Poring
  sv.setInt16(4, 1, true)
  sv.setInt16(6, 1, true) // Medium
  sv.setInt32(8, 55, true)
  sv.setInt16(12, 2, true)
  sv.setInt16(14, 3, true) // Plant
  sv.setInt16(16, 5, true)
  sv.setInt16(18, 21, true) // Water 2
  senseBuf[20] = 25; senseBuf[21] = 100; senseBuf[22] = 50; senseBuf[23] = 175
  const senseEvt = decodeMapPacket(0x018c, senseBuf)
  assert.equal(senseEvt.type, "monsterInfo")
  assert.equal(senseEvt.job, 1002)
  assert.equal(senseEvt.hp, 55)
  assert.equal(senseEvt.table.wind, 175)

  // 0x018d ZC_MAKABLEITEMLIST (4 + 16B) and 0x018f ZC_ACK_REQMAKINGITEM (8B)
  const makeBuf = new Uint8Array(20)
  const mv = new DataView(makeBuf.buffer)
  mv.setUint16(0, 0x018d, true); mv.setUint16(2, 20, true)
  mv.setUint32(4, 501, true); mv.setUint32(8, 507, true); mv.setUint32(12, 713, true)
  assert.deepEqual(decodeMapPacket(0x018d, makeBuf), { type: "makableItems", items: [{ itemId: 501, materials: [507, 713, 0] }] })
  const resBuf = new Uint8Array(8)
  const rv = new DataView(resBuf.buffer)
  rv.setUint16(0, 0x018f, true); rv.setInt16(2, 0, true); rv.setUint32(4, 501, true)
  for (const [code, ok] of [[0,true], [1,false], [2,true], [3,false], [4,true], [5,false], [6,true], [7,false], [8,false]]) {
    rv.setInt16(2, code, true)
    assert.deepEqual(decodeMapPacket(0x018f, resBuf), { type: "makingResult", ok, itemId: 501 })
  }

  // 0x0b37 ZC_EQUIPWIN_MICROSCOPE_V7 (47B header + 68B item)
  const inspBuf = new Uint8Array(47 + 68)
  const iv = new DataView(inspBuf.buffer)
  iv.setUint16(0, 0x0b37, true); iv.setUint16(2, inspBuf.length, true)
  inspBuf.set(new TextEncoder().encode("Alice"), 4)
  iv.setInt16(28, 4008, true) // Lord Knight
  iv.setUint16(47, 3, true) // index
  iv.setUint32(49, 1163, true) // Claymore
  iv.setUint32(58, 34, true) // equipped bothHands
  inspBuf[47 + 65] = 7 // refine +7
  const inspEvt = decodeMapPacket(0x0b37, inspBuf)
  assert.equal(inspEvt.type, "inspectEquip")
  assert.equal(inspEvt.name, "Alice")
  assert.equal(inspEvt.job, 4008)
  assert.equal(inspEvt.items.length, 1)
  assert.equal(inspEvt.items[0].id, 1163)
  assert.equal(inspEvt.items[0].refine, 7)

  // Enriched 0x0ba4 ZC_PROPERTY_HOMUN (85B) -> GameState.homunculus
  const hBuf = new Uint8Array(85)
  const hv = new DataView(hBuf.buffer)
  hv.setUint16(0, 0x0ba4, true)
  hBuf.set(new TextEncoder().encode("Amistr"), 2)
  hBuf[26] = 0x04 // alive
  hv.setUint16(27, 45, true) // level
  hv.setUint16(29, 78, true) // hunger
  hv.setUint16(31, 920, true) // intimacy
  hv.setUint16(33, 180, true) // atk
  hv.setUint32(49, 3200, true); hv.setUint32(53, 4000, true)
  hv.setUint16(81, 3, true) // skillPoints
  const state = new GameState()
  state.apply(decodeMapPacket(0x0ba4, hBuf))
  state.apply(senseEvt)
  state.apply(inspEvt)
  state.apply(decodeMapPacket(0x02da, Uint8Array.of(0xda, 0x02, 1)))
  assert.equal(state.homunculus.name, "Amistr")
  assert.equal(state.homunculus.atk, 180)
  assert.equal(state.homunculus.skillPoints, 3)
  assert.equal(state.sense.job, 1002)
  assert.equal(state.inspect.name, "Alice")
  assert.equal(state.showEquip, true)

  // Outgoing encoders match PACKETVER 20220406 lengths.
  assert.equal(makeItem(501, [507, 713, 0]).length, 18)
  assert.equal(inspectEquipment(2000001).length, 6)
  assert.equal(setShowEquip(true).length, 10)
  assert.equal(homunRename("Fluffy").length, 26)

  // Battleground skill effects additions.
  assert.ok(Array.isArray(skillEffects[83].ground) && skillEffects[83].ground.includes("meteor4"))
  assert.ok(Array.isArray(specialEffects[92].effect) && specialEffects[92].effect.includes("meteor4"))
  assert.equal(specialEffects[493].builtin, "edp_aura")
  assert.equal(skillEffects[397].projectile, "projectile_spear")
})

test("Homunculus auto-AI, crafting bag count, Effects Clarity display option, and teammate status telemetry work", () => {
  // Homunculus AI: auto-feeds at <=25% hunger, auto-casts enabled skill, and attacks nearest monster.
  const entities = new Map([
    [500, { id: 500, kind: 8, to: { x: 10, y: 10 } }],
    [900, { id: 900, kind: 5, dead: false, to: { x: 12, y: 10 } }],
  ])
  const homun = { gid: 500, alive: true, vaporized: false, hunger: 22, sp: 100, skills: [{ id: 8013, kind: 1, level: 5, sp: 30, range: 9 }] }
  assert.deepEqual(pickHomunculusStep({ homunculus: homun, selfPos: { x: 10, y: 10 }, entities, prefs: { mode: "aggressive", autoFeed: true, autoSkills: { 8013: true } }, now: 10000 }), { type: "feed" })
  assert.deepEqual(pickHomunculusStep({ homunculus: { ...homun, hunger: 60 }, selfPos: { x: 10, y: 10 }, entities, prefs: { mode: "aggressive", autoFeed: true, autoSkills: { 8013: true } }, now: 10000 }), { type: "skill", skillId: 8013, level: 5, targetId: 900 })
  assert.deepEqual(pickHomunculusStep({ homunculus: { ...homun, hunger: 60 }, selfPos: { x: 10, y: 10 }, entities, prefs: { mode: "defensive", autoFeed: true, autoSkills: {} }, now: 10000 }), { type: "attack", gid: 500, targetId: 900 })

  // Crafting bag stock counter ignores equipped gear.
  const bag = new Map([
    [1, { id: 507, count: 4, equipped: 0 }],
    [2, { id: 507, count: 3, equipped: 0 }],
    [3, { id: 507, count: 1, equipped: 2 }],
  ])
  assert.equal(bagCount(bag, 507), 7)

  // Effects Clarity display preference persists cleanly.
  const store = new Map()
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  const display = createDisplay({ storage })
  assert.equal(display.settings.effects, "full")
  display.set("effects", "clean")
  assert.equal(display.settings.effects, "clean")
  display.set("effects", "invalid")
  assert.equal(display.settings.effects, "clean")

  // Party & BG live status telemetry (stateChange + devotion).
  const state = new GameState()
  state.apply({ type: "stateChange", id: 2000005, opt1: 2, opt2: 0x0004 })
  state.apply({ type: "devotion", id: 2000001, targets: [2000005] })
  assert.deepEqual(statusBadgesFor(state.entityStates.get(2000005)).map(b => b.code), ["FRZ", "SIL", "DEV"])
  state.apply({ type: "statusEffect", id: 2000005, status: 10, on: true, total: 240000, remaining: 240000 })
  state.apply({ type: "statusEffect", id: 2000005, status: 12, on: true, total: 240000, remaining: 240000 })
  assert.deepEqual(statusBadgesFor(state.entityStates.get(2000005)).map(b => b.code), ["FRZ", "SIL", "DEV", "BLS", "AGI"])
  state.apply({ type: "statusEffect", id: 2000005, status: 10, on: false })
  assert.deepEqual(statusBadgesFor(state.entityStates.get(2000005)).map(b => b.code), ["FRZ", "SIL", "DEV", "AGI"])
})
