// Native story chapters remain driven by real quest variables, inventory drops and the original menus.
import assert from "node:assert/strict"
import { test } from "node:test"
import { adventureItems, adventureStep, chooseAdventure, parseAdventureProgress } from "../bots/adventures.mjs"
import { routineRole } from "../bots/world.mjs"
import { decideAction } from "../bots/combat.mjs"
import { jobOf } from "../bots/builds.mjs"

const inventory = entries => new Map(entries.map(([id, count], index) => [index, { id, count }]))
const progress = (moscovia = 0, biolab = 0, extra = {}) => ({
  moscovia, biolab, laboratoryAccess: false, culvertAccess: false, turtleAccess: false,
  lhzSecret01: 0, lhzSecret02: 0, lhzSecret03: 0, ayothaya: 0, amatsu: 0, turtle: 0, umbala: 0,
  ...extra,
})

test("native story state is read without inventing progress", () => {
  const legacy = parseAdventureProgress("bifrost:adventure 3 5 512")
  assert.equal(legacy.moscovia, 3)
  assert.equal(legacy.biolab, 5)
  assert.equal(legacy.laboratoryAccess, true)
  const full = parseAdventureProgress("bifrost:adventure 4 9 520 6 3 2 2 5 1 0")
  assert.equal(full.laboratoryAccess, true)
  assert.equal(full.culvertAccess, true)
  assert.equal(full.turtleAccess, true)
  assert.equal(full.lhzSecret01, 6)
  assert.equal(full.ayothaya, 2)
  assert.equal(full.amatsu, 5)
  assert.equal(parseAdventureProgress("Hello traveler"), undefined)
  assert.equal(adventureStep("moscovia", undefined, inventory([])).type, "query")
})

test("Moscovia bots hear the story and gather every original ship-repair material before returning", () => {
  const start = adventureStep("moscovia", progress(), inventory([]))
  assert.equal(start.npc, "Berbayeff#npc")
  assert.ok(start.menus[0].test("Tell me."))
  assert.equal(start.menus[0].test("I'm not interested in any story."), false)
  const stories = adventureStep("moscovia", progress(1), inventory([]))
  assert.ok(stories.menus[0].test("Interesting. Keep talking."))
  assert.ok(adventureStep("moscovia", progress(2), inventory([])).menus[0].test("Lend me your ship."))
  const drops = [[7167, 10], [7317, 10], [7325, 5], [7312, 10]]
  for (let i = 0; i < drops.length; i++) {
    const next = adventureStep("moscovia", progress(3), inventory(drops.slice(0, i)))
    assert.equal(next.type, "gather")
    assert.equal(next.item, drops[i][0])
    assert.ok(adventureItems.has(next.item), "story materials are not sold during a supply trip")
  }
  assert.equal(adventureStep("moscovia", progress(3), inventory(drops)).npc, "Mr. Ibanoff#npc")
  assert.equal(adventureStep("moscovia", progress(4), inventory([])).npc, "Mr. Ibanoff#npc")
})

test("Fishbone bots earn the favor with twenty Jellopy, solve the Cube Room, and respect existing laboratory access", () => {
  assert.equal(adventureStep("biolab", progress(0, 4), inventory([]), { map: "lighthalzen", position: { x: 158, y: 92 } }).npc, "Guard#lhz01")
  assert.equal(adventureStep("biolab", progress(0, 4), inventory([]), { map: "lighthalzen", position: { x: 320, y: 224 } }).menus[0].test("Okay."), true)
  assert.equal(adventureStep("biolab", progress(0, 5), inventory([[909, 19]])).type, "gather")
  const handIn = adventureStep("biolab", progress(0, 5), inventory([[909, 20]]), { map: "lighthalzen", position: { x: 320, y: 224 } })
  assert.ok(handIn.menus[0].test("Here you go!"))
  const enterCube = adventureStep("biolab", progress(0, 6), inventory([]), { map: "lighthalzen", position: { x: 320, y: 224 } })
  assert.equal(enterCube.npc, "Fishbone")
  assert.ok(enterCube.menus[0].test("Yes."))
  assert.equal(adventureStep("biolab", { ...progress(), laboratoryAccess: true }, inventory([])).type, "complete")
})

test("bots choose reachable level-appropriate unfinished chapters and hunt outside towns", () => {
  assert.equal(chooseAdventure({ level: 5, cost: () => 0 }), undefined)
  assert.equal(
    chooseAdventure({
      level: 99,
      skip: new Set(["abyss"]),
      progress: progress(41, 10, { brasilis: 8, laboratoryAccess: true, culvertAccess: true, turtleAccess: true, ayothaya: 3, amatsu: 6 }),
      inventory: inventory([[7285, 1], [2278, 1]]),
      cost: () => 0,
    }),
    undefined,
  )
  assert.equal(chooseAdventure({ level: 99, cost: () => undefined }), undefined)
  assert.equal(routineRole("hunter", "abyss_03"), "hunter")
  assert.equal(routineRole("wanderer", "lhz_fild01"), "hunter")
  assert.equal(routineRole("sitter", "prontera"), "sitter")
})

