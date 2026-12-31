// One turn of a battleground bot (server/bots/battle-tick.mjs): what it does first when several things ask for it.
// battleground-bots.test.mjs and battleground-tactics.test.mjs have the choices each part of a turn is made of.
import assert from "node:assert/strict"
import { test } from "node:test"
import { runBattleTick } from "../bots/battle-tick.mjs"
import { dangerAt, freshFieldState, freshTeamPlan, noteDanger, sideFor } from "../bots/battle.mjs"
import { buildSkills, jobOf } from "../bots/builds.mjs"

const start = 1_700_000_000_000
const stormGust = 89
const me = 1

// A bot of camp 1 in the middle of KVM, with nobody around it. `turn` runs one turn and tells what the bot did in it.
function bot(t, jobName, over = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: start })
  const job = jobOf(jobName)
  const did = []
  const map = over.map ?? "bat_c01"
  const self = {
    plan: { name: "Me", level: 99, home: { x: 100, y: 100, radius: 6 } }, job, accountId: me, map, position: { x: 100, y: 100 },
    grid: { width: 400, height: 400, cells: new Uint8Array(400 * 400).fill(1) }, random: () => 0.5,
    hp: 9000, maxHp: 9000, sp: 900, maxSp: 900, learnedSkills: buildSkills({ job: jobName }), inventory: new Map(), statuses: new Map(),
    units: new Map(), camp: 1, camps: new Map([[me, 1]]), teamHealth: new Map(), teamPositions: new Map(), side: sideFor(map, { x: 100, y: 100 }),
    field: freshFieldState(), dangers: new Map(), lastMoves: new Map(), castTimes: new Map(), cooldowns: new Map(), lastHitAt: 0,
    march: {}, marchPatience: 5000, lane: 0, enemyBase: { x: 138, y: 63 }, ownBase: { x: 61, y: 120 }, castingUntil: 0, regroupUntil: 0,
    fallBackAfter: 0, queue: "idle", queueSince: 0, nextQueueAt: 0, leavingSince: 0,
    session: { battlegroundJoin: name => did.push(["join", name]) }, ...over,
  }
  const team = freshTeamPlan(), sightings = new Map()
  // Another player: of camp 2, the other team's, unless it is said to be a friend.
  const player = (id, playing, x, y, camp = 2) => {
    self.units.set(id, { id, kind: 0, name: `P${id}`, job: jobOf(playing).id, position: { x, y }, hp: 9000, maxHp: 9000 })
    self.camps.set(id, camp)
  }
  const turn = async () => {
    did.length = 0
    await runBattleTick(self, {
      isStopping: () => false, teamPlanFor: () => team, sightingsFor: () => sightings, pause: async () => {}, livePosition: () => self.position,
      talkNpc: async id => { did.push(["talk", id]) },
      combatContext: now => ({
        now, map: self.map, grid: self.grid, job, anchor: self.position, stance: "balanced", party: undefined, units: self.units, inventory: self.inventory,
        self: { accountId: me, name: "Me", jobId: job.id, position: self.position, hp: self.hp, maxHp: self.maxHp, sp: self.sp, maxSp: self.maxSp, spirits: 0, dead: false },
        learnedSkills: new Map(self.learnedSkills), statuses: self.statuses, cooldowns: self.cooldowns, aggroTargets: new Map(), failedResTargets: new Map(),
      }),
      executeAction: action => did.push([action.type, action]),
      walkRandom: () => did.push(["wander"]),
      walkToward: goal => did.push(["walk", goal]),
    })
    return did.slice()
  }
  return { self, player, turn, later: ms => t.mock.timers.tick(ms) }
}

test("a bot in the lobby applies for its battle once, and again only when no answer came", async t => {
  const { self, turn, later } = bot(t, "Sniper", { map: "bat_room", assignment: "Flavius" })
  assert.deepEqual(await turn(), [["join", "Flavius"]])
  later(11_000)
  assert.ok(!(await turn()).some(([what]) => what === "join"), "the first is still being answered")
  later(2000)
  assert.deepEqual(await turn(), [["join", "Flavius"]])
  self.queue = "waiting"
  later(600_000)
  assert.ok(!(await turn()).some(([what]) => what === "join"), "it has its place in the queue")
  // It asked to leave the queue, and the server never said it had.
  Object.assign(self, { leavingSince: Date.now() })
  later(16_000)
  await turn()
  assert.deepEqual([self.queue, self.assignment], ["idle", undefined], "it can be sent to another battle")
})

test("a battle that is won ends at the camp's Vintenar, who hands out the badges, and never at a player called so", async t => {
  const { self, player, turn } = bot(t, "Lord Knight", { map: "bat_a01" })
  player(10, "High Priest", 103, 100)
  self.units.get(10).name = "Vintenar"
  assert.ok(!(await turn()).some(([what]) => what === "talk"))
  self.units.set(50, { id: 50, kind: 1, name: "Grandious Vintenar#a", position: { x: 105, y: 104 } })
  assert.deepEqual(await turn(), [["talk", 50]], "before any fight")
})

test("a bot walks out of an enemy's Storm Gust before it fights on or falls back to its healer", async t => {
  const { self, player, turn } = bot(t, "Lord Knight")
  player(10, "High Wizard", 101, 100)
  player(3, "High Priest", 90, 100, 1)
  const fights = await turn()
  assert.equal(fights[0][1].targetId, 10)
  noteDanger(self.dangers, { source: 10, skill: stormGust, x: 100, y: 100, now: start })
  for (const hp of [9000, 900]) {
    self.hp = hp
    const [[what, to], ...more] = await turn()
    assert.equal(what, "move")
    assert.ok(Math.max(Math.abs(to.x - 100), Math.abs(to.y - 100)) > 5, `${to.x},${to.y} is still inside`)
    assert.deepEqual(more, [])
  }
})

test("a badly hurt bot goes back to its healer, and fights on when it cannot get there", async t => {
  const { self, player, turn, later } = bot(t, "Lord Knight", { hp: 1500 })
  player(10, "Paladin", 101, 100)
  player(3, "High Priest", 88, 100, 1)
  assert.deepEqual(await turn(), [["walk", { x: 88, y: 100 }]])
  // Its way is barred: seconds later it still stands on the same cell, with the enemy hitting it.
  later(4100)
  const [[what, action]] = await turn()
  assert.notEqual(what, "walk")
  assert.equal(action.targetId, 10)
  later(5000)
  assert.notEqual((await turn())[0][0], "walk", "and it does not try again at once")
  self.hp = 9000
  await turn()
  assert.equal(self.backingOff, false, "healed, it has no reason to")
})

test("a fighter goes round a Storm Gust its target stands in, and turns on an enemy outside it", async t => {
  const { self, player, turn } = bot(t, "Lord Knight")
  // Where the bot is off to: a cell, or the enemy it goes to hit.
  const goes = async () => {
    const [[, { x, y, targetId }]] = await turn()
    return targetId ? self.units.get(targetId).position : { x, y }
  }
  player(10, "High Wizard", 107, 100)
  const chased = await goes()
  noteDanger(self.dangers, { source: 9, skill: stormGust, x: 108, y: 100, now: start })
  assert.ok(dangerAt(self.dangers, chased, start), "it was on its way there")
  assert.equal(dangerAt(self.dangers, await goes(), start), undefined)
  player(11, "Lord Knight", 92, 100)
  assert.ok((await goes()).x < 100)
  self.castingUntil = start + 1000
  assert.deepEqual(await turn(), [], "its own cast is not walked out of")
})
