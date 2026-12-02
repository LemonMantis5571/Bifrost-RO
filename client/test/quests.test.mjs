// The Quest Log's packets (rAthena clif_quest_* at PACKETVER 20220406), the live hunting counts and quests put on
// hold in the game state, and which quests Bifrost keeps on screen.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { lengths, questActive } from "../protocol.mjs"
import { createQuestTracking, formatTimeLeft, questTimeLine } from "../quest-tracking.mjs"
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"

const encoder = new TextEncoder()

function packet(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  if (lengths.map.get(id) === -1) data.setUint16(2, size, true)
  fill?.(data, bytes)
  return decodeMapPacket(id, bytes)
}

// ZC_ADD_QUEST_EX for quest 60100 hunting 3 of 10 Poring (hunt 60100000), as clif_quest_add writes it.
const added = () => packet(0x09f9, 143, (data, bytes) => {
  data.setUint32(2, 60100, true)
  bytes[6] = 1
  data.setUint32(11, 1_900_000_000, true)
  data.setUint16(15, 1, true)
  data.setUint32(17, 60100000, true)
  data.setUint32(25, 1002, true)
  data.setUint16(33, 3, true)
  bytes.set(encoder.encode("Poring"), 35)
})

test("a new quest carries its hunts, and the counts and totals follow in their own packets", () => {
  assert.equal(lengths.map.get(0x09f9), 143)
  assert.deepEqual(added(), {
    type: "quests", replace: false, added: true,
    quests: [{ id: 60100, active: true, expires: 1_900_000_000, objectives: [{ hunt: 60100000, mob: 1002, monster: "Poring", count: 3, max: 0 }] }],
  })
  // ZC_HUNTING_QUEST_INFO: <hunt>.L <mob>.L <total>.W <killed>.W
  assert.deepEqual(packet(0x08fe, 16, data => {
    data.setUint32(4, 60100000, true); data.setUint32(8, 1002, true); data.setUint16(12, 10, true); data.setUint16(14, 3, true)
  }), { type: "questHunts", hunts: [{ hunt: 60100000, max: 10, count: 3 }] })
  // ZC_UPDATE_MISSION_HUNT_EX: <hunts>.W { <quest>.L <hunt>.L <total>.W <killed>.W }
  assert.deepEqual(packet(0x09fa, 18, data => {
    data.setUint16(4, 1, true); data.setUint32(6, 60100, true); data.setUint32(10, 60100000, true); data.setUint16(14, 10, true); data.setUint16(16, 4, true)
  }), { type: "questHunts", hunts: [{ quest: 60100, hunt: 60100000, max: 10, count: 4 }] })
  assert.deepEqual(packet(0x02b7, 7, (data, bytes) => { data.setUint32(2, 60100, true); bytes[6] = 0 }), { type: "questState", id: 60100, active: false })
})

test("hunting counts move in the state, and a finished hunt is reported once", () => {
  const state = new GameState()
  const reports = []
  state.on("quests", detail => reports.push(detail?.done ?? []))
  state.apply(added())
  state.apply({ type: "questHunts", hunts: [{ hunt: 60100000, max: 10, count: 3 }] })
  const hunt = state.quests.get(60100).objectives[0]
  assert.deepEqual([hunt.count, hunt.max], [3, 10])
  state.apply({ type: "questHunts", hunts: [{ quest: 60100, hunt: 60100000, max: 10, count: 10 }] })
  assert.equal(hunt.count, 10)
  assert.deepEqual(reports.at(-1).map(objective => objective.monster), ["Poring"])
  state.apply({ type: "questHunts", hunts: [{ quest: 60100, hunt: 60100000, max: 10, count: 10 }] })
  assert.deepEqual(reports.at(-1), [])
  // A hunt for a quest the log does not hold is ignored.
  assert.equal(state.apply({ type: "questHunts", hunts: [{ quest: 1, hunt: 1000, max: 1, count: 1 }] }), true)
})

test("a quest put on hold moves between the two lists", () => {
  const state = new GameState()
  state.apply(added())
  assert.equal(state.apply({ type: "questState", id: 60100, active: false }), true)
  assert.equal(state.quests.get(60100).active, false)
  assert.equal(state.apply({ type: "questState", id: 999, active: true }), false)
  // CZ_ACTIVE_QUEST: <quest>.L <active>.B
  assert.deepEqual([...questActive(60100, false)], [0xb6, 0x02, 0xc4, 0xea, 0x00, 0x00, 0])
  assert.deepEqual([...questActive(60100, true)].at(-1), 1)
})

test("quests shown on screen are kept per character, and a first visit shows the active hunts", () => {
  const saved = new Map()
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const tracking = createQuestTracking(storage)
  tracking.use("Heimdall")
  tracking.seed([
    { id: 1, active: true, objectives: [{ hunt: 1000 }] },
    { id: 2, active: true, objectives: [] },
    { id: 3, active: false, objectives: [{ hunt: 3000 }] },
  ])
  assert.deepEqual([1, 2, 3].map(id => tracking.has(id)), [true, false, false])
  tracking.set(2, true)
  tracking.set(1, false)
  // A later list does not undo the player's choice.
  tracking.seed([{ id: 1, active: true, objectives: [{ hunt: 1000 }] }])
  assert.deepEqual([1, 2].map(id => tracking.has(id)), [false, true])
  assert.deepEqual(JSON.parse(saved.get("bifrost.quests.shown.Heimdall")), [2])
  const again = createQuestTracking(storage)
  again.use("Heimdall")
  assert.equal(again.has(2), true)
  again.use("Freya")
  assert.equal(again.has(2), false)
})

test("a quest's time left is written the short way", () => {
  assert.equal(formatTimeLeft(2 * 86400 + 4 * 3600 + 60), "2d 4h")
  assert.equal(formatTimeLeft(2 * 3600 + 13 * 60 + 5), "2h 13m")
  assert.equal(formatTimeLeft(45 * 60), "45m")
  assert.equal(formatTimeLeft(30.9), "30s")
  assert.equal(questTimeLine({ expires: 0 }, ui.quests), "")
  assert.equal(questTimeLine({ expires: 1000 + 90 }, ui.quests, 1000 * 1000), "Ends in 1m")
  assert.equal(questTimeLine({ expires: 999 }, ui.quests, 1000 * 1000), ui.quests.timeUp)
})

test("native quest indicators include zero-valued exclamations and a distinct removal effect", () => {
  const marker = effect => packet(0x0446, 14, data => {
    data.setUint32(2, 77, true); data.setUint16(6, 171, true); data.setUint16(8, 71, true)
    data.setUint16(10, effect, true); data.setUint16(12, 2, true)
  })
  assert.equal(lengths.map.get(0x0446), 14)
  assert.deepEqual(marker(0), { type: "questMarker", id: 77, x: 171, y: 71, effect: 0, color: 2 })
  const state = new GameState()
  state.reset(1)
  state.apply(marker(0))
  assert.equal(state.questMarkers.get(77).effect, 0)
  state.apply(marker(1))
  assert.equal(state.questMarkers.get(77).effect, 1)
  state.apply(marker(9999))
  assert.equal(state.questMarkers.size, 0)
  state.apply(marker(0))
  state.apply({ type: "map", map: "prontera.gat", position: { x: 1, y: 1 }, accountId: 1 })
  assert.equal(state.questMarkers.size, 0)
})
