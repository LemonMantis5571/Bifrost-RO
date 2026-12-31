// @ts-check
// A bot's hunting quests (../quests.mjs) and its longer adventures (../adventures.mjs): taking them from their NPC,
// hunting for them and handing them in.
import { remember } from "../../world/life.mjs"
import { adventureLine, adventureStep, parseAdventureProgress } from "../adventures.mjs"
import { levelOf, wear } from "../builds.mjs"
import { decideAction, findItem, visibleMonsters } from "../combat.mjs"
import { potionCount } from "../errands.mjs"
import { distance, findNamedNpc } from "../navigation.mjs"
import { chooseQuest, huntFor, pickCount, questDone, questFailed } from "../quests.mjs"
import { between, pick } from "../random.mjs"
import { lines } from "../social.mjs"
import { planWorldRoute, worldCostsFrom } from "../travel.mjs"
import { combatContext, executeAction, maybeLoot, talkTo, tickHomunculus } from "./actions.mjs"
import { atShop, defendOnTheWay, endErrand } from "./errands.mjs"
import { livePosition } from "./place.mjs"
import { blocked, travelStep } from "./travelling.mjs"
import { face, walkRandom, walkToward } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * A line for the host's terminal about this bot's quests, when there are few enough bots to follow.
 * @param {Bot} bot
 */
export function questNews(bot, text) {
  const { crew } = bot
  bot.worldNews.push({kind:"quest",map:bot.map,text})
  bot.worldNews=bot.worldNews.slice(-32)
  if(bot.life)remember(bot.life,{kind:"quest",map:bot.map})
  if (!crew.stopping && crew.roster.length <= 16) crew.log(`${bot.plan.name} (Lv ${levelOf(bot.plan)} ${bot.plan.job}) ${text}`)
}

/**
 * The quest this bot would go for now (bots/quests.mjs chooseQuest), or undefined; looked for every few minutes.
 * @param {Bot} bot
 */
export function questOffer(bot, now) {
  const { crew } = bot
  if (now < bot.nextQuestAt || bot.plan.role === "buffer" || bot.plan.role === "battleground") return undefined
  if (bot.party || bot.guildOrder || !bot.position || bot.dead) return undefined
  const costTo = worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 8, ...blocked(bot) })
  const cost = (map, giver) => {
    if ((bot.giversOff.get(giver) ?? 0) > now) return undefined
    if (map === bot.map) return 0
    return costTo(map)
  }
  const reach = (from, to) => Boolean(planWorldRoute(crew.travelGraph, from, to, { maxCost: 8 }))
  const full = giver => crew.bots.filter(other => other !== bot && other.errand?.kind === "quest" && other.errand.giver === giver).length >= 12
  const offer = chooseQuest({ level: levelOf(bot.plan), log: bot.questLog, cost, reach, random: bot.random, full })
  if (!offer) bot.nextQuestAt = now + between(8 * 60000, 15 * 60000, bot.random)
  return offer
}

/**
 * Leaves a quest giver alone for half an hour (no way there, not in its place, or no quest from it), and ends the errand.
 * @param {Bot} bot
 */
export function questGiveUp(bot, now, why) {
  bot.giversOff.set(bot.errand.giver, now + 30 * 60000)
  questNews(bot, `gives up on ${bot.errand.giver.npc}: ${why}.`)
  return endErrand(bot)
}

/**
 * A hunting quest: to its giver's field, take the quest there (or hand in one that is done), hunt its monster
 * where it lives while the server counts the kills in the Quest Log, and back for the reward; most times the
 * same again. A hunt broken off (a heavy bag, low potions, enough for now) stays in the Quest Log, and the next
 * quest errand takes it up where it was.
 * @param {Bot} bot
 */
