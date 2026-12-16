// Shops, trading, parties, the skill bar and the effect files: packet layouts checked against rAthena's
// structs (PACKETVER 20220406), and the game state they feed.
import assert from "node:assert/strict"
import { test } from "node:test"
import { layerState, parseStr } from "../formats/str.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import {
  dropItem, lengths, partyChat, partyCreate, partyInvite, partyReply, setHotkey, shopBuy, shopDeal, shopSell, tradeAdd, tradeReply,
} from "../protocol.mjs"
import { GameState, hotkeyCount } from "../state.mjs"

const encoder = new TextEncoder()

function packet(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  if (lengths.map.get(id) === -1) data.setUint16(2, size, true)
  fill?.(data, bytes)
  return decodeMapPacket(id, bytes)
}

const name = (bytes, offset, text) => bytes.set(encoder.encode(text), offset)

test("a shop's goods, the sell list and the results are decoded", () => {
  assert.deepEqual(packet(0x00c4, 6, data => data.setUint32(2, 110001759, true)), { type: "shopChoice", id: 110001759 })
  const goods = packet(0x0b77, 4 + 19 * 2, data => {
    data.setUint32(4, 512, true); data.setUint32(8, 15, true); data.setUint32(12, 13, true)
    data.setUint32(23, 513, true); data.setUint32(27, 15, true); data.setUint32(31, 15, true)
  })
  assert.deepEqual(goods.items.map(item => [item.id, item.price, item.discount]), [[512, 15, 13], [513, 15, 15]])
  const sell = packet(0x00c7, 4 + 10, data => { data.setUint16(4, 7, true); data.setUint32(6, 7, true); data.setUint32(10, 8, true) })
  assert.deepEqual(sell, { type: "shopSell", items: [{ index: 7, price: 7, overcharge: 8 }] })
  assert.deepEqual(packet(0x00ca, 3, (data, bytes) => { bytes[2] = 1 }), { type: "shopResult", action: "buy", result: 1 })
})

test("shop requests use the 20220406 layouts", () => {
  assert.deepEqual([...shopDeal(0x01020304, true)], [0xc5, 0, 4, 3, 2, 1, 1])
  assert.deepEqual([...shopBuy([{ id: 512, amount: 2 }])], [0xc8, 0, 10, 0, 2, 0, 0x00, 0x02, 0, 0])
  assert.deepEqual([...shopSell([{ index: 9, amount: 3 }])], [0xc9, 0, 8, 0, 9, 0, 3, 0])
  assert.deepEqual([...dropItem(9, 3)], [0x63, 0x03, 9, 0, 3, 0])
})

test("a whole trade moves through the game state", () => {
  const state = new GameState()
  state.reset(1)
  state.items.set(7, { index: 7, id: 512, count: 5, kind: 0 })
  state.apply(packet(0x01f4, 32, (data, bytes) => { name(bytes, 2, "Alice"); data.setUint32(26, 150001, true); data.setUint16(30, 12, true) }))
  assert.deepEqual([state.trade.phase, state.trade.partner], ["incoming", { name: "Alice", level: 12 }])
  state.apply(packet(0x01f5, 9, (data, bytes) => { bytes[2] = 3 }))
  assert.equal(state.trade.phase, "open")
  state.apply(packet(0x0b42, 62, data => { data.setUint32(2, 909, true); data.setInt32(7, 4, true) }))
  state.apply(packet(0x0b42, 62, data => { data.setUint32(2, 0, true); data.setInt32(7, 250, true) }))
  assert.deepEqual([state.trade.theirs.items.map(item => [item.id, item.count]), state.trade.theirs.zeny], [[[909, 4]], 250])
  state.offerToTrade(7, 2)
  state.apply(packet(0x00ea, 5, data => data.setUint16(2, 7, true)))
  assert.deepEqual(state.trade.mine.items.map(item => [item.id, item.count]), [[512, 2]])
  // The game never answers an offer of Zeny to the one who makes it, so it counts at once ...
  state.offerToTrade(0, 100)
  assert.equal(state.trade.mine.zeny, 100)
  // ... and an item offered after it still lands in the offer when the game answers for that item.
  state.items.set(8, { index: 8, id: 501, count: 3, kind: 0 })
  state.offerToTrade(8, 3)
  state.apply(packet(0x00ea, 5, data => data.setUint16(2, 8, true)))
  assert.deepEqual(state.trade.mine.items.map(item => [item.id, item.count]), [[512, 2], [501, 3]])
  assert.equal(state.trade.mine.zeny, 100)
  state.apply(packet(0x00ec, 3, (data, bytes) => { bytes[2] = 1 }))
  state.apply(packet(0x00ec, 3))
  assert.deepEqual([state.trade.mine.locked, state.trade.theirs.locked], [true, true])
  assert.deepEqual(packet(0x00f0, 3), { type: "tradeDone", ok: true })
  // The game announces what arrives (here 4 Red Potions, into the slot that held the 3 offered), not what leaves:
  // the 2 Apples and the 3 Red Potions that were offered go from the bag when the trade is done.
  state.apply({ type: "itemAdded", item: { index: 8, id: 501, count: 4, kind: 0 } })
  assert.equal(state.items.get(8).count, 7)
  state.apply(packet(0x00f0, 3))
  assert.equal(state.trade, undefined)
  assert.deepEqual([state.items.get(7).count, state.items.get(8).count], [3, 4])
})

