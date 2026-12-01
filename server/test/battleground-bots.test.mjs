// Battleground bots (Bifrost's own): their gear tiers, their roster, and how they see the two teams.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  battleView, chooseFocus, dangerAt, enemyBaseFor, escapeCell, followTeammate, isBattlegroundMap, nearestEnemy, nearestHealer,
  noteDanger, ownBaseFor,
} from "../bots/battle.mjs"
import { decideAction } from "../bots/combat.mjs"
import { buildInventory, efst, gearForTier, gearTiers, jobOf, planBattlegroundRoster, planRoster } from "../bots/builds.mjs"

const hydra = 4035
const tharaFrog = 4058
const abysmalKnight = 4140

test("every gear tier is PvP gear, and cards only go where the build already has a slot filled", () => {
  const knight = jobOf("Knight")
  const priest = jobOf("Priest")
  assert.deepEqual(gearTiers, ["budget", "standard", "bis"])

  const budget = gearForTier(knight, "budget")
  assert.equal(budget.weapon.refine, 4)
  assert.deepEqual(budget.weapon.cards, [])
  assert.deepEqual(budget.armor.cards, [])

  const standard = gearForTier(knight, "standard")
  assert.equal(standard.weapon.refine, 7)
  assert.deepEqual(standard.weapon.cards, [hydra, hydra])
  assert.equal(standard.armor.refine, 7)
  assert.deepEqual(standard.headTop.cards, [])

  const bis = gearForTier(knight, "bis")
  assert.equal(bis.weapon.refine, 10)
  assert.ok(!bis.weapon.cards.includes(abysmalKnight))
  assert.deepEqual(bis.armor.cards, knight.armor.cards)
  assert.deepEqual(bis.headTop.cards, knight.headTop.cards)

  // A staff keeps its caster card; a shield always carries Thara Frog once it has cards.
  assert.deepEqual(gearForTier(priest, "standard").weapon.cards, priest.weapon.cards)
  assert.deepEqual(gearForTier(priest, "bis").shield.cards, [tharaFrog])

  // Without a tier (world bots) nothing changes.
  assert.equal(gearForTier(knight, undefined), knight)
  // Items without slots never get a card.
  const shoeless = gearForTier({ ...knight, shoes: { id: 2423, refine: 0, cards: [] } }, "standard")
  assert.deepEqual(shoeless.shoes.cards, [])
})

test("a bot's inventory follows its gear tier", () => {
  const weaponOf = tier => buildInventory({ job: "Knight", gearTier: tier })[0]
  // Rows are [id, amount, equip, refine, card0..card3].
  assert.equal(weaponOf("budget")[3], 4)
  assert.deepEqual(weaponOf("standard").slice(4, 6), [hydra, hydra])
  assert.equal(weaponOf(undefined)[4], abysmalKnight)
})

test("a battleground roster is its own, in the lobby, and is geared again when the tier changes", () => {
  const roster = planBattlegroundRoster(9, [], "standard")
  assert.equal(roster.length, 9)
  assert.ok(roster.every(bot => bot.role === "battleground" && bot.gearTier === "standard" && bot.home.map === "bat_room"))
  assert.ok(roster.every(bot => bot.username.startsWith("botbg") && bot.username.length <= 23))
  const world = new Set(planRoster(20).map(bot => bot.name))
  assert.ok(roster.every(bot => !world.has(bot.name)))
  // Each block of five is a team with a healer.
  assert.ok(roster.slice(0, 5).some(bot => bot.job === "High Priest"))

  const ready = roster.map(bot => ({ ...bot, ready: true }))
  assert.ok(planBattlegroundRoster(9, ready, "standard").every(bot => bot.ready))
  assert.ok(planBattlegroundRoster(9, ready, "bis").every(bot => !bot.ready && bot.gearTier === "bis"))
})

test("in a battleground the other team looks like monsters and the own team like a party", () => {
  const units = new Map([
    [2, { id: 2, kind: 0, name: "Foe", position: { x: 60, y: 120 } }],
    [3, { id: 3, kind: 0, name: "Friend", position: { x: 53, y: 128 }, job: 4009 }],
    [4, { id: 4, kind: 0, name: "Stranger", position: { x: 54, y: 127 } }],
  ])
  const ctx = { map: "bat_c01", units, self: { accountId: 1, name: "Me", position: { x: 52, y: 129 } }, party: undefined, stance: "balanced" }
  const camps = new Map([[1, 7], [2, 8], [3, 7]])
  const view = battleView(ctx, { camp: 7, camps, teamHealth: new Map([[3, { hp: 500, maxHp: 9000 }]]) })
  assert.equal(view.units.get(2).kind, 5)
  assert.equal(view.units.get(2).player, true)
  assert.equal(view.units.get(3).kind, 0)
  assert.equal(view.units.get(4).kind, 0)
  assert.deepEqual([...view.party.members.keys()].sort(), [1, 3])
  assert.equal(view.party.members.get(3).hp, 500)
  assert.equal(view.stance, "aggressive")
  assert.equal(nearestEnemy(view).id, 2)
  // Outside a battleground nothing changes.
  assert.equal(battleView(ctx, { camp: 0, camps }), ctx)

  assert.deepEqual(enemyBaseFor("bat_c01", { x: 52, y: 129 }), { x: 147, y: 55 })
  assert.deepEqual(enemyBaseFor("bat_c01.gat", { x: 147, y: 55 }), { x: 52, y: 129 })
  assert.equal(enemyBaseFor("prontera", { x: 1, y: 1 }), undefined)
  assert.equal(isBattlegroundMap("bat_c01"), true)
  assert.equal(isBattlegroundMap("bat_room"), false)
})

