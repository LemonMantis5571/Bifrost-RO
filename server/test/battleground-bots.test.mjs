// Battleground bots (Bifrost's own): their gear tiers, their roster and its turns in the queues, how they see the two
// teams, and the camps of Tierra Gorge and Flavius.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  battleView, battlegroundQueues, chooseFocus, chooseForQueue, dangerAt, dutyFor, dutyPoint, enemyBaseFor, escapeCell, freshFieldState,
  freshTeamPlan, inMatch, isBattlegroundMap, nearestEnemy, nearestHealer, nearestSighting, noteAnnouncement, noteDanger, noteSightings,
  objectiveFocus, ownBaseFor, queueForMap, queueWants, raiderReach, sideFor, withBattlefieldWalls,
} from "../bots/battle.mjs"
import { decideAction } from "../bots/combat.mjs"
import {
  battlegroundGroups, battlegroundRosterSize, buildInventory, costumeFor, costumes, efst, gearForTier, gearTiers, jobOf, jobs,
  planBattlegroundRoster, planRoster, wear,
} from "../bots/builds.mjs"
import { followRoute, planWalk } from "../bots/navigation.mjs"
import { readFileSync } from "node:fs"
import YAML from "yaml"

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
  const world = new Set(planRoster(500).map(bot => bot.name.toLowerCase()))
  assert.ok(roster.every(bot => !world.has(bot.name.toLowerCase())), "never a world bot's name, even beside 500 of them")
  // Each block of five is a team: a healer, a front line, magic, range and damage.
  assert.deepEqual(roster.slice(0, 5).map(bot => bot.group), ["healer", "front", "magic", "range", "damage"])
  assert.equal(roster[0].job, "High Priest")

  const ready = roster.map(bot => ({ ...bot, ready: true }))
  assert.ok(planBattlegroundRoster(9, ready, "standard").every(bot => bot.ready))
  assert.ok(planBattlegroundRoster(9, ready, "bis").every(bot => !bot.ready && bot.gearTier === "bis"))
})

test("the full battleground roster brings every class a bot can play, and keeps the bots it already has", () => {
  const roster = planBattlegroundRoster(battlegroundRosterSize, [], "standard")
  assert.equal(new Set(roster.map(bot => bot.name)).size, roster.length)
  assert.equal(new Set(roster.map(bot => bot.username)).size, roster.length)
  assert.deepEqual(new Set(roster.map(bot => bot.job)), new Set(jobs.map(job => job.name)), "all of them")
  for (const names of Object.values(battlegroundGroups)) assert.ok(names.every(name => jobOf(name)))
  // A Bard is a man and a Dancer a woman, as the jobs are.
  assert.ok(roster.filter(bot => bot.job === "Bard").every(bot => bot.sex === "M"))
  assert.ok(roster.filter(bot => bot.job === "Dancer").every(bot => bot.sex === "F"))

  // A host that had the old nine keeps their accounts in the new roster, whatever their place.
  const old = [
    { name: "Zanyn", username: "botbgzanyn", job: "High Priest", ready: true, gearTier: "standard" },
    { name: "Valyn", username: "botbgvalyn", job: "Champion", ready: true, gearTier: "standard" },
  ]
  const grown = planBattlegroundRoster(battlegroundRosterSize, old, "standard")
  assert.equal(grown.filter(bot => bot.username === "botbgzanyn" || bot.username === "botbgvalyn").length, 2)
  assert.ok(grown.find(bot => bot.username === "botbgvalyn").ready)
  assert.equal(grown.find(bot => bot.username === "botbgvalyn").group, "damage")
})

test("each battleground queue is kept one short of a match, and filled to full teams once it starts", () => {
  const [kvm, tierra, flavius] = battlegroundQueues
  assert.deepEqual(battlegroundQueues.map(queue => queue.name), ["KVM (Level 80 and up)", "Tierra Gorge", "Flavius"])
  assert.equal(queueWants(kvm, {}), 9)
  assert.equal(queueWants(tierra, { lined: 4 }), 7)
  assert.equal(queueWants(flavius, { lined: 11 }), 0, "never a match of bots alone")
  assert.equal(queueWants(kvm, { playing: 9, players: 1 }), 0)
  assert.equal(queueWants(tierra, { playing: 11, players: 1 }), 8, "10 against 10")
  assert.equal(queueWants(tierra, { playing: 11, players: 1, lined: 8 }), 0)
  assert.equal(queueWants(flavius, { playing: 2, players: 1, lined: 4 }), 7, "a match that is over never fills the next line")
  assert.equal(queueWants(flavius, { playing: 2, players: 1, lined: 11 }), 0)
  assert.equal(queueForMap("bat_a02.gat").name, "Tierra Gorge")
  assert.equal(queueForMap("bat_c02"), undefined, "the lower KVM brackets are for characters under level 80")
})

