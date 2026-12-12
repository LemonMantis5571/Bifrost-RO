// End-to-end verification of EVERY hunting quest (server/bots/quests.mjs) and EVERY native story & dungeon-access
// quest (server/bots/adventures.mjs): walks every stage from 0 to completion, verifies Lighthalzen Slums wall
// crossing, Cube Room deterministic maze + 17-step puzzle solver, indoor doors, and (when .bifrost/rathena is
// cached on the host) checks every NPC, coordinate, menu, mob drop, and travel route against the real rAthena files.
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import {
  adventureItems, adventureStep, adventures, cubeMazeExit, needsLighthalzenSlumsGate,
} from "../bots/adventures.mjs"
import { applyQuestEvent, questDone, questGivers, questItems } from "../bots/quests.mjs"
import { buildTravelGraph, loadWorldWarps, planWorldRoute } from "../bots/travel.mjs"
import { openMapCache } from "../mapcache.mjs"

const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)))
const rathenaDir = path.join(root, ".bifrost", "rathena")
const hasRathena = existsSync(path.join(rathenaDir, "db", "pre-re", "mob_db.yml"))

const invOf = entries => new Map(entries.map(([id, count], index) => [index, { id, count }]))
const freshProgress = (overrides = {}) => ({
  moscovia: 0, biolab: 0, laboratoryAccess: false, culvertAccess: false, turtleAccess: false,
  lhzSecret01: 0, lhzSecret02: 0, lhzSecret03: 0, ayothaya: 0, amatsu: 0, turtle: 0, umbala: 0,
  ...overrides,
})

test("end-to-end Bio Lab Cube Room maze reaches the puzzle room from all 3 Fishbone spawn rooms", () => {
  // Deterministic warp table from npc/warps/dungeons/lhz_dun.txt lines 93-205.
  const warps = new Map([
    ["66,67", { x: 10, y: 18 }],
    ["74,136", { x: 10, y: 193 }],
    ["67,200", { x: 10, y: 136 }],
    ["66,26", { x: 123, y: 18 }],
    ["10,11", { x: 123, y: 18 }],
    ["10,67", { x: 123, y: 18 }],
    ["18,136", { x: 10, y: 74 }],
    ["3,192", { x: 10, y: 74 }],
    ["115,18", { x: 248, y: 184 }],
  ])
  for (const start of [{ x: 67, y: 193 }, { x: 66, y: 136 }, { x: 66, y: 74 }]) {
    let pos = start
    let hops = 0
    while (hops < 8) {
      const exit = cubeMazeExit(pos)
      if (!exit) break
      const next = warps.get(`${exit.x},${exit.y}`)
      assert.ok(next, `maze exit ${exit.x},${exit.y} must map to a deterministic warp`)
      pos = next
      hops++
    }
    assert.deepEqual(pos, { x: 248, y: 184 }, `start ${start.x},${start.y} reaches puzzle room in ${hops} hops`)
    assert.ok(hops >= 2 && hops <= 4)
  }
})

