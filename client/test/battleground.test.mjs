// Battleground packets: the queue requests the client sends and the team, score and queue news it reads
// (layouts from rAthena's clif.cpp at the pinned commit).
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { battlegroundAdmission, battlegroundApply, battlegroundCancel, lengths, teamChat, view } from "../protocol.mjs"

const kvm = "KVM (Level 80 and up)"
const latin1 = (bytes, offset, width) => String.fromCharCode(...bytes.subarray(offset, offset + width)).replace(/\0.*$/s, "")

function frame(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = view(bytes)
  data.setUint16(0, id, true)
  fill(bytes, data)
  return bytes
}
const putName = (bytes, offset, name) => bytes.set(Uint8Array.from(name, c => c.charCodeAt(0)), offset)

test("joining, leaving and answering a battleground queue match rAthena's packet layouts", () => {
  const apply = battlegroundApply(kvm)
  assert.equal(apply.length, 28)
  assert.equal(view(apply).getUint16(0, true), 0x08d7)
  assert.equal(view(apply).getUint16(2, true), 1)
  assert.equal(latin1(apply, 4, 24), kvm)

  const cancel = battlegroundCancel(kvm)
  assert.equal(cancel.length, 26)
  assert.equal(view(cancel).getUint16(0, true), 0x08da)
  assert.equal(latin1(cancel, 2, 24), kvm)

  const yes = battlegroundAdmission(true, kvm)
  assert.equal(yes.length, 51)
  assert.equal(view(yes).getUint16(0, true), 0x08e0)
  assert.equal(yes[2], 1)
  assert.equal(latin1(yes, 3, 24), kvm)
  assert.equal(latin1(yes, 27, 24), kvm)
  assert.equal(battlegroundAdmission(false, kvm)[2], 2)
})

test("every battleground packet the server sends has the length its frame decodes", () => {
  for (const [id, size] of [[0x02dd, 32], [0x02de, 6], [0x02df, 36], [0x0a0e, 14], [0x08d8, 27], [0x08d9, 30], [0x08db, 27], [0x08df, 50], [0x08e1, 51], [0x090e, 2]]) {
    assert.equal(lengths.map.get(id), size, `0x${id.toString(16)}`)
  }
})

test("team, score, teammates and queue news decode to plain events", () => {
  const camp = decodeMapPacket(0x02dd, frame(0x02dd, 32, (bytes, data) => {
    data.setUint32(2, 2000001, true)
    putName(bytes, 6, "Galen")
    data.setUint16(30, 3, true)
  }))
  assert.deepEqual(camp, { type: "camp", id: 2000001, name: "Galen", camp: 3 })

  assert.deepEqual(decodeMapPacket(0x02de, frame(0x02de, 6, (_, data) => { data.setUint16(2, 4, true); data.setUint16(4, 2, true) })),
    { type: "battlegroundScore", lion: 4, eagle: 2 })

  const moved = decodeMapPacket(0x02df, frame(0x02df, 36, (bytes, data) => {
    data.setUint32(2, 2000002, true)
    putName(bytes, 6, "Mira")
    data.setUint16(30, 4009, true)
    data.setInt16(32, 61, true)
    data.setInt16(34, 120, true)
  }))
  assert.deepEqual(moved.position, { x: 61, y: 120 })
  assert.equal(moved.job, 4009)
  const left = decodeMapPacket(0x02df, frame(0x02df, 36, (_, data) => { data.setInt16(32, -1, true); data.setInt16(34, -1, true) }))
  assert.equal(left.position, undefined)

  assert.deepEqual(decodeMapPacket(0x0a0e, frame(0x0a0e, 14, (_, data) => {
    data.setUint32(2, 2000002, true)
    data.setUint32(6, 900, true)
    data.setUint32(10, 12000, true)
  })), { type: "campHealth", id: 2000002, hp: 900, maxHp: 12000 })

  const applied = decodeMapPacket(0x08d8, frame(0x08d8, 27, bytes => { bytes[2] = 1; putName(bytes, 3, kvm) }))
  assert.deepEqual(applied, { type: "battlegroundApplied", result: "accepted", name: kvm })
  assert.equal(decodeMapPacket(0x08d8, frame(0x08d8, 27, bytes => { bytes[2] = 6 })).result, "level")

  assert.deepEqual(decodeMapPacket(0x08d9, frame(0x08d9, 30, (bytes, data) => { putName(bytes, 2, kvm); data.setUint32(26, 9, true) })),
    { type: "battlegroundQueue", name: kvm, waiting: 9 })
  assert.deepEqual(decodeMapPacket(0x08df, frame(0x08df, 50, bytes => { putName(bytes, 2, kvm); putName(bytes, 26, kvm) })),
    { type: "battlegroundReady", name: kvm, lobby: kvm })
  assert.equal(decodeMapPacket(0x08db, frame(0x08db, 27, bytes => { bytes[2] = 1 })).ok, true)
  assert.deepEqual(decodeMapPacket(0x090e, frame(0x090e, 2, () => {})), { type: "battlegroundQueueEnded" })
})