// A crew waiting to change its gear signs out only when this is false (scripts/bots.mjs).
test("a crew is in a match while any bot fights in one or has been called into one", () => {
  assert.equal(inMatch([{ map: "bat_room", queue: "waiting" }, { map: "bat_room", queue: "idle" }, { map: undefined }]), false)
  assert.equal(inMatch([{ map: "bat_room", queue: "idle" }, { map: "bat_a02.gat", queue: "idle" }]), true)
  assert.equal(inMatch([{ map: "bat_room", queue: "entering" }]), true, "called in and on the way")
  assert.equal(inMatch([]), false)
})

test("bots take their turns in a queue by part in a team and by who played longest ago", () => {
  const bots = [
    { name: "a", group: "healer", playedAt: 500 }, { name: "b", group: "healer", playedAt: 0 },
    { name: "c", group: "front", playedAt: 100 }, { name: "d", group: "magic", playedAt: 0 },
    { name: "e", group: "range", playedAt: 900 }, { name: "f", group: "damage", playedAt: 0 },
    { name: "g", group: "damage", playedAt: 50 },
  ]
  const five = chooseForQueue(bots, 5, () => 0)
  assert.deepEqual(new Set(five.map(bot => bot.group)), new Set(["healer", "front", "magic", "range", "damage"]))
  assert.ok(five.some(bot => bot.name === "b") && !five.some(bot => bot.name === "a"), "the healer who waited longer")
  assert.ok(five.some(bot => bot.name === "f") && !five.some(bot => bot.name === "g"))
  assert.equal(chooseForQueue(bots, 10).length, bots.length, "no more than there are")
  assert.deepEqual(chooseForQueue(bots, 0), [])
})

const camp = (name, x, y, job, id) => [id, { id, kind: 5, name, job, position: { x, y } }]

test("in Flavius a bot brings down the other camp's Guardians, then its Crystal, and never its own", () => {
  assert.equal(sideFor("bat_b01", { x: 87, y: 75 }), "guillaume")
  assert.equal(sideFor("bat_b02.gat", { x: 390, y: 10 }), "croix")
  const units = new Map([
    camp("Blue Crystal", 328, 150, 1914, 10), camp("Croix Camp Guardian", 307, 160, 1949, 11),
    camp("Pink Crystal", 61, 150, 1915, 12), camp("Guillaume Camp Guardian", 108, 141, 1949, 13),
  ])
  const ctx = { map: "bat_b01", units, self: { accountId: 1, name: "Me", position: { x: 315, y: 150 } }, party: undefined }
  const field = freshFieldState()
  const shielded = battleView(ctx, { camp: 7, camps: new Map([[1, 7]]), side: "guillaume", field })
  assert.deepEqual([...shielded.units.keys()], [11], "the Crystal cannot be hurt while a Guardian stands")
  assert.equal(objectiveFocus(shielded, { map: "bat_b01", side: "guillaume", state: field }), 11)
  assert.deepEqual(dutyPoint("bat_b01", "guillaume", "attack", field), { x: 305, y: 149 })

  assert.equal(noteAnnouncement(field, "The Guardian protecting Croix's Crystal has been slain."), true)
  const open = battleView(ctx, { camp: 7, camps: new Map([[1, 7]]), side: "guillaume", field })
  assert.equal(objectiveFocus(open, { map: "bat_b01", side: "guillaume", state: field }), 10, "the Crystal before a Guardian")
  assert.deepEqual(dutyPoint("bat_b01", "guillaume", "attack", field), { x: 325, y: 150 })
  // Croix's bots see Guillaume's things, and only those.
  assert.deepEqual([...battleView(ctx, { camp: 8, camps: new Map([[1, 8]]), side: "croix", field }).units.keys()], [13])

  // A Guardian that chased someone across the field is found where a teammate last saw it.
  const sightings = new Map()
  noteSightings(sightings, shielded, 1000)
  assert.deepEqual(nearestSighting(sightings, { x: 90, y: 75 }, 5000), { x: 307, y: 160 })
  noteSightings(sightings, { units: new Map([[11, { id: 11, objective: true, position: { x: 94, y: 73 } }]]) }, 6000)
  assert.deepEqual(nearestSighting(sightings, { x: 300, y: 150 }, 7000), { x: 94, y: 73 }, "the latest sighting counts")
  assert.equal(nearestSighting(sightings, { x: 300, y: 150 }, 40000), undefined, "an old sighting is forgotten")

  // A Crystal destroyed starts the next round with both camps whole again.
  assert.equal(noteAnnouncement(field, "Croix's Crystal has been destroyed."), true)
  assert.deepEqual(field.guardiansDown, { guillaume: false, croix: false })
  assert.equal(noteAnnouncement(field, "Hello"), false)
})