export async function questTick(bot, now) {
  const errand = bot.errand
  if (bot.companion?.owner || bot.companion?.pending || bot.party) return endErrand(bot)
  if (now - errand.since > 90 * 60000) return endErrand(bot)
  if (bot.dead) return bot.pause(1000)
  if (errand.stage === "hunt") return questHunt(bot, now)
  if (errand.stage === "talk") return questTalk(bot, now)
  const { giver } = errand
  if (defendOnTheWay(bot, now)) return bot.pause(600)
  if (bot.map !== giver.map) {
    if (await travelStep(bot, giver.map, now)) return bot.pause(between(600, 900, bot.random))
    return questGiveUp(bot, now, `no way to ${giver.map}`)
  }
  const spot = { x: giver.x, y: giver.y }
  if (distance(livePosition(bot, now), spot) > 4) {
    if (walkToward(bot, spot)) {
      errand.stuck = 0
      return bot.pause(between(700, 1100, bot.random))
    }
    if (++errand.stuck > 10) return questGiveUp(bot, now, "cannot walk to the quest giver")
    return bot.pause(800)
  }
  if (bot.walkConfirmed && now < bot.walkEnd) return bot.pause(300)
  errand.stage = "talk"
  errand.tries = 0
  return bot.pause(between(600, 1400, bot.random))
}

/**
 * At the quest giver: hand in a finished quest, the items it takes, and take its quest (again).
 * @param {Bot} bot
 */
export async function questTalk(bot, now) {
  const errand = bot.errand
  const { giver } = errand
  const npc = findNamedNpc(bot.units.values(), { namePattern: errand.npcPattern, near: { x: giver.x, y: giver.y }, maxDist: 8 })
  if (!npc) {
    if (++errand.tries > 6) return questGiveUp(bot, now, "not at its place")
    return bot.pause(1000)
  }
  face(bot, npc.position)
  const name = giver.npc
  const entry = bot.questLog.get(errand.id)
  const failed = questFailed(giver, bot.questLog)
  if (entry && (questDone(entry) || failed)) {
    // Its reward (EXP; Myu's hairpin) and the quest leaves the Quest Log; a spoiled favor only leaves it.
    await talkTo(bot, npc.id, giver.turnIn ? [giver.turnIn] : [], { repeatLast: true })
    await bot.pause(1200)
    if (bot.questLog.has(errand.id)) {
      if (++errand.tries > 3) return questGiveUp(bot, now, "it did not take the quest back")
      return bot.pause(1500)
    }
    if (!failed) {
      errand.handedIn++
      questNews(bot, `handed in quest ${errand.id} to ${name} (${errand.count} ${giver.monster}).`)
      if (bot.random() < 0.6 && bot.crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.questThanks, bot.random).replace("%s", name))
    } else {
      questNews(bot, `spoiled ${name}'s favor and starts over.`)
    }
  } else if (entry) {
    errand.stage = "hunt"
    return bot.pause(500)
  }
  const level = levelOf(bot.plan)
  const offered = level >= giver.levels[0] && level <= giver.levels[1]
  // Items the giver takes for EXP, picked up on the way ("Gather Items"); the quest log kept them from the Tool Dealer.
  const item = giver.item
  const carried = item ? [...bot.inventory.values()].reduce((sum, stack) => sum + (stack.id === item.id ? stack.count : 0), 0) : 0
  if (offered && item && carried >= item.count) {
    await talkTo(bot, npc.id, [giver.gather], { repeatLast: true })
    questNews(bot, `gave ${name} ${item.count} of item ${item.id} for EXP.`)
    await bot.pause(between(1000, 2000, bot.random))
  }
  // Again, most times: a bot comes back for a few rounds, as a player who found a good spot does.
  const heavy = bot.maxWeight > 0 && bot.weight / bot.maxWeight >= 0.42
  const again = errand.handedIn === 0 || (errand.handedIn < 3 && bot.random() < 0.6)
  if (!offered || !again || heavy || potionCount(bot.inventory) < 15) return endErrand(bot)
  if (errand.handedIn) {
    errand.count = pickCount(giver, bot.random)
    errand.id = giver.quests[errand.count]
    errand.huntUntil = now + between(25 * 60000, 50 * 60000, bot.random)
  }
  await talkTo(bot, npc.id, [giver.take(errand.count)], { repeatLast: true })
  await bot.pause(1200)
  if (!bot.questLog.has(errand.id)) {
    if (++errand.tries > 2) return questGiveUp(bot, now, `it gave no quest ${errand.id}`)
    return bot.pause(2000)
  }
  questNews(bot, `took quest ${errand.id} from ${name}: ${errand.count} ${giver.monster}.`)
  if (bot.random() < 0.5 && bot.crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.questTaken, bot.random).replace("%s", name).replace("%m", giver.monster))
  errand.stage = "hunt"
  errand.spot = undefined
  errand.settled = false
  errand.settleTries = 0
  return bot.pause(between(1000, 2500, bot.random))
}