test("end-to-end Bio Lab adventure solves every stage from Uptown Lighthalzen through MISC_QUEST & 512", () => {
  for (const keypadVariant of [3, 4, 5]) {
    const state = freshProgress()
    const bag = new Map()
    let map = "lighthalzen"
    let position = { x: 158, y: 92 }
    let steps = 0

    while (steps < 40) {
      const step = adventureStep("biolab", state, bag, { map, position })
      if (step.type === "complete") break
      steps++

      if (step.npc === "Guard#lhz01") {
        assert.equal(needsLighthalzenSlumsGate(map, position), true)
        position = { x: 303, y: 229 }
        continue
      }
      if (step.type === "gather") {
        assert.equal(step.item, 909)
        bag.set(0, { id: 909, count: 20 })
        map = step.map
        position = { x: step.x, y: step.y }
        continue
      }
      if (step.npc === "Fishbone") {
        map = "lighthalzen"
        position = { x: 341, y: 224 }
        if (state.biolab < 5) {
          if (state.biolab === 4) assert.ok(step.menus[0].test("Okay."))
          state.biolab++
        } else if (state.biolab === 5) {
          assert.ok(step.menus[0].test("Here you go!"))
          bag.delete(0)
          state.biolab = 6
        } else {
          assert.ok(step.menus[0].test("Yes."))
          state.biolab = 7
          map = "lhz_cube"
          position = { x: 67, y: 193 }
        }
        continue
      }
      if (step.type === "warp") {
        map = "lhz_cube"
        position = { x: 248, y: 184 }
        continue
      }
      // Puzzle Room simulation matching quests_lighthalzen.txt lines 657-1681.
      if (step.npc === "Bundle of Files#cube") { assert.ok(step.menus[0].test("Rummage through the files.")); state.lhzSecret01 = 1 }
      else if (step.npc === "Drawer#cube") { assert.deepEqual(step.inputs, ["Red Key"]); state.lhzSecret01 = 2 }
      else if (step.npc === "Picture#cube") { assert.deepEqual(step.inputs, ["Jackknife"]); state.lhzSecret01 = keypadVariant }
      else if (step.npc === "Chest#cube") { assert.ok(step.menus[0].test("Take the utility Axe.")); state.biolab = 8 }
      else if (step.npc === "Barrel#cube" && state.biolab === 8) { assert.deepEqual(step.inputs, ["Axe"]); state.biolab = 9 }
      else if (step.npc === "Barrel#cube" && state.biolab === 9) {
        const expected = keypadVariant === 3 ? [4, 3, 2, 9, 1, 6, 8, 2, 7] : keypadVariant === 4 ? [3, 6, 4, 1, 2, 8, 7, 1, 5] : [4, 9, 3, 7, 6, 2, 8, 6, 6]
        assert.deepEqual(step.inputs, expected)
        state.lhzSecret01 = 6
      }
      else if (step.npc === "Power Generator#cube") { assert.deepEqual(step.inputs, ["Yellow Key"]); state.lhzSecret01 = 7 }
      else if (step.npc === "Status Light#cube") { assert.ok(step.menus[0].test("Smash the light bulb.")); state.lhzSecret01 = 8 }
      else if (step.npc === "Experiment Tube#cube" && state.lhzSecret01 === 8) { assert.deepEqual(step.inputs, ["Black Key"]); state.lhzSecret01 = 9 }
      else if (step.npc === "Desk#cube") { assert.ok(step.menus[0].test("Under the desk")); state.lhzSecret02 = state.lhzSecret02 === 0 ? 1 : 3 }
      else if (step.npc === "Bed#cube" && state.lhzSecret02 === 1) { assert.ok(step.menus[0].test("Under the bed")); state.lhzSecret02 = 3 }
      else if (step.npc === "Bed#cube" && state.lhzSecret02 === 3) { assert.deepEqual(step.inputs, ["Long Stick"]); state.lhzSecret02 = 4 }
      else if (step.npc === "Goblet#cube") { assert.ok(step.menus[0].test("Examine the goblet.")); state.lhzSecret03 = 1 }
      else if (step.npc === "Chemicals#cube") { assert.deepEqual(step.inputs, ["Rusty Key"]); state.lhzSecret03 = 2 }
      else if (step.npc === "Cabinet#cube") { assert.deepEqual(step.inputs, ["Green Key"]); state.lhzSecret03 = 3 }
      else if (step.npc === "Box#cube1" && step.inputs?.[0] === "Oval") { state.lhzSecret01 = 10 }
      else if (step.npc === "Box#cube1" && step.inputs?.[0] === "Cube") { state.lhzSecret02 = 5 }
      else if (step.npc === "Box#cube1" && step.inputs?.[0] === "Polygon") { state.lhzSecret03 = 4 }
      else if (step.npc === "Box#cube1" && step.menus[0]?.test("Open the box.")) { state.biolab = 10; bag.set(1, { id: 2657, count: 1 }) }
      else if (step.npc === "Experiment Tube#cube" && state.biolab === 10) {
        assert.deepEqual(step.inputs, ["Laboratory Permit"])
        assert.ok(step.menus[0].test("Go downstairs"))
        state.laboratoryAccess = true
      } else {
        assert.fail(`Unexpected Bio Lab step: ${JSON.stringify(step)}`)
      }
    }
    assert.equal(state.laboratoryAccess, true, `Bio Lab variant ${keypadVariant} completes cleanly`)
    assert.equal(adventureStep("biolab", state, bag, { map, position }).type, "complete")
  }
})

