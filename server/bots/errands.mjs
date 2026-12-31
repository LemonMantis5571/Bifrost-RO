// Errands world bots run between fights, as players do in Pre-Renewal: selling loot and buying potions at a Tool
// Dealer, putting cards in Kafra storage, saving at a Kafra, going out to hunt in small parties of bots, and taking
// hunting quests from the NPCs on the fields (bots/quests.mjs). The
// NPCs are rAthena's own (npc/kafras/kafras.txt, npc/merchants/shops.txt); this module only decides, so that the
// choices can be tested without a server. server/bots.mjs walks the bots there and talks to the NPCs.

import { consumables, hocusGems } from "./builds.mjs"

// Town Kafras with the place each one stands (rAthena npc/kafras/kafras.txt at the pinned commit). `save` is
// false where the Kafra's menu has no Save (F_Kafra menu 2 in Niflheim: storage only). Rachel, Veins, Hugel and
// Lutie have no Kafra in Pre-Renewal.
export const kafras = Object.freeze({
  prontera: { spots: [{ x: 146, y: 89 }, { x: 152, y: 326 }, { x: 151, y: 29 }, { x: 29, y: 207 }, { x: 282, y: 200 }], save: true },
  izlude: { spots: [{ x: 134, y: 87 }], save: true },
  geffen: { spots: [{ x: 120, y: 62 }, { x: 203, y: 123 }], save: true },
  morocc: { spots: [{ x: 156, y: 97 }, { x: 160, y: 258 }], save: true },
  payon: { spots: [{ x: 181, y: 104 }, { x: 175, y: 226 }], save: true },
  alberta: { spots: [{ x: 28, y: 229 }, { x: 113, y: 60 }], save: true },
  aldebaran: { spots: [{ x: 143, y: 119 }], save: true },
  yuno: { spots: [{ x: 152, y: 187 }, { x: 327, y: 108 }, { x: 277, y: 221 }], save: true },
  comodo: { spots: [{ x: 195, y: 150 }], save: true },
  moscovia: { spots: [{ x: 223, y: 191 }], save: true },
  amatsu: { spots: [{ x: 102, y: 149 }], save: true },
  ayothaya: { spots: [{ x: 212, y: 169 }], save: true },
  einbroch: { spots: [{ x: 242, y: 205 }, { x: 59, y: 203 }], save: true },
  gonryun: { spots: [{ x: 159, y: 122 }], save: true },
  lighthalzen: { spots: [{ x: 164, y: 100 }, { x: 191, y: 320 }], save: true },
  louyang: { spots: [{ x: 210, y: 104 }], save: true },
  umbala: { spots: [{ x: 87, y: 160 }], save: true },
  niflheim: { spots: [{ x: 202, y: 180 }], save: false },
})

// Kafra Employee sprites (rAthena's 4_F_KAFRA1.. and the Juno, Comodo, Niflheim and Luoyang dresses).
export const kafraNpcSprites = Object.freeze([112, 113, 114, 115, 116, 117, 721, 791, 860, 861, 862, 863])

// Each town's Tool Dealer (rAthena npc/merchants/shops.txt and npc/pre-re/merchants/shops.txt): the map and cell it
// stands on and, for one inside a shop, the door on the town map that leads into its room (npc/warps/cities; each
// door was checked to reach the dealer on the server's map cache). Morocc's stand in the ruins north of town in
// Pre-Renewal; Payon's in the street sells Red Potions and wings only. Izlude, Geffen, Einbroch and Rachel are
// left out: their dealer's room is reached through other rooms, not from a street door. So is Lighthalzen: its
// dealer's door (324,301) stands in the slums, which no street joins to the rest of the city on the map cache.
// Bots that saved there walked at the door for good, never restocked, and died again and again.
export const toolDealers = Object.freeze({
  prontera: { map: "prt_in", x: 126, y: 76, door: { x: 134, y: 221 } },
  payon: { map: "payon", x: 159, y: 96 },
  morocc: { map: "moc_ruins", x: 91, y: 128 },
  alberta: { map: "alberta_in", x: 182, y: 97, door: { x: 98, y: 153 } },
  aldebaran: { map: "aldeba_in", x: 94, y: 56, door: { x: 197, y: 70 } },
  yuno: { map: "yuno", x: 218, y: 97 },
  comodo: { map: "cmd_in01", x: 79, y: 182, door: { x: 92, y: 128 } },
  amatsu: { map: "ama_in01", x: 24, y: 30, door: { x: 94, y: 117 } },
  ayothaya: { map: "ayo_in01", x: 18, y: 182, door: { x: 129, y: 86 } },
  gonryun: { map: "gonryun", x: 147, y: 84 },
  louyang: { map: "lou_in02", x: 239, y: 176, door: { x: 136, y: 97 } },
  hugel: { map: "hu_in01", x: 241, y: 368, door: { x: 92, y: 167 } },
  xmas: { map: "xmas_in", x: 40, y: 38, door: { x: 120, y: 131 } },
  moscovia: { map: "mosk_in", x: 21, y: 254, door: { x: 223, y: 174 } },
  veins: { map: "ve_in", x: 243, y: 303, door: { x: 230, y: 166 } },
  umbala: { map: "um_in", x: 104, y: 124, door: { x: 138, y: 129 } },
})

