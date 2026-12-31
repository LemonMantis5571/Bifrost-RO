// @ts-check
// A bot's errands (../errands.mjs chooses them): the start and the end of each, and its business in town at the shops
// and the Kafra.
import { adventureItems, chooseAdventure } from "../adventures.mjs"
import { buildInventory, consumables, emotes, levelOf, wear } from "../builds.mjs"
import { decideAction, decideSurvival, findItem } from "../combat.mjs"
import {
  baseTownFor, canRestock, chooseErrand, healingPotions, kafraNpcSprites, kafras, potionCount, sellable, storable,
  supplyLimits, supplyVendor, toolDealers,
} from "../errands.mjs"
import { distance, findNamedNpc, normalizeMapName } from "../navigation.mjs"
import { equipmentPlan, independent } from "../progression.mjs"
import { questDone, questFailed, questItems } from "../quests.mjs"
import { between, pick } from "../random.mjs"
import { kafra, shop } from "../services.mjs"
import { lines } from "../social.mjs"
import { nearestSpot, worldCostsFrom } from "../travel.mjs"
import { workshop, workshopTrip } from "../workshop.mjs"
import { combatContext, executeAction, talkTo } from "./actions.mjs"
import { livePosition } from "./place.mjs"
import { travelStep, visibleWarper } from "./travelling.mjs"
import { face, walkToward } from "./walking.mjs"
import { leadPartyTick, mayLeadParty, memberTick } from "./party.mjs"
import { gearHuntTick, gearPlan, refineOwnArmor, startGearTrip } from "./gear.mjs"
import { mvpTick, startWorldHunt } from "./mvp-hunts.mjs"
import { adventureTick, questNews, questOffer, questTick } from "./questing.mjs"
import { biolabTick, branchTick, hocusTick, startBiolabRun, startBranchParty, startHocusParty } from "./squads.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Item ids of this bot's own build (gear, costumes and supplies): never sold or stored.
 * @param {Bot} bot
 */
export function keptItems(bot) {
  bot.keepIds ??= new Set([...buildInventory(bot.plan).map(([id]) => id), ...Object.values(consumables), ...healingPotions, 7285, 7287, 7160, 2657])
  // A player's companion bot sells and stores nothing it carries: its owner manages its bag.
  if (bot.companion?.owner || bot.companion?.pending) return new Set([...bot.keepIds, ...[...bot.inventory.values()].map(item => item.id)])
  const progress = bot.adventureProgress
  const story = bot.errand?.kind === "adventure" || (progress && (
    (progress.moscovia > 0 && progress.moscovia < 39)
    || (progress.brasilis > 0 && progress.brasilis < 8)
    || (progress.biolab > 0 && !progress.laboratoryAccess)
    || (progress.ayothaya > 0 && progress.ayothaya < 3)
    || (progress.amatsu > 0 && progress.amatsu < 6)
  ))
  const keep = new Set(bot.keepIds)
  if (story) for (const id of adventureItems) keep.add(id)
  if (bot.guildSeat !== undefined) {
    keep.add(714)
    keep.add(658)
  }
  if (bot.abyssStarted) for (const id of [1035, 1036, 1037]) keep.add(id)
  keep.add(2707)
  const recipe = workshop(bot)
  if (recipe) {
    // Brewers can sell ore to smiths and smiths can offer herbs to brewers.
    const reserve = recipe.id === 501 ? [7144, 7134, 1093, 507, 501] : [612, 613, 1002, 998, 909, 1201]
    for (const id of reserve) keep.add(id)
  }
  if (bot.plan.career) for (const id of [1201, 2301]) keep.add(id)
  if (bot.crew.combatData.equipment) {
    for (const id of equipmentPlan(bot.plan, bot.inventory, bot.crew.combatData.equipment.items).keep) keep.add(id)
    for (const item of bot.inventory.values()) if (item.favorite || item.refine || item.cards?.some(Boolean)) keep.add(item.id)
  }
  return keep
}

/**
 * The town this bot runs its errands in: its home, or for a hunter the town with a Tool Dealer nearest its hunting ground.
 * @param {Bot} bot
 */
export function errandTown(bot) {
  const home = normalizeMapName(bot.plan.home?.map)
  if (bot.plan.role !== "hunter") return home
  if (bot.baseTown === undefined) {
    const cost = worldCostsFrom(bot.crew.travelGraph, home, { maxCost: 10 })
    const towns = Object.keys(toolDealers).map(map => ({ map, cost: cost(map) }))
    bot.baseTown = baseTownFor(towns) ?? null
  }
  return bot.baseTown ?? undefined
}

/**
 * A bot a party leader may ask along: a town bot on its own, with nothing under way.
 * @param {Bot} bot
 */