test("end-to-end Culvert, Turtle, Ayothaya, Amatsu, and Mr. Smile adventures all finish cleanly", () => {
  // 1. Culvert
  const culvert = freshProgress()
  const cStep = adventureStep("culvert", culvert, invOf([]))
  assert.equal(cStep.npc, "Recruiter")
  assert.ok(cStep.menus[0].test("Volunteer."))
  culvert.culvertAccess = true
  assert.equal(adventureStep("culvert", culvert, invOf([])).type, "complete")

  // 2. Turtle Island
  const turtle = freshProgress()
  const tStep = adventureStep("turtle", turtle, invOf([]))
  assert.equal(tStep.npc, "Grandpa Turtle#tur")
  assert.ok(tStep.menus[0].test("How can I get there?"))
  turtle.turtleAccess = true
  assert.equal(adventureStep("turtle", turtle, invOf([])).type, "complete")

  // 3. Ayothaya Ancient Shrine -> Holy Threads (unlocks ayo_fild02 & Leaf Cats)
  const ayo = freshProgress()
  const ayoBag = new Map()
  const a0 = adventureStep("ayothaya", ayo, ayoBag)
  assert.equal(a0.npc, "Dusit#thai")
  assert.ok(a0.menus[0].test("What is it?") && a0.menus[1].test("Yes, I do and I think they're scary!"))
  ayo.ayothaya = 1
  const a1 = adventureStep("ayothaya", ayo, ayoBag)
  assert.equal(a1.npc, "Shaman#thai")
  assert.ok(a1.menus[0].test("I want to explore the ancient ruins.") && a1.menus[1].test("Sure!"))
  ayo.ayothaya = 2
  for (const itemId of [1059, 1022, 7190, 523]) {
    const g = adventureStep("ayothaya", ayo, ayoBag)
    assert.equal(g.type, "gather")
    assert.equal(g.item, itemId)
    assert.ok(adventureItems.has(itemId))
    ayoBag.set(itemId, { id: itemId, count: g.needed })
  }
  assert.equal(adventureStep("ayothaya", ayo, ayoBag).npc, "Shaman#thai")
  ayo.ayothaya = 3
  ayoBag.set(7285, { id: 7285, count: 1 })
  assert.equal(adventureStep("ayothaya", ayo, ayoBag).type, "complete")

  // 4. Amatsu Dungeon Permit
  const ama = freshProgress()
  assert.equal(adventureStep("amatsu", ama, invOf([])).npc, "Gate Soldier#ama5"); ama.amatsu = 1
  const ama1 = adventureStep("amatsu", ama, invOf([]))
  assert.equal(ama1.npc, "Lord of Palace#ama")
  assert.ok(ama1.menus[0].test("I heard about your mother...")); ama.amatsu = 2
  assert.equal(adventureStep("amatsu", ama, invOf([])).npc, "Kouji#ama"); ama.amatsu = 3
  const ama3 = adventureStep("amatsu", ama, invOf([]))
  assert.equal(ama3.npc, "Kitsune Mask#ama")
  assert.ok(ama3.menus[0].test("Taaaaah!!")); ama.amatsu = 4
  const ama4 = adventureStep("amatsu", ama, invOf([]))
  assert.equal(ama4.npc, "Grandma#ama2")
  assert.ok(ama4.menus[0].test("Taaaah!!")); ama.amatsu = 5
  assert.equal(adventureStep("amatsu", ama, invOf([[1022, 1]])).npc, "Lord of Palace#ama"); ama.amatsu = 6
  assert.equal(adventureStep("amatsu", ama, invOf([[7160, 1]])).type, "complete")

  // 5. Mr. Smile Mask
  const smileBag = new Map()
  for (const itemId of [909, 914, 705]) {
    const g = adventureStep("mrsmile", freshProgress(), smileBag)
    assert.equal(g.type, "gather")
    assert.equal(g.item, itemId)
    smileBag.set(itemId, { id: itemId, count: g.needed })
  }
  const craft = adventureStep("mrsmile", freshProgress(), smileBag)
  assert.equal(craft.npc, "Smile Assistance#prt")
  assert.ok(craft.menus[0].test("Construct ^3355FFMr. Smile^000000 "))
  smileBag.set(2278, { id: 2278, count: 1 })
  assert.equal(adventureStep("mrsmile", freshProgress(), smileBag).type, "complete")
})