test("a trade that was cancelled, or an offer whose slot holds another item, leaves the bag alone", () => {
  const state = new GameState()
  state.reset(1)
  state.items.set(7, { index: 7, id: 512, count: 5, kind: 0 })
  state.items.set(8, { index: 8, id: 501, count: 3, kind: 0 })
  state.requestTrade({ name: "Bob", level: 3 })
  state.apply(packet(0x01f5, 9, (data, bytes) => { bytes[2] = 3 }))
  state.offerToTrade(7, 2)
  state.apply(packet(0x00ea, 5, data => data.setUint16(2, 7, true)))
  state.apply(packet(0x00ee, 2))
  assert.deepEqual([state.items.get(7).count, state.items.get(8).count], [5, 3])
  // Offered, then the slot was given to another item before the trade was done: nothing to remove.
  state.requestTrade({ name: "Bob", level: 3 })
  state.apply(packet(0x01f5, 9, (data, bytes) => { bytes[2] = 3 }))
  state.offerToTrade(8, 3)
  state.apply(packet(0x00ea, 5, data => data.setUint16(2, 8, true)))
  state.apply({ type: "itemAdded", item: { index: 8, id: 503, count: 2, kind: 0 } })
  state.apply(packet(0x00f0, 3))
  assert.deepEqual([state.items.get(8).id, state.items.get(8).count], [503, 2])
})

test("a refused trade request ends the trade, with the reason", () => {
  const state = new GameState()
  state.requestTrade({ name: "Bob", level: 3 })
  assert.equal(state.trade.phase, "waiting")
  const event = packet(0x01f5, 9, (data, bytes) => { bytes[2] = 4 })
  state.apply(event)
  assert.equal(state.trade, undefined)
  assert.equal(event.result, 4)
})

test("trade requests use the 20220406 layouts", () => {
  assert.deepEqual([...tradeReply(true)], [0xe6, 0, 3])
  assert.deepEqual([...tradeReply(false)], [0xe6, 0, 4])
  assert.deepEqual([...tradeAdd(0, 1000)], [0xe8, 0, 0, 0, 0xe8, 0x03, 0, 0])
})

