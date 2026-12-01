import assert from "node:assert/strict"
import { test } from "node:test"
import { PacketStream, autoRevive, changeDirection, createCharacter, lengths, mapLogin, readCharacters, readDestination, sendEmote, walkTo } from "../protocol.mjs"

test("separates split and coalesced packets, including a split account preamble", () => {
  const stream = new PacketStream(lengths.char, 0x12345678)
  assert.deepEqual([...stream.push(Uint8Array.of(0x78, 0x56))], [])
  assert.deepEqual([...stream.push(Uint8Array.of(0x34, 0x12, 0x0d))], [])
  assert.deepEqual([...stream.push(Uint8Array.of(0x02, 0x05))], [])
  assert.deepEqual([...stream.push(Uint8Array.of(0, 7, 0x6c, 0))].map(frame => [...frame.bytes]), [[0x0d, 2, 5, 0, 7]])
  assert.deepEqual([...stream.push(Uint8Array.of(1))].map(frame => [...frame.bytes]), [[0x6c, 0, 1]])
})

test("rejects unknown opcodes and invalid lengths without guessing packet boundaries", () => {
  assert.throws(() => [...new PacketStream(lengths.login).push(Uint8Array.of(0xff, 0xff))], /Unsupported packet/)
  assert.throws(() => [...new PacketStream(lengths.login).push(Uint8Array.of(0xc4, 0x0a, 3, 0))], /Invalid packet length/)
  assert.throws(() => [...new PacketStream(lengths.char, 42).push(Uint8Array.of(1, 0, 0, 0))], /different account ID/)
})

test("uses the rAthena 20220406 map login, character creation and walk layouts", () => {
  const account = { accountId: 1, loginId1: 2, sex: "Male" }
  assert.deepEqual([...mapLogin(account, 3, 4)], [
    0x36, 0x04, 1, 0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 1,
  ])
  const created = createCharacter("Test", 2, "Male")
  assert.equal(created.length, 36)
  assert.deepEqual([...created.subarray(26)], [2, 0, 0, 1, 0, 0, 0, 0, 0, 1])
  // The original create window's choices: hair colour 5, style 17, a female character on a male account.
  const styled = createCharacter("Test", 0, "Female", { hair: 17, hairColor: 5 })
  assert.deepEqual([...styled.subarray(26)], [0, 5, 0, 17, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...createCharacter("Test", 0, "Male", { hair: 99, hairColor: 40 }).subarray(27, 31)], [8, 0, 23, 0])
  assert.deepEqual([...walkTo(155, 185)], [0x5f, 0x03, 0x26, 0xcb, 0x90])
  assert.deepEqual([...autoRevive()], [0x92, 0x02])
  assert.deepEqual([...changeDirection(4, 1)], [0x61, 0x03, 1, 0, 4])
  assert.deepEqual([...sendEmote(21)], [0xbf, 0x00, 21])
  assert.deepEqual(readDestination(Uint8Array.of(0, 0, 2, 0x6c, 185, 0), 0), { x: 155, y: 185 })
})

test("reads character name, slot, level and map from the modern 175-byte record", () => {
  const record = new Uint8Array(175)
  const data = new DataView(record.buffer)
  data.setUint32(0, 123, true)
  data.setUint16(92, 2, true)
  record.set(new TextEncoder().encode("Ada"), 108)
  record[138] = 1
  record.set(new TextEncoder().encode("prontera.gat"), 142)
  data.setUint16(84, 4, true)
  data.setUint16(86, 7, true)
  record[139] = 3
  record[174] = 1
  data.setBigInt64(4, 1234n, true)
  record.set([9, 8, 7, 6, 5, 4], 132)
  assert.deepEqual(readCharacters(record, 0).map(({ id, level, name, slot, map, job, hair, hairColor, sex, exp, stats }) => (
    { id, level, name, slot, map, job, hair, hairColor, sex, exp, stats })),
  [{ id: 123, level: 2, name: "Ada", slot: 1, map: "prontera.gat", job: 4, hair: 7, hairColor: 3, sex: "Male", exp: 1234, stats: [9, 8, 7, 6, 5, 4] }])
  assert.throws(() => readCharacters(record.subarray(1), 0), /PACKETVER/)
})