// Item weights in tenths from rAthena db/pre-re/item_db_{etc,usable}.yml.
export const shopWeights = Object.freeze({
  501: 70, 502: 100, 503: 130, 504: 150, 601: 50, 602: 50,
  610: 100, 611: 50, 678: 100, 715: 30, 717: 30, 1750: 1, 1751: 2, 1752: 2, 1757: 1,
  7135: 10, 7136: 10, 7139: 10, 7142: 10,
})

// Healing potions a bot drinks, best first: its build's Condensed White Potions and Mastela Fruit, then what a
// Tool Dealer sells (White, Yellow, Orange, Red). combat.mjs decideSurvival drinks them in this order.
export const healingPotions = Object.freeze([consumables.whitePot, consumables.mastela, 504, 503, 502, 501])
const shopPotions = [504, 503, 502, 501]

// rAthena's item types as the client is told them (clif.cpp itemtype): 3 etc, 4 armor, 5 weapon, 6 card.
const lootKinds = new Set([3, 4, 5])
const cardKind = 6

const countOf = (inventory, id) => {
  let total = 0
  for (const item of inventory.values()) if (item.id === id) total += item.count
  return total
}

// The optional Bifrost sellers stand together in Prontera (rathena/npc/bifrost_supplies.txt).
// The ordinary Tool Dealer and Yuno's street seller also work on hosts without helpers
// (rAthena npc/merchants/shops.txt). Each purchase still requires the item on the live list.
const pronteraShop = (x, namePattern) => ({ town: "prontera", map: "prontera", x, y: 180, namePattern })
const vendors = {
  arrows: pronteraShop(149, /^Archer Supplies/i),
  gems: pronteraShop(164, /^Mage Supplies/i),
  poison: pronteraShop(152, /^Assassin Supplies/i),
  bottles: pronteraShop(146, /^Alchemist Supplies/i),
  leaves: pronteraShop(143, /^Adventurer Supplies/i),
}
const ordinaryVendors = {
  arrows: { town: "prontera", ...toolDealers.prontera, namePattern: /^Tool Dealer/i },
  gems: { town: "yuno", map: "yuno", x: 163, y: 187, namePattern: /^Magical Item Seller/i },
}

// Keep enough for a hunting trip. A Professor's initial Hocus Pocus stock is deliberately
// larger than an ordinary refill. Do not spend the travel budget replacing all 500 stones.
function supplyTargets(job) {
  const c = consumables
  const targets = []
  if (job?.arrows || job?.lightArrows) targets.push([c.arrow, job.arrows ? 1200 : 600, "arrows"])
  if (job?.arrows) targets.push([c.silverArrow, 200, "arrows"], [c.fireArrow, 150, "arrows"], [c.immaterialArrow, 100, "arrows"])
  if (job?.gems) targets.push([c.blueGem, job.gems, "gems"])
  if (job?.yellowGems) targets.push([c.yellowGem, job.yellowGems, "gems"])
  if (job?.poison) targets.push([c.poisonBottle, 10, "poison"])
  if (job?.bottles) targets.push([c.acidBottle, 40, "bottles"], [c.fireBottle, 40, "bottles"])
  if (job?.coats) targets.push([c.coatingBottle, 15, "bottles"])
  if (job?.homunculus) targets.push([c.embryo, 2, "bottles"])
  if (job?.yggLeaves) targets.push([c.yggLeaf, 3, "leaves"])
  return targets
}

/** One class seller to visit before the next hunt, when stock falls to a fifth of the target. */
export function supplyVendor(job, inventory, helpers) {
  for (const [id, target, kind] of supplyTargets(job)) {
    const shop = (helpers ? vendors : ordinaryVendors)[kind]
    if (!shop || (!helpers && id !== consumables.arrow && id !== consumables.blueGem)) continue
    if (countOf(inventory, id) <= target / 5) return shop
  }
}

/** How many healing potions a bot carries, of every kind it drinks. */
export const potionCount = inventory => healingPotions.reduce((sum, id) => sum + countOf(inventory, id), 0)

/**
 * The loot a bot sells at a Tool Dealer: etc items and equipment it picked up, never its build's own gear and
 * supplies (`keep`, item ids), anything worn, or items a quest it is on still needs (`questItems`).
 */