test("the party list, members, health, position, chat and leaving are followed", () => {
  const state = new GameState()
  state.reset(2000001)
  const member = (bytes, data, at, accountId, text, leader, online) => {
    data.setUint32(at, accountId, true)
    name(bytes, at + 8, text)
    name(bytes, at + 32, "prontera.gat")
    bytes[at + 48] = leader ? 0 : 1
    bytes[at + 49] = online ? 0 : 1
    data.setInt16(at + 50, 1, true)
    data.setInt16(at + 52, 10, true)
  }
  state.apply(packet(0x0ae5, 28 + 54 * 2, (data, bytes) => {
    name(bytes, 4, "Bifrost Crew")
    member(bytes, data, 28, 2000001, "Demo", true, true)
    member(bytes, data, 82, 2000002, "Friend", false, false)
  }))
  assert.equal(state.party.name, "Bifrost Crew")
  assert.deepEqual([...state.party.members.values()].map(m => [m.name, m.leader, m.online, m.map]), [["Demo", true, true, "prontera"], ["Friend", false, false, "prontera"]])
  state.apply(packet(0x080e, 14, data => { data.setUint32(2, 2000002, true); data.setInt32(6, 30, true); data.setInt32(10, 40, true) }))
  state.apply(packet(0x0107, 10, data => { data.setUint32(2, 2000002, true); data.setInt16(6, 150, true); data.setInt16(8, 180, true) }))
  assert.deepEqual(["hp", "maxHp", "x", "y"].map(key => state.party.members.get(2000002)[key]), [30, 40, 150, 180])
  // Told to the whole party whatever map it is on: a member's new level, its fall, and its return with a health not known yet.
  const friend = state.party.members.get(2000002)
  state.apply(packet(0x0abd, 10, data => { data.setUint32(2, 2000002, true); data.setUint16(6, 4008, true); data.setUint16(8, 71, true) }))
  assert.deepEqual([friend.job, friend.level], [4008, 71])
  const alive = dead => packet(0x0ab2, 7, (data, bytes) => { data.setUint32(2, 2000002, true); bytes[6] = dead })
  state.apply(alive(1))
  assert.deepEqual([friend.hp, friend.maxHp], [0, 40])
  state.apply(alive(0))
  assert.deepEqual([friend.hp, friend.maxHp], [undefined, undefined])
  // Fallen with a health nobody ever sent: the 0 alone marks them in the party window.
  state.apply(alive(1))
  assert.deepEqual([friend.hp, friend.maxHp], [0, undefined])
  state.apply(alive(0))
  state.apply(packet(0x0109, 8 + 12, (data, bytes) => { data.setUint32(4, 2000002, true); name(bytes, 8, "Friend : hi") }))
  assert.deepEqual(state.chat.at(-1).text, "Friend : hi")
  assert.equal(state.chat.at(-1).channel, "party")
  // Leaving is refused on some maps (result 2); then nothing changes.
  state.apply(packet(0x0105, 31, (data, bytes) => { data.setUint32(2, 2000002, true); bytes[30] = 2 }))
  assert.equal(state.party.members.size, 2)
  state.apply(packet(0x0105, 31, (data, bytes) => { data.setUint32(2, 2000002, true); name(bytes, 6, "Friend") }))
  assert.equal(state.party.members.size, 1)
  state.apply(packet(0x0105, 31, data => data.setUint32(2, 2000001, true)))
  assert.equal(state.party, undefined)
})

test("an invitation and its answer are decoded", () => {
  assert.deepEqual(packet(0x02c6, 30, (data, bytes) => { data.setUint32(2, 77, true); name(bytes, 6, "Crew") }), { type: "partyInvite", partyId: 77, name: "Crew" })
  assert.deepEqual(packet(0x02c5, 30, (data, bytes) => { name(bytes, 2, "Friend"); data.setInt32(26, 2, true) }), { type: "partyInviteResult", name: "Friend", result: 2 })
})

test("party requests use the 20220406 layouts", () => {
  const created = partyCreate("Crew")
  assert.deepEqual([created.length, created[0], created[1], ...created.subarray(2, 6)], [28, 0xe8, 0x01, 67, 114, 101, 119])
  const invite = partyInvite("Friend")
  assert.deepEqual([invite.length, invite[0], invite[1], invite[2]], [26, 0xc4, 0x02, 70])
  assert.deepEqual([...partyReply(77, true)], [0xc7, 0x02, 77, 0, 0, 0, 1])
  const chat = partyChat("Demo", "hi")
  assert.equal(new DataView(chat.buffer).getUint16(2, true), chat.length)
  assert.equal(String.fromCharCode(...chat.subarray(4, chat.length - 1)), "Demo : hi")
})

