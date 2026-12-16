import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import {
  batchCharacterStatements, consumables, decideSurvival, huntZones, jobOf, jobs, planRoster, townZones, worldZoneFor,
} from "../bots.mjs"
import { homeLayout } from "../bots/builds.mjs"
import {
  baseTownFor, canRestock, chooseErrand, healingPotions, kafras, partyGroundFor, partyName, pickCompanions, potionCount,
  sellable, shoppingList, storable, supplyLimits, supplyVendor, toolDealers,
} from "../bots/errands.mjs"
import { areasOf, isWalkable, withoutDoors } from "../bots/navigation.mjs"
import { openMapCache } from "../mapcache.mjs"

const rathena = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ".bifrost", "rathena")
const hasMapCache = existsSync(path.join(rathena, "db", "map_cache.dat"))

const jobsByMap = roster => {
  const byMap = new Map()
  for (const bot of roster) {
    const entry = byMap.get(bot.home.map) ?? new Map()
    entry.set(bot.job, (entry.get(bot.job) ?? 0) + 1)
    byMap.set(bot.home.map, entry)
  }
  return byMap
}

test("every town and hunting ground of a 500-bot world gets a mix of jobs", () => {
  const byMap = jobsByMap(planRoster(500))
  for (const zone of townZones) {
    const entry = byMap.get(zone.map)
    const total = [...entry.values()].reduce((sum, n) => sum + n, 0)
    assert.ok(entry.size >= 8, `${zone.map} has ${entry.size} jobs among ${total} bots`)
    assert.ok(Math.max(...entry.values()) / total <= 0.25, `${zone.map} is not mostly one job`)
  }
  for (const zone of huntZones) {
    const entry = byMap.get(zone.map)
    const total = [...entry.values()].reduce((sum, n) => sum + n, 0)
    assert.equal(Math.max(...entry.values()), total >= 23 ? 2 : 1, `${zone.map} has no job twice while there are jobs to spare`)
  }
})

test("a roster saved with one job per town is dealt new homes, keeping each bot's account, character and job", () => {
  // The old layout: towns came round every 42 bots and jobs every 21, so each town held a single job.
  const old = planRoster(500).map((bot, index) => {
    const { layout, ...rest } = bot
    const zone = worldZoneFor(index, bot.role)
    return { ...rest, job: jobs[index % 21].name, ready: true, home: { map: zone.map, x: zone.x, y: zone.y, radius: zone.radius } }
  })
  const before = jobsByMap(old)
  assert.ok(before.get("payon").size <= 2, "the old layout put one job, or two, in Payon")

  const roster = planRoster(500, old)
  for (const [index, bot] of roster.entries()) {
    assert.equal(bot.username, old[index].username)
    assert.equal(bot.password, old[index].password)
    assert.equal(bot.job, old[index].job)
    assert.equal(bot.layout, homeLayout)
    assert.equal(Boolean(bot.relocate), bot.home.map !== old[index].home.map, `${bot.name} moves only when its map changes`)
  }
  for (const town of ["prontera", "payon", "geffen", "amatsu", "yuno", "comodo"]) {
    assert.ok(jobsByMap(roster).get(town).size >= 8, `${town} is mixed after re-planning`)
  }
  // Planned again, nobody moves: the new homes are kept.
  const settled = roster.map(({ relocate, ...bot }) => bot)
  const again = planRoster(500, settled)
  assert.deepEqual(again.map(bot => bot.home), settled.map(bot => bot.home))
  assert.ok(again.every(bot => !bot.relocate))
})

test("a moved bot's character row is put in its new home before it signs in", () => {
  const [knight] = planRoster(1)
  const sql = batchCharacterStatements([], [
    { bot: knight, charId: 150001, spawn: { map: "payon", x: 150, y: 228 } },
    { bot: knight, charId: 150002 },
  ])
  assert.match(sql, /last_map='payon', last_x=150, last_y=228 WHERE char_id=150001;/)
  assert.doesNotMatch(sql.split("\n")[1], /last_map/, "a bot that stays keeps its place")
})

