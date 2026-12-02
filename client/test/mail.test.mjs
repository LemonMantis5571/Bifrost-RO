import assert from "node:assert/strict"
import test from "node:test"
import { mailCost } from "../mail.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { mapPacketLengths } from "../map-packets.mjs"
import {
  mailAttach, mailCancel, mailCheckName, mailClose, mailDelete, mailDetach, mailOpen, mailRead, mailRefresh, mailSend, mailTakeItems, mailTakeZeny, mailWrite,
} from "../protocol.mjs"
import { GameState } from "../state.mjs"

const ascii = text => [...text].map(character => character.charCodeAt(0))
const name24 = text => [...ascii(text), ...new Array(24 - text.length).fill(0)]
const u16 = value => [value & 0xff, value >> 8]
const u32 = value => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, value >>> 24]
const u64 = value => [...u32(value), 0, 0, 0, 0]
const zeros = count => new Array(count).fill(0)
const packet = (id, body, variable = false) => Uint8Array.from([...u16(id), ...(variable ? u16(body.length + 4) : []), ...body])

test("mail requests use the RODEX layouts of this client version", () => {
  assert.deepEqual([...mailOpen()], [0xc0, 0x0a, ...zeros(24)])
  assert.deepEqual([...mailRefresh()], [0xc1, 0x0a, ...zeros(24)])
  assert.deepEqual([...mailClose()], [0xe9, 0x09])
  assert.deepEqual([...mailRead(7, 0)], [0xea, 0x09, 0, ...u64(7)])
  assert.deepEqual([...mailDelete(7, 2)], [0xf5, 0x09, 2, ...u64(7)])
  assert.deepEqual([...mailTakeZeny(7, 0)], [0xf1, 0x09, ...u64(7), 0])
  assert.deepEqual([...mailTakeItems(7, 1)], [0xf3, 0x09, ...u64(7), 1])
  assert.deepEqual([...mailWrite("")], [0x08, 0x0a, ...zeros(24)])
  assert.deepEqual([...mailCancel()], [0x03, 0x0a])
  assert.deepEqual([...mailCheckName("Sigrun")], [0x97, 0x0b, ...name24("Sigrun"), 0])
  assert.deepEqual([...mailAttach(5, 1)], [0x04, 0x0a, 5, 0, 1, 0])
  assert.deepEqual([...mailDetach(5, 1)], [0x06, 0x0a, 5, 0, 1, 0])
  const sent = mailSend({ receiver: "Sigrun", sender: "Halvard", zeny: 50, title: "Hi", text: "Hello", receiverId: 150399 })
  // The lengths count each string's closing zero, as rAthena copies one byte less than it is told.
  assert.deepEqual([...sent], [0x6e, 0x0a, ...u16(68 + 3 + 6), ...name24("Sigrun"), ...name24("Halvard"), ...u64(50), ...u16(3), ...u16(6), ...u32(150399),
    ...ascii("Hi"), 0, ...ascii("Hello"), 0])
})