test("the skill bar comes from the server and is saved one slot at a time", () => {
  const event = packet(0x0b20, 271, (data, bytes) => {
    bytes[5] = 1; data.setUint32(6, 5, true); data.setInt16(10, 3, true)
    data.setUint32(13, 512, true)
  })
  assert.equal(event.keys.length, hotkeyCount)
  const state = new GameState()
  state.apply(event)
  assert.deepEqual(state.hotkeys.slice(0, 3), [{ skill: true, id: 5, count: 3 }, { skill: false, id: 512, count: 0 }, null])
  assert.deepEqual([...setHotkey(0, 4, { skill: true, id: 5, count: 3 })], [0x21, 0x0b, 0, 0, 4, 0, 1, 5, 0, 0, 0, 3, 0])
  assert.deepEqual([...setHotkey(0, 4)], [0x21, 0x0b, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0])
})

test("skills placed on the ground appear and go away", () => {
  const unit = packet(0x09ca, 23, (data, bytes) => {
    data.setUint32(4, 1000, true); data.setUint32(8, 2000, true); data.setUint16(12, 150, true); data.setUint16(14, 180, true)
    data.setUint32(16, 0x7f, true); bytes[20] = 1; bytes[21] = 1; bytes[22] = 5
  })
  assert.deepEqual(unit, { type: "skillUnit", id: 1000, creator: 2000, x: 150, y: 180, unit: 0x7f, range: 1, visible: true, level: 5 })
  assert.deepEqual(packet(0x0120, 6, data => data.setUint32(2, 1000, true)), { type: "skillUnitGone", id: 1000 })
})

// A two-layer STR effect: one quad that fades in over ten frames, one that steps through three textures.
// A layer is shown until its last keyframe.
function strFile() {
  const parts = []
  const u32 = value => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value, true); parts.push(b) }
  const f32 = value => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, value, true); parts.push(b) }
  const text = (value, width) => { const b = new Uint8Array(width); b.set(encoder.encode(value)); parts.push(b) }
  const key = ({ frame, type, x = 320, y = 320, alpha = 255, aniframe = 0, anitype = 0, delay = 0, angle = 0 }) => {
    u32(frame); u32(type); f32(x); f32(y)
    for (let i = 0; i < 8; i++) f32(0)
    for (const value of [-10, 10, 10, -10, -10, -10, 10, 10]) f32(value)
    f32(aniframe); u32(anitype); f32(delay); f32(angle)
    for (const value of [255, 255, 255, alpha]) f32(value)
    u32(5); u32(7); u32(0)
  }
  parts.push(encoder.encode("STRM")); u32(0x94); u32(60); u32(20); u32(2); parts.push(new Uint8Array(16))
  u32(1); text("ring.bmp", 128); u32(3)
  key({ frame: 0, type: 0, alpha: 0 })
  key({ frame: 0, type: 1, alpha: 25.5, angle: 0, x: 1, y: 0 })
  key({ frame: 20, type: 0 })
  u32(3); text("a.bmp", 128); text("b.bmp", 128); text("c.bmp", 128); u32(3)
  key({ frame: 5, type: 0 })
  key({ frame: 5, type: 1, anitype: 3, delay: 1, x: 0, y: 0 })
  key({ frame: 12, type: 0 })
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.length }
  return bytes
}

test("STR effects are read, and their keyframes play out frame by frame", () => {
  const str = parseStr(strFile())
  assert.deepEqual([str.fps, str.maxKey, str.layers.length], [60, 20, 2])
  assert.deepEqual(str.layers[1].textures, ["a.bmp", "b.bmp", "c.bmp"])
  const fade = layerState(str.layers[0], 10)
  assert.equal(fade.color[3], 255)
  assert.equal(fade.position[0], 330)
  assert.deepEqual([fade.srcBlend, fade.dstBlend], [5, 7])
  assert.equal(layerState(str.layers[1], 4), undefined, "the second layer starts at frame 5")
  assert.deepEqual([5, 6, 7, 8].map(frame => layerState(str.layers[1], frame).aniframe), [0, 1, 2, 0])
  assert.equal(layerState(str.layers[1], 13), undefined, "a layer ends at its last keyframe")
  assert.throws(() => parseStr(encoder.encode("STRX")), /bad magic/)
})
