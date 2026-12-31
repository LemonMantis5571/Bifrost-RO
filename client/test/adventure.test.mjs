// What the chat says of the character and its companions (client/game/adventure.mjs), and what the client asks for when
// the server tells only half of it.
import assert from "node:assert/strict"
import { test } from "node:test"
import { me, parts, turn } from "./support/parts.mjs"

const { decodeMapPacket } = await import("../map-events.mjs")
const { createAdventure } = await import("../game/adventure.mjs")
const { ui } = await import("../strings.mjs")

function game() {
  const tracked = [], seeded = []
  const made = parts({ tracking: { set: (id, on) => tracked.push([id, on]), seed: quests => seeded.push(quests) } })
  const hears = createAdventure(made.parts)
  return { ...made, tracked, seeded, hear: event => hears[event.type]?.(event) }
}

test("a skill that fails says why; Basic Skill's own limits only when it is Basic Skill", () => {
  const { told, opened, hear } = game()
  hear({ type: "skillFailed", skill: 1, cause: 0, detail: 0 })
  hear({ type: "skillFailed", skill: 544, cause: 0, detail: 0 })
  hear({ type: "skillFailed", skill: 544, cause: 1, detail: 0 })
  assert.deepEqual(told, [ui.skills.basicNeeded[0], ui.skills.failed("Skill 544"), ui.skills.failures[1]])
  assert.equal(opened.length, 3, "the crafting window hears of each, as it may be the one that waits")
})

test("/eq says what it did, and the server's reminder on every map says nothing", () => {
  const { state, told, hear } = game()
  const hears = bytes => {
    const event = decodeMapPacket(bytes[0] | (bytes[1] << 8), Uint8Array.from(bytes))
    if (!event) return
    state.apply(event)
    hear(event)
  }
  hears([0xda, 0x02, 0])
  assert.deepEqual(told, [])
  hears([0xd9, 0x02, 0, 0, 0, 0, 1, 0, 0, 0])
  assert.equal(state.showEquip, true, "so that the next /eq asks for the opposite")
  hears([0xda, 0x02, 1])
  // Whether the character may be called, which has a number of its own.
  hears([0xd9, 0x02, 1, 0, 0, 0, 0, 0, 0, 0])
  hears([0xd9, 0x02, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.equal(state.showEquip, false)
  assert.deepEqual(told, [ui.inspectEquip.shown, ui.inspectEquip.hidden])
})

test("only the character's own level and death are told, and leaving a map is no death", () => {
  const { state, told, hear } = game()
  state.self.level = 12
  hear({ type: "levelUp", id: me + 1, job: false })
  hear({ type: "levelUp", id: me, job: false })
  hear({ type: "vanish", id: me, reason: 3 })
  hear({ type: "vanish", id: me + 1, reason: 1 })
  hear({ type: "vanish", id: me, reason: 1 })
  assert.deepEqual(told, [ui.combat.baseLevelUp(12), ui.combat.died])
})

test("a pet the client knows only by its unit, or whose accessory changed, is asked about", () => {
  const { state, sent, hear } = game()
  state.pet = /** @type {any} */ ({ gid: 70, name: "" })
  hear({ type: "petState", kind: 0, id: 70 })
  state.pet.name = "Drops"
  hear({ type: "petState", kind: 0, id: 70 })
  hear({ type: "petState", kind: 3, id: 71 })
  assert.equal(sent.length, 1)
  hear({ type: "petState", kind: 3, id: 70 })
  assert.deepEqual(sent, [["petStatus"], ["petStatus"]])
})

test("feeding a homunculus says with what, or that there is none", async () => {
  const { told, hear } = game()
  hear({ type: "homunFed", itemId: 537, success: true })
  hear({ type: "homunFed", itemId: 537, success: false })
  await turn()
  assert.deepEqual(told, [ui.homunculus.fed("Item 537"), ui.homunculus.noFood("Item 537")])
})

test("a new quest is kept on screen and told; those of the sign-in are not told", () => {
  const { told, tracked, seeded, hear } = game()
  hear({ type: "quests", replace: true, quests: [{ id: 1 }] })
  assert.deepEqual([told, tracked, seeded], [[], [], [[{ id: 1 }]]])
  hear({ type: "quests", added: true, quests: [{ id: 2 }] })
  assert.deepEqual([told, tracked], [[ui.quests.added("Quest 2")], [[2, true]]])
})