test("the map server's mail packets are decoded, and their lengths known", () => {
  const lengths = { 0x09e7: 3, 0x09ed: 3, 0x09f2: 12, 0x09f4: 12, 0x09f6: 11, 0x0a07: 9, 0x0a12: 27, 0x0a32: 2, 0x0a51: 34, 0x0ac2: -1, 0x0b3f: 64, 0x0b63: -1 }
  for (const [id, length] of Object.entries(lengths)) assert.equal(mapPacketLengths.get(Number(id)), length)
  assert.deepEqual(decodeMapPacket(0x09e7, packet(0x09e7, [1])), { type: "mailUnread", unread: true })
  // Two mails, each with a title of its own length (zero included).
  const entry = (id, read, kind, from, title) => [0, ...u64(id), read, kind, ...name24(from), ...u32(86400 * 3), ...u16(title.length + 1), ...ascii(title), 0]
  const list = decodeMapPacket(0x0ac2, packet(0x0ac2, [1, ...entry(1, 0, 0x6, "Sigrun", "Hello"), ...entry(2, 1, 0x8, "Kafra", "Notice")], true))
  assert.deepEqual(list.mails, [
    { inbox: 0, id: 1, read: false, zeny: true, items: true, npc: false, from: "Sigrun", expires: 259200, title: "Hello" },
    { inbox: 0, id: 2, read: true, zeny: false, items: false, npc: true, from: "Kafra", expires: 259200, title: "Notice" },
  ])
  const text = "Hi there"
  const item = [...u16(2), ...u32(909), 1, 0, ...zeros(16), ...u32(0), 3, ...u16(0), ...u16(0), ...zeros(25), 0, 0]
  const read = decodeMapPacket(0x0b63, packet(0x0b63, [0, ...u64(1), ...u16(text.length + 1), ...u64(100), 1, ...ascii(text), 0, ...item], true))
  assert.deepEqual(read, {
    type: "mailRead", inbox: 0, id: 1, zeny: 100, text,
    items: [{ count: 2, id: 909, identified: true, damaged: false, cards: [0, 0, 0, 0], location: 0, kind: 3, refine: 0 }],
  })
  assert.deepEqual(decodeMapPacket(0x09ed, packet(0x09ed, [4])), { type: "mailSent", result: 4 })
  assert.deepEqual(decodeMapPacket(0x0a12, packet(0x0a12, [...name24(""), 1])), { type: "mailWriting", receiver: "", ok: true })
  assert.deepEqual(decodeMapPacket(0x0a51, packet(0x0a51, [...u32(150399), ...u16(5), ...u16(40), ...name24("Sigrun")])), { type: "mailReceiver", charId: 150399, job: 5, level: 40, name: "Sigrun" })
  const attached = decodeMapPacket(0x0b3f, packet(0x0b3f, [0, ...u16(5), ...u16(1), ...u32(501), 0, 1, 0, ...zeros(16), ...zeros(25), ...u16(7), 0, ...u32(0), 0, 0]))
  assert.deepEqual(attached, { type: "mailAttached", result: 0, weight: 7, item: { index: 5, count: 1, id: 501, kind: 0, identified: true, damaged: false, cards: [0, 0, 0, 0], location: 0, refine: 0 } })
  assert.deepEqual(decodeMapPacket(0x0a07, packet(0x0a07, [1, ...u16(5), ...u16(1), ...u16(0)])), { type: "mailDetached", ok: true, index: 5, count: 1, weight: 0 })
  assert.deepEqual(decodeMapPacket(0x09f2, packet(0x09f2, [...u64(1), 0, 0])), { type: "mailTaken", what: "zeny", id: 1, inbox: 0, result: 0 })
  assert.deepEqual(decodeMapPacket(0x09f4, packet(0x09f4, [...u64(1), 0, 2])), { type: "mailTaken", what: "items", id: 1, inbox: 0, result: 2 })
  assert.deepEqual(decodeMapPacket(0x09f6, packet(0x09f6, [0, ...u64(1)])), { type: "mailDeleted", inbox: 0, id: 1 })
})

test("a mail is read, emptied and deleted; another is written, sent, and its failures told", () => {
  const state = new GameState()
  state.reset(1)
  const details = []
  state.on("mail", detail => detail && details.push(detail.type))
  state.apply({ type: "mailUnread", unread: true })
  state.apply({ type: "mailUnread", unread: true })
  state.apply({ type: "mailList", mails: [{ inbox: 0, id: 1, read: false, zeny: true, items: true, npc: false, from: "Sigrun", expires: 1, title: "Hello" }] })
  state.apply({ type: "mailRead", inbox: 0, id: 1, zeny: 100, text: "Hi", items: [{ id: 909, count: 2 }] })
  assert.equal(state.mail.mails[0].read, true)
  state.apply({ type: "mailTaken", what: "zeny", id: 1, inbox: 0, result: 0 })
  state.apply({ type: "mailTaken", what: "items", id: 1, inbox: 0, result: 2 })
  assert.equal(state.mail.reading.zeny, 0)
  assert.equal(state.mail.reading.items.length, 1)
  state.apply({ type: "mailTaken", what: "items", id: 1, inbox: 0, result: 0 })
  state.apply({ type: "mailDeleted", inbox: 0, id: 1 })
  assert.deepEqual(state.mail.mails, [])
  assert.equal(state.mail.reading, undefined)

  state.apply({ type: "mailWriting", receiver: "", ok: true })
  state.apply({ type: "mailReceiver", charId: 0, job: 0, level: 0, name: "" })
  state.apply({ type: "mailReceiver", charId: 9, job: 5, level: 40, name: "Sigrun" })
  state.apply({ type: "mailAttached", result: 0, weight: 7, item: { index: 5, id: 501, count: 1 } })
  state.apply({ type: "mailAttached", result: 0, weight: 14, item: { index: 5, id: 501, count: 1 } })
  state.apply({ type: "mailAttached", result: 4, weight: 0, item: { index: 0, id: 0, count: 0 } })
  assert.equal(state.mail.writing.items.get(5).count, 2)
  state.apply({ type: "mailDetached", ok: true, index: 5, count: 1, weight: 7 })
  assert.equal(state.mail.writing.items.get(5).count, 1)
  assert.equal(state.mail.writing.receiver.name, "Sigrun")
  state.apply({ type: "mailSent", result: 1 })
  assert.ok(state.mail.writing)
  state.apply({ type: "mailSent", result: 0 })
  assert.equal(state.mail.writing, undefined)
  assert.deepEqual(details, ["unread", "taken", "takeFailed", "taken", "deleted", "noReceiver", "attachFailed", "sendFailed", "sent"])
})

test("sending costs the Zeny sent, 2% of it, and 2500 Zeny an item", () => {
  assert.equal(mailCost(0, 0), 0)
  assert.equal(mailCost(50, 1), 2551)
  assert.equal(mailCost(1000, 0), 1020)
  assert.equal(mailCost(100, 2), 5102)
})