test("the team's chat goes out and comes back as rAthena lays it out", () => {
  // CZ_BATTLEFIELD_CHAT carries "name : message" and an ending zero, as talk and party chat do (clif_process_message).
  const said = teamChat("Lemon", "left side")
  assert.equal(view(said).getUint16(0, true), 0x02db)
  assert.equal(view(said).getUint16(2, true), said.length)
  assert.equal(latin1(said, 4, said.length - 4), "Lemon : left side")
  assert.equal(said.at(-1), 0)
  // ZC_BATTLEFIELD_CHAT (clif_bg_message): <len>.W <account>.L <name>.24B <"name : message">
  const line = "Mint : on my way"
  const heard = frame(0x02dc, 32 + line.length + 1, (bytes, data) => {
    data.setUint16(2, bytes.length, true)
    data.setUint32(4, 2000002, true)
    putName(bytes, 8, "Mint")
    putName(bytes, 32, line)
  })
  assert.equal(lengths.map.get(0x02dc), -1)
  assert.deepEqual(decodeMapPacket(0x02dc, heard), { type: "teamChat", accountId: 2000002, text: line })
})

test("the game state knows each side, the queue and the score, and forgets the teams on leaving", async () => {
  const { GameState } = await import("../state.mjs")
  const state = new GameState()
  state.reset(100)
  state.apply({ type: "map", map: "bat_c01.gat", position: { x: 52, y: 129 }, accountId: 100 })
  // The enemy's team can arrive before the character itself, and the own team after.
  state.apply({ type: "camp", id: 200, name: "Croix", camp: 2 })
  state.apply({ type: "camp", id: 100, name: "Me", camp: 1 })
  state.apply({ type: "camp", id: 300, name: "Ally", camp: 1 })
  assert.equal(state.isEnemy(200), true)
  assert.equal(state.isEnemy(300), false)
  assert.equal(state.isTeammate(300), true)
  assert.equal(state.isEnemy(100), false)
  assert.equal(state.isEnemy(999), false)
  state.apply({ type: "battlegroundScore", lion: 5, eagle: 4 })
  assert.deepEqual(state.battleground.score, { lion: 5, eagle: 4 })
  // A respawn moves the character on the same map: the teams and the score stay (Flavius sends the score only
  // when a round ends).
  state.apply({ type: "map", map: "bat_c01.gat", position: { x: 147, y: 55 }, accountId: 100 })
  assert.deepEqual(state.battleground.score, { lion: 5, eagle: 4 })
  assert.equal(state.isEnemy(200), true)

  state.apply({ type: "battlegroundApplied", result: "accepted", name: kvm })
  state.apply({ type: "battlegroundQueue", name: kvm, waiting: 9 })
  assert.equal(state.battleground.queue.status, "waiting")
  assert.equal(state.battleground.queue.waiting, 9)
  state.apply({ type: "battlegroundReady", name: kvm, lobby: kvm })
  assert.equal(state.battleground.queue.status, "ready")
  state.apply({ type: "battlegroundApplied", result: "duplicate", name: kvm })
  assert.equal(state.battleground.queue.status, "ready")

  state.apply({ type: "map", map: "bat_room.gat", position: { x: 154, y: 150 }, accountId: 100 })
  assert.equal(state.battleground.camp, 0)
  assert.equal(state.isEnemy(200), false)
  assert.equal(state.battleground.score, undefined)
  // The queue outlives a map change; the server ends it with 0x090e.
  assert.equal(state.battleground.queue.status, "ready")
  state.apply({ type: "battlegroundQueueEnded" })
  assert.equal(state.battleground.queue, undefined)

  state.apply({ type: "battlegroundApplied", result: "level", name: kvm })
  assert.deepEqual([state.battleground.queue.status, state.battleground.queue.reason], ["refused", "level"])
})

test("a duplicate application recovers a queue whose original acceptance was missed", async () => {
  const { GameState } = await import("../state.mjs")
  const state = new GameState()
  state.reset(100)
  state.apply({ type: "battlegroundApplied", result: "duplicate", name: kvm })
  assert.equal(state.battleground.queue.name, kvm)
  assert.equal(state.battleground.queue.status, "waiting")
  state.apply({ type: "battlegroundCancelled", ok: true, name: kvm })
  assert.equal(state.battleground.queue, undefined)
})