// An inventory as the bot keeps it from the server's item lists (client/map-events.mjs).
const bag = items => new Map(items.map((item, index) => [index + 2, { index: index + 2, equipped: 0, ...item }]))

test("a bot sells the loot it picked up and stores its cards, never its own gear and supplies", () => {
  const inventory = bag([
    { id: 1171, kind: 5, count: 1, equipped: 34 }, // its worn Zweihander
    { id: consumables.whitePot, kind: 0, count: 30 },
    { id: 909, kind: 3, count: 40 }, // Jellopy
    { id: 1501, kind: 5, count: 1 }, // a Club it found
    { id: 4001, kind: 6, count: 1 }, // Poring Card
    { id: 7005, kind: 3, count: 3 }, // a quest needs these Skulls
  ])
  const keep = new Set([1171, consumables.whitePot])
  assert.deepEqual(sellable(inventory, keep, new Set([7005])).map(item => item.id), [909, 1501])
  assert.deepEqual(sellable(inventory, keep).find(item => item.id === 909), { index: 4, amount: 40, id: 909 })
  assert.deepEqual(storable(inventory, keep).map(item => item.id), [4001])
})

test("a bot buys wings and the best potion on sale, within its Zeny and half its weight", () => {
  const goods = [{ id: 501, price: 50 }, { id: 502, price: 200 }, { id: 503, price: 550 }, { id: 601, price: 60 }, { id: 602, price: 300 }]
  const inventory = bag([{ id: consumables.butterflyWing, kind: 11, count: 2 }, { id: consumables.whitePot, kind: 0, count: 10 }])
  assert.equal(potionCount(inventory), 10)
  // Plenty of room: three wings and twenty Yellow Potions bring it to five wings and thirty potions.
  assert.deepEqual(shoppingList(goods, inventory, { zeny: 1e6, weight: 1000, maxWeight: 30000 }), [{ id: 602, amount: 3 }, { id: 503, amount: 20 }])
  // Near half its weight it buys only what still fits (weights are in tenths, as rAthena sends them).
  assert.deepEqual(shoppingList(goods, inventory, { zeny: 1e6, weight: 13000, maxWeight: 30000 }), [{ id: 602, amount: 3 }, { id: 503, amount: 2 }])
  // Short of Zeny it buys what it can pay for.
  assert.deepEqual(shoppingList(goods, inventory, { zeny: 1000, weight: 0, maxWeight: 30000 }), [{ id: 602, amount: 3 }])
  // A shop without potions or wings sells it nothing.
  assert.deepEqual(shoppingList([{ id: 1750, price: 1 }], inventory, { zeny: 1e6, weight: 0, maxWeight: 30000 }), [])
  // A bot drinks the potions it bought once its own Condensed White Potions are gone.
  assert.deepEqual(healingPotions.slice(0, 2), [consumables.whitePot, consumables.mastela])
  const knight = jobOf("Knight")
  const ctx = {
    self: { accountId: 1, hp: 3000, maxHp: 10000, sp: 100, maxSp: 100, dead: false },
    job: knight, inventory: bag([{ id: 503, kind: 0, count: 5 }]), map: "prt_fild08", now: 10000, units: new Map(), statuses: new Map(),
  }
  assert.equal(decideSurvival(ctx)?.itemId, 503)
})

const state = (extra = {}) => ({
  role: "wanderer", town: "payon", saveMap: "payon", weight: 1000, maxWeight: 20000, potions: 40, wings: 5, loot: 0, cards: 0,
  huntedMs: 0, huntLengthMs: 20 * 60000, partyOk: false, ...extra,
})
const always = value => () => value

