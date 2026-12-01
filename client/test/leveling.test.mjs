// Bifrost's leveling help in the client: the server's hidden line, the places the guide picks for a level, the
// element tips, and how much of the EXP bar Rested EXP covers.
import assert from "node:assert/strict"
import { test } from "node:test"
import { elementName, elementTip, levelingQuestion, parseLeveling, raceName, rankSpots, restedShare, routeSteps, targetLevels, weaknessOf } from "../leveling.mjs"
import { GameState } from "../state.mjs"

test("the leveling script's line says whether the guide is on and how much Rested EXP is left", () => {
  assert.deepEqual(levelingQuestion, { to: "npc:BifrostLeveling", text: "status" })
  assert.deepEqual(parseLeveling("bifrost:leveling guide=1 rested=12400/37500"), { guide: true, rested: { pool: 12400, cap: 37500 } })
  assert.deepEqual(parseLeveling("bifrost:leveling guide=0 rested=off"), { guide: false, rested: undefined })
  assert.deepEqual(parseLeveling("bifrost:leveling guide=1 rested=0/150"), { guide: true, rested: { pool: 0, cap: 150 } })
  assert.equal(parseLeveling("bifrost:party 1:2/3:4/5"), undefined)
  assert.equal(parseLeveling("Welcome to Prontera"), undefined)
})

test("the game state takes the line in and keeps it out of the chat", () => {
  const state = new GameState()
  const seen = []
  state.on("leveling", change => seen.push(change))
  state.apply({ type: "message", channel: "system", text: "bifrost:leveling guide=1 rested=500/900" })
  assert.deepEqual(state.leveling, { guide: true, rested: { pool: 500, cap: 900 } })
  assert.equal(state.chat.length, 0)
  state.apply({ type: "message", channel: "system", text: "bifrost:leveling guide=1 rested=0/900" })
  assert.equal(seen.at(-1).before.rested.pool, 500)
  assert.equal(seen.at(-1).after.rested.pool, 0)
  state.reset()
  assert.equal(state.leveling, undefined)
})

const monster = (name, level, hp, baseExp, extra = {}) => ({ name, level, hp, baseExp, jobExp: baseExp, element: "Neutral", elementLevel: 1, race: "Formless", size: "Small", aggressive: false, ...extra })

const data = {
  monsters: {
    1: monster("Poring", 1, 50, 2, { element: "Water", race: "Plant" }),
    2: monster("Lunatic", 3, 60, 6, { race: "Brute" }),
    3: monster("Skeleton", 10, 234, 30, { element: "Undead", race: "Undead", aggressive: true }),
    4: monster("Orc Zombie", 24, 2000, 300, { element: "Undead", race: "Undead", aggressive: true }),
    5: monster("Raydric", 52, 8613, 3410, { element: "Dark", race: "Demihuman", aggressive: true }),
    6: monster("Fabre", 2, 63, 3, { element: "Earth", race: "Insect" }),
  },
  spots: [
    { map: "prt_fild08", kind: "field", monsters: [[1, 70], [2, 40]], route: [] },
    { map: "prt_fild05", kind: "field", monsters: [[6, 60], [2, 10]], route: [] },
    { map: "pay_dun00", kind: "dungeon", monsters: [[3, 35], [1, 5]], route: [] },
    { map: "orcsdun01", kind: "dungeon", monsters: [[4, 80]], route: [] },
    { map: "gl_knt01", kind: "dungeon", monsters: [[5, 60]], route: [] },
    // Easy monsters for a beginner, among many stronger ones that attack on sight.
    { map: "risky", kind: "field", monsters: [[1, 40], [5, 40]], route: [] },
  ],
}