/**
 * A native story chapter: its NPC conversations and real drop requirements, persisted by rAthena.
 * @param {Bot} bot
 */
export async function adventureTick(bot, now) {
  const { crew } = bot
  const errand = bot.errand
  if (now - errand.since > 90 * 60000 || bot.dead || potionCount(bot.inventory) < 10) return endErrand(bot)
  // Login NPCs briefly own the character after every map change, so do not whisper into their script.
  if (now - bot.enteredMapAt < 2500) return bot.pause(700)
  if (bot.touchedNpc) return bot.pause(500)
  if (bot.map === "mosk_ship") {
    const ctx = combatContext(bot, now, bot.position)
    if (visibleMonsters(ctx, 22).length) {
      const action = decideAction(ctx)
      if (action) executeAction(bot, action, now)
      errand.query = true
      return bot.pause(600)
    }
  }
  if (errand.query || !bot.adventureProgress || errand.observedMap !== bot.map) {
    const previous = bot.adventureProgress?.[errand.story.key]
    const reply = bot.until(event => event.type === "message" && parseAdventureProgress(event.text), "native quest progress", 6000)
    bot.session.whisper("npc:BifrostAdventure", "state")
    try { await reply } catch { return endErrand(bot) }
    errand.query = false
    errand.observedMap = bot.map
    const current = bot.adventureProgress[errand.story.key]
    const said = current > previous && adventureLine(errand.story.key, current)
    if (said && crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(said)
    errand.startedProgress ??= current
  }
  const here = livePosition(bot, now)
  const step = adventureStep(errand.story.key, bot.adventureProgress, bot.inventory, { map: bot.map, position: here })
  if (step.type === "defer") return endErrand(bot)
  if (step.type === "gusli") {
    if (++errand.tries > 5) return endErrand(bot)
    errand.accessory ??= [...bot.inventory.values()].find(item => item.equipped === wear.accRight)
    bot.session.equip(step.item.index, wear.accRight)
    return bot.pause(900)
  }
  const key = `${bot.adventureProgress[errand.story.key]}:${step.type}:${step.npc ?? step.item ?? `${step.x},${step.y}`}`
  if (key !== errand.step) {
    errand.step = key
    errand.tries = 0
    bot.route = undefined
    if (step.type === "gather" && crew.pacerFor(bot.map).take(bot.plan.name)) {
      bot.say(`I need ${step.needed} ${step.name} for ${errand.story.title}. Time to hunt.`)
    }
  }
  if (step.type === "complete") {
    if (errand.story.key === "abyss") bot.abyssStarted = false
    errand.finished = true
    const progressed = errand.story.key === "abyss" ? bot.map === "abyss_01"
      : errand.story.key === "biolab"
      ? bot.adventureProgress.laboratoryAccess
      : errand.story.key === "culvert"
        ? bot.adventureProgress.culvertAccess
        : errand.story.key === "turtle"
          ? bot.adventureProgress.turtleAccess
          : errand.story.key === "mrsmile"
            ? Boolean(findItem(bot.inventory, 2278))
            : bot.adventureProgress[errand.story.key] !== errand.startedProgress
    if (!progressed) return endErrand(bot)
    questNews(bot, `completed ${errand.story.title}.`)
    if (crew.pacerFor(bot.map).take(bot.plan.name)) {
      const doneLine = {
        biolab: "Regenschirm's secret passage is open! I can enter Bio Lab through the Sewer Pipe now.",
        moscovia: "The Csar heard my story about Whale Island. I can return with the Gusli!",
        brasilis: "The ghost is at peace. The passage to the waterfall is open!",
        abyss: "The dragon relics opened the passage. We made it into Abyss Lake!",
        culvert: "Signed up for the Prontera Culvert campaign. Ready to clear the sewers!",
        turtle: "Grandpa Turtle pointed me to Gotanblue on the Alberta docks for Turtle Island.",
        ayothaya: "Boonthom wove the Holy Threads. Now I can cross into Ayothaya's Ancient Shrine!",
        amatsu: "Lord Ishida granted me the Transit Permit for Amatsu Dungeon!",
        mrsmile: "Got my very own Mr. Smile mask from Smile Assistance!",
      }[errand.story.key]
      if (doneLine) bot.say(doneLine)
    }
    return endErrand(bot)
  }
  errand.stage = step.type === "gather" ? "hunt" : "talk"
  errand.quarry = step.type === "gather" ? new Set([step.mob]) : undefined
  if (bot.map !== step.map) {
    if (defendOnTheWay(bot, now)) return bot.pause(600)
    // Indoor quest NPCs specify the town/field door warp so bots walk straight through it.
    if (step.door && bot.map === step.door.map) {
      if (walkToward(bot, step.door, { exact: true })) return bot.pause(between(650, 950, bot.random))
      if (distance(here, step.door) <= 1.5 && now - bot.lastMoveAt > 2500) {
        bot.session.move(step.door.x, step.door.y)
        bot.lastMoveAt = now
      }
      if (++errand.tries > 10) return endErrand(bot)
      return bot.pause(850)
    }
    const travelGoal = step.door ? step.door.map : step.map
    if (await travelStep(bot, travelGoal, now)) return bot.pause(between(600, 1000, bot.random))
    return endErrand(bot)
  }
  if (step.type === "warp") {
    errand.query = bot.map === "mosk_ship"
    // Exact portal step (e.g. navigating the deterministic Bio Lab Cube Room maze rooms).
    if (walkToward(bot, step, { exact: true })) return bot.pause(between(600, 900, bot.random))
    if (distance(here, step) <= 1.5 && now - bot.lastMoveAt > 2500) {
      bot.session.move(step.x, step.y)
      bot.lastMoveAt = now
    }
    if (++errand.tries > 12) return endErrand(bot)
    return bot.pause(800)
  }
  if (step.type === "gather") {
    // Pick up drops before chasing another monster, or the bot leaves its quest materials behind.
    if (maybeLoot(bot)) return bot.pause(800)
    if (now < bot.castingUntil) return bot.pause(350)
    const action = decideAction(combatContext(bot, now, bot.position))
    if (action) { executeAction(bot, action, now); return bot.pause(between(650, 1000, bot.random)) }
    if (distance(livePosition(bot, now), step) > 18 && walkToward(bot, step)) return bot.pause(800)
    walkRandom(bot, bot.random() < 0.5 ? step : bot.position, 28)
    return bot.pause(between(1000, 2200, bot.random))
  }
  const npc = findNamedNpc(bot.units.values(), { namePattern: new RegExp(`^${step.npc.split("#")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(#|$)`), near: /** @type {any} */ (step), maxDist: 8 })
  if (distance(livePosition(bot, now), step) > 3) {
    if (!walkToward(bot, step) && ++errand.tries > 10) return endErrand(bot)
    return bot.pause(700)
  }
  if (!npc) return ++errand.tries > 6 ? endErrand(bot) : bot.pause(1000)
  if (bot.walkConfirmed && now < bot.walkEnd) return bot.pause(300)
  const maxTries = step.retryable ? 30 : 12
  if (++errand.tries > maxTries) return endErrand(bot)
  if (step.type === "buy") {
    await atShop(bot, npc, true, step.item)
    return bot.pause(1000)
  }
  const before = bot.adventureProgress[errand.story.key]
  const result = await talkTo(bot, npc.id, step.menus, { repeatLast: true, readDelay: true, inputs: step.inputs ?? [] })
  errand.query = true
  if (!result.ok && errand.tries > (step.retryable ? 8 : 3)) return endErrand(bot)
  // The first trip home includes a twenty-second sleep2 in quests_moscovia.txt.
  if (before === 13 && bot.map === "mosk_fild01") return bot.pause(21000)
  if (result.ok && errand.tries === 1) questNews(bot, `spoke to ${step.npc} for ${errand.story.title} (stage ${before}).`)
  return bot.pause(between(1000, 2200, bot.random))
}

/**
 * Hunting the quest's monster where it lives, until the Quest Log counts them all.
 * @param {Bot} bot
 */
export async function questHunt(bot, now) {
  const errand = bot.errand
  const { giver } = errand
  const entry = bot.questLog.get(errand.id)
  // Gone from the Quest Log (given up at the NPC by a player's hand, or the server forgot it): nothing to hunt for.
  if (!entry) return endErrand(bot)
  if (questDone(entry) || questFailed(giver, bot.questLog)) {
    if (questDone(entry)) {
      questNews(bot, `has all ${errand.count} ${giver.monster} for ${giver.npc}.`)
      if (bot.random() < 0.5 && bot.crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.questDone, bot.random).replace("%s", giver.npc).replace("%m", giver.monster))
    }
    errand.stage = "go"
    errand.stuck = 0
    bot.route = undefined
    return bot.pause(800)
  }
  // A heavy bag, low potions, or enough for now: the quest waits in the Quest Log while the bot sees to the rest.
  const heavy = bot.maxWeight > 0 && bot.weight / bot.maxWeight >= 0.45
  if (now >= errand.huntUntil || heavy || potionCount(bot.inventory) < 10) {
    questNews(bot, `breaks off ${giver.npc}'s hunt for now.`)
    return endErrand(bot)
  }
  errand.spot ??= huntFor(giver, (from, to) => Boolean(planWorldRoute(bot.crew.travelGraph, from, to, { maxCost: 8 })))
  const spot = errand.spot
  if (!spot) return questGiveUp(bot, now, `no way to where the ${giver.monster} live`)
  if (bot.map !== spot.map) {
    errand.settled = false
    errand.settleTries = 0
    if (defendOnTheWay(bot, now)) return bot.pause(600)
    if (await travelStep(bot, spot.map, now)) return bot.pause(between(600, 900, bot.random))
    return questGiveUp(bot, now, `no way to ${spot.map}`)
  }
  const anchor = { x: spot.x, y: spot.y }
  // Out into the field first, away from the edge it came in by.
  if (!errand.settled) {
    if (distance(livePosition(bot, now), anchor) <= 12 || ++errand.settleTries > 80) errand.settled = true
    else {
      if (defendOnTheWay(bot, now)) return bot.pause(600)
      if (!walkToward(bot, anchor)) errand.settled = true
      return bot.pause(between(700, 1000, bot.random))
    }
  }
  return huntField(bot, now, anchor, giver)
}

/**
 * @param {Bot} bot
 * @param {number} now
 * @param {any} anchor
 * @param {any} [giver] whose quest it hunts for, if it does
 */
export async function huntField(bot, now, anchor, giver) {
  tickHomunculus(bot, now, anchor)
  if (now < bot.castingUntil) return bot.pause(300)
  const action = decideAction(combatContext(bot, now, anchor))
  if (action) {
    executeAction(bot, action, now)
    return bot.pause(action.type === "useItem" ? 350 : between(600, 1000, bot.random))
  }
  if (maybeLoot(bot)) return bot.pause(800)
  if (bot.maxSp > 0 && bot.sp / bot.maxSp < 0.4 && !bot.sitting) {
    bot.session.sit(true)
    await bot.pause(between(4000, 7000, bot.random))
    if (!bot.crew.stopping) bot.session.sit(false)
    return
  }
  // None of its monsters in sight: look further, round the spot where they live.
  walkRandom(bot, bot.random() < 0.5 ? anchor : bot.position, 30)
  if (giver && bot.random() < 0.03 && bot.crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.questHunt, bot.random).replace("%m", giver.monster))
  return bot.pause(between(2000, 3500, bot.random))
}
