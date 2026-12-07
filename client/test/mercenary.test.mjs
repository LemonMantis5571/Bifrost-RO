// Mercenaries: rAthena's mercenary packets (clif.cpp: clif_mercenary_info, clif_mercenary_updatestatus,
// clif_mercenary_skillblock, clif_parse_mercenary_action; PACKETVER 20220406) as Bifrost reads and writes
// them, and the mercenary they leave in the game state. The bytes are built by hand.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, lengths, mercMenu } from "../protocol.mjs"
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"

// ZC_MER_INIT, laid out as clif_mercenary_info writes it.
function mercInit({ gid = 110000900, name = "Archer Mercenary", hp = 900, maxHp = 1200, expires = 1_800_000_000, faith = 12, kills = 34 } = {}) {
  const bytes = new Uint8Array(80)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, 0x029b, true)
  data.setUint32(2, gid, true)
  data.setUint16(6, 250, true) // atk
  data.setUint16(10, 120, true) // hit
  data.setUint16(18, 95, true) // flee
  bytes.set(new TextEncoder().encode(name), 22)
  data.setUint16(46, 30, true)
  data.setUint32(48, hp, true)
  data.setUint32(52, maxHp, true)
  data.setUint32(56, 40, true)
  data.setUint32(60, 60, true)
  data.setUint32(64, expires, true)
  data.setUint16(68, faith, true)
  data.setUint32(70, 3, true)
  data.setUint32(74, kills, true)
  data.setUint16(78, 9, true)
  return bytes
}

function parChange(stat, value) {
  const bytes = new Uint8Array(8)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, 0x02a2, true)
  data.setUint16(2, stat, true)
  data.setUint32(4, value, true)
  return bytes
}

function skills(...entries) {
  const bytes = new Uint8Array(4 + 37 * entries.length)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, 0x029d, true)
  data.setUint16(2, bytes.length, true)
  entries.forEach(([id, kind, level, sp], n) => {
    const at = 4 + 37 * n
    data.setUint16(at, id, true)
    data.setUint32(at + 2, kind, true)
    data.setUint16(at + 6, level, true)
    data.setUint16(at + 8, sp, true)
  })
  return bytes
}

test("a hired mercenary, its changing figures and its skills reach the game state", () => {
  const state = new GameState()
  state.apply(decodeMapPacket(0x029b, mercInit()))
  assert.equal(state.mercenary.gid, 110000900)
  assert.equal(state.mercenary.name, "Archer Mercenary")
  assert.equal(state.mercenary.level, 30)
  assert.equal(state.mercenary.flee, 95)
  assert.equal(state.mercenary.expires, 1_800_000_000)
  assert.equal(state.mercenary.attackRange, 9)
  // SP_HP (5), SP_MERCKILLS (189) and SP_MERCFAITH (190), as rAthena's map.hpp numbers them.
  state.apply(decodeMapPacket(0x02a2, parChange(5, 450)))
  state.apply(decodeMapPacket(0x02a2, parChange(189, 35)))
  state.apply(decodeMapPacket(0x02a2, parChange(190, 13)))
  assert.deepEqual([state.mercenary.hp, state.mercenary.kills, state.mercenary.faith], [450, 35, 13])
  state.apply(decodeMapPacket(0x029d, skills([8207, 1, 2, 10], [8208, 4, 1, 15])))
  assert.deepEqual(state.mercenary.skills.map(skill => [skill.id, skill.level, skill.sp]), [[8207, 2, 10], [8208, 1, 15]])
  // On the next map rAthena sends it whole again; its skills stay.
  state.apply(decodeMapPacket(0x029b, mercInit({ hp: 1200 })))
  assert.equal(state.mercenary.skills.length, 2)
})

test("a mercenary that leaves (its contract over, dead or dismissed) leaves the game state", () => {
  const state = new GameState()
  state.apply(decodeMapPacket(0x029b, mercInit()))
  state.apply({ type: "vanish", id: 110000900, reason: 0 })
  assert.equal(state.mercenary, undefined)
})

test("the mercenary packets are framed at rAthena's lengths, and dismissing is command 2", () => {
  const stream = Uint8Array.from([...mercInit(), ...parChange(6, 1300), ...skills([8207, 1, 2, 10])])
  const frames = [...new PacketStream(lengths.map).push(stream)]
  assert.deepEqual(frames.map(frame => [frame.id, frame.bytes.length]), [[0x029b, 80], [0x02a2, 8], [0x029d, 41]])
  assert.deepEqual([...mercMenu(2)], [0x9f, 0x02, 2])
})

test("the contract's time left reads in minutes, then hours", () => {
  assert.equal(ui.mercenary.contractLeft(59 * 60), "59 min left")
  assert.equal(ui.mercenary.contractLeft(30 * 60 * 60 + 5), "30 h 1 min left")
  assert.equal(ui.mercenary.contractLeft(-100), "0 min left")
})
