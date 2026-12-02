import assert from "node:assert/strict"
import test from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { mapPacketLengths } from "../map-packets.mjs"
import { chatRoomChange, chatRoomCreate, chatRoomJoin, chatRoomKick, chatRoomLeave, chatRoomOwner } from "../protocol.mjs"
import { GameState } from "../state.mjs"

const ascii = text => [...text].map(character => character.charCodeAt(0))
const name24 = text => [...ascii(text), ...new Array(24 - text.length).fill(0)]
const u16 = value => [value & 0xff, value >> 8]
const u32 = value => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, value >>> 24]
const packet = (id, body, variable = false) => {
  const bytes = [...u16(id), ...(variable ? u16(body.length + 4) : []), ...body]
  return { id, bytes: Uint8Array.from(bytes) }
}
const decode = ({ id, bytes }) => decodeMapPacket(id, bytes)

test("chat room requests use the 20220406 layouts", () => {
  const made = chatRoomCreate({ title: "Selling Jellopy", limit: 25, pub: false, password: "secret" })
  assert.deepEqual([...made.subarray(0, 7)], [0xd5, 0x00, 15 + 15, 0x00, 20, 0x00, 0])
  assert.deepEqual([...made.subarray(7, 15)], [...ascii("secret"), 0, 0])
  assert.equal(String.fromCharCode(...made.subarray(15)), "Selling Jellopy")
  assert.equal(chatRoomChange({ title: "x".repeat(50), limit: 1, pub: true })[0], 0xde)
  assert.equal(chatRoomChange({ title: "x".repeat(50), limit: 1, pub: true }).length, 15 + 36)
  assert.equal(chatRoomChange({ title: "ab", limit: 1, pub: true })[4], 2)
  assert.deepEqual([...chatRoomJoin(70000, "pw")], [0xd9, 0x00, ...u32(70000), ...ascii("pw"), 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...chatRoomOwner("Sigrun")], [0xe0, 0x00, 0, 0, 0, 0, ...name24("Sigrun")])
  assert.deepEqual([...chatRoomKick("Sigrun")], [0xe2, 0x00, ...name24("Sigrun")])
  assert.deepEqual([...chatRoomLeave()], [0xe3, 0x00])
})

test("the map server's chat room packets are decoded, and their lengths known", () => {
  for (const [id, length] of [[0x00d6, 3], [0x00d7, -1], [0x00d8, 6], [0x00da, 3], [0x00db, -1], [0x00dc, 28], [0x00dd, 29], [0x00df, -1], [0x00e1, 30]]) {
    assert.equal(mapPacketLengths.get(id), length)
  }
  assert.deepEqual(decode(packet(0x00d6, [2])), { type: "chatRoomCreated", result: 2 })
  assert.deepEqual(decode(packet(0x00d7, [...u32(2000397), ...u32(77), ...u16(20), ...u16(3), 1, ...ascii("Party at Payon")], true)),
    { type: "chatRoom", owner: 2000397, id: 77, limit: 20, users: 3, kind: 1, title: "Party at Payon" })
  assert.equal(decode(packet(0x00df, [...u32(1), ...u32(2), ...u16(5), ...u16(1), 0, ...ascii("Quiet")], true)).title, "Quiet")
  assert.deepEqual(decode(packet(0x00d8, u32(77))), { type: "chatRoomGone", id: 77 })
  assert.deepEqual(decode(packet(0x00da, [1])), { type: "chatRoomRefused", result: 1 })
  assert.deepEqual(decode(packet(0x00db, [...u32(77), ...u32(0), ...name24("Halvard"), ...u32(1), ...name24("Sigrun")], true)),
    { type: "chatRoomEntered", id: 77, members: [{ name: "Halvard", owner: true }, { name: "Sigrun", owner: false }] })
  assert.deepEqual(decode(packet(0x00dc, [...u16(2), ...name24("Sigrun")])), { type: "chatRoomJoined", users: 2, name: "Sigrun" })
  assert.deepEqual(decode(packet(0x00dd, [...u16(1), ...name24("Sigrun"), 1])), { type: "chatRoomLeft", users: 1, name: "Sigrun", kicked: true })
  assert.deepEqual(decode(packet(0x00e1, [...u32(0), ...name24("Sigrun")])), { type: "chatRoomRole", owner: true, name: "Sigrun" })
})

