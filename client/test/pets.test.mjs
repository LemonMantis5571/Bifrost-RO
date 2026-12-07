// Pets: rAthena's pet packets (clif.cpp, layouts from packets_struct.hpp, PACKETVER 20220406) as Bifrost
// reads and writes them, and the pet they leave in the game state. The bytes are built by hand.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, catchPet, lengths, petMenu, petRename, selectPetEgg } from "../protocol.mjs"
import { GameState } from "../state.mjs"

function frame(id, size) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  return { bytes, data }
}

// ZC_PROPERTY_PET: name, renamed, level, fullness, intimacy, accessory, class.
function property({ name = "Poring", renamed = 0, level = 1, hunger = 80, intimacy = 250, accessory = 0, job = 1002 } = {}) {
  const { bytes, data } = frame(0x01a2, 37)
  bytes.set(new TextEncoder().encode(name), 2)
  bytes[26] = renamed
  data.setUint16(27, level, true)
  data.setUint16(29, hunger, true)
  data.setUint16(31, intimacy, true)
  data.setUint16(33, accessory, true)
  data.setUint16(35, job, true)
  return bytes
}

// ZC_CHANGESTATE_PET: kind, the pet's unit id, a value.
function changeState(kind, id, value) {
  const { bytes, data } = frame(0x01a4, 11)
  bytes[2] = kind
  data.setUint32(3, id, true)
  data.setInt32(7, value, true)
  return bytes
}

test("the pet's details, its unit and its hunger reach the game state", () => {
  const state = new GameState()
  state.apply(decodeMapPacket(0x01a4, changeState(0, 110000777, 0)))
  assert.equal(state.pet.gid, 110000777)
  state.apply(decodeMapPacket(0x01a2, property({ name: "Pori", renamed: 1, level: 4, hunger: 52, intimacy: 910, accessory: 10013 })))
  assert.deepEqual(state.pet, { gid: 110000777, name: "Pori", renamed: true, level: 4, hunger: 52, intimacy: 910, accessory: 10013, job: 1002 })
  state.apply(decodeMapPacket(0x01a4, changeState(2, 110000777, 24)))
  assert.equal(state.pet.hunger, 24)
  state.apply(decodeMapPacket(0x01a4, changeState(1, 110000777, 930)))
  assert.equal(state.pet.intimacy, 930)
  // Another player's pet performing is not this one's state.
  assert.equal(state.apply(decodeMapPacket(0x01a4, changeState(4, 110000999, 2))), false)
})

test("a pet that goes back into its egg leaves the game state", () => {
  const state = new GameState()
  state.apply(decodeMapPacket(0x01a4, changeState(0, 110000777, 0)))
  state.apply(decodeMapPacket(0x01a2, property()))
  state.apply({ type: "vanish", id: 110000777, reason: 0 })
  assert.equal(state.pet, undefined)
})

test("taming, feeding, the egg list and a pet's emotion decode", () => {
  assert.deepEqual(decodeMapPacket(0x019e, frame(0x019e, 2).bytes), { type: "petCapture" })
  assert.deepEqual(decodeMapPacket(0x01a0, Uint8Array.of(0xa0, 0x01, 1)), { type: "petCaptured", success: true })
  const fed = frame(0x01a3, 7)
  fed.bytes[2] = 0
  fed.data.setUint32(3, 537, true)
  assert.deepEqual(decodeMapPacket(0x01a3, fed.bytes), { type: "petFed", success: false, itemId: 537 })
  const eggs = frame(0x01a6, 8)
  eggs.data.setUint16(2, 8, true)
  eggs.data.setUint16(4, 12, true)
  eggs.data.setUint16(6, 30, true)
  assert.deepEqual(decodeMapPacket(0x01a6, eggs.bytes), { type: "petEggs", indexes: [12, 30] })
  const act = frame(0x01aa, 10)
  act.data.setUint32(2, 110000777, true)
  act.data.setInt32(6, 5, true)
  assert.deepEqual(decodeMapPacket(0x01aa, act.bytes), { type: "emote", id: 110000777, emote: 5 })
  act.data.setInt32(6, 90241, true)
  assert.equal(decodeMapPacket(0x01aa, act.bytes).type, "petTalk")
})

test("the pet packets are framed at rAthena's lengths", () => {
  const eggs = frame(0x01a6, 6)
  eggs.data.setUint16(2, 6, true)
  eggs.data.setUint16(4, 3, true)
  const stream = [...property(), ...changeState(2, 1, 50), ...eggs.bytes]
  const frames = [...new PacketStream(lengths.map).push(Uint8Array.from(stream))]
  assert.deepEqual(frames.map(item => [item.id, item.bytes.length]), [[0x01a2, 37], [0x01a4, 11], [0x01a6, 6]])
})

test("the pet commands are written as rAthena's packet table reads them", () => {
  assert.deepEqual([...catchPet(0x01020304)], [0x9f, 0x01, 0x04, 0x03, 0x02, 0x01])
  assert.deepEqual([...petMenu(3)], [0xa1, 0x01, 3])
  const renamed = petRename("Pori")
  assert.equal(renamed.length, 26)
  assert.deepEqual([...renamed.slice(0, 7)], [0xa5, 0x01, 0x50, 0x6f, 0x72, 0x69, 0])
  assert.deepEqual([...selectPetEgg(12)], [0xa7, 0x01, 12, 0])
})