export function isFree(bot) {
  return independent(bot) && !bot.worldTrade && !bot.touchedNpc && !bot.crafting && Date.now() >= bot.foundingUntil && bot.plan.role !== "hunter" && bot.plan.role !== "battleground" && !bot.errand && !bot.party && !bot.dead
    && !bot.guildOrder && !bot.busyDialog && !bot.session.idle && Boolean(bot.position)
}

/** @param {Bot} bot */
export function freeNear(bot) {
  const here = livePosition(bot)
  return bot.crew.population.onMap(bot.map).filter(other => other !== bot && isFree(other) && distance(other.position, here) <= 22)
}

/** @param {Bot} bot */
export function startErrand(bot, now) {
  const { crew } = bot
  if (now < bot.foundingUntil) return false
  // Special trips are for independent bots. A companion's owner manages its inventory,
  // and a bot never leaves a party to shop or loops on a closed or unaffordable seller.
  if (!bot.party && !bot.companion?.owner && !bot.companion?.pending && bot.zeny > 0 && bot.maxWeight > 0 && bot.weight < bot.maxWeight * 0.42
    && now >= (bot.nextSupplyAt ?? 0)) {
    const vendor = supplyVendor(bot.job, bot.inventory, crew.classSellers)
    if (vendor) {
      bot.nextSupplyAt = now + 10 * 60000
      bot.errand = { kind: "town", town: vendor.town, vendor, steps: ["shop"], since: now, tries: 0, stuck: 0 }
      return true
    }
  }
  if (workshopTrip(bot, now)) {
    bot.workshopTripAt = now + 15 * 60000
    bot.errand = { kind: "workshop", since: now }
    return true
  }
  if (startWorldHunt(bot, now)) return true
  if (startBiolabRun(bot, now)) return true
  if (startHocusParty(bot, now)) return true
  if (startBranchParty(bot, now)) return true
  if (startGearTrip(bot, now)) return true
  // A healthy slice of bots run native story & dungeon-access quests so the world feels genuinely alive.
  if (now >= bot.nextAdventureAt && !bot.companion?.owner && !bot.companion?.pending && !bot.party && !bot.guildOrder && bot.plan.role !== "buffer"
    && potionCount(bot.inventory) >= 15 && crew.population.count("adventure") < Math.max(2, Math.floor(crew.bots.length / 18))
    && bot.random() < 0.35) {
    bot.nextAdventureAt = now + between(8 * 60000, 20 * 60000, bot.random)
    const cost = worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 8, visibleWarper: visibleWarper(bot) })
    const story = chooseAdventure({
      level: levelOf(bot.plan),
      // Allow a fresh check after a closed sailing window, even when no other story is available.
      progress: now - bot.adventureCheckedAt < 15 * 60000 ? bot.adventureProgress
        : bot.adventureProgress && { ...bot.adventureProgress, hour: undefined },
      inventory: bot.inventory, random: bot.random, map: bot.map, position: bot.position, visits: bot.life?.visits,
      skip: new Set([...bot.adventureCooldowns].filter(([, until]) => until > now).map(([key]) => key)),
      cost: map => map === bot.map ? 0 : cost(map),
    })
    if (story) {
      if (story.key === "abyss") bot.abyssStarted = true
      bot.errand = { kind: "adventure", story, since: now, query: true, tries: 0 }
      bot.route = undefined
      if (bot.sitting) bot.session.sit(false)
      questNews(bot, `sets out for ${story.title}.`)
      return true
    }
  }
  const town = errandTown(bot)
  const keep = keptItems(bot)
  const quest = questOffer(bot, now)
  const errand = (town || quest) && chooseErrand({
    role: bot.plan.role,
    town,
    saveMap: bot.plan.saveMap ?? "prontera",
    weight: bot.weight,
    maxWeight: bot.maxWeight,
    potions: potionCount(bot.inventory),
    wings: findItem(bot.inventory, consumables.butterflyWing)?.count ?? 0,
    restock: canRestock({ zeny: bot.zeny, weight: bot.weight, maxWeight: bot.maxWeight }),
    loot: sellable(bot.inventory, keep, questItems(bot.questLog)).length,
    cards: storable(bot.inventory, keep, bot.companion?.owner || bot.companion?.pending ? undefined : supplyLimits(bot.job)).length,
    huntedMs: now - bot.huntStartedAt,
    huntLengthMs: bot.huntLengthMs,
    partyOk: mayLeadParty(bot),
    questOk: Boolean(quest),
    questOpen: Boolean(quest?.resume),
  }, bot.random)
  // A quest turned down for now is looked at again in a while, not at every thought.
  if (quest && errand?.kind !== "quest") bot.nextQuestAt = now + between(4 * 60000, 12 * 60000, bot.random)
  if (!errand) {
    bot.nextErrandAt = now + (bot.plan.role === "hunter" ? 20000 : between(3 * 60000, 8 * 60000, bot.random))
    return false
  }
  bot.errand = { ...errand, since: now, stage: errand.kind === "party" ? "recruit" : "go", tries: 0, stuck: 0, reentries: 0, settleTries: 0 }
  if (errand.kind === "quest" && quest) {
    // A quest already under way goes straight back to its hunt; a new one starts at its giver.
    const open = bot.questLog.get(quest.id)
    Object.assign(bot.errand, {
      giver: quest.giver, id: quest.id, count: quest.count, quarry: new Set([quest.giver.mob]), handedIn: 0,
      npcPattern: new RegExp(`^${quest.giver.npc}(#|$)`),
      stage: open && !questDone(open) && !questFailed(quest.giver, bot.questLog) ? "hunt" : "go",
      huntUntil: now + between(25 * 60000, 50 * 60000, bot.random),
    })
    questNews(bot, quest.resume ? `goes back to ${quest.giver.npc}'s hunt (quest ${quest.id}).` : `heads for ${quest.giver.npc} on ${quest.giver.map} (${quest.count} ${quest.giver.monster}).`)
    if (!quest.resume && bot.random() < 0.4 && crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.questOff, bot.random).replace("%s", quest.giver.npc))
  }
  bot.route = undefined
  bot.townGoal = undefined
  if (bot.sitting) bot.session.sit(false)
  if (errand.kind === "town" && bot.random() < 0.4 && crew.pacerFor(bot.map).take(bot.plan.name)) {
    const said = bot.plan.role === "hunter" ? lines.backToTown
      : errand.steps[0] === "shop" ? lines.errandShop : errand.steps[0] === "save" ? lines.errandSave : lines.errandStorage
    bot.say(pick(said, bot.random))
  }
  return true
}