test("a town bot saves at its town's Kafra first, then shops, stores and goes hunting with others", () => {
  assert.ok(kafras.payon && kafras.prontera.spots.length === 5)
  assert.deepEqual(chooseErrand(state({ saveMap: "prontera" })), { kind: "town", town: "payon", steps: ["save"] })
  // Niflheim's Kafra keeps storage only, so nobody waits there to save.
  assert.notDeepEqual(chooseErrand(state({ town: "niflheim", saveMap: "prontera" }), always(0.99))?.steps, ["save"])
  const kinds = new Set()
  for (let roll = 0; roll < 1; roll += 0.01) {
    const errand = chooseErrand(state({ partyOk: true, cards: 2 }), always(roll))
    kinds.add(!errand ? "stay" : errand.kind === "party" ? "party" : errand.steps[0])
  }
  assert.ok(kinds.has("storage") && kinds.has("party") && kinds.has("stay"), [...kinds].join())
  // Short of potions, most of its errands are trips to the Tool Dealer; well stocked, few are.
  const shopShare = extra => {
    let shops = 0
    for (let roll = 0; roll < 1; roll += 0.01) shops += chooseErrand(state(extra), always(roll))?.steps?.[0] === "shop" ? 1 : 0
    return shops / 100
  }
  assert.ok(shopShare({ potions: 5 }) > 0.5 && shopShare({}) < 0.25, `${shopShare({ potions: 5 })} ${shopShare({})}`)
  assert.ok(kinds.has("shop"))
  // A buffer never leads a party; a town with no Kafra or Tool Dealer has no town errands.
  for (let roll = 0; roll < 1; roll += 0.05) assert.notEqual(chooseErrand(state({ role: "buffer", partyOk: true }), always(roll))?.kind, "party")
  assert.equal(chooseErrand(state({ town: "rachel", saveMap: "prontera" })), undefined)
})

test("a hunter goes back to town when its bag is heavy, its potions run low or it has hunted long enough", () => {
  const hunter = extra => state({ role: "hunter", town: "payon", saveMap: "payon", ...extra })
  assert.equal(chooseErrand(hunter()), undefined, "fresh out of town, it keeps hunting")
  for (const reason of [{ weight: 9000, loot: 4 }, { potions: 5 }, { wings: 0 }, { huntedMs: 21 * 60000 }]) {
    const errand = chooseErrand(hunter(reason), always(0.9))
    assert.equal(errand?.kind, "town", JSON.stringify(reason))
    assert.equal(errand.town, "payon")
  }
  // Heavy only with its own supplies, it has nothing to sell and stays.
  assert.equal(chooseErrand(hunter({ weight: 9000 })), undefined)
  // On its first trip it saves there; cards go to storage before it shops.
  const first = chooseErrand(hunter({ saveMap: "prontera", cards: 1, loot: 3, weight: 9000 }), always(0.9))
  assert.deepEqual(first.steps.slice(0, 2), ["save", "storage"])
  assert.equal(first.steps.at(-1), "shop")
})

test("a hunting party gets a healer and a front line first, goes somewhere near, and has a name rAthena takes", () => {
  const candidates = [
    { name: "Ash", archetype: "caster" }, { name: "Bel", archetype: "support" }, { name: "Cor", archetype: "tank" },
    { name: "Dal", archetype: "melee" }, { name: "Eld", archetype: "ranged" },
  ]
  const chosen = pickCompanions({ archetype: "melee" }, candidates, 3, always(0))
  assert.deepEqual(chosen.slice(0, 2).map(entry => entry.name), ["Bel", "Cor"])
  assert.equal(chosen.length, 3)
  assert.deepEqual(pickCompanions({ archetype: "support" }, candidates, 1, always(0)).map(entry => entry.name), ["Cor"])
  assert.equal(pickCompanions({ archetype: "tank" }, [], 3).length, 0)

  const grounds = [{ map: "far", cost: 9 }, { map: "none" }, { map: "a", cost: 1 }, { map: "b", cost: 2 }, { map: "c", cost: 3 }, { map: "d", cost: 3.5 }, { map: "e", cost: 4 }]
  for (let roll = 0; roll < 1; roll += 0.1) assert.ok(["a", "b", "c", "d"].includes(partyGroundFor(grounds, always(roll)).map))
  assert.equal(partyGroundFor([{ map: "far", cost: 9 }]), undefined)

  for (const leader of ["Aldric", "Thalwynnethiel", "Bo"]) {
    const name = partyName(leader, Math.random)
    assert.ok(name.length <= 23 && name.startsWith(leader.slice(0, 15)), name)
  }
})

