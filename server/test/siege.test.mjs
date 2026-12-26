// The War of Emperium as a bot sees it (Bifrost's own): in a castle at war other guilds and the guildless are
// enemies; allies, the party and its own guild are not; in peace and outside the castles nobody is.
import assert from "node:assert/strict"
import { test } from "node:test"
import { efst, jobOf, skills } from "../bots/builds.mjs"
import { decideAction } from "../bots/combat.mjs"
import { emperiumId, isCastleMap, isGuardian, siegeView } from "../bots/siege.mjs"

test("the castles are the War of Emperium 1 maps of the four guild realms", () => {
  for (const map of ["prtg_cas01", "payg_cas05", "gefg_cas03.gat", "aldeg_cas02"]) assert.ok(isCastleMap(map), map)
  for (const map of ["prt_gld", "prtg_cas06", "bat_c01", "prontera", "", undefined]) assert.ok(!isCastleMap(map), String(map))
  assert.equal(emperiumId, 1288)
  assert.ok(isGuardian(1286) && !isGuardian(1288))
})

test("a High Priest shields with Kyrie Eleison in a castle, where rAthena allows no Assumptio", () => {
  const job = jobOf("High Priest")
  const ctx = map => ({
    now: 100000, map, job, stance: "balanced", units: new Map(), inventory: new Map(), cooldowns: new Map(), aggroTargets: new Map(), learnedSkills: new Map(job.skills),
    self: { accountId: 1, jobId: job.id, position: { x: 1, y: 1 }, hp: 9000, maxHp: 9000, sp: 900, maxSp: 900 },
    statuses: new Map([[1, new Map([[efst.magnificat, Infinity], [efst.blessing, Infinity], [efst.incAgi, Infinity]])]]),
  })
  for (const guildId of [0, 7]) {
    assert.equal(decideAction(siegeView(ctx("prtg_cas01"), { guildId })).skill, skills.kyrie)
    assert.equal(decideAction(siegeView(ctx("prt_gld"), { guildId })).skill, skills.assumptio)
  }
})

test("in a castle at war, everyone but the own guild, its allies and the party is fought", () => {
  const units = new Map([
    [10, { id: 10, kind: 0, guildId: 7, name: "Guildmate" }],
    [11, { id: 11, kind: 0, guildId: 8, name: "Rival" }],
    [12, { id: 12, kind: 0, guildId: 9, name: "Ally" }],
    // battle_check_target (rAthena battle.cpp) makes a player of no guild an enemy of all.
    [13, { id: 13, kind: 0, guildId: 0, name: "Guildless" }],
    [14, { id: 14, kind: 5, job: emperiumId, guildId: 8, name: "Emperium" }],
    [15, { id: 15, kind: 0, guildId: 8, name: "Party member of a rival guild" }],
    [16, { id: 16, kind: 0, name: "Not known yet" }],
  ])
  const ctx = { map: "prtg_cas01", units, self: { accountId: 1 }, stance: "balanced", party: { members: new Map([[15, {}]]) } }
  const view = siegeView(ctx, { guildId: 7, allies: new Set([9]), siege: true })
  for (const id of [11, 13]) {
    assert.equal(view.units.get(id).kind, 5, units.get(id).name)
    assert.equal(view.units.get(id).player, true)
  }
  for (const id of [10, 12, 15, 16]) assert.equal(view.units.get(id).kind, 0, units.get(id).name)
  assert.equal(view.units.get(14).kind, 5)
  assert.equal(view.stance, "aggressive")
  // The War of Emperium 2 castles too: the server says where guilds fight.
  assert.equal(siegeView({ ...ctx, map: "schg_cas01" }, { guildId: 7, siege: true }).units.get(11).kind, 5)

  // Close defenders come first: the Emperium is out of sight until they are dealt with.
  const near = new Map([
    [11, { id: 11, kind: 0, guildId: 8, position: { x: 5, y: 5 } }],
    [14, { id: 14, kind: 5, job: emperiumId, guildId: 8, position: { x: 8, y: 8 } }],
  ])
  const placed = { ...ctx, units: near, self: { accountId: 1, position: { x: 1, y: 1 } } }
  const war = { guildId: 7, siege: true }
  assert.equal(siegeView(placed, war).units.has(14), false)
  const far = new Map([...near, [11, { ...near.get(11), position: { x: 40, y: 40 } }]])
  assert.equal(siegeView({ ...placed, units: far }, war).units.has(14), true)
  const fallen = new Map([...near, [11, { ...near.get(11), dead: true }]])
  assert.equal(siegeView({ ...placed, units: fallen }, war).units.has(14), true)

  // Guildmates and allies do not distract from the Emperium.
  for (const guildId of [7, 9]) {
    const friendly = new Map([...near, [11, { ...near.get(11), guildId }]])
    assert.equal(siegeView({ ...placed, units: friendly }, { ...war, allies: new Set([9]) }).units.has(14), true)
  }
  assert.equal(near.has(14), true, "the original world view is unchanged")
})

test("the Emperium, guardians and barricades of an own or allied castle are never targets", () => {
  const defenders = guildId => new Map([[1, { id: 1, kind: 5, job: emperiumId, guildId }], [2, { id: 2, kind: 5, job: 1286, guildId }], [3, { id: 3, kind: 5, job: 1899, guildId }], [4, { id: 4, kind: 5, job: 1905, guildId }]])
  const seen = (guildId, options) => siegeView({ map: "prtg_cas01", units: defenders(guildId), self: { accountId: 9 } }, { guildId: 7, allies: new Set([9]), siege: true, ...options }).units.size
  assert.equal(seen(7), 0)
  assert.equal(seen(9), 0)
  assert.equal(seen(8), 4)
  assert.equal(seen(0), 4)
  // Nobody in no guild may strike the Emperium, and in peace nobody takes a castle.
  assert.equal(seen(8, { guildId: 0, allies: new Set() }), 3)
  assert.equal(seen(0, { siege: false }), 3)
})

test("in peace, or for a bot in no guild, players are left alone", () => {
  const units = new Map([[11, { id: 11, kind: 0, guildId: 8 }], [13, { id: 13, kind: 0, guildId: 0 }]])
  const ctx = { map: "prtg_cas01", units, self: { accountId: 1 }, stance: "balanced" }
  for (const options of [{ guildId: 7 }, { guildId: 0, siege: true }]) {
    const view = siegeView(ctx, options)
    assert.deepEqual([...view.units.values()].map(unit => unit.kind), [0, 0])
    assert.equal(view.stance, "balanced")
  }
  assert.equal(siegeView({ ...ctx, map: "prontera" }, { guildId: 7 }).units, units)
})

test("a Priest backs away from a monster at arm's length, but not from a castle's barricade", () => {
  const job = jobOf("Priest")
  const beside = mob => decideAction({
    now: 100000, map: "schg_cas01", job, stance: "balanced", inventory: new Map(), cooldowns: new Map(), aggroTargets: new Map(), learnedSkills: new Map(),
    grid: { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) }, statuses: new Map(),
    units: new Map([[9, { id: 9, kind: 5, job: mob, position: { x: 20, y: 21 }, hp: 100, maxHp: 100 }]]),
    self: { accountId: 1, jobId: job.id, position: { x: 20, y: 20 }, hp: 9000, maxHp: 9000, sp: 0, maxSp: 900 },
    party: { name: "Wallers", members: new Map([[1, { accountId: 1, online: true }], [2, { accountId: 2, online: true, leader: true }]]) },
  })
  assert.equal(beside(1132)?.type, "move")
  for (const mob of [1905, 1907, 1288]) assert.notEqual(beside(mob)?.type, "move")
})
