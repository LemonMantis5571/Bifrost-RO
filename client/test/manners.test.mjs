// Mutes and adoption: the packets as rAthena's clif.cpp writes and reads them at PACKETVER 20220406
// (clif_manner_message, clif_GM_silence, clif_changemanner, clif_Adopt_request, clif_Adopt_reply and
// clif_parse_Adopt_request / clif_parse_Adopt_reply). The bytes are built by hand.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, adoptReply, adoptRequest, lengths } from "../protocol.mjs"

function frame(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  fill(data, bytes)
  return bytes
}

const result = frame(0x014a, 6, data => data.setUint32(2, 3, true))
const given = frame(0x014b, 27, (data, bytes) => {
  bytes[2] = 1
  bytes.set(new TextEncoder().encode("Bragi"), 3)
})
const others = frame(0x01ab, 12, data => {
  data.setUint32(2, 2000004, true)
  data.setInt16(6, 4, true)
  data.setInt32(8, -10, true)
})
const asks = frame(0x01f6, 34, (data, bytes) => {
  data.setUint32(2, 2000001, true)
  data.setUint32(6, 2000002, true)
  bytes.set(new TextEncoder().encode("Freya"), 10)
})
const refused = frame(0x0216, 6, data => data.setUint32(2, 1, true))

test("a mute is told to the muted character with who set it, and to others as manners below 0", () => {
  assert.deepEqual(decodeMapPacket(0x014a, result), { type: "mannerResult", result: 3 })
  assert.deepEqual(decodeMapPacket(0x014b, given), { type: "mannerGiven", muted: true, by: "Bragi" })
  assert.deepEqual(decodeMapPacket(0x01ab, others), { type: "mannerChange", id: 2000004, parameter: 4, value: -10 })
  // The character's own manners come with its other parameters (SP_MANNER is 4).
  const own = frame(0x00b0, 8, data => { data.setUint16(2, 4, true); data.setInt32(4, -5, true) })
  assert.deepEqual(decodeMapPacket(0x00b0, own).values, { manner: -5 })
})

test("an adoption question decodes with the asker and their partner, and the answer names them back", () => {
  assert.deepEqual(decodeMapPacket(0x01f6, asks), { type: "adoptAsk", account: 2000001, partner: 2000002, name: "Freya" })
  assert.deepEqual(decodeMapPacket(0x0216, refused), { type: "adoptRefused", reason: 1 })
  const reply = new DataView(adoptReply(2000001, 2000002, true).buffer)
  assert.deepEqual([reply.byteLength, reply.getUint16(0, true), reply.getUint32(2, true), reply.getUint32(6, true), reply.getUint32(10, true)],
    [14, 0x01f7, 2000001, 2000002, 1])
  assert.deepEqual([...adoptRequest(2000003)].slice(0, 2), [0xf9, 0x01])
})

test("mute and adoption packets are framed at rAthena's lengths", () => {
  const frames = [...new PacketStream(lengths.map).push(Uint8Array.from([...result, ...given, ...others, ...asks, ...refused]))]
  assert.deepEqual(frames.map(f => [f.id, f.bytes.length]), [[0x014a, 6], [0x014b, 27], [0x01ab, 12], [0x01f6, 34], [0x0216, 6]])
})