test("the guide picks places with monsters near the character's level, and puts dangerous ones down", () => {
  assert.deepEqual(targetLevels(1), { from: 1, to: 5 })
  assert.deepEqual(targetLevels(30), { from: 22, to: 37 })
  assert.deepEqual(targetLevels(99), { from: 84, to: 106 }, "Pre-Renewal gives full EXP for weaker monsters")
  const beginner = rankSpots(data, 2)
  assert.deepEqual(beginner.map(spot => spot.map).slice(0, 2), ["prt_fild08", "prt_fild05"])
  const risky = beginner.find(spot => spot.map === "risky")
  assert.equal(risky.dangerous, true)
  assert.ok(beginner.indexOf(risky) > 1, "a place full of strong aggressive monsters comes after the safe ones")
  assert.equal(rankSpots(data, 12)[0].map, "pay_dun00")
  assert.equal(rankSpots(data, 50)[0].map, "gl_knt01", "Glast Heim first: the other half of risky is Porings")
  // With fewer than three places that fit, the guide looks further down.
  assert.ok(rankSpots(data, 50).length >= 3)
  // A long way from Prontera counts against a place.
  const far = { ...data, spots: [{ ...data.spots[0], map: "far", route: new Array(9).fill({ by: "walk", to: "x" }) }, data.spots[0]] }
  assert.deepEqual(rankSpots(far, 2).map(spot => spot.map), ["prt_fild08", "far"])
  assert.deepEqual(rankSpots(data, 2, { kind: "dungeon" }).map(spot => spot.map), ["pay_dun00"])
  assert.equal(rankSpots(data, 2, { limit: 1 }).length, 1)
  assert.deepEqual(rankSpots({ monsters: {}, spots: [] }, 10), [])
  assert.deepEqual(rankSpots(undefined, 10), [])
  // The targets are the monsters of the right level, most common first.
  assert.deepEqual(rankSpots(data, 2)[0].targets.map(target => target.name), ["Poring", "Lunatic"])
  assert.equal(rankSpots(data, 2)[0].passive, true)
})

test("a tip names the element most targets share and what hurts it", () => {
  const cave = rankSpots(data, 12).find(spot => spot.map === "pay_dun00")
  assert.deepEqual(elementTip(cave), { element: "Undead", weakness: "Holy" })
  const [knights] = rankSpots(data, 50)
  assert.deepEqual(elementTip(knights), { element: "Shadow", weakness: "Holy" })
  const neutral = rankSpots(data, 3).find(spot => spot.map === "prt_fild05")
  assert.equal(elementTip({ targets: [{ element: "Neutral", count: 10 }] }), undefined, "no tip for Neutral")
  assert.deepEqual(elementTip(neutral), { element: "Earth", weakness: "Fire" })
  assert.equal(elementName("Dark"), "Shadow")
  assert.equal(weaknessOf("Water"), "Wind")
  assert.equal(raceName("Demihuman"), "Demi-Human")
})

test("the way from Prontera counts a run of maps of the same name as one step", () => {
  const names = { gef_fild04: "Geffen Field", gef_fild05: "Geffen Field", gef_fild06: "Geffen Field", glast_01: "Glast Heim", geffen: "Geffen" }
  const route = [{ by: "kafra", to: "geffen" }, { by: "walk", to: "gef_fild04" }, { by: "walk", to: "gef_fild05" }, { by: "walk", to: "gef_fild06" }, { by: "walk", to: "glast_01" }]
  assert.deepEqual(routeSteps(route, map => names[map]), [
    { by: "kafra", name: "Geffen", count: 1 }, { by: "walk", name: "Geffen Field", count: 3 }, { by: "walk", name: "Glast Heim", count: 1 },
  ])
  assert.deepEqual(routeSteps(undefined, String), [])
})

test("Rested EXP covers the stretch of the bar past the current EXP, never past the level", () => {
  assert.equal(restedShare(0, 1000, 250), 0.25)
  assert.ok(Math.abs(restedShare(900, 1000, 500) - 0.1) < 1e-9, "only up to the end of the level")
  assert.equal(restedShare(500, 1000, 0), 0)
  assert.equal(restedShare(500, 0, 100), 0, "the highest level has no bar")
})
