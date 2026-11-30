// Battleground bots (Bifrost's own): their gear tiers, their roster, and how they see the two teams.
import assert from "node:assert/strict"
import { test } from "node:test"
import { battleView, enemyBaseFor, isBattlegroundMap, nearestEnemy } from "../bots/battle.mjs"
import { buildInventory, gearForTier, gearTiers, jobOf, planBattlegroundRoster, planRoster } from "../bots/builds.mjs"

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
