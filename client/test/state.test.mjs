import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, lengths } from "../protocol.mjs"
import { GameState } from "../state.mjs"

function replay() {
  const state = new GameState()
  const capture = new Uint8Array(readFileSync(new URL("./fixtures/map-login.bin", import.meta.url)))
  for (const frame of new PacketStream(lengths.map).push(capture)) {
    const event = decodeMapPacket(frame.id, frame.bytes)
    if (event) state.apply(event)
  }
  return state
}

test("replaying a real session start fills in stats, inventory, skills and nearby NPCs", () => {
  const state = replay()
  assert.equal(state.self.statusPoints, 48)
  assert.equal(state.self.stats.str, 1)
  assert.ok(state.self.maxHp > 0 && state.self.maxSp > 0)
  assert.equal(state.inventoryReady, true)
  assert.deepEqual([...state.items.values()].map(item => item.id).sort(), [1201, 2301, 23484])
  assert.deepEqual(state.equipment.map(item => item.id).sort(), [1201, 2301])
  assert.deepEqual([...state.skills.keys()], [1])
  assert.equal(state.entities.size, 7)
  assert.equal(state.chat.at(-1).text.startsWith("Welcome to rAthena"), true)
})

test("items are added, stacked and removed as the server reports it", () => {
  const state = replay()
  state.apply({ type: "itemAdded", item: { index: 9, id: 501, count: 3, kind: 0, equipped: 0, location: 0 } })
  state.apply({ type: "itemAdded", item: { index: 9, id: 501, count: 2, kind: 0, equipped: 0, location: 0 } })
  assert.equal(state.items.get(9).count, 5)
  state.apply({ type: "itemRemoved", index: 9, count: 2 })
  assert.equal(state.items.get(9).count, 3)
  state.apply({ type: "itemRemoved", index: 9, count: 3 })
  assert.equal(state.items.has(9), false)
})

test("an NPC conversation walks through text, a pause, a menu and a close", () => {
  const state = new GameState()
  state.apply({ type: "npcSay", id: 7, text: "Hello" })
  state.apply({ type: "npcSay", id: 7, text: "traveller" })
  state.apply({ type: "npcNext", id: 7 })
  assert.deepEqual([state.npc.lines, state.npc.waiting], [["Hello", "traveller"], true])
  state.apply({ type: "npcSay", id: 7, text: "Choose" })
  assert.deepEqual(state.npc.lines, ["Choose"])
  state.apply({ type: "npcMenu", id: 7, options: ["Yes", "No"] })
  assert.deepEqual(state.npc.menu, ["Yes", "No"])
  state.apply({ type: "npcClose", id: 7 })
  assert.equal(state.npc.closed, true)
})

test("NPC names lose their unique suffix when displayed", () => {
  assert.equal(GameState.displayName("Guide#01prontera"), "Guide")
  assert.equal(GameState.displayName("Kafra Employee"), "Kafra Employee")
})