/**
 * Ends the errand under way and decides when the next may start. A party's leader lets its party go.
 * @param {Bot} bot
 */
export function endErrand(bot) {
  const errand = bot.errand
  if (!errand) return
  bot.errand = undefined
  bot.route = undefined
  bot.invitedTo = undefined
  const now = Date.now()
  if (["party", "mvp", "biolab", "hocus", "branch"].includes(errand.kind)) {
    for (const other of errand.members ?? []) if (other.errand?.kind === "member" && other.errand.leader === bot) endErrand(other)
    if (bot.party && bot.party.name === errand.name) bot.session.partyLeave()
  }
  if (errand.kind === "member" && bot.party && bot.party.name === errand.party) bot.session.partyLeave()
  if (bot.plan.role === "hunter" && errand.kind === "town") {
    bot.huntStartedAt = now
    bot.huntLengthMs = between(15 * 60000, 30 * 60000, bot.random)
  }
  if (errand.kind === "adventure") {
    bot.adventureCooldowns.set(errand.story.key, now + (errand.finished ? 60 : 6) * 60000)
    if (errand.accessory && !bot.companion?.owner && !bot.companion?.pending && !bot.dead
      && bot.inventory.get(errand.accessory.index)?.id === errand.accessory.id
      && findItem(bot.inventory, 2707)?.equipped === wear.accRight) bot.session.equip(errand.accessory.index, wear.accRight)
  }
  if (errand.kind === "quest") bot.nextQuestAt = now + between(10 * 60000, 25 * 60000, bot.random)
  bot.nextErrandAt = now + (bot.plan.role === "hunter" ? 20000 : between(3 * 60000, 8 * 60000, bot.random))
}

/** @param {Bot} bot */
export async function errandTick(bot, now) {
  if (bot.errand.kind === "workshop") {
    if (!workshop(bot) || bot.dead || now - bot.errand.since > 5 * 60000) return endErrand(bot)
    if (bot.map === "prontera") {
      if (now < bot.enteredMapAt + 3000) return bot.pause(600)
      bot.workshopAt = now
      return endErrand(bot)
    }
    if (defendOnTheWay(bot, now)) return bot.pause(600)
    if (await travelStep(bot, "prontera", now)) return bot.pause(800)
    return endErrand(bot)
  }
  if (bot.errand.kind === "gear") return gearHuntTick(bot, now)
  if (bot.errand.kind === "town") return townErrandTick(bot, now)
  if (bot.errand.kind === "party") return leadPartyTick(bot, now)
  if (bot.errand.kind === "mvp") return mvpTick(bot, now)
  if (bot.errand.kind === "biolab") return biolabTick(bot, now)
  if (bot.errand.kind === "hocus") return hocusTick(bot, now)
  if (bot.errand.kind === "branch") return branchTick(bot, now)
  if (bot.errand.kind === "quest") return questTick(bot, now)
  if (bot.errand.kind === "adventure") return adventureTick(bot, now)
  return memberTick(bot, now)
}

/**
 * Survival on the way somewhere, and fighting back what picks on this bot. True when it did something.
 * @param {Bot} bot
 */