test("a hunter's town is the nearest one with a Tool Dealer", () => {
  const towns = Object.keys(toolDealers)
  assert.equal(baseTownFor([{ map: towns[0], cost: 5 }, { map: towns[1], cost: 2 }, { map: "nowhere", cost: 1 }, { map: towns[0] }]), towns[1])
  assert.equal(baseTownFor([]), undefined)
})

test("every town Tool Dealer and Kafra the bots use is a town of theirs, and a shop behind a door names it", () => {
  const towns = new Set(townZones.map(zone => zone.map))
  for (const [town, shop] of Object.entries(toolDealers)) {
    assert.ok(towns.has(town), `${town} is a bot town`)
    assert.ok(shop.map.length <= 11 && Number.isInteger(shop.x) && Number.isInteger(shop.y))
    // A dealer on another map is either inside (through a door on the town map) or in the ruins next to town.
    if (shop.map !== town) assert.ok(shop.door || shop.map === "moc_ruins", `${town}'s Tool Dealer has a way in`)
  }
  for (const town of Object.keys(kafras)) assert.ok(towns.has(town), `${town} is a bot town`)
})

test("walking about keeps off a map's doors, but the map's own cells are left as they are", () => {
  const grid = { width: 6, height: 6, cells: new Uint8Array(36).fill(1), name: "test" }
  const walk = withoutDoors(grid, [[2, 2, "prt_in"], [5, 5, "prt_fild08"]])
  const open = (g, x, y) => g.cells[y * 6 + x] === 1
  for (const [x, y] of [[1, 1], [2, 2], [3, 3], [1, 3], [4, 4], [5, 5]]) assert.ok(!open(walk, x, y), `${x},${y} is closed`)
  for (const [x, y] of [[0, 0], [4, 2], [2, 4], [0, 5]]) assert.ok(open(walk, x, y), `${x},${y} stays open`)
  assert.ok(grid.cells.every(cell => cell === 1), "the map's own grid is untouched")
  assert.equal(walk.name, "test")
  assert.equal(withoutDoors(grid, undefined), grid)
  // A town gate covers as many cells as its warp line says: two either side across, one up and down here.
  const gate = withoutDoors({ width: 7, height: 7, cells: new Uint8Array(49).fill(1) }, [[3, 3, 2, 1]])
  const closed = []
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) if (!gate.cells[y * 7 + x]) closed.push(`${x},${y}`)
  assert.equal(closed.length, 15)
  assert.ok(closed.includes("1,2") && closed.includes("5,4") && !closed.includes("0,3") && !closed.includes("3,5"))
})

test("low class supplies route to an enabled seller, with ordinary shops for arrows and blue gems", () => {
  const bag = new Map()
  assert.equal(supplyVendor(jobOf("Gypsy"), bag, false).map, "prt_in")
  assert.equal(supplyVendor(jobOf("High Priest"), bag, false).map, "yuno")
  assert.equal(supplyVendor(jobOf("Creator"), bag, false), undefined)
  assert.equal(supplyVendor(jobOf("Creator"), bag, true).x, 146)
  assert.equal(supplyVendor(jobOf("Assassin Cross"), bag, true).x, 152)
  bag.set(1, { id: 1750, count: 100 })
  bag.set(2, { id: 1750, count: 21 })
  assert.equal(supplyVendor(jobOf("Clown"), bag, true), undefined)
  bag.get(2).count--
  assert.equal(supplyVendor(jobOf("Clown"), bag, true).x, 149)
})

test("a class refill counts the bag, live prices and remaining weight and buys only listed goods", () => {
  const goods = [{ id: 1750, price: 1 }, { id: 717, price: 600 }, { id: 7136, price: 200 }, { id: 7135, price: 200 }]
  const buy = (job, zeny, weight = 0, bag = new Map()) => shoppingList(goods, bag, { job: jobOf(job), zeny, weight, maxWeight: 30000 })
  assert.deepEqual(buy("High Priest", 1e6, 0, new Map([[2, { id: 717, count: 1 }]])), [{ id: 717, amount: 89 }])
  assert.deepEqual(buy("High Priest", 1199), [{ id: 717, amount: 1 }])
  assert.deepEqual(buy("Gypsy", 2000, 13482), [{ id: 1750, amount: 18 }])
  assert.deepEqual(buy("Creator", 1e6), [{ id: 7136, amount: 40 }, { id: 7135, amount: 40 }])
  assert.deepEqual(buy("Knight", 1e6), [])
  assert.deepEqual(buy("High Priest", 1e6, 13500), [])
})

