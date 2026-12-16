// Automated tests for organized Hocus Pocus (SA_ABRACADABRA) and Bloody/Dead Branch parties.
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import {
  canCastAbracadabra, canPopNextBranch, chooseBranchSquad, chooseHocusSquad,
  decideHocusMemberAction, eventFields, hasAbracadabra, hasBloodyBranch, hasDeadBranch, pickEventField,
} from "../bots/events.mjs"
import { batchLoadoutStatements, buildInventory, cards, consumables, hocusGems, skills } from "../bots/builds.mjs"
import { isWalkable } from "../bots/navigation.mjs"
import { openMapCache } from "../mapcache.mjs"

const root = path.resolve(import.meta.dirname, "../..")
const rathena = path.join(root, ".bifrost", "rathena")
const hasRathena = existsSync(path.join(rathena, "db", "map_cache.dat"))

const inv = (...pairs) => new Map(pairs.map(([id, count], i) => [i + 1, { index: i + 1, id, count, amount: count }]))

test("chooseHocusSquad requires Professor/Sage with Abracadabra + Yellow Gems, High Priest, Tank, DPS, and prefers Bard/Dancer", () => {
  const prof = {
    jobId: 4017, level: 95,
    learnedSkills: new Map([[skills.abracadabra, 10]]),
    inventory: inv([consumables.yellowGem, 30]),
  }
  const profNoGems = { ...prof, inventory: inv([consumables.yellowGem, 1]) }
  assert.equal(hasAbracadabra(prof), true)
  assert.equal(hasAbracadabra(profNoGems), false)

  const candidates = [
    { name: "HP", jobId: 4009, level: 96 },
    { name: "Pally", jobId: 4015, level: 97 },
    { name: "Champ", jobId: 4016, level: 98 },
    { name: "Clown", jobId: 4020, level: 92 },
    { name: "Gypsy", jobId: 4021, level: 91 },
    { name: "Sniper", jobId: 4012, level: 94 },
  ]
  const squad = chooseHocusSquad(prof, candidates, () => 0.5)
  assert.ok(squad && squad.length >= 5)
  assert.ok(squad.some(c => c.jobId === 4009), "includes High Priest")
  assert.ok(squad.some(c => c.jobId === 4015), "includes Tank")
  assert.ok(squad.some(c => c.jobId === 4020), "prioritizes Bard/Clown for Bragi")
  assert.ok(squad.some(c => c.jobId === 4021), "prioritizes Dancer/Gypsy for Service For You")
  assert.equal(chooseHocusSquad(profNoGems, candidates), undefined)
})

test("canCastAbracadabra pauses immediately when any monster/MVP is alive and stops when Yellow Gems < 2", () => {
  const baseCtx = {
    map: "prt_fild03",
    self: { position: { x: 172, y: 173 }, hp: 8000, maxHp: 8000, sp: 1500, maxSp: 1800, dead: false },
    learnedSkills: new Map([[skills.abracadabra, 10]]),
    inventory: inv([consumables.yellowGem, 20]),
  }
  const squad = [
    { map: "prt_fild03", position: { x: 173, y: 173 }, dead: false },
    { map: "prt_fild03", position: { x: 171, y: 174 }, dead: false },
    { map: "prt_fild03", position: { x: 172, y: 172 }, dead: false },
  ]
  assert.equal(canCastAbracadabra(baseCtx, [], squad), true, "casts cleanly when field is clear")
  const baitMob = [{ id: 55, job: 1317, dead: false, position: { x: 175, y: 173 } }]
  assert.equal(canCastAbracadabra(baseCtx, baitMob, squad), true, "keeps casting with 1-2 bait mobs held near camp for SA_CLASSCHANGE")
  const baphomet = [{ id: 99, job: 1039, dead: false, position: { x: 186, y: 175 } }]
  assert.equal(canCastAbracadabra(baseCtx, baphomet, squad), false, "pauses Abracadabra immediately when an MVP is alive")
  const mobSwarm = [
    { id: 56, job: 1317, dead: false, position: { x: 174, y: 173 } },
    { id: 57, job: 1317, dead: false, position: { x: 175, y: 173 } },
    { id: 58, job: 1317, dead: false, position: { x: 173, y: 174 } },
  ]
  assert.equal(canCastAbracadabra(baseCtx, mobSwarm, squad), false, "pauses Abracadabra when 3+ mobs swarm camp")
  assert.equal(canCastAbracadabra({ ...baseCtx, inventory: inv() }, [], squad), false, "stops when out of Yellow Gems")
})