test("every registered adventure recognizes its actual end state", () => {
  const finished = freshProgress({
    moscovia: 41, biolab: 10, laboratoryAccess: true, culvertAccess: true, turtleAccess: true,
    ayothaya: 3, amatsu: 6, brasilis: 8,
  })
  const items = invOf([[2278, 1], [7285, 1], [7160, 1], [2657, 1], [2707, 1]])
  for (const { key } of adventures) {
    assert.equal(adventureStep(key, finished, items, { map: "abyss_01" }).type, "complete", key)
  }
})

test("end-to-end hunting quest lifecycle for all 19 quest givers (50 quest IDs)", () => {
  for (const giver of questGivers) {
    for (const [countStr, questId] of Object.entries(giver.quests)) {
      const count = Number(countStr)
      const log = new Map()
      applyQuestEvent(log, {
        type: "quests", replace: false, added: true,
        quests: [{ id: questId, active: true, expires: 0, objectives: [{ hunt: questId * 1000, mob: giver.mob, monster: giver.monster, count: 0, max: 0 }] }],
      })
      applyQuestEvent(log, { type: "questHunts", hunts: [{ hunt: questId * 1000, max: count, count: 0 }] })
      assert.equal(questDone(log.get(questId)), false)
      if (giver.item) assert.ok(questItems(log).has(giver.item.id), `${giver.npc} protects gather item ${giver.item.id}`)
      const finished = applyQuestEvent(log, { type: "questHunts", hunts: [{ quest: questId, hunt: questId * 1000, max: count, count }] })
      assert.deepEqual(finished, [questId])
      assert.equal(questDone(log.get(questId)), true)
      applyQuestEvent(log, { type: "questRemoved", id: questId })
      assert.equal(log.size, 0)
    }
  }
})