const open = size => ({ width: size, height: size, cells: new Uint8Array(size * size).fill(1) })
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

test("a bot player steps out of an enemy's area spell once it has noticed the casting circle", () => {
  const dangers = new Map()
  // A Storm Gust cast for five seconds at 20,20, noticed half a second in.
  noteDanger(dangers, { source: 9, skill: 89, x: 20, y: 20, now: 1000, castMs: 5000, seen: 1500 })
  noteDanger(dangers, { source: 9, skill: 28, x: 20, y: 20, now: 1000 })
  assert.equal(dangers.size, 1, "a Heal on the ground is no danger")
  assert.equal(dangerAt(dangers, { x: 22, y: 23 }, 1200), undefined, "not noticed yet")
  assert.ok(dangerAt(dangers, { x: 22, y: 23 }, 1600))
  assert.equal(dangerAt(dangers, { x: 26, y: 20 }, 1600), undefined)

  // Seen again when it lands: still known from the moment it was first noticed, and it lasts from the landing.
  noteDanger(dangers, { source: 9, skill: 89, x: 20, y: 20, now: 6000, seen: 6400 })
  assert.equal(dangers.get("9:89:20,20").from, 1500)
  assert.equal(dangers.get("9:89:20,20").until, 10600)

  const safe = escapeCell(open(40), { x: 20, y: 20 }, dangers, 6100, { towards: { x: 5, y: 20 } })
  assert.ok(chebyshev(safe, { x: 20, y: 20 }) >= 7, "clear of the spell and of its edge")
  assert.ok(safe.x < 20, "out on its own team's side")
  assert.equal(dangerAt(dangers, { x: 20, y: 20 }, 10600), undefined)
  assert.equal(dangers.size, 0, "a spell that is over is forgotten")
})

test("a bot player goes after the enemy who casts or heals, not the tank in front of it", () => {
  const now = 50000
  const units = new Map([
    [2, { id: 2, kind: 0, name: "Tank", job: 4008, position: { x: 12, y: 10 } }],
    [3, { id: 3, kind: 0, name: "Healer", job: 4009, position: { x: 14, y: 10 } }],
    [4, { id: 4, kind: 0, name: "Caster", job: 4010, position: { x: 18, y: 10 } }],
    [5, { id: 5, kind: 0, name: "Friend", job: 4012, position: { x: 8, y: 12 } }],
    [6, { id: 6, kind: 0, name: "Our healer", job: 4009, position: { x: 9, y: 9 } }],
  ])
  const ctx = { map: "bat_c01", units, self: { accountId: 1, name: "Me", position: { x: 10, y: 10 } }, party: undefined }
  const camps = new Map([[1, 1], [2, 2], [3, 2], [4, 2], [5, 1], [6, 1]])
  const view = battleView(ctx, { camp: 1, camps })
  assert.equal(chooseFocus(view, { now }), 3, "the healer before the tank next to it")
  units.get(4).castingUntil = now + 3000
  const casting = battleView(ctx, { camp: 1, camps })
  assert.equal(chooseFocus(casting, { now }), 4, "a player in the middle of a cast first")
  const dangers = new Map()
  noteDanger(dangers, { source: 2, skill: 89, x: 21, y: 10, now })
  assert.equal(chooseFocus(casting, { now, melee: true, dangers }), 3, "a melee bot does not walk into the enemy's Storm Gust")
  assert.deepEqual(followTeammate(casting), { x: 8, y: 12 }, "a healer keeps up with a teammate who fights")
  assert.deepEqual(nearestHealer(casting), { x: 9, y: 9 }, "a badly hurt bot falls back to its own healer")
  assert.deepEqual(ownBaseFor("bat_c01", { x: 52, y: 129 }), { x: 52, y: 129 })
})

test("the class AI hits the enemy it has chosen", () => {
  const job = jobOf("Sniper")
  const now = 100000
  const units = new Map([
    [2, { id: 2, kind: 0, name: "Tank", job: 4008, position: { x: 25, y: 20 }, maxHp: 20000 }],
    [3, { id: 3, kind: 0, name: "Healer", job: 4009, position: { x: 28, y: 20 }, maxHp: 9000 }],
  ])
  const buffed = new Map([[efst.concentration, Infinity], [efst.trueSight, Infinity], [efst.windWalk, Infinity]])
  const ctx = {
    now, map: "bat_c01", grid: open(40), job, anchor: { x: 20, y: 20 }, stance: "balanced",
    self: { accountId: 1, name: "Me", jobId: job.id, position: { x: 20, y: 20 }, hp: 9000, maxHp: 9000, sp: 600, maxSp: 600, dead: false },
    party: undefined, units, inventory: new Map(), learnedSkills: new Map(job.skills), statuses: new Map([[1, buffed]]),
    cooldowns: new Map(), aggroTargets: new Map(), failedResTargets: new Map(),
  }
  const camps = new Map([[1, 1], [2, 2], [3, 2]])
  assert.equal(decideAction(battleView(ctx, { camp: 1, camps })).targetId, 2, "without a choice, the nearest")
  assert.equal(decideAction(battleView(ctx, { camp: 1, camps, focus: 3 })).targetId, 3)
})