function player(name, accountId) {
  const state = new GameState()
  state.reset(accountId)
  state.chooseCharacter({ name, job: 0, hair: 1, hairColor: 0, clothesColor: 0, sex: "Male", level: 10, jobLevel: 10, hp: 1, maxHp: 1, sp: 1, maxSp: 1, zeny: 0 })
  const details = []
  state.on("chatRoom", detail => detail && details.push(detail))
  return { state, details }
}

test("an owner opens a room, sees members come and go, and hands it over", () => {
  const { state, details } = player("Halvard", 1)
  state.requestChatRoom({ title: "Party at Payon", limit: 5, pub: true })
  state.apply({ type: "chatRoomCreated", result: 0 })
  assert.deepEqual(state.chatRoom, { id: 0, title: "Party at Payon", limit: 5, kind: 1, users: 1, members: [{ name: "Halvard", owner: true }], lines: [] })
  assert.equal(state.ownsChatRoom, true)
  state.apply({ type: "chatRoomJoined", users: 2, name: "Sigrun" })
  state.apply({ type: "chat", id: 2, text: "Sigrun : hello" })
  state.apply({ type: "chat", self: true, text: "Halvard : hi" })
  // A change of the room's settings reaches its members with the room's number.
  state.apply({ type: "chatRoom", owner: 1, id: 77, limit: 6, users: 2, kind: 1, title: "Payon party" })
  assert.equal(state.chatRoom.id, 77)
  assert.equal(state.chatRoom.title, "Payon party")
  state.apply({ type: "chatRoomRole", owner: true, name: "Sigrun" })
  state.apply({ type: "chatRoomRole", owner: false, name: "Halvard" })
  assert.equal(state.ownsChatRoom, false)
  assert.deepEqual(state.chatRoom.members.map(member => member.name), ["Sigrun", "Halvard"])
  assert.deepEqual(state.chatRoom.lines, [
    { note: { type: "memberJoined", name: "Sigrun" } }, { text: "Sigrun : hello", self: false }, { text: "Halvard : hi", self: true },
    { note: { type: "owner", name: "Sigrun" } },
  ])
  state.apply({ type: "chatRoomLeft", users: 1, name: "Halvard", kicked: false })
  assert.equal(state.chatRoom, undefined)
  assert.deepEqual(details.map(detail => detail.type), ["opened", "memberJoined", "owner", "left"])
})

test("a room that could not open, a refusal and a kick are told", () => {
  const { state, details } = player("Halvard", 1)
  state.requestChatRoom({ title: "x", limit: 2, pub: true })
  state.apply({ type: "chatRoomCreated", result: 1 })
  assert.equal(state.chatRoom, undefined)
  state.apply({ type: "chatRoomRefused", result: 1 })
  state.apply({ type: "chatRoom", owner: 9, id: 5, limit: 4, users: 1, kind: 0, title: "Secret" })
  state.apply({ type: "chatRoomEntered", id: 5, members: [{ name: "Owner", owner: true }, { name: "Halvard", owner: false }] })
  assert.equal(state.chatRoom.title, "Secret")
  assert.equal(state.chatRoom.kind, 0)
  state.apply({ type: "chatRoomLeft", users: 1, name: "Halvard", kicked: true })
  assert.deepEqual(details.map(detail => detail.type), ["createFailed", "refused", "joined", "kicked"])
})

test("the signs nearby follow the server, and a new map clears them and the room", () => {
  const { state } = player("Halvard", 1)
  state.apply({ type: "chatRoom", owner: 9, id: 5, limit: 4, users: 1, kind: 1, title: "A" })
  state.apply({ type: "chatRoom", owner: 9, id: 5, limit: 4, users: 2, kind: 1, title: "A" })
  assert.equal(state.chatRooms.get(9).users, 2)
  // The owner handed the room to someone else: the sign moves to them.
  state.apply({ type: "chatRoomGone", id: 5 })
  state.apply({ type: "chatRoom", owner: 10, id: 5, limit: 4, users: 1, kind: 1, title: "A" })
  assert.deepEqual([...state.chatRooms.keys()], [10])
  state.apply({ type: "chatRoomEntered", id: 5, members: [{ name: "B", owner: true }, { name: "Halvard", owner: false }] })
  state.apply({ type: "changeMap", map: "payon.gat" })
  assert.equal(state.chatRooms.size, 0)
  assert.equal(state.chatRoom, undefined)
})