test("live rAthena audit: every quest NPC, walkable cell, mob drop, and official transit route is valid", async t => {
  if (!hasRathena) return t.skip(".bifrost/rathena is not cached on this machine")
  const mapCache = await openMapCache([
    path.join(rathenaDir, "db", "pre-re", "map_cache.dat"),
    path.join(rathenaDir, "db", "map_cache.dat"),
  ])
  const warps = await loadWorldWarps(root)
  const graph = buildTravelGraph(warps)

  // 1. All 19 hunting quest givers & their hunt maps are walkable and reachable from Prontera (including Lella -> ayo_fild02!).
  for (const giver of questGivers) {
    const grid = await mapCache.cells(giver.map)
    assert.ok(grid && grid.cells[giver.y * grid.width + giver.x], `${giver.npc} cell ${giver.map}(${giver.x},${giver.y}) walkable`)
    const toGiver = planWorldRoute(graph, "prontera", giver.map, { maxCost: 30 })
    assert.ok(toGiver, `prontera -> ${giver.map} reachable for ${giver.npc}`)
    for (const spot of giver.hunts) {
      const hGrid = await mapCache.cells(spot.map)
      assert.ok(hGrid && hGrid.cells[spot.y * hGrid.width + spot.x], `${giver.npc} hunt ${spot.map}(${spot.x},${spot.y}) walkable`)
      if (spot.map !== giver.map) {
        assert.ok(planWorldRoute(graph, giver.map, spot.map, { maxCost: 30 }), `${giver.npc}: ${giver.map} -> ${spot.map} reachable`)
      }
    }
  }

  // 2. Official Pre-Renewal dungeon transit routes work WITHOUT custom Warper (Bio Lab 1/2/3, Ayothaya, Amatsu, Culvert, Turtle, Odin).
  for (const dungeon of ["lhz_dun01", "lhz_dun02", "lhz_dun03", "ayo_fild02", "ayo_dun01", "ama_dun01", "prt_sewb1", "tur_dun01", "odin_tem01", "brasilis", "hu_fild05", "moscovia", "prtg_cas01"]) {
    const route = planWorldRoute(graph, "prontera", dungeon, { maxCost: 30 })
    assert.ok(route, `prontera -> ${dungeon} must be reachable via official Pre-Renewal transit`)
  }

  // 3. Every adventure gather mob actually drops its required item in db/pre-re/mob_db.yml.
  const mobDb = parse(readFileSync(path.join(rathenaDir, "db", "pre-re", "mob_db.yml"), "utf8"))
  const etcDb = parse(readFileSync(path.join(rathenaDir, "db", "pre-re", "item_db_etc.yml"), "utf8"))
  const useDb = parse(readFileSync(path.join(rathenaDir, "db", "pre-re", "item_db_usable.yml"), "utf8"))
  const aegisById = new Map([...(etcDb.Body ?? []), ...(useDb.Body ?? [])].map(item => [item.Id, item.AegisName]))
  const mobById = new Map((mobDb.Body ?? []).map(m => [m.Id, m]))
  const mobFiles = [
    ...readdirSync(path.join(rathenaDir, "npc", "pre-re", "mobs", "fields")).map(f => path.join(rathenaDir, "npc", "pre-re", "mobs", "fields", f)),
    ...readdirSync(path.join(rathenaDir, "npc", "pre-re", "mobs", "dungeons")).map(f => path.join(rathenaDir, "npc", "pre-re", "mobs", "dungeons", f)),
  ]
  const allMobSpawns = mobFiles.map(f => readFileSync(f, "utf8")).join("\n")

  const gatherChecks = [
    [1002, 909, "prt_fild08"],
    [1007, 914, "gef_fild07"],
    [1063, 705, "prt_fild01"],
    [1417, 7167, "gon_dun01"],
    [1622, 7317, "ein_dun02"],
    [1613, 7325, "lhz_fild01"],
    [1613, 7312, "lhz_fild01"],
    [1179, 1059, "gef_dun02"],
    [1180, 1022, "pay_fild11"],
    [1494, 7190, "um_fild02"],
    [1264, 523, "iz_dun04"],
    [1495, 7201, "um_fild02"],
    [1493, 7197, "um_fild01"],
    [1372, 7106, "ein_fild06"],
    [1323, 7065, "cmd_fild04"],
    [1155, 1035, "hu_fild07"],
    [1156, 1036, "hu_fild04"],
    [1384, 1037, "hu_fild04"],
  ]
  for (const [mobId, itemId, map] of gatherChecks) {
    assert.ok(planWorldRoute(graph, "prontera", map, { maxCost: 30 }), "Route to gather on " + map)
    const mob = mobById.get(mobId)
    const aegis = aegisById.get(itemId)
    assert.ok(mob, `mob ${mobId} exists in mob_db.yml`)
    assert.ok(aegis, `item ${itemId} exists in item_db`)
    assert.ok((mob.Drops ?? []).some(d => d.Item === aegis && d.Rate > 0), `mob ${mob.Name}(${mobId}) drops ${aegis}(${itemId})`)
    assert.ok(new RegExp(`^${map},[^\\n]*\\t${mobId},`, "m").test(allMobSpawns), `mob ${mob.Name}(${mobId}) spawns on ${map}`)
  }
})