test("world Professor gets Mistress Card and a Hocus Pocus stock it can carry, and Tank lures bait mobs for Hocus Pocus", () => {
  const worldProf = { name: "Salyn", job: "Professor", role: "wanderer", level: 99 }
  const rows = buildInventory(worldProf)
  assert.ok(rows.some(r => r[0] === 2202 && r[4] === cards.mistress), "world Professor wears Mistress Card in Mid headgear")
  const gemsRow = rows.find(r => r[0] === consumables.yellowGem)
  assert.equal(gemsRow?.[1], hocusGems, `world Professor carries ${gemsRow?.[1]} Yellow Gemstones`)
  // Pre-Renewal's skill tree has no ALL_INCCARRY, so rAthena would take it away at sign-in: none is given.
  const sql = batchLoadoutStatements([{ bot: worldProf, charId: 150610 }])
  assert.doesNotMatch(sql, /\(150610, 681, /, "no Enlarge Weight Limit row for a world Professor")

  const leaderPos = { x: 188, y: 173 }
  const openGrid = { width: 240, height: 240, cells: new Uint8Array(240 * 240).fill(1) }
  const tankCtx = {
    now: 50000, map: "cmd_fild02", grid: openGrid,
    job: { id: 4015, name: "Paladin", archetype: "tank" },
    self: { accountId: 10, name: "Sven", jobId: 4015, position: { x: 189, y: 173 }, hp: 20000, maxHp: 20000, sp: 500, maxSp: 500, dead: false },
    learnedSkills: new Map([[skills.provoke, 10], [skills.autoGuard, 10], [skills.endure, 10]]),
    statuses: new Map([[10, new Map([[58, 999999], [1, 999999]])]]),
    aggroTargets: new Map(),
  }
  // 1. Mob 16 cells away: tank walks out to lure it!
  const farMob = { id: 700, job: 1317, dead: false, position: { x: 204, y: 173 } }
  const scout = decideHocusMemberAction(tankCtx, { leaderPos, mobs: [farMob], isTank: true })
  assert.equal(scout?.type, "move")
  assert.ok(scout.x > 189, "tank moves toward distant mob to lure it")

  // 2. Mob within 9 cells of tank (still 14 from leader): tank Provokes it!
  const midTank = { ...tankCtx, self: { ...tankCtx.self, position: { x: 198, y: 173 } } }
  const provoke = decideHocusMemberAction(midTank, { leaderPos, mobs: [farMob], isTank: true })
  assert.equal(provoke?.type, "useSkill")
  assert.equal(provoke?.skill, skills.provoke)

  // 3. Mob is now aggroed on tank -> tank walks straight back to Professor!
  const pullingTank = { ...midTank, aggroTargets: new Map([[700, 10]]) }
  const pullBack = decideHocusMemberAction(pullingTank, { leaderPos, mobs: [farMob], isTank: true })
  assert.equal(pullBack?.type, "move")
  assert.ok(pullBack.x < 198, "tank walks back to Professor with lured mob")

  // 4. Bait mob is held near Professor -> Sniper DPS holds fire (`wait`), NEVER killing the bait!
  const baitNearCamp = { id: 700, job: 1317, dead: false, position: { x: 191, y: 173 } }
  const dpsCtx = {
    now: 50000, map: "cmd_fild02", grid: openGrid,
    job: { id: 4012, name: "Sniper", archetype: "ranged" },
    self: { accountId: 20, name: "Fenar", jobId: 4012, position: { x: 187, y: 172 }, hp: 10000, maxHp: 10000, sp: 500, maxSp: 500, dead: false },
    learnedSkills: new Map(), statuses: new Map(), aggroTargets: new Map(),
  }
  assert.deepEqual(decideHocusMemberAction(dpsCtx, { leaderPos, mobs: [baitNearCamp] }), { type: "wait" })

  // 5. SA_CLASSCHANGE morphs bait into Baphomet MVP -> ALL roles immediately return `undefined` (full combat AI)!
  const bapho = { id: 700, job: 1039, dead: false, position: { x: 191, y: 173 } }
  assert.equal(decideHocusMemberAction(dpsCtx, { leaderPos, mobs: [bapho] }), undefined)
  assert.equal(decideHocusMemberAction(tankCtx, { leaderPos, mobs: [bapho], isTank: true }), undefined)
})

test("chooseBranchSquad and canPopNextBranch enforce level gates and strict one-at-a-time popping", () => {
  const leaderBloody = { jobId: 4008, level: 95, inventory: inv([consumables.bloodyBranch, 2]) }
  const leaderDead = { jobId: 11, level: 70, inventory: inv([consumables.deadBranch, 3]) }
  assert.equal(hasBloodyBranch(leaderBloody), true)
  assert.equal(hasDeadBranch(leaderDead), true)

  const candidates = [
    { name: "HP", jobId: 4009, level: 96 },
    { name: "Pally", jobId: 4015, level: 94 },
    { name: "Champ", jobId: 4016, level: 95 },
    { name: "Sniper", jobId: 4012, level: 90 },
    { name: "Priest", jobId: 8, level: 68 },
    { name: "Knight", jobId: 7, level: 70 },
    { name: "Wizard", jobId: 9, level: 69 },
  ]
  const bloodySquad = chooseBranchSquad(leaderBloody, candidates, "bloody", () => 0.5)
  assert.ok(bloodySquad && bloodySquad.every(c => c.level >= 88), "Bloody Branch squad is Lv 88+")
  const deadSquad = chooseBranchSquad(leaderDead, candidates, "dead", () => 0.5)
  assert.ok(deadSquad && deadSquad.length >= 3, "Dead Branch squad forms cleanly for Lv 65+")

  const ctx = {
    map: "gef_fild06",
    self: { position: { x: 180, y: 180 }, hp: 14000, maxHp: 15000, dead: false },
    inventory: inv([consumables.bloodyBranch, 2]),
  }
  const healthySquad = [
    { map: "gef_fild06", position: { x: 181, y: 180 }, hp: 9000, maxHp: 9000, dead: false },
    { map: "gef_fild06", position: { x: 179, y: 180 }, hp: 11000, maxHp: 11000, dead: false },
    { map: "gef_fild06", position: { x: 180, y: 182 }, hp: 8000, maxHp: 8000, dead: false },
  ]
  assert.equal(canPopNextBranch(ctx, [], healthySquad, "bloody"), true, "pops when squad is healthy and clear")
  const liveMvp = [{ id: 88, job: 1087, dead: false, position: { x: 185, y: 182 } }]
  assert.equal(canPopNextBranch(ctx, liveMvp, healthySquad, "bloody"), false, "NEVER pops a second branch while a summon is still alive")
  const hurtSquad = healthySquad.map(m => ({ ...m, hp: 1000 }))
  assert.equal(canPopNextBranch(ctx, [], hurtSquad, "bloody"), false, "waits for squad to heal before popping next branch")

  const picked = pickEventField("prontera", () => 2, () => 0.3)
  assert.ok(picked && eventFields.some(f => f.map === picked.map))
})

test("every Hocus/Branch event field is walkable in map_cache.dat AND has NO nobranch mapflag in rAthena", { skip: !hasRathena }, async () => {
  const mapCache = await openMapCache([
    path.join(rathena, "db", "pre-re", "map_cache.dat"),
    path.join(rathena, "db", "map_cache.dat"),
  ])
  const nobranchText = await readFile(path.join(rathena, "npc", "mapflag", "nobranch.txt"), "utf8")
  const nobranchMaps = new Set()
  for (const line of nobranchText.split(/\r?\n/)) {
    const m = /^([a-z0-9_]+)\s+mapflag\s+nobranch\b/i.exec(line.trim())
    if (m) nobranchMaps.add(m[1].toLowerCase())
  }
  for (const field of eventFields) {
    assert.equal(nobranchMaps.has(field.map), false, `${field.map} must NOT have mapflag nobranch`)
    const grid = await mapCache.cells(field.map)
    assert.ok(grid, `map_cache.dat has ${field.map}`)
    assert.ok(isWalkable(grid, field.x, field.y), `${field.map} (${field.x},${field.y}) is walkable`)
  }
})
