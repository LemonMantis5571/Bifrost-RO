// The War of Emperium as a bot sees it (Bifrost's own): in a castle, other guilds are enemies; allies, the
// guildless and its own guild are not; outside the castles nothing changes.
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

test("in a castle, players of other guilds are fought and everyone else is left alone", () => {
  const units = new Map([
    [10, { id: 10, kind: 0, guildId: 7, name: "Guildmate" }],
    [11, { id: 11, kind: 0, guildId: 8, name: "Rival" }],
    [12, { id: 12, kind: 0, guildId: 9, name: "Ally" }],
    [13, { id: 13, kind: 0, guildId: 0, name: "Guildless" }],
    [14, { id: 14, kind: 5, job: emperiumId, name: "Emperium" }],
  ])
  const ctx = { map: "prtg_cas01", units, self: { accountId: 1 }, stance: "balanced" }
  const view = siegeView(ctx, { guildId: 7, allies: new Set([9]) })
  assert.equal(view.units.get(11).kind, 5)
  assert.equal(view.units.get(11).player, true)
  for (const id of [10, 12, 13]) assert.equal(view.units.get(id).kind, 0, units.get(id).name)
  assert.equal(view.units.get(14).kind, 5)
  assert.equal(view.stance, "aggressive")

  // Close defenders come first: the Emperium is out of sight until they are dealt with.
  const near = new Map([
    [11, { id: 11, kind: 0, guildId: 8, position: { x: 5, y: 5 } }],
    [14, { id: 14, kind: 5, job: emperiumId, position: { x: 8, y: 8 } }],
  ])
  const placed = { ...ctx, units: near, self: { accountId: 1, position: { x: 1, y: 1 } } }
  assert.equal(siegeView(placed, { guildId: 7 }).units.has(14), false)
  const far = new Map([...near, [11, { ...near.get(11), position: { x: 40, y: 40 } }]])
  assert.equal(siegeView({ ...placed, units: far }, { guildId: 7 }).units.has(14), true)
  const fallen = new Map([...near, [11, { ...near.get(11), dead: true }]])
  assert.equal(siegeView({ ...placed, units: fallen }, { guildId: 7 }).units.has(14), true)

  // Guildmates, allies and guildless bystanders do not distract from the Emperium.
  for (const guildId of [0, 7, 9]) {
    const friendly = new Map([...near, [11, { ...near.get(11), guildId }]])
    assert.equal(siegeView({ ...placed, units: friendly }, { guildId: 7, allies: new Set([9]) }).units.has(14), true)
  }
  assert.equal(near.has(14), true, "the original world view is unchanged")

  // A bot in no guild, or anywhere but a castle, sees the world as it is.
  assert.equal(siegeView(ctx, { guildId: 0 }).units, units)
  assert.equal(siegeView({ ...ctx, map: "prontera" }, { guildId: 7 }).units, units)
})
