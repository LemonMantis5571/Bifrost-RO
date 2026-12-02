import assert from "node:assert/strict"
import test from "node:test"
import { bookingJobs, bookingMapId, bookingMapName } from "../booking.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { mapPacketLengths } from "../map-packets.mjs"
import { bookingDelete, bookingRegister, bookingSearch, bookingUpdate } from "../protocol.mjs"
import { GameState } from "../state.mjs"

const ascii = text => [...text].map(character => character.charCodeAt(0))
const name24 = text => [...ascii(text), ...new Array(24 - text.length).fill(0)]
const u16 = value => [value & 0xff, (value >> 8) & 0xff]
const u32 = value => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, value >>> 24]
const jobs = list => Array.from({ length: 6 }, (_, slot) => u16(list[slot] ?? 0xffff)).flat()
const packet = (id, body, variable = false) => Uint8Array.from([...u16(id), ...(variable ? u16(body.length + 4) : []), ...body])
// One entry of the board: <number>.L <poster>.24B <posted at>.L <level>.W <map>.W { <job>.W }*6
const ad = (index, name, level, map, wanted) => [...u32(index), ...name24(name), ...u32(1796183624), ...u16(level), ...u16(map), ...jobs(wanted)]

test("booking requests use the 2009 board's layouts", () => {
  assert.deepEqual([...bookingRegister(41, 884, [8, 7])], [0x02, 0x08, 41, 0, ...u16(884), ...jobs([8, 7])])
  assert.deepEqual([...bookingUpdate([4, 16])], [0x08, 0x08, ...jobs([4, 16])])
  assert.deepEqual([...bookingSearch()], [0x04, 0x08, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 10, 0])
  assert.deepEqual([...bookingSearch({ level: 41, job: 8, from: 3, count: 10 })], [0x04, 0x08, 41, 0, 0, 0, 8, 0, 3, 0, 0, 0, 10, 0])
  assert.deepEqual([...bookingDelete()], [0x06, 0x08])
})

test("the board's packets are decoded, whichever size rAthena's struct has", () => {
  for (const [id, length] of [[0x0803, 4], [0x0805, -1], [0x0807, 4], [0x0809, 50], [0x080a, 18], [0x080b, 6]]) assert.equal(mapPacketLengths.get(id), length)
  assert.deepEqual(decodeMapPacket(0x0803, packet(0x0803, u16(2))), { type: "bookingPosted", result: 2 })
  const first = { index: 1, name: "Sigrun", posted: 1796183624, level: 40, map: 123, jobs: [4, 9, 11] }
  const second = { index: 2, name: "Halvard", posted: 1796183624, level: 41, map: 884, jobs: [8, 7] }
  // A 64-bit server steps 56 bytes from entry to entry (8 unwritten), a 32-bit one 48.
  for (const gap of [8, 0]) {
    const body = [1, ...ad(1, "Sigrun", 40, 123, [4, 9, 11]), ...new Array(gap).fill(0xcd), ...ad(2, "Halvard", 41, 884, [8, 7]), ...new Array(gap).fill(0xcd)]
    assert.deepEqual(decodeMapPacket(0x0805, packet(0x0805, body, true)), { type: "bookingList", more: true, ads: [first, second] })
  }
  assert.deepEqual(decodeMapPacket(0x0807, packet(0x0807, u16(3))), { type: "bookingTakenDown", result: 3 })
  assert.deepEqual(decodeMapPacket(0x0809, packet(0x0809, ad(2, "Halvard", 41, 884, [8, 7]))), { type: "bookingAdded", ad: second })
  assert.deepEqual(decodeMapPacket(0x080a, packet(0x080a, [...u32(2), ...jobs([4, 16])])), { type: "bookingChanged", index: 2, jobs: [4, 16] })
  assert.deepEqual(decodeMapPacket(0x080b, packet(0x080b, u32(2))), { type: "bookingRemoved", index: 2 })
})

test("the board follows posts, changes and removals, and keeps this character's own entry", () => {
  const state = new GameState()
  state.reset(1)
  state.chooseCharacter({ name: "Halvard", job: 5, hair: 1, hairColor: 0, clothesColor: 0, sex: "Male", level: 41, jobLevel: 1, hp: 1, maxHp: 1, sp: 1, maxSp: 1, zeny: 0 })
  const details = []
  state.on("booking", detail => detail && details.push(detail.type))
  state.apply({ type: "bookingList", more: false, ads: [{ index: 1, name: "Sigrun", posted: 0, level: 40, map: 123, jobs: [4] }] })
  state.apply({ type: "bookingPosted", result: 0 })
  state.apply({ type: "bookingAdded", ad: { index: 2, name: "Halvard", posted: 0, level: 41, map: 884, jobs: [8] } })
  assert.equal(state.booking.mine, 2)
  state.apply({ type: "bookingChanged", index: 2, jobs: [8, 7] })
  assert.deepEqual(state.booking.ads.get(2).jobs, [8, 7])
  state.clearBooking()
  assert.deepEqual([...state.booking.ads.keys()], [2])
  state.apply({ type: "bookingRemoved", index: 1 })
  state.apply({ type: "bookingTakenDown", result: 0 })
  assert.equal(state.booking.mine, undefined)
  assert.equal(state.booking.ads.size, 0)
  state.apply({ type: "bookingPosted", result: 2 })
  assert.deepEqual(details, ["posted", "takenDown", "postFailed"])
})

test("a place is numbered by its spot in the sorted map table, and 0 is anywhere", () => {
  const maps = ["prontera", "pay_dun00", "moc_fild01"]
  assert.equal(bookingMapId(maps, "moc_fild01"), 1)
  assert.equal(bookingMapId(maps, "PAY_DUN00.gat"), 2)
  assert.equal(bookingMapId(maps, "nowhere"), 0)
  assert.equal(bookingMapName(maps, 3), "prontera")
  assert.equal(bookingMapName(maps, 0), undefined)
  assert.equal(new Set(bookingJobs).size, bookingJobs.length)
})
