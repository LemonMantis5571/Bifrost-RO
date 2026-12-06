// Tests for MVP hunting's pure parts: the spawn and monster tables, the campaign order, the search sweep, the
// telemetry recorder and the report that finds defects in a run.
import assert from "node:assert/strict"
import { appendFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { analyze, formatReport, limits } from "../bots/mvp-report.mjs"
import { buildCatalog, canClear, difficulty, noteBossDanger, parseBossSpawns, parseMobDb, planCampaign, reachableCells, searchWaypoints, spawnArea } from "../bots/mvps.mjs"
import { dangerAt, escapeCell } from "../bots/battle.mjs"
import { legOk, stepToward, withoutDoors } from "../bots/navigation.mjs"
import { createTelemetry, readEvents, stillness } from "../bots/telemetry.mjs"

const spawnScript = [
  "//bra_dun02\tboss_monster\tBoitata\t2068,1,7200000,600000,1",
  "gef_fild10,0,0,0,0\tboss_monster\tOrc Lord\t1190,1,7200000,600000,0",
  "ayo_dun02,150,90,15,30\tboss_monster\tLady Tanee\t1688,1,25200000,600000,0",
  "moc_fild22,0,0\tboss_monster\tWounded Morocc\t1917,1,43200000,3600000",
  "odin_tem03,0,0,0,0\tboss_monster\tValkyrie Randgris\t1751,1,28800000,600000,1",
  "prt_fild08,170,200\tmonster\tPoring\t1002,5,0,0",
].join("\n")

test("boss spawn lines give the map, the spawn rectangle and the respawn times; comments and other mobs are skipped", () => {
  const spawns = parseBossSpawns(spawnScript)
  assert.deepEqual(spawns.map(spawn => spawn.name), ["Orc Lord", "Lady Tanee", "Wounded Morocc", "Valkyrie Randgris"])
  assert.deepEqual(spawns[1], { map: "ayo_dun02", x: 150, y: 90, xs: 15, ys: 30, name: "Lady Tanee", id: 1688, respawnMs: 25200000, windowMs: 600000 })
  assert.equal(spawns[2].xs, 0, "a spawn line without a rectangle searches the whole map")
  assert.equal(spawns[3].respawnMs, 28800000)
})

const mobDb = `
Header:
  Type: MOB_DB
  Version: 3
Body:
  - Id: 1751
    AegisName: RANDGRIS
    Name: Valkyrie Randgris
    Level: 99
    Hp: 3567200
    Attack: 5560
    Attack2: 9980
    Defense: 25
    MagicDefense: 42
    Size: Large
    Race: Angel
    Element: Holy
    ElementLevel: 4
    MvpExp: 1427450
  - Id: 1190
    Name: Orc Lord
    Level: 74
    Hp: 783000
    Attack: 2000
    Attack2: 2500
  - Id: 1002
    Name: Poring
    Level: 1
    Hp: 50
`

test("the monster table gives an MVP's strength and leaves the monsters nobody asked for", () => {
  const stats = parseMobDb(mobDb, [1751, 1190])
  assert.equal(stats.size, 2)
  assert.deepEqual(stats.get(1751), {
    id: 1751, name: "Valkyrie Randgris", level: 99, hp: 3567200, atk: [5560, 9980], def: 25, mdef: 42, race: "Angel", element: "Holy",
    elementLevel: 4, size: "Large", mvpExp: 1427450,
  })
  assert.equal(stats.get(1190).race, "Formless", "a field the entry lacks takes rAthena's default")
})

test("the catalog joins spawns to stats and drops a spawn of a monster the database does not know", () => {
  const catalog = buildCatalog(parseBossSpawns(spawnScript), parseMobDb(mobDb, [1751, 1190]))
  assert.deepEqual([...catalog.keys()].sort(), [1190, 1751])
  assert.equal(catalog.get(1751).spawns[0].map, "odin_tem03")
  assert.ok(difficulty(catalog.get(1751)) > difficulty(catalog.get(1190)), "Randgris is the harder fight")
})

test("a campaign visits the cheapest reachable spawn next, skips the unreachable, and honours only, exclude and limit", () => {
  const mob = (id, hp, map) => ({ id, name: `m${id}`, level: 50, hp, atk: [1000, 1500], spawns: [{ map, x: 0, y: 0, xs: 0, ys: 0 }] })
  const catalog = new Map([[1, mob(1, 1e5, "far")], [2, mob(2, 1e5, "near")], [3, mob(3, 1e5, "walled")], [4, mob(4, 1e5, "mid")]])
  const costs = { prontera: { near: 1, mid: 3, far: 9 }, near: { mid: 2, far: 8 }, mid: { far: 6 } }
  const travel = (from, to) => costs[from]?.[to]
  const order = planCampaign(catalog, { start: "prontera", travel })
  assert.deepEqual(order.map(entry => entry.spawn.map), ["near", "mid", "far"], "the walled-off map is left out")
  assert.deepEqual(planCampaign(catalog, { start: "prontera", travel, limit: 2 }).map(entry => entry.mob.id), [2, 4])
  assert.deepEqual(planCampaign(catalog, { start: "prontera", travel, only: [1] }).map(entry => entry.mob.id), [1])
  assert.deepEqual(planCampaign(catalog, { start: "prontera", travel, exclude: [2] }).map(entry => entry.mob.id), [4, 1])
})

function gridOf(rows) {
  const height = rows.length
  const width = rows[0].length
  const cells = new Uint8Array(width * height)
  rows.forEach((row, y) => [...row].forEach((ch, x) => { cells[y * width + x] = ch === "." ? 1 : 0 }))
  return { width, height, cells }
}

test("reachable cells stop at walls, and a diagonal cannot cut a corner", () => {
  const grid = gridOf([
    "..#..",
    "..#..",
    "###..",
    "....#",
  ])
  const seen = reachableCells(grid, { x: 0, y: 0 })
  assert.equal(seen[1 + 0 * 5], 1)
  assert.equal(seen[3 + 0 * 5], 0, "the far side of the wall is another region")
  assert.equal(seen[0 + 3 * 5], 0, "the room below the wall row is another region")
})

test("the search tour reaches every cell of a reachable area and leaves a walled-off pocket out", () => {
  const rows = []
  for (let y = 0; y < 60; y++) rows.push(".".repeat(80))
  // A wall splits off a pocket in the top-right corner.
  for (let y = 0; y < 10; y++) rows[y] = `${rows[y].slice(0, 70)}#${rows[y].slice(71)}`
  rows[10] = `${rows[10].slice(0, 70)}${"#".repeat(10)}`
  const grid = gridOf(rows)
  const tour = searchWaypoints(grid, { x: 5, y: 5 }, { radius: 11 })
  assert.ok(tour.stops.length >= 20 && tour.stops.length <= 40, `a sensible number of stops: ${tour.stops.length}`)
  assert.ok(tour.coverage >= 0.99, `coverage ${tour.coverage}`)
  assert.ok(tour.stops.every(stop => grid.cells[stop.y * 80 + stop.x] === 1), "every stop is a walkable cell")
  const reach = reachableCells(grid, { x: 5, y: 5 })
  assert.ok(tour.stops.every(stop => reach[stop.y * 80 + stop.x] === 1), "every stop can be walked to")
  // The tour starts near where the squad stands, not across the map.
  assert.ok(Math.hypot(tour.stops[0].x - 5, tour.stops[0].y - 5) < 20)
  const limited = searchWaypoints(grid, { x: 5, y: 5 }, { radius: 11, limit: 5 })
  assert.equal(limited.stops.length, 5)
  assert.ok(limited.coverage < tour.coverage, "a cut-short tour says it covers less")
})

test("a map split into rooms by its own warps is searched room by room, as in the Prontera maze", () => {
  // Two rooms with no walk between them; a warp near the left room's east wall lands in the right room.
  const rows = []
  for (let y = 0; y < 30; y++) rows.push(`${".".repeat(30)}${"#".repeat(10)}${".".repeat(30)}`)
  const grid = gridOf(rows)
  const gates = [{ x: 28, y: 15, to: { x: 45, y: 15 } }]
  const alone = searchWaypoints(grid, { x: 5, y: 5 }, { radius: 11 })
  assert.ok(alone.stops.every(stop => stop.x < 30), "without the warp only the first room is searched")
  const rooms = reachableCells(grid, { x: 5, y: 5 }, gates)
  assert.equal(rooms[5 + 5 * 70], 1, "the walker's own room is room 1")
  assert.equal(rooms[60 + 20 * 70], 2, "the room behind the warp is room 2")
  const both = searchWaypoints(grid, { x: 5, y: 5 }, { radius: 11, gates })
  assert.equal(both.rooms, 2)
  assert.ok(both.stops.some(stop => stop.x > 40), "stops reach the room behind the warp")
  assert.ok(both.coverage >= 0.99, `coverage ${both.coverage}`)
  // A warp whose entrance is out of reach opens nothing.
  const shut = reachableCells(grid, { x: 5, y: 5 }, [{ x: 60, y: 15, to: { x: 5, y: 25 } }])
  assert.ok(!shut.some(room => room > 1))
})

test("a spawn rectangle limits the search area, and no rectangle means the whole map", () => {
  const grid = gridOf(Array.from({ length: 40 }, () => ".".repeat(40)))
  assert.deepEqual(spawnArea(grid, { x: 20, y: 20, xs: 5, ys: 8 }), { x0: 15, x1: 25, y0: 12, y1: 28 })
  assert.deepEqual(spawnArea(grid, { x: 0, y: 0, xs: 0, ys: 0 }), { x0: 0, x1: 39, y0: 0, y1: 39 })
  const small = searchWaypoints(grid, { x: 20, y: 20 }, { radius: 11, area: spawnArea(grid, { x: 20, y: 20, xs: 3, ys: 3 }) })
  assert.ok(small.stops.length <= 2)
})

test("telemetry stamps events with the run's clock, drops undefined fields and writes JSON lines that read back", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bifrost-telemetry-"))
  try {
    let now = 1_000_000
    const heard = []
    const telemetry = createTelemetry({ dir, run: "unit", clock: () => now, echo: event => heard.push(event.kind) })
    now += 2500
    telemetry.emit("hunt.start", "Turquita", { hunt: 1, name: "Orc Lord", spare: undefined })
    now += 500
    telemetry.emit("mvp.seen", "Aldric", { hunt: 1, hp: 10, maxHp: 20 })
    await telemetry.close()
    assert.equal(telemetry.events[0].kind, "run.start")
    assert.equal(telemetry.events[0].wall, 1_000_000)
    assert.equal(telemetry.of("hunt.start")[0].t, 2500)
    assert.ok(!("spare" in telemetry.of("hunt.start")[0]))
    assert.equal(telemetry.of("mvp.").length, 1)
    assert.deepEqual(heard, ["run.start", "hunt.start", "mvp.seen"])
    const back = readEvents(telemetry.file)
    assert.deepEqual(back.map(event => event.kind), ["run.start", "hunt.start", "mvp.seen"])
    assert.equal(back[2].t, 3000)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("reading a run that was cut off in the middle of a line keeps every whole line", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bifrost-telemetry-"))
  try {
    const telemetry = createTelemetry({ dir, run: "cut" })
    telemetry.emit("a", "x")
    await telemetry.close()
    appendFileSync(telemetry.file, '{"t":9,"kind":"b","who":"x","hal')
    assert.deepEqual(readEvents(telemetry.file).map(event => event.kind), ["run.start", "a"])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("stillness counts how long a bot stood on one cell and restarts when it moves", () => {
  const still = stillness({ slack: 1.5 })
  assert.equal(still({ x: 10, y: 10 }, 1000), 0)
  assert.equal(still({ x: 10.5, y: 10 }, 6000), 5000, "half a cell is the same cell")
  assert.equal(still({ x: 14, y: 10 }, 7000), 0, "a move restarts the count")
  assert.equal(still(undefined, 9000), 0)
})

// A hunt in which Aldric (front line) fights Orc Lord with Brynn (priest) and Cassia (wizard): the squad kills it.
const ev = (t, kind, who, data = {}) => ({ t, kind, who, ...data })
function goodHunt() {
  const events = [
    ev(0, "run.start", "run", { wall: 5 }),
    ev(10, "squad.formed", "squad", { members: [{ name: "Turquita" }, { name: "Aldric" }, { name: "Brynn" }, { name: "Cassia" }] }),
    ev(1000, "recording.start", "run", { wall: 1000 }),
    ev(2000, "hunt.start", "Turquita", { hunt: 1, mvp: 1190, name: "Orc Lord", map: "gef_fild10" }),
    ev(62000, "hunt.arrived", "Turquita", { hunt: 1, map: "gef_fild10" }),
    ev(62500, "hunt.search", "Turquita", { hunt: 1, stops: 30, coverage: 1 }),
    ev(90000, "mvp.seen", "Turquita", { hunt: 1, hp: 783000, maxHp: 783000 }),
    ev(90500, "hunt.stage", "Turquita", { hunt: 1, stage: "engage" }),
  ]
  for (let i = 0; i < 20; i++) {
    const t = 91000 + i * 3000
    events.push(ev(t, "mvp.state", "Turquita", { hunt: 1, hp: 783000 - i * 38000, maxHp: 783000, x: 50, y: 50 }))
    for (const who of ["Turquita", "Aldric", "Brynn", "Cassia"]) events.push(ev(t + 100, "act", who, { hunt: 1, action: "useSkill", skill: 28 }))
    events.push(ev(t + 200, "dmg", "Cassia", { hunt: 1, target: "mvp", skill: 83, amount: 9000 }))
    events.push(ev(t + 300, "dmg", "Turquita", { hunt: 1, target: "mvp", skill: 0, amount: 29000 }))
  }
  events.push(ev(120000, "mvp.cast", "Turquita", { hunt: 1, skill: 83, ground: true, duration: 2000 }))
  events.push(ev(121000, "mvp.hit", "Aldric", { hunt: 1, target: "Aldric", skill: 83, amount: 1800 }))
  events.push(ev(152000, "mvp.killed", "Turquita", { hunt: 1 }))
  events.push(ev(153000, "hunt.end", "Turquita", { hunt: 1, outcome: "killed" }))
  return events
}

test("a clean hunt is summarised with its phases, damage shares and the MVP's casts, and has no defects", () => {
  const report = analyze(goodHunt())
  assert.equal(report.defects.length, 0, JSON.stringify(report.defects))
  const [hunt] = report.hunts
  assert.equal(hunt.outcome, "killed")
  assert.equal(hunt.travelMs, 60000)
  assert.equal(hunt.searchMs, 28000)
  assert.equal(hunt.fightMs, 61500)
  assert.equal(hunt.dealt.Cassia, 180000)
  assert.equal(hunt.dealt.Turquita, 580000)
  assert.equal(hunt.dps, Math.round(760000 / 61.5))
  assert.deepEqual(hunt.bossCasts, [{ skill: 83, casts: 1, ground: 1, longest: 2000 }])
  assert.equal(hunt.bossHits[0].max, 1800)
  const text = formatReport(report)
  assert.match(text, /Hunt 1: Orc Lord on gef_fild10 — killed/)
  assert.match(text, /None found/)
})

test("the report finds a hunt that never found the MVP, a wipe and a timeout", () => {
  const base = [ev(0, "run.start", "run"), ev(100, "hunt.start", "Turquita", { hunt: 1, name: "Eddga", map: "pay_fild11" })]
  const lost = analyze([...base, ev(900, "hunt.search", "Turquita", { hunt: 1, stops: 40, coverage: 0.7 }), ev(60000, "hunt.end", "Turquita", { hunt: 1, outcome: "not-found" })])
  assert.equal(lost.defects[0].code, "NOT_FOUND")
  assert.match(lost.defects[0].detail, /40 stops \(70%/)
  const wiped = analyze([...base, ev(5000, "hunt.end", "Turquita", { hunt: 1, outcome: "wipe", reason: "all down" })])
  assert.equal(wiped.defects[0].code, "WIPE")
  const timed = analyze([...base, ev(5000, "hunt.end", "Turquita", { hunt: 1, outcome: "timeout" })])
  assert.equal(timed.defects[0].code, "TIMEOUT")
})

test("the report flags a stuck bot, a skill refused in a loop, an unraised member, an idle member and a fight with no damage", () => {
  const events = goodHunt().filter(event => !["mvp.state", "act", "dmg"].includes(event.kind))
  // The MVP's HP stays at 700000 for 30 s.
  for (let i = 0; i < 12; i++) events.push(ev(91000 + i * 3000, "mvp.state", "Turquita", { hunt: 1, hp: 700000, maxHp: 783000 }))
  // Everyone acts every 2 s, except Cassia who stops for 12 s.
  for (let t = 91000; t < 150000; t += 2000) for (const who of ["Turquita", "Aldric", "Brynn", "Cassia"]) {
    if (who === "Cassia" && t > 100000 && t < 112000) continue
    events.push(ev(t, "act", who, { hunt: 1, action: "useSkill", skill: 28 }))
  }
  events.push(ev(95000, "stuck", "Brynn", { hunt: 1, ms: 40000, map: "gef_fild10", x: 5, y: 6, why: "walking to the leader" }))
  for (let i = 0; i < limits.failRepeat; i++) events.push(ev(96000 + i * 2000, "skill.fail", "Brynn", { hunt: 1, skill: 77, cause: 3 }))
  events.push(ev(100000, "death", "Aldric", { hunt: 1 }), ev(160000 - 5000, "revive", "Aldric", { hunt: 1 }))
  const codes = analyze(events.sort((a, b) => a.t - b.t)).defects.map(defect => defect.code)
  for (const code of ["STUCK", "FAIL_LOOP", "DEAD_UNRESSED", "IDLE_IN_FIGHT", "NO_DAMAGE_WINDOW"]) assert.ok(codes.includes(code), `${code} in ${codes}`)
  assert.equal(analyze(events).defects[0].severity, "high", "the worst defects come first")
})

test("a member still on another map is absent, not idle, and one sent to its save point is not left unraised", () => {
  const events = goodHunt().filter(event => !["act", "hunt.end"].includes(event.kind))
  const fightMap = events.find(event => event.kind === "hunt.start").map
  for (let t = 91000; t < 170000; t += 2000) {
    events.push(ev(t, "act", "Aldric", { hunt: 1, action: "useSkill", skill: 28 }))
    events.push(ev(t, "vitals", "Aldric", { hunt: 1, map: fightMap, hp: 1, maxHp: 1 }))
    events.push(ev(t, "vitals", "Brynn", { hunt: 1, map: "gef_fild05", hp: 1, maxHp: 1 }))
    if (t % 20000 === 1000) events.push(ev(t, "act", "Brynn", { hunt: 1, action: "useItem" }))
  }
  events.push(ev(95000, "death", "Cassia", { hunt: 1 }), ev(97000, "act", "Cassia", { hunt: 1, action: "respawn" }))
  events.push(ev(171000, "hunt.end", "Turquita", { hunt: 1, outcome: "killed" }))
  const defects = analyze(events.sort((a, b) => a.t - b.t)).defects
  const brynn = defects.filter(defect => defect.who === "Brynn").map(defect => defect.code)
  assert.ok(brynn.includes("ABSENT_FROM_FIGHT"), JSON.stringify(defects))
  assert.ok(!brynn.includes("IDLE_IN_FIGHT"), "a member away from the fight is not idle in it")
  assert.ok(!defects.some(defect => defect.code === "DEAD_UNRESSED" && defect.who === "Cassia"), "a respawn ends a death")
})

test("a High Wizard held by its own Gravitation Field or a spell's after-cast delay is not idle in the fight", () => {
  const events = goodHunt().filter(event => !["act", "hunt.end"].includes(event.kind))
  for (const t of [91000, 101500, 103000]) events.push(ev(t, "act", "Aldric", { hunt: 1, action: "useSkillAt", skill: 484 }))
  events.push(ev(92000, "anchor", "Aldric", { hunt: 1, skill: 484, ms: 9000 }))
  // Meteor Storm: a 3-second cast, then 7 seconds in which rAthena takes no skill.
  for (const t of [91000, 101000, 103000]) events.push(ev(t, "act", "Cassia", { hunt: 1, action: "useSkillAt", skill: 83 }))
  events.push(ev(91000, "cast", "Cassia", { hunt: 1, skill: 83, duration: 3000 }))
  for (const t of [91000, 101500, 112600]) events.push(ev(t, "act", "Brynn", { hunt: 1, action: "useSkill", skill: 28 }))
  events.push(ev(171000, "hunt.end", "Turquita", { hunt: 1, outcome: "killed" }))
  const idle = analyze(events.sort((a, b) => a.t - b.t)).defects.filter(defect => defect.code === "IDLE_IN_FIGHT").map(defect => defect.who)
  assert.ok(!idle.includes("Aldric"), JSON.stringify(idle))
  assert.ok(!idle.includes("Cassia"), JSON.stringify(idle))
  assert.ok(idle.includes("Brynn"), JSON.stringify(idle))
})

test("a member walking to an MVP seen far off is on its way, not idle", () => {
  const events = goodHunt().filter(event => !["act", "vitals", "hunt.end"].includes(event.kind))
  // Cassia walks 2 cells a second for 10 s, round a wall, before her first spell; Brynn stands where she is.
  for (let i = 0; i <= 10; i++) {
    events.push(ev(91000 + i * 1000, "vitals", "Cassia", { hunt: 1, map: "gef_fild10", x: 100 + i * 2, y: 100, hp: 1, maxHp: 1 }))
    events.push(ev(91000 + i * 1000, "vitals", "Brynn", { hunt: 1, map: "gef_fild10", x: 50, y: 50, hp: 1, maxHp: 1 }))
  }
  for (const who of ["Cassia", "Brynn"]) events.push(ev(102500, "act", who, { hunt: 1, action: "useSkill", skill: 28 }))
  events.push(ev(171000, "hunt.end", "Turquita", { hunt: 1, outcome: "killed" }))
  const idle = analyze(events.sort((a, b) => a.t - b.t)).defects.filter(defect => defect.code === "IDLE_IN_FIGHT").map(defect => defect.who)
  assert.ok(!idle.includes("Cassia"), JSON.stringify(idle))
  assert.ok(idle.includes("Brynn"), JSON.stringify(idle))
})

test("a stand-still reported again as it grows is one defect with the longest time, and a short one is not a defect", () => {
  const events = goodHunt().filter(event => event.kind !== "hunt.end")
  for (const [t, ms] of [[100000, 12400], [125000, 37400], [200000, 112000]]) events.push(ev(t, "stuck", "Skadi", { hunt: 1, ms, map: "moc_fild17", x: 151, y: 157, why: "15 cells from the leader", foes: 2 }))
  events.push(ev(110000, "stuck", "Brynn", { hunt: 1, ms: 5000, map: "moc_fild17", x: 3, y: 4 }))
  events.push(ev(210000, "stuck", "Brynn", { hunt: 1, ms: 12100, map: "moc_fild17", x: 9, y: 9 }))
  events.push(ev(220000, "hunt.end", "Turquita", { hunt: 1, outcome: "killed" }))
  const stuck = analyze(events.sort((a, b) => a.t - b.t)).defects.filter(defect => defect.code === "STUCK")
  assert.equal(stuck.length, 2, JSON.stringify(stuck))
  const skadi = stuck.find(defect => defect.who === "Skadi")
  assert.equal(skadi.severity, "high")
  assert.match(skadi.detail, /still for 112 s at moc_fild17 151,157 \(15 cells from the leader, 2 monsters near\)/)
  assert.equal(skadi.t, 88000, "dated to when the stand-still began, so it can be found in the recording")
})

test("the report ties a defect to the video's clock once filming began", () => {
  const events = goodHunt().filter(event => event.kind !== "hunt.end")
  events.push(ev(153000, "hunt.end", "Turquita", { hunt: 1, outcome: "timeout" }))
  const text = formatReport(analyze(events))
  assert.match(text, /TIMEOUT \(hunt 1, Turquita\) at 2:33 \(video 2:32\)/)
})

test("a boss's Earthquake is stepped out of and Hell's Judgement is not tried", () => {
  const grid = { width: 60, height: 60, cells: new Uint8Array(3600).fill(1) }
  const dangers = new Map()
  noteBossDanger(dangers, { source: 9, skill: 653, caster: { x: 30, y: 30 }, now: 0, castMs: 2000, seen: 300 })
  assert.equal(noteBossDanger(dangers, { source: 9, skill: 662, caster: { x: 30, y: 30 }, now: 0 }), undefined)
  assert.equal(dangerAt(dangers, { x: 35, y: 30 }, 100), undefined, "not before the bot noticed it")
  assert.ok(dangerAt(dangers, { x: 43, y: 30 }, 500))
  assert.equal(dangerAt(dangers, { x: 44, y: 30 }, 500), undefined)
  const safe = escapeCell(grid, { x: 38, y: 30 }, dangers, 500, { reach: 16 })
  assert.ok(safe && Math.max(Math.abs(safe.x - 30), Math.abs(safe.y - 30)) > 14, JSON.stringify(safe))
  assert.equal(dangerAt(dangers, { x: 35, y: 30 }, 3600), undefined, "over once the quake has passed")
})

test("Brandish Spear's block lies in front of the boss, towards its target", () => {
  const dangers = new Map()
  noteBossDanger(dangers, { source: 9, skill: 57, caster: { x: 30, y: 30 }, target: { x: 31, y: 30 }, now: 0, castMs: 500 })
  assert.ok(dangerAt(dangers, { x: 34, y: 31 }, 100))
  assert.equal(dangerAt(dangers, { x: 28, y: 30 }, 100), undefined, "behind the boss is safe")
})

test("a bot leaves an Earthquake only when it is out before it lands, and shares it otherwise", () => {
  const dangers = new Map()
  const quake = noteBossDanger(dangers, { source: 9, skill: 653, caster: { x: 30, y: 30 }, now: 0, castMs: 2000, seen: 400 })
  assert.equal(canClear(quake, { x: 41, y: 30 }, 400), true, "three cells from the edge")
  assert.equal(canClear(quake, { x: 31, y: 30 }, 400), false, "beside the boss: stay and share")
  const brandish = noteBossDanger(dangers, { source: 9, skill: 57, caster: { x: 30, y: 30 }, target: { x: 31, y: 30 }, now: 0, castMs: 500 })
  assert.equal(canClear(brandish, { x: 31, y: 30 }, 400), true, "not a split spell: always worth a try")
})

test("a walk round a closed warp is sent in legs the server also walks round it", () => {
  // beach_dun's exit (276,67, 3x3) in a pocket: a wall east of it, open floor west. The server paths on the whole
  // map, so a leg from above the warp to below it would be walked straight across the warp.
  const grid = { width: 30, height: 20, cells: new Uint8Array(600).fill(1) }
  for (let y = 0; y < 20; y++) for (let x = 19; x < 30; x++) grid.cells[y * 30 + x] = 0
  const walk = withoutDoors(grid, [[17, 10, 1, 1]])
  assert.equal(legOk(walk, { x: 18, y: 6 }, { x: 18, y: 13 }), false)
  let at = { x: 18, y: 6 }
  for (let i = 0; i < 10 && (at.x !== 18 || at.y !== 13); i++) {
    const leg = stepToward(walk, at, { x: 18, y: 13 })
    assert.ok(leg && legOk(walk, at, leg), `leg from ${at.x},${at.y}`)
    at = leg
  }
  assert.deepEqual(at, { x: 18, y: 13 })
})

test("a walking monster is where its walk has taken it, not already where the walk ends", async () => {
  const { trackWalks, walkPoint } = await import("../bots/navigation.mjs")
  // 10 straight cells at 200 ms a cell: half way after a second, there after two.
  const walk = { from: { x: 10, y: 10 }, to: { x: 20, y: 10 }, at: 1000, speed: 200 }
  assert.deepEqual(walkPoint(walk, 2000), { x: 15, y: 10 })
  assert.deepEqual(walkPoint(walk, 9000), { x: 20, y: 10 })
  // A diagonal cell takes 1.4 times as long (rAthena MOVE_DIAGONAL_COST).
  assert.deepEqual(walkPoint({ from: { x: 0, y: 0 }, to: { x: 10, y: 10 }, at: 0, speed: 100 }, 700), { x: 5, y: 5 })
  let now = 1000
  const unit = trackWalks({ id: 7, position: { x: 10, y: 10 } }, () => now)
  unit.walk = walk
  now = 2000
  assert.deepEqual(unit.position, { x: 15, y: 10 })
  assert.deepEqual({ ...unit }.position, { x: 15, y: 10 }, "a copy keeps the place of the moment")
  unit.position = { x: 3, y: 4 }
  now = 5000
  assert.deepEqual(unit.position, { x: 3, y: 4 })
})

test("in the fight the leader walks to where the MVP was last seen when nobody sees it now", async () => {
  const { engageWalk } = await import("../bots/mvps.mjs")
  const here = { x: 26, y: 188 }
  // Tao Gunka seen by Thorgrim at 26,214, then by nobody: go there.
  assert.deepEqual(engageWalk(here, undefined, { x: 26, y: 214 }), { x: 26, y: 214 })
  assert.equal(engageWalk({ x: 26, y: 212 }, undefined, { x: 26, y: 214 }), undefined, "already there")
  // In sight: close in only from beyond 12 cells.
  assert.deepEqual(engageWalk(here, { x: 26, y: 210 }, { x: 26, y: 214 }), { x: 26, y: 210 })
  assert.equal(engageWalk(here, { x: 30, y: 196 }, { x: 26, y: 214 }), undefined)
  assert.equal(engageWalk(here, undefined, undefined), undefined)
})

test("a walk across a whole 400 by 400 field is planned, however long its route", async () => {
  const { planWalk } = await import("../bots/navigation.mjs")
  // A zigzag: a wall on every other row, open at one end, then the other. Its route visits most of the map, past
  // planRoute's default of 60,000 cells.
  const width = 400, height = 400, cells = new Uint8Array(width * height).fill(1)
  for (let y = 1; y < height; y += 2) for (let x = 0; x < width; x++) if (x !== (y % 4 === 1 ? width - 1 : 0)) cells[y * width + x] = 0
  const route = planWalk({ width, height, cells }, { x: 0, y: 0 }, { x: 0, y: 398 })
  assert.ok(route?.length > 60000, String(route?.length))
  assert.deepEqual(route.at(-1), { x: 0, y: 398 })
})

test("the world's bots pick a near MVP that was not hunted lately, and a squad with a healer", async () => {
  const { chooseWorldHunt, chooseWorldSquad, worldHuntRules } = await import("../bots/mvps.mjs")
  const { pickCompanions } = await import("../bots/errands.mjs")
  const mob = (id, name, map, level = 70) => [id, { id, name, level, hp: 200000, atk: [1000, 1500], spawns: [{ map }] }]
  const catalog = new Map([mob(1, "Eddga", "pay_fild11"), mob(2, "Phreeoni", "moc_fild17"), mob(3, "Far One", "far_away")])
  const costs = { pay_fild11: 3, moc_fild17: 5, far_away: 40 }
  const travel = (from, to) => costs[to]
  const now = 10 * 3600000
  const picks = new Set()
  for (let i = 0; i < 20; i++) picks.add(chooseWorldHunt(catalog, { start: "payon", travel, now, random: () => i / 20 })?.mob.name)
  assert.deepEqual([...picks].sort(), ["Eddga", "Phreeoni"], "the far one is out of reach")
  // Eddga was hunted an hour ago: only Phreeoni is left; two hours later Eddga is back.
  const recent = new Map([[1, now - 3600000]])
  assert.equal(chooseWorldHunt(catalog, { start: "payon", travel, now, recent, random: () => 0 }).mob.name, "Phreeoni")
  assert.equal(chooseWorldHunt(catalog, { start: "payon", travel, now: now + worldHuntRules.restMs, recent, random: () => 0 }).mob.name, "Eddga")

  const bot = (level, archetype) => ({ level, archetype })
  const leader = bot(95, "melee")
  const strong = [bot(99, "support"), bot(90, "tank"), bot(88, "caster"), bot(86, "ranged"), bot(85, "melee")]
  const squad = chooseWorldSquad(leader, [...strong, bot(60, "caster")], pickCompanions, () => 0)
  assert.equal(squad.length, 5)
  assert.ok(squad.every(entry => entry.level >= worldHuntRules.memberLevel))
  assert.ok(squad.some(entry => entry.archetype === "support"))
  assert.equal(chooseWorldSquad(leader, strong.slice(0, 3), pickCompanions, () => 0), undefined, "too few")
  assert.equal(chooseWorldSquad(leader, strong.filter(entry => entry.archetype !== "support"), pickCompanions, () => 0), undefined, "nobody heals")
  assert.equal(chooseWorldSquad(bot(80, "melee"), strong, pickCompanions, () => 0), undefined, "the leader is too weak")
})

test("a world squad only sets out for an MVP its levels and gear can take", async () => {
  const { canTake, chooseWorldHunt, squadStrength } = await import("../bots/mvps.mjs")
  const { gearScore, jobs } = await import("../bots/builds.mjs")
  const mvp = (id, name, level, hp, hit) => [id, { id, name, level, hp, atk: [hit / 2, hit], spawns: [{ map: "near" }] }]
  // Stats from rAthena's Pre-Renewal mob_db.
  const catalog = new Map([
    mvp(1115, "Eddga", 65, 152000, 1565), mvp(1389, "Dracula", 85, 320096, 1890), mvp(1190, "Orc Lord", 74, 783000, 4150),
    mvp(1039, "Baphomet", 81, 668000, 4040), mvp(1511, "Amon Ra", 88, 1214138, 2576), mvp(1768, "Gloom Under Night", 89, 2298000, 9516),
    mvp(1312, "Turtle General", 97, 320700, 3478),
  ])
  const takes = squad => [...catalog.values()].filter(mob => canTake(squadStrength(squad), mob)).map(mob => mob.name)
  const member = (level, archetype, gear = 1.05, transcendent = level >= 90) => ({ level, archetype, gear, transcendent })
  const kinds = ["tank", "support", "melee", "caster", "ranged", "support", "caster", "melee"]
  const squadOf = (count, level, gear) => kinds.slice(0, count).map(kind => member(level, kind, gear))

  assert.deepEqual(takes(squadOf(5, 80, 0.7)), ["Eddga"], "five undergeared level 80s take only an easy one")
  assert.deepEqual(takes(squadOf(5, 85)), ["Eddga", "Dracula"])
  assert.deepEqual(takes(squadOf(6, 90)), ["Eddga", "Dracula", "Baphomet"])
  assert.deepEqual(takes(squadOf(8, 99)), ["Eddga", "Dracula", "Orc Lord", "Baphomet", "Amon Ra", "Turtle General"])
  assert.ok(!takes(squadOf(8, 99, 0.7)).includes("Amon Ra"), "budget gear takes less")
  assert.ok(!takes(squadOf(8, 99, 1.25)).includes("Gloom Under Night"), "Gloom Under Night needs a guild")

  // The choice itself keeps to what the squad can take.
  for (let i = 0; i < 20; i++) {
    const pick = chooseWorldHunt(catalog, { start: "town", travel: () => 2, squad: squadOf(5, 85), random: () => i / 20 })
    assert.ok(["Eddga", "Dracula"].includes(pick.mob.name), pick.mob.name)
  }
  assert.equal(chooseWorldHunt(new Map([mvp(1768, "Gloom Under Night", 89, 2298000, 9516)]), { start: "town", travel: () => 2, squad: squadOf(8, 99) }), undefined)

  // Gear: a level 99 build's own kit is about 1, the battleground tiers less, and so on down.
  const knight = jobs.find(job => job.name === "Lord Knight").name
  const full = gearScore({ job: knight, level: 99 })
  assert.ok(full > 0.95 && full <= 1.25, String(full))
  assert.ok(gearScore({ job: knight, level: 99, gearTier: "budget" }) < gearScore({ job: knight, level: 99, gearTier: "standard" }))
  assert.ok(gearScore({ job: knight, level: 99, gearTier: "standard" }) < full)
})