export function defendOnTheWay(bot, now) {
  const survival = decideSurvival({ ...combatContext(bot, now, bot.position), traveling: true })
  if (survival && survival.type !== "waitDead") {
    executeAction(bot, survival, now)
    return true
  }
  const attacked = [...bot.aggroTargets].some(([mob, victim]) => victim === bot.accountId && bot.units.has(mob))
  if (attacked && now >= bot.castingUntil) {
    const action = decideAction(combatContext(bot, now, bot.position))
    if (action) return executeAction(bot, action, now)
  }
  return false
}

/**
 * A trip to town: travel there, then each step at its Kafra or Tool Dealer, in the order a player does them.
 * @param {Bot} bot
 */
export async function townErrandTick(bot, now) {
  const { crew } = bot
  const errand = bot.errand
  if ((errand.refine || errand.needsLens) && !independent(bot)) return endErrand(bot)
  // Ten minutes is plenty for a town errand; one that takes longer is stuck (a shut door, an NPC not there).
  if (now - errand.since > 10 * 60000) return endErrand(bot)
  if (bot.dead) return bot.pause(1000)
  if (defendOnTheWay(bot, now)) return bot.pause(600)
  const step = errand.steps[0]
  if (!step) return endErrand(bot)
  const nextStep = () => {
    errand.steps.shift()
    errand.spot = undefined
    errand.tries = 0
    errand.stuck = 0
  }
  // Where the step happens: the town, or the map its Tool Dealer stands on (a shop's room, Morocc's ruins).
  const shop = step === "shop" ? errand.vendor ?? toolDealers[errand.town] : undefined
  const where = shop?.map ?? errand.town
  const here = livePosition(bot, now)
  if (bot.map !== where) {
    if (shop?.door && bot.map === errand.town) {
      // In through the shop's own door: step right onto it, as onto any portal.
      if (walkToward(bot, shop.door, { exact: true })) return bot.pause(between(700, 1000, bot.random))
      if (distance(here, shop.door) <= 1.5 && now - bot.lastMoveAt > 2500) {
        bot.session.move(shop.door.x, shop.door.y)
        bot.lastMoveAt = now
      }
      if (++errand.stuck > 10) nextStep()
      return bot.pause(900)
    }
    if (await travelStep(bot, shop?.door ? errand.town : where, now)) return bot.pause(between(600, 900, bot.random))
    return endErrand(bot)
  }
  errand.spot ??= shop ? { x: shop.x, y: shop.y } : nearestSpot(kafras[errand.town]?.spots, here)
  const spot = errand.spot
  if (!spot) {
    nextStep()
    return bot.pause(300)
  }
  if (distance(here, spot) > 4) {
    if (walkToward(bot, spot)) {
      errand.stuck = 0
      return bot.pause(between(700, 1100, bot.random))
    }
    if (++errand.stuck > 8) nextStep()
    return bot.pause(800)
  }
  if (bot.walkConfirmed && now < bot.walkEnd) return bot.pause(300)
  const npc = step === "shop"
    ? findNamedNpc(bot.units.values(), { namePattern: shop.namePattern ?? /tool dealer/i, near: spot, maxDist: errand.vendor ? 1 : 6 })
    : findNamedNpc(bot.units.values(), { sprites: kafraNpcSprites, namePattern: /^Kafra/i, near: spot, maxDist: 6 })
  if (!npc) {
    if (++errand.tries > 6) nextStep()
    return bot.pause(1000)
  }
  face(bot, npc.position)
  const visit = errand.refine ? refineOwnArmor(bot, npc, errand.refine)
    : step === "shop" ? atShop(bot, npc, errand.vendor) : atKafra(bot, npc, step)
  await visit.catch(error => {
    if (!crew.stopping && crew.roster.length <= 16) crew.log(`${bot.plan.name}: ${error.message}`)
  })
  nextStep()
  // A moment at the counter before moving on.
  if (bot.random() < 0.3) bot.session.emote(pick([emotes.ok, emotes.smile, emotes.nod], bot.random))
  return bot.pause(between(2000, 5000, bot.random))
}

/**
 * Sells and buys at a shop (../services.mjs).
 * @param {Bot} bot
 * @param {any} npc
 * @param {any} vendor
 * @param {any} [questItem] what an adventure needs from there, if anything
 */
export function atShop(bot, npc, vendor, questItem) {
  return shop(bot, npc, vendor, questItem, {
    keep: () => keptItems(bot), gearPlan: () => gearPlan(bot), pause: ms => bot.pause(ms),
  })
}

/** @param {Bot} bot */
export function atKafra(bot, npc, step) {
  return kafra(bot, npc, step, {
    keep: () => keptItems(bot), talk: (id, menus) => talkTo(bot, id, menus), pause: ms => bot.pause(ms), saveSoon: bot.crew.saveSoon,
  })
}