export function sellable(inventory, keep, questItems = new Set()) {
  const out = []
  for (const item of inventory.values()) {
    if (!lootKinds.has(item.kind) || item.equipped || keep.has(item.id) || questItems.has(item.id) || item.count <= 0) continue
    out.push({ index: item.index, amount: item.count, id: item.id })
  }
  return out
}

/** How many of each class supply a bot with `job` means to carry (item id to amount), as it restocks them. */
export function supplyLimits(job) {
  const limits = new Map(supplyTargets(job).map(([id, target]) => [id, target]))
  // A build sets out with more Yggdrasil Leaves, and a Professor with more Yellow Gemstones, than it restocks to:
  // what it starts with is never surplus.
  if (job?.yggLeaves) limits.set(consumables.yggLeaf, Math.max(limits.get(consumables.yggLeaf) ?? 0, job.yggLeaves))
  if (job?.yellowGems && job.name === "Professor") limits.set(consumables.yellowGem, Math.max(job.yellowGems, hocusGems))
  return limits
}

/**
 * What a bot puts into Kafra storage: cards it found, which players keep rather than sell, and supplies beyond
 * twice what it means to carry (`limits`, from `supplyLimits`), down to that amount. Professors once carried 500
 * Yellow Gemstones, three quarters of their weight limit: past half of it rAthena stops natural recovery, and they
 * went to town after every short hunt for a weight that no shop takes away.
 */
export function storable(inventory, keep, limits = new Map()) {
  const out = []
  for (const item of inventory.values()) {
    if (item.count <= 0) continue
    const limit = limits.get(item.id)
    if (limit !== undefined && item.count > limit * 2 && !item.equipped) {
      out.push({ index: item.index, amount: item.count - limit, id: item.id })
      continue
    }
    if (item.kind !== cardKind || keep.has(item.id)) continue
    out.push({ index: item.index, amount: item.count, id: item.id })
  }
  return out
}

/**
 * Whether a Tool Dealer can top this bot up: zeny to pay and room for a few potions under the 45% weight
 * `shoppingList` buys up to (rAthena sends weights in tenths). A bot that cannot buy anything there must not go
 * back for potions after every hunt.
 */
export function canRestock({ zeny = 0, weight = 0, maxWeight = 0 } = {}) {
  return zeny >= 1000 && (maxWeight <= 0 || Math.floor(maxWeight * 0.45) - weight >= shopWeights[501] * 5)
}

/**
 * Buy wings, class supplies and healing potions from the actual shop list. Cap total weight
 * at 45% to leave room for loot and natural regeneration. rAthena sends weights in tenths.
 * @param {any} goods
 * @param {any} inventory
 * @param {{ zeny?: number, weight?: number, maxWeight?: number, potionsWanted?: number, job?: number, needsLens?: boolean }} [bot]
 */
export function shoppingList(goods, inventory, { zeny = 0, weight = 0, maxWeight = 0, potionsWanted = 30, job, needsLens } = {}) {
  const order = []
  let budget = zeny
  let room = maxWeight > 0 ? Math.floor(maxWeight * 0.45) - weight : Infinity
  const buy = (id, wanted) => {
    const offer = goods.find(entry => entry.id === id)
    if (!offer || wanted <= 0) return 0
    const each = shopWeights[id] ?? 100
    const amount = Math.max(0, Math.min(wanted, Math.floor(budget / Math.max(1, offer.price)), Math.floor(room / each)))
    if (amount <= 0) return 0
    order.push({ id, amount })
    budget -= amount * offer.price
    room -= amount * each
    return amount
  }
  buy(consumables.butterflyWing, 5 - countOf(inventory, consumables.butterflyWing))
  // Buy the most depleted stacks first, so an almost full stack cannot crowd out a missing one.
  const supplies = supplyTargets(job).map(([id, target]) => ({ id, target, have: countOf(inventory, id) }))
  for (const { id, target, have } of supplies.sort((a, b) => a.have / a.target - b.have / b.target)) {
    if (have < target / 2) buy(id, target - have)
  }
  const potion = shopPotions.find(id => goods.some(entry => entry.id === id))
  if (potion) buy(potion, potionsWanted - potionCount(inventory))
  if (needsLens) buy(611, 1 - countOf(inventory, 611))
  return order
}

/** The Kafra and the Tool Dealer a bot can use for errands in `town` (either undefined where there is none). */
export function townServices(town) {
  return { kafra: kafras[town], shop: toolDealers[town] }
}

