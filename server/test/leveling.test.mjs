// The leveling guide's data (server/locale/leveling.mjs): spawn scripts read, bosses and other places left out,
// monster facts as the guide shows them, and the way from Prontera.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildLeveling, mapKind, monsterFacts, parseSpawns, routeFromProntera } from "../locale/leveling.mjs"
import { buildTravelGraph } from "../bots/travel.mjs"

const tab = String.fromCharCode(9)
const line = (...parts) => parts.join(tab)

test("spawn lines give the map, the monster and how many, and say which are bosses", () => {
  const text = [
    "//===== a header",
    line("prt_fild08,0,0", "monster", "Poring", "1002,70,0,0,0"),
    line("pay_dun00,0,0,0,0", "monster", "Skeleton", "1076,35,0,0,0"),
    line("moc_pryd04,0,0", "boss_monster", "Osiris", "1038,1,3600000,600000"),
    line("gef_fild10,30,40,5,5", "monster(1)", "Orc Warrior", "1023,20"),
    "//" + line("prt_fild08,0,0", "monster", "Poring", "1002,70"),
    line("prontera,150,150,0", "script", "Not a monster", "-1,{"),
  ].join("\r\n")
  assert.deepEqual(parseSpawns(text), [
    { map: "prt_fild08", id: 1002, count: 70, boss: false },
    { map: "pay_dun00", id: 1076, count: 35, boss: false },
    { map: "moc_pryd04", id: 1038, count: 1, boss: true },
    { map: "gef_fild10", id: 1023, count: 20, boss: false },
  ])
})

test("a monster attacks on sight by its AI type, or by a mode the database sets", () => {
  const poring = monsterFacts({ Id: 1002, Name: "Poring", Level: 1, Hp: 50, BaseExp: 2, JobExp: 1, Element: "Water", Race: "Plant", Size: "Medium", Ai: 2 })
  assert.deepEqual(poring, {
    name: "Poring", level: 1, hp: 50, baseExp: 2, jobExp: 1, element: "Water", elementLevel: 1, race: "Plant", size: "Medium", aggressive: false,
  })
  assert.equal(monsterFacts({ Name: "Raydric", Ai: 9 }).aggressive, true)
  assert.equal(monsterFacts({ Name: "Angry", Ai: 4 }).aggressive, true)
  assert.equal(monsterFacts({ Name: "Calm", Ai: 9, Modes: { Aggressive: false } }).aggressive, false)
  assert.equal(monsterFacts({ Name: "Made angry", Ai: 1, Modes: { Aggressive: true } }).aggressive, true)
  assert.equal(monsterFacts({ Name: "Mob" }, "English Name").name, "English Name")
})

test("the guide keeps the places a player can reach and level on, with the way from Prontera", () => {
  const warps = {
    prontera: [[150, 30, "prt_fild08"]],
    prt_fild08: [[150, 380, "prontera"], [10, 200, "prt_fild05"]],
    payon: [[150, 10, "pay_arche"]],
    pay_arche: [[40, 130, "pay_dun00"]],
  }
  const mobs = new Map([
    [1002, { Id: 1002, Name: "Poring", Level: 1, Hp: 50, BaseExp: 2, Ai: 2 }],
    [1076, { Id: 1076, Name: "Skeleton", Level: 10, Hp: 234, BaseExp: 30, Ai: 4 }],
    [1038, { Id: 1038, Name: "Osiris", Level: 78, Hp: 415400, BaseExp: 71500, Class: "Boss" }],
    [1999, { Id: 1999, Name: "Nothing to gain", Level: 5, Hp: 10, BaseExp: 0 }],
  ])
  const spawns = [
    { map: "prt_fild08", id: 1002, count: 40, boss: false },
    { map: "prt_fild08", id: 1002, count: 30, boss: false },
    { map: "prt_fild08", id: 1999, count: 5, boss: false },
    { map: "pay_dun00", id: 1076, count: 35, boss: false },
    { map: "pay_dun00", id: 1038, count: 1, boss: false },
    { map: "moc_pryd04", id: 1038, count: 1, boss: true },
    { map: "bat_a01", id: 1002, count: 10, boss: false },
    { map: "nowhere", id: 1002, count: 10, boss: false },
  ]
  const { monsters, spots } = buildLeveling({ spawns, mobs, names: new Map([[1002, "Poring"]]), warps })
  assert.deepEqual(spots.map(spot => spot.map), ["pay_dun00", "prt_fild08"], "no boss-only, battleground or unreachable map")
  const field = spots.find(spot => spot.map === "prt_fild08")
  assert.deepEqual(field.monsters, [[1002, 70]], "groups added up; a monster worth no EXP left out")
  assert.equal(field.kind, "field")
  assert.deepEqual(field.route, [{ by: "walk", to: "prt_fild08" }])
  const cave = spots.find(spot => spot.map === "pay_dun00")
  assert.deepEqual(cave.monsters, [[1076, 35]], "the boss is not on the list")
  assert.equal(cave.kind, "dungeon")
  assert.deepEqual(cave.route, [{ by: "kafra", to: "payon" }, { by: "walk", to: "pay_arche" }, { by: "walk", to: "pay_dun00" }])
  assert.deepEqual(Object.keys(monsters).sort(), ["1002", "1076"])
  assert.equal(monsters[1076].aggressive, true)
})

test("a map's kind and the way to Prontera itself", () => {
  assert.equal(mapKind("mjolnir_02"), "field")
  assert.equal(mapKind("yuno_fild03"), "field")
  assert.equal(mapKind("gl_knt01"), "dungeon")
  const graph = buildTravelGraph({})
  assert.deepEqual(routeFromProntera(graph, "prontera"), [])
  assert.equal(routeFromProntera(graph, "an_island"), undefined)
})