test("a solo priest hunts instead of endlessly kiting, while party priests retain support behavior", () => {
  const ctx = {
    now: 100000, map: "prt_fild08", stance: "aggressive", job: jobOf("Priest"),
    self: { accountId: 1, position: { x: 1, y: 1 }, hp: 1000, maxHp: 1000, sp: 100, maxSp: 100 },
    units: new Map([[2, { id: 2, kind: 5, job: 1002, position: { x: 2, y: 1 }, dead: false }]]),
    inventory: new Map(), statuses: new Map(), cooldowns: new Map(), aggroTargets: new Map(), learnedSkills: new Map([[1, { level: 9 }]]),
  }
  assert.deepEqual(decideAction(ctx), { type: "attack", targetId: 2 })
  assert.equal(decideAction({ ...ctx, party: { members: new Map() } }), undefined)
})

test("Moscovia follows the map clock, both crossings, random bearings and the deck lookout", () => {
  const state = parseAdventureProgress("bifrost:adventure 4 0 0 0 0 0 0 0 0 0 6 15")
  assert.equal(state.brasilis, 6)
  assert.equal(adventureStep("moscovia", state, inventory([])).type, "defer")
  const sail = (n, map = "mosk_ship", items = []) => adventureStep("moscovia", progress(n, 0, { hour: 18 }), inventory(items), { map })
  for (const [n, expected] of [[5, "East"], [7, "North"], [20, "East"], [22, "North"], [92, "West"], [243, "South"]]) {
    assert.equal(sail(n).npc, "rudder#ship")
    assert.ok(sail(n).menus[0].test(expected))
  }
  for (const n of [4, 6, 8, 10, 11, 19, 21, 23, 25, 26]) assert.equal(sail(n).npc, "Mr. Ibanoff#npc2")
  assert.equal(sail(12).type, "warp")
  assert.equal(sail(13, "mosk_fild01").npc, "Aged Stranger#npc")
  assert.equal(sail(16, "moscovia").door.x, 256)
  assert.ok(sail(17, "mosk_in").menus[0].test("Tell the story all the while."))
  assert.ok(sail(18, "moscovia").menus[0].test("Try again to find Whale Island."))
  assert.equal(sail(30, "mosk_fild01").menus.length, 2)
  const items = [[7201, 30], [7197, 20], [7106, 20], [7065, 10]]
  for (const [i, [item]] of items.entries()) {
    assert.equal(sail(33, "moscovia", items.slice(0, i)).item, item)
    assert.ok(adventureItems.has(item))
  }
  assert.equal(sail(33, "moscovia", items).npc, "Mr. Ibanoff#npc")
  assert.ok(sail(34, "mosk_fild01").menus[0].test("I want to learn the Gusli"))
  assert.equal(sail(37, "mosk_fild01", [[2707, 1]]).type, "gusli")
  assert.equal(sail(38, "moscovia").npc, "Csar Alexsay III#npc")
  assert.equal(sail(41, "mosk_in").type, "complete")
})

test("Brasilis requires the coconut, puzzle inputs and the ghost's final hand-in", () => {
  const step = (stage, map = "bra_in01", x = 140, bag = []) =>
    adventureStep("brasilis", { brasilis: stage }, inventory(bag), { map, position: { x, y: 180 } })
  assert.equal(step(0, "brasilis").npc, "Pedro#bra")
  assert.equal(step(1, "brasilis").type, "buy")
  assert.equal(step(1, "brasilis", 100, [[11515, 1]]).npc, "Curator#bra")
  assert.deepEqual([2, 3, 4, 5].map(stage => step(stage).inputs[1]), [7, 3, 1, 7])
  assert.equal(step(6).inputs.length, 1)
  assert.equal(step(7, "bra_in01", 206).npc, "Open Manhole#todunbra")
  assert.equal(step(8).type, "complete")
})

test("Abyss Lake takes the island portal after the column consumes the drops", () => {
  const step = (map, x, y, bag = []) => adventureStep("abyss", {}, inventory(bag), { map, position: { x, y } })
  assert.equal(step("hu_fild05", 168, 304).item, 1035)
  assert.equal(step("hu_fild05", 168, 304, [[1035, 1], [1036, 1], [1037, 1]]).npc, "Column#abyss1")
  assert.equal(step("hu_fild05", 184, 204).x, 196)
  assert.equal(step("abyss_01", 260, 268).type, "complete")
})

test("a bot can resume a quest on a reachable gathering map even if the quest town is distant", () => {
  const options = { level: 99, progress: progress(33), cost: map => map === "um_fild02" ? 2 : undefined }
  assert.equal(chooseAdventure(options).key, "moscovia")
  assert.equal(chooseAdventure({ ...options, skip: new Set(["moscovia"]) }), undefined)
})