/**
 * The errand a world bot runs next, or undefined to carry on with its part (hunting, wandering, sitting, buffing).
 * `state`: the bot's `role`, its errand `town` (its home for town parts, the town nearest its hunting ground for
 * hunters), `saveMap`, `weight`/`maxWeight`, healing `potions`, Butterfly `wings`, `loot` and `cards` (stacks to
 * sell and to store), `huntedMs` since its last trip to town and `huntLengthMs`, whether it may lead a hunting
 * party now (`partyOk`), and whether a quest is there for it (`questOk`, bots/quests.mjs chooseQuest) and already
 * in its Quest Log (`questOpen`). Returns { kind: "town", town, steps } with steps "save", "storage" and "shop" in
 * the order a player does them, { kind: "party" } or { kind: "quest" }. `restock` false (`canRestock`) says no shop
 * can top it up, so running short of potions or wings is no reason to go.
 */
export function chooseErrand(state, random = Math.random) {
  const { role, town } = state
  const { kafra, shop } = townServices(town)
  const steps = []
  const needsSave = Boolean(kafra?.save) && state.saveMap !== town
  if (role === "hunter") {
    const heavy = state.maxWeight > 0 && state.weight / state.maxWeight >= 0.42
    // Short of potions or wings counts only when a Tool Dealer can sell them to this bot (`canRestock`).
    const low = state.restock !== false && (state.potions < 12 || state.wings < 2)
    const done = state.huntedMs >= state.huntLengthMs
    // Well supplied, a hunter goes for a quest now and then instead of its usual ground: one it is on, most times.
    if (!heavy && !low && !done) return state.questOk && random() < (state.questOpen ? 0.7 : 0.35) ? { kind: "quest" } : undefined
    if (needsSave) steps.push("save")
    if (kafra && state.cards > 0) steps.push("storage")
    // A bag heavy with its own supplies, not loot, is no reason to see the Tool Dealer.
    if (shop && (state.loot > 0 || low || done)) steps.push("shop")
    return steps.length ? { kind: "town", town, steps } : undefined
  }
  // A town bot first makes its home its save point, as a player does on arriving somewhere to stay.
  if (needsSave) return { kind: "town", town, steps: ["save"] }
  // What the bot needs weighs most: potions or wings to buy, loot to sell, cards to store. A visit with nothing
  // to do is rarer, and "stay" keeps it at its part (wandering, sitting, buffing) a while longer.
  const options = []
  if (state.partyOk && role !== "buffer") options.push(["party", role === "wanderer" ? 3 : 1.5])
  if (state.questOk && role !== "buffer") options.push(["quest", state.questOpen ? 4 : 2])
  if (shop) options.push(["shop", (state.restock !== false && (state.potions < 25 || state.wings < 5)) || state.loot > 0 ? 4 : 0.5])
  if (kafra) options.push(["storage", state.cards > 0 ? 3 : 0.4])
  if (!options.length) return undefined
  options.push(["stay", 1.5])
  let roll = random() * options.reduce((sum, [, weight]) => sum + weight, 0)
  for (const [kind, weight] of options) {
    roll -= weight
    if (roll > 0) continue
    if (kind === "stay") return undefined
    if (kind === "party" || kind === "quest") return { kind }
    return { kind: "town", town, steps: [kind] }
  }
  return undefined
}

/**
 * Who a bot asks along on a hunt from `candidates` ({ name, archetype }), up to `size` of them: a healer first
 * when the leader is not one, then a front line when the leader is not one, then whoever is left, at random.
 */
export function pickCompanions(leader, candidates, size, random = Math.random) {
  const pool = [...candidates]
  const chosen = []
  const take = filter => {
    const options = pool.filter(filter)
    if (!options.length || chosen.length >= size) return
    const pick = options[Math.floor(random() * options.length)]
    chosen.push(pick)
    pool.splice(pool.indexOf(pick), 1)
  }
  if (leader.archetype !== "support") take(entry => entry.archetype === "support")
  if (leader.archetype !== "tank") take(entry => entry.archetype === "tank")
  while (chosen.length < size && pool.length) take(() => true)
  return chosen
}

/**
 * A hunting ground for a party leaving `town`: one of the nearest few of `grounds` ({ map, cost } where cost is
 * the trip's cost from the travel graph, or undefined when there is no way there), within `maxCost`.
 */
export function partyGroundFor(grounds, random = Math.random, maxCost = 4) {
  const near = grounds.filter(ground => ground.cost !== undefined && ground.cost <= maxCost).sort((a, b) => a.cost - b.cost).slice(0, 4)
  return near.length ? near[Math.floor(random() * near.length)] : undefined
}

/** The town a hunter goes back to between hunts: the cheapest trip of `towns` ({ map, cost }) with a Tool Dealer. */
export function baseTownFor(towns) {
  return towns.filter(town => town.cost !== undefined && toolDealers[town.map]).sort((a, b) => a.cost - b.cost)[0]?.map
}

/** A party name rAthena takes (24 bytes with its terminator) and that no two parties share. */
export function partyName(leader, random = Math.random) {
  const tag = String(10 + Math.floor(random() * 90))
  return `${leader.slice(0, 15)} Hunt ${tag}`
}