test("in Tierra Gorge a bot marches on the other camp's Food Depot around the barricades, and takes the flag", () => {
  assert.equal(sideFor("bat_a01", { x: 352, y: 342 }), "guillaume")
  assert.equal(sideFor("bat_a01", { x: 353, y: 52 }), "croix")
  const units = new Map([
    camp("Food Depot", 167, 50, 1910, 20), camp("Food Storage", 177, 345, 1909, 21), camp("Neutrality Flag", 273, 203, 1911, 22),
    camp("Barricade", 170, 129, 1906, 23), camp("Croix Camp Guardian", 272, 204, 1949, 24),
  ])
  const ctx = { map: "bat_a01", units, self: { accountId: 1, name: "Me", position: { x: 270, y: 200 } }, party: undefined }
  const view = battleView(ctx, { camp: 7, camps: new Map([[1, 7]]), side: "guillaume" })
  assert.deepEqual([...view.units.keys()].sort(), [20, 22], "the Depot and the flag; not barricades, Guardians or its own Storage")
  const raider = battleView(ctx, { camp: 7, camps: new Map([[1, 7]]), side: "guillaume", duty: "raid" })
  assert.deepEqual([...raider.units.keys()], [20], "a raider passes the flag by")
  // The team calls out where it saw the other camp's Depot, not the flag, which a raider would take for its goal.
  const seenByTeam = new Map()
  noteSightings(seenByTeam, view, 1000)
  assert.deepEqual([...seenByTeam.keys()], [20])
  assert.equal(objectiveFocus(view, { map: "bat_a01", side: "guillaume" }), 22, "the flag in reach")
  assert.deepEqual(dutyPoint("bat_a01", "guillaume", "attack"), { x: 168, y: 54 })
  assert.deepEqual(dutyPoint("bat_a01", "croix", "attack"), { x: 177, y: 341 })
  assert.equal(dutyPoint("bat_c01", "croix", "attack"), undefined, "KVM has no camp to destroy")

  // The melee damage dealers raid: they slip past enemies who are not in their way and go for the camp.
  assert.equal(dutyFor(freshTeamPlan(), "bat_a01", { name: "a", group: "damage", line: "front" }), "raid")
  assert.equal(dutyFor(freshTeamPlan(), "bat_c01", { name: "a", group: "damage", line: "front" }), "attack", "KVM is only a fight")
  const crowd = new Map([...units, [30, { id: 30, kind: 0, name: "Far", position: { x: 280, y: 200 } }], [31, { id: 31, kind: 0, name: "Near", position: { x: 271, y: 202 } }]])
  const camps = new Map([[1, 7], [30, 8], [31, 8]])
  const raiding = battleView({ ...ctx, units: crowd }, { camp: 7, camps, side: "guillaume", reach: raiderReach })
  assert.ok(raiding.units.has(31) && !raiding.units.has(30), "only the enemy in its way")
  assert.ok(battleView({ ...ctx, units: crowd }, { camp: 7, camps, side: "guillaume" }).units.has(30))

  // The barricade walls the script raises are walls to the bot's map as well; other maps are left as they are.
  const grid = { width: 400, height: 400, cells: new Uint8Array(400 * 400).fill(1) }
  const walled = withBattlefieldWalls("bat_a01", grid)
  assert.equal(walled.cells[129 * 400 + 177], 0)
  assert.equal(walled.cells[266 * 400 + 190], 0)
  assert.equal(grid.cells[129 * 400 + 177], 1, "the map cache's own grid is untouched")
  assert.equal(withBattlefieldWalls("bat_c01", grid), grid)
})