test("a bot short of potions goes to town only when a Tool Dealer can sell it some", () => {
  const hunter = { role: "hunter", town: "prontera", saveMap: "prontera", weight: 100, maxWeight: 1000, potions: 3, wings: 0, loot: 0, cards: 0, huntedMs: 0, huntLengthMs: 60000 }
  assert.deepEqual(chooseErrand({ ...hunter, restock: true }, () => 0.9)?.steps, ["shop"])
  // A Professor whose stones weigh three quarters of its limit, or a bot with no zeny: no trip after every hunt.
  assert.equal(chooseErrand({ ...hunter, restock: false }, () => 0.9), undefined)
  assert.equal(canRestock({ zeny: 5000000, weight: 21840, maxWeight: 28500 }), false)
  assert.equal(canRestock({ zeny: 0, weight: 1000, maxWeight: 28500 }), false)
  assert.equal(canRestock({ zeny: 5000000, weight: 9840, maxWeight: 28500 }), true)
})

test("a bot stores supplies beyond twice what it restocks to, and keeps its build's own stock", () => {
  const professor = jobOf("Professor")
  const bag = new Map([
    [1, { index: 1, id: consumables.yellowGem, count: 500, kind: 3 }],
    [2, { index: 2, id: consumables.blueGem, count: 30, kind: 3 }],
    [3, { index: 3, id: 4132, count: 1, kind: 6 }],
  ])
  const keep = new Set([consumables.yellowGem, consumables.blueGem])
  const limits = supplyLimits(professor)
  const stored = storable(bag, keep, limits)
  assert.deepEqual(stored.find(row => row.id === consumables.yellowGem), { index: 1, amount: 500 - limits.get(consumables.yellowGem), id: consumables.yellowGem })
  assert.equal(stored.some(row => row.id === consumables.blueGem), false, "30 Blue Gemstones is what it restocks to")
  assert.ok(stored.some(row => row.id === 4132), "cards still go to storage")
  // Without limits (a player's companion) nothing it carries counts as surplus.
  assert.equal(storable(bag, keep).some(row => row.id === consumables.yellowGem), false)
  // A build that sets out with eight Yggdrasil Leaves keeps them.
  const leaves = jobs.find(job => job.yggLeaves >= 8)
  if (leaves) assert.equal(storable(new Map([[1, { index: 1, id: consumables.yggLeaf, count: leaves.yggLeaves, kind: 0 }]]), new Set(), supplyLimits(leaves)).length, 0)
})

test("every Tool Dealer the bots use is reached on foot from the town's Kafra on the server's map cache", { skip: !hasMapCache }, async () => {
  const mapCache = await openMapCache([path.join(rathena, "db", "pre-re", "map_cache.dat"), path.join(rathena, "db", "map_cache.dat")])
  // The area of the nearest walkable cell: a door's own cell and an NPC's may be closed to walking.
  const areaNear = (grid, { x, y }) => {
    const areas = areasOf(grid)
    for (let r = 0; r <= 2; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) if (isWalkable(grid, x + dx, y + dy)) return areas[(y + dy) * grid.width + x + dx]
      }
    }
    return 0
  }
  for (const [town, shop] of Object.entries(toolDealers)) {
    const kafra = kafras[town]?.spots?.[0]
    const way = shop.door ?? (shop.map === town ? shop : undefined)
    if (!kafra || !way) continue
    const grid = await mapCache.cells(town)
    assert.ok(grid, `map_cache.dat has ${town}`)
    assert.equal(areaNear(grid, way), areaNear(grid, kafra), `${town}'s Tool Dealer is reached from its Kafra on foot`)
  }
})
