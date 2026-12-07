// Rankings and script sounds: the packets as rAthena's clif.cpp writes and reads them at PACKETVER 20220406
// (clif_ranklist, clif_update_rankingpoint, clif_solved_charname, clif_parse_ranklist, clif_parse_SolveCharName
// and clif_soundeffect). The bytes are built by hand.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, lengths, rankings, requestCharacterName, requestRanking } from "../protocol.mjs"

function frame(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  fill(data, bytes)
  return bytes
}

// ZC_ACK_RANKING2: two places held, the other eight empty, and the asker's own points.
const ranking = frame(0x0af6, 88, data => {
  data.setUint16(2, 1, true)
  data.setUint32(4, 150001, true)
  data.setUint32(8, 150007, true)
  data.setUint32(44, 820, true)
  data.setUint32(48, 15, true)
  data.setUint32(84, 15, true)
})
const name = frame(0x0af7, 32, (data, bytes) => {
  data.setUint32(4, 150007, true)
  bytes.set(new TextEncoder().encode("Lyra"), 8)
})
const points = frame(0x097e, 12, data => {
  data.setUint16(2, 0, true)
  data.setUint32(4, 10, true)
  data.setUint32(8, 25, true)
})
const sound = frame(0x01d3, 35, (data, bytes) => {
  bytes.set(new TextEncoder().encode("se_door_01.wav"), 2)
  data.setUint32(31, 110000123, true)
})

test("a ranking decodes its held places in order, with the asker's own points", () => {
  assert.equal(rankings[1], "alchemist")
  assert.deepEqual(decodeMapPacket(0x0af6, ranking), {
    type: "ranking", ranking: 1, own: 15,
    ranks: [{ charId: 150001, points: 820 }, { charId: 150007, points: 15 }],
  })
  assert.deepEqual(decodeMapPacket(0x097e, points), { type: "rankingPoints", ranking: 0, points: 10, total: 25 })
})

test("a ranked character's name is asked for by number and answered with it", () => {
  assert.deepEqual([...requestCharacterName(150007)], [0x69, 0x03, ...[150007 & 255, (150007 >> 8) & 255, 150007 >> 16, 0]])
  assert.deepEqual(decodeMapPacket(0x0af7, name), { type: "characterName", charId: 150007, name: "Lyra" })
})

test("the ranking commands ask with rAthena's ranking numbers", () => {
  assert.deepEqual(rankings.map(kind => [...requestRanking(kind)]), [
    [0x7c, 0x09, 0, 0], [0x7c, 0x09, 1, 0], [0x7c, 0x09, 2, 0], [0x7c, 0x09, 3, 0],
  ])
})

test("a script's sound decodes with its file and the NPC that plays it", () => {
  assert.deepEqual(decodeMapPacket(0x01d3, sound), { type: "soundEffect", file: "se_door_01.wav", act: 0, id: 110000123 })
})

test("rankings, names, points and sounds are framed at rAthena's lengths", () => {
  const frames = [...new PacketStream(lengths.map).push(Uint8Array.from([...ranking, ...name, ...points, ...sound]))]
  assert.deepEqual(frames.map(f => [f.id, f.bytes.length]), [[0x0af6, 88], [0x0af7, 32], [0x097e, 12], [0x01d3, 35]])
})