test("a long walk keeps its route and follows it leg by leg", () => {
  const grid = { width: 60, height: 60, cells: new Uint8Array(60 * 60).fill(1) }
  // A wall across the middle with one gap at the far end.
  for (let x = 0; x < 55; x++) grid.cells[30 * 60 + x] = 0
  const route = planWalk(grid, { x: 5, y: 5 }, { x: 5, y: 55 })
  assert.ok(route.some(cell => cell.y === 30 && cell.x >= 55), "through the gap")
  const leg = followRoute(grid, { x: 5, y: 5 }, route)
  const reach = Math.max(Math.abs(leg.x - 5), Math.abs(leg.y - 5))
  assert.ok(reach >= 10 && reach <= 14, `a full leg (${reach})`)
  assert.equal(followRoute(grid, { x: 5, y: 25 }, route), undefined, "strayed: plan again")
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
  // A Quagmire only slows: players walk through it, and a melee bot that waited it out stood still for 10 seconds.
  const slow = new Map()
  noteDanger(slow, { source: 2, skill: 92, x: 18, y: 10, now })
  assert.ok(dangerAt(slow, { x: 18, y: 10 }, now), "a caster still keeps its spot out of it")
  assert.equal(dangerAt(slow, { x: 18, y: 10 }, now, 0, { soft: false }), undefined)
  assert.equal(chooseFocus(casting, { now, melee: true, dangers: slow }), 4)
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

test("bots wear costume headgear from Bifrost's item database, so a roster never looks the same", () => {
  // Every costume a bot can wear is one of Bifrost's own items, in the costume slot it is worn in, with a look.
  const items = new Map(YAML.parse(readFileSync(new URL("../../rathena/db/bifrost_item_db.yml", import.meta.url), "utf8")).Body.map(item => [item.Id, item]))
  const slots = { top: "Costume_Head_Top", mid: "Costume_Head_Mid", low: "Costume_Head_Low" }
  for (const [slot, ids] of Object.entries(costumes)) {
    assert.equal(new Set(ids).size, ids.length, `${slot} costumes are not repeated`)
    for (const id of ids) {
      const item = items.get(id)
      assert.ok(item, `costume ${id} is in bifrost_item_db.yml`)
      assert.deepEqual(Object.keys(item.Locations), [slots[slot]], `${item.Name} is worn as a ${slot} costume`)
      assert.ok(item.View > 0 && !item.Script, `${item.Name} has a look and nothing else`)
    }
  }

  // The same name always gets the same costume, and the inventory puts it in the costume slots.
  assert.deepEqual(costumeFor("Valyn"), costumeFor("Valyn"))
  const roster = planBattlegroundRoster(battlegroundRosterSize, [], "standard")
  const looks = new Set(roster.map(bot => [bot.costume.top, bot.costume.mid, bot.costume.low, bot.hair, bot.hairColor].join(":")))
  assert.equal(looks.size, roster.length, "no two battleground bots look alike")
  assert.ok(new Set(roster.map(bot => bot.costume.top)).size >= 30, "upper costumes vary")
  const bot = roster.find(entry => entry.costume.top && entry.costume.mid && entry.costume.low) ?? roster[0]
  const worn = buildInventory(bot).filter(([, , equip]) => equip >= wear.costumeTop && equip <= wear.costumeLow)
  assert.deepEqual(worn.map(([id, , equip]) => [id, equip]), [
    [bot.costume.top, wear.costumeTop], [bot.costume.mid, wear.costumeMid], [bot.costume.low, wear.costumeLow],
  ].filter(([id]) => id))

  // Bots saved before costumes existed get one, and world bots wear them too.
  const { costume, ...older } = roster[0]
  assert.deepEqual(planBattlegroundRoster(1, [older], "standard")[0].costume, costumeFor(older.name))
  assert.ok(planRoster(40).filter(entry => entry.costume.top).length > 30)
})
