// @ts-check
// Things a few bots do together without a player: a run in the Biolaboratory (../biolab.mjs), and the Hocus Pocus and
// branch parties of ../events.mjs.
import { isMvpMob } from "../../../client/mvp.mjs"
import { biolabCamps, canEnterBiolab3, chooseBiolabSquad, isBiolab3 } from "../biolab.mjs"
import { consumables, levelOf, skills } from "../builds.mjs"
import { decideAction, findItem, visibleMonsters } from "../combat.mjs"
import { partyName, potionCount } from "../errands.mjs"
import {
  branchRules, canCastAbracadabra, canPopNextBranch, chooseBranchSquad, chooseHocusSquad, hasAbracadabra,
  hasBloodyBranch, hasDeadBranch, hocusRules, pickEventField,
} from "../events.mjs"
import { distance, normalizeMapName } from "../navigation.mjs"
import { between, pick } from "../random.mjs"
import { lines } from "../social.mjs"
import { planWorldRoute, worldCostsFrom } from "../travel.mjs"
import { combatContext, executeAction, maybeLoot, tickHomunculus } from "./actions.mjs"
import { defendOnTheWay, endErrand, isFree } from "./errands.mjs"
import { companionsAbout, partyLagging } from "./party.mjs"
import { livePosition } from "./place.mjs"
import { questNews } from "./questing.mjs"
import { travelStep, visibleWarper } from "./travelling.mjs"
import { walkRandom, walkToward } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Free high-level candidates across town (same map first, then other towns so distributed cities still form pro squads).
 * @param {Bot} bot
 */
export function freeSquadCandidates(bot) {
  const ready = other => other !== bot && isFree(other) && potionCount(other.inventory) >= 12
  const sameMap = bot.crew.population.onMap(bot.map).filter(ready)
  const otherTowns = bot.crew.population.towns.filter(other => other.map !== bot.map && ready(other))
  return [...sameMap, ...otherTowns]
}

/**
 * Starts an autonomous pro Bio Lab 3 (lhz_dun03) party run with balanced Tank/Priest/HW/Sniper/Prof/Bard roles.
 * @param {Bot} bot
 */
export function startBiolabRun(bot, now) {
  const { crew } = bot
  if (!crew.biolabRuns.allowed || now < crew.biolabRuns.nextAt) return false
  if (bot.party || bot.guildOrder || bot.plan.role === "buffer" || bot.plan.role === "hunter" || !bot.position) return false
  if (!canEnterBiolab3({ job: bot.job, level: levelOf(bot.plan) }) || potionCount(bot.inventory) < 15) return false
  if (crew.population.count("biolab")) return false
  const route = planWorldRoute(crew.travelGraph, bot.map, "lhz_dun03", { maxCost: 14, visibleWarper: visibleWarper(bot) })
  if (!route) return false
  const toInfo = other => ({ bot: other, job: other.job, jobId: other.job.id, level: levelOf(other.plan), archetype: other.job.archetype })
  const chosen = chooseBiolabSquad(toInfo(bot), freeSquadCandidates(bot).map(toInfo), bot.random)
  if (!chosen) return false
  crew.biolabRuns.nextAt = now + between(14 * 60000, 24 * 60000, bot.random)
  const name = partyName(`Bio3 ${bot.plan.name}`, bot.random)
  const members = chosen.map(entry => entry.bot)
  for (const other of members) {
    other.errand = { kind: "member", party: name, leader: bot, since: now }
    other.invitedTo = name
    other.route = undefined
    other.townGoal = undefined
    if (other.sitting) other.session.sit(false)
  }
  const named = members.map(other => other.plan.name)
  const who = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0]
  bot.say(pick(lines.biolabRecruit, bot.random).replace("%n", who))
  bot.route = undefined
  if (bot.sitting) bot.session.sit(false)
  bot.errand = {
    kind: "biolab", since: now, stage: "create", stageAt: now, name, members,
    campIndex: Math.floor(bot.random() * biolabCamps.length),
    nextRotateAt: 0, huntUntil: 0, town: normalizeMapName(bot.plan.home?.map) || "lighthalzen",
  }
  questNews(bot, `leads a pro Bio Lab 3 squad (${named.length + 1} bots) into Somatology Lab F3.`)
  return true
}

/**
 * Starts an organized Hocus Pocus (SA_ABRACADABRA 290) party on a verified open non-nobranch field.
 * @param {Bot} bot
 */
export function startHocusParty(bot, now) {
  const { crew } = bot
  if (!crew.socialEvents.allowed || now < crew.socialEvents.nextHocusAt) return false
  if (bot.party || bot.guildOrder || bot.plan.role === "buffer" || bot.plan.role === "hunter" || !bot.position) return false
  if (!hasAbracadabra(bot) || levelOf(bot.plan) < hocusRules.minLevel) return false
  if (crew.population.count("hocus")) return false
  const field = pickEventField(
    bot.map,
    worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 10, visibleWarper: visibleWarper(bot) }),
    bot.random, crew.socialEvents.recentFields, now,
  )
  if (!field) return false
  const toInfo = other => ({
    bot: other, job: other.job, jobId: other.job.id, level: levelOf(other.plan),
    learnedSkills: other.learnedSkills, inventory: other.inventory,
  })
  const chosen = chooseHocusSquad(toInfo(bot), freeSquadCandidates(bot).map(toInfo), bot.random)
  if (!chosen) return false
  crew.socialEvents.nextHocusAt = now + between(...hocusRules.everyMs, bot.random)
  crew.socialEvents.recentFields.set(field.map, now)
  const name = partyName(`Hocus ${bot.plan.name}`, bot.random)
  const members = chosen.map(entry => entry.bot)
  for (const other of members) {
    other.errand = { kind: "member", party: name, leader: bot, since: now }
    other.invitedTo = name
    other.route = undefined
    other.townGoal = undefined
    if (other.sitting) other.session.sit(false)
  }
  const named = members.map(other => other.plan.name)
  const who = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0]
  bot.say(pick(lines.hocusRecruit, bot.random).replace("%s", crew.mapName(field.map)).replace("%n", who))
  bot.route = undefined
  if (bot.sitting) bot.session.sit(false)
  bot.errand = {
    kind: "hocus", since: now, stage: "create", stageAt: now, name, members, field,
    casts: 0, lastRollAt: 0, sawBoss: false, startedRoll: false,
    town: normalizeMapName(bot.plan.home?.map) || "prontera",
  }
  questNews(bot, `organized a Hocus Pocus party (${named.length + 1} bots) at ${crew.mapName(field.map)}.`)
  return true
}

/**
 * Starts an organized Bloody Branch (12103) or Dead Branch (604) party on a verified open non-nobranch field.
 * @param {Bot} bot
 */
export function startBranchParty(bot, now) {
  const { crew } = bot
  if (!crew.socialEvents.allowed || now < crew.socialEvents.nextBranchAt) return false
  if (bot.party || bot.guildOrder || bot.plan.role === "buffer" || bot.plan.role === "hunter" || !bot.position) return false
  if (crew.population.count("branch")) return false
  const branchKind = hasBloodyBranch(bot) && levelOf(bot.plan) >= branchRules.bloodyMinLevel ? "bloody"
    : hasDeadBranch(bot) && levelOf(bot.plan) >= branchRules.deadMinLevel ? "dead" : undefined
  if (!branchKind) return false
  const field = pickEventField(
    bot.map,
    worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 10, visibleWarper: visibleWarper(bot) }),
    bot.random, crew.socialEvents.recentFields, now,
  )
  if (!field) return false
  const toInfo = other => ({ bot: other, job: other.job, jobId: other.job.id, level: levelOf(other.plan), inventory: other.inventory })
  const chosen = chooseBranchSquad(toInfo(bot), freeSquadCandidates(bot).map(toInfo), branchKind, bot.random)
  if (!chosen) return false
  crew.socialEvents.nextBranchAt = now + between(...branchRules.everyMs, bot.random)
  crew.socialEvents.recentFields.set(field.map, now)
  const label = branchKind === "bloody" ? "Bloody Branch" : "Dead Branch"
  const name = partyName(`${branchKind === "bloody" ? "BB" : "DB"} ${bot.plan.name}`, bot.random)
  const members = chosen.map(entry => entry.bot)
  for (const other of members) {
    other.errand = { kind: "member", party: name, leader: bot, since: now }
    other.invitedTo = name
    other.route = undefined
    other.townGoal = undefined
    if (other.sitting) other.session.sit(false)
  }
  const named = members.map(other => other.plan.name)
  const who = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0]
  bot.say(pick(lines.branchRecruit, bot.random).replace("%b", label).replace("%s", crew.mapName(field.map)).replace("%n", who))
  bot.route = undefined
  if (bot.sitting) bot.session.sit(false)
  bot.errand = {
    kind: "branch", branchKind, label, since: now, stage: "create", stageAt: now, name, members, field,
    popped: 0, maxPops: branchKind === "bloody" ? branchRules.maxBloodyPops : branchRules.maxDeadPops,
    lastPopAt: 0, fightingSummon: false,
    town: normalizeMapName(bot.plan.home?.map) || "prontera",
  }
  questNews(bot, `organized a ${label} party (${named.length + 1} bots) at ${crew.mapName(field.map)}.`)
  return true
}

/**
 * Shared party setup state machine (create -> invite -> gather) for Bio Lab 3, Hocus Pocus, and Branch squads.
 * @param {Bot} bot
 */
export async function advanceSquadSetup(bot, errand, now, nextStage) {
  if (errand.stage === "create") {
    if (bot.party) bot.session.partyLeave()
    const created = bot.until(event => event.type === "partyCreated", "the event party", 8000).catch(() => undefined)
    bot.session.partyCreate(errand.name)
    errand.stage = "creating"
    const result = await created
    if (result?.result !== 0) return endErrand(bot)
    errand.stage = "invite"
    errand.stageAt = Date.now()
    return bot.pause(between(1000, 2000, bot.random))
  }
  if (errand.stage === "creating") return bot.pause(500)
  if (errand.stage === "invite") {
    for (const other of companionsAbout(bot)) {
      bot.session.partyInvite(other.plan.name)
      await bot.pause(between(500, 1200, bot.random))
    }
    errand.stage = "gather"
    errand.stageAt = Date.now()
    return bot.pause(1200)
  }
  if (errand.stage === "gather") {
    const companions = companionsAbout(bot)
    const joined = companions.filter(other => other.party?.name === errand.name)
    if (joined.length < companions.length && now - errand.stageAt < 25000) return bot.pause(800)
    if (joined.length < 2) return endErrand(bot)
    for (const other of companions) if (!joined.includes(other)) endErrand(other)
    errand.members = joined
    errand.stage = nextStage
    errand.stageAt = now
    return bot.pause(1200)
  }
  return undefined
}

/**
 * Autonomous Bio Lab 3 (lhz_dun03) pro party runner:
 * travels to lhz_dun03, establishes a disciplined camp from verified walkable halls (biolab.mjs biolabCamps),
 * rotates halls cleanly, fights with zero Safety Wall / Pneuma mistakes, loots drops, and returns to town.
 * @param {Bot} bot
 */
export async function biolabTick(bot, now) {
  const errand = bot.errand
  if (["create", "creating", "invite", "gather"].includes(errand.stage)) {
    return advanceSquadSetup(bot, errand, now, "out")
  }
  if (now - errand.since > 25 * 60000 && errand.stage !== "back" && errand.stage !== "disband") errand.stage = "back"
  const here = livePosition(bot, now) ?? bot.position
  if (!here) return bot.pause(500)

  if (bot.dead) {
    errand.deadSince ??= now
    if (now - errand.deadSince > 45000) {
      errand.deadSince = undefined
      bot.session.respawn()
      errand.stage = "back"
      return bot.pause(3500)
    }
    return bot.pause(900)
  }
  errand.deadSince = undefined

  switch (errand.stage) {
    case "out":
    case "back": {
      const goal = errand.stage === "out" ? "lhz_dun03" : errand.town
      if (bot.map === goal) {
        if (errand.stage === "out") {
          errand.stage = "camp"
          errand.stageAt = now
          errand.huntUntil ||= now + between(10 * 60000, 16 * 60000, bot.random)
          errand.nextRotateAt = now + between(3 * 60000, 5 * 60000, bot.random)
          bot.partySay(pick(lines.biolabCamp, bot.random))
        } else {
          if (partyLagging(bot, now)) return bot.pause(1200)
          bot.say(pick(lines.biolabReturn, bot.random))
          errand.stage = "disband"
          errand.stageAt = now
        }
        return bot.pause(800)
      }
      if (defendOnTheWay(bot, now)) return bot.pause(550)
      if (partyLagging(bot, now)) return bot.pause(1100)
      if (await travelStep(bot, goal, now)) return bot.pause(between(650, 950, bot.random))
      if (errand.stage === "out") errand.stage = "back"
      else return endErrand(bot)
      return bot.pause(800)
    }
    case "camp": {
      const companions = companionsAbout(bot)
      if (!isBiolab3(bot.map) || companions.length < 2) {
        errand.stage = "back"
        return bot.pause(800)
      }
      const heavy = bot.maxWeight > 0 && bot.weight / bot.maxWeight >= 0.48
      if (now >= errand.huntUntil || heavy || potionCount(bot.inventory) < 10) {
        bot.partySay(pick(lines.biolabReturn, bot.random))
        errand.stage = "back"
        return bot.pause(1200)
      }
      if (now >= errand.nextRotateAt) {
        errand.campIndex = (errand.campIndex + 1) % biolabCamps.length
        errand.nextRotateAt = now + between(3 * 60000, 5 * 60000, bot.random)
        bot.partySay(pick(lines.biolabCamp, bot.random))
      }
      const camp = biolabCamps[errand.campIndex % biolabCamps.length]
      tickHomunculus(bot, now, camp)
      if (now < bot.castingUntil) return bot.pause(300)
      const action = decideAction(combatContext(bot, now, camp))
      if (action) {
        executeAction(bot, action, now)
        return bot.pause(action.type === "useItem" ? 300 : between(450, 750, bot.random))
      }
      if (maybeLoot(bot)) return bot.pause(700)
      if (partyLagging(bot, now)) return bot.pause(900)
      if (distance(here, camp) > 8) {
        walkToward(bot, camp)
        return bot.pause(between(700, 1000, bot.random))
      }
      walkRandom(bot, camp, 8)
      return bot.pause(between(1400, 2400, bot.random))
    }
    case "disband":
      if (now - errand.stageAt > 4000) return endErrand(bot)
      return bot.pause(1000)
  }
  return bot.pause(800)
}

/**
 * Organized Hocus Pocus (SA_ABRACADABRA 290) party runner:
 * travels with Bard/Dancer/Priest/Tank/DPS to a verified open non-nobranch field, buffs up, casts Abracadabra
 * until an MVP/monster spawns, pauses casting to kill & loot cleanly as a team, then rolls again.
 * @param {Bot} bot
 */
export async function hocusTick(bot, now) {
  const errand = bot.errand
  if (["create", "creating", "invite", "gather"].includes(errand.stage)) {
    return advanceSquadSetup(bot, errand, now, "out")
  }
  if (now - errand.since > hocusRules.maxDurationMs && errand.stage !== "back" && errand.stage !== "disband") errand.stage = "back"
  const here = livePosition(bot, now) ?? bot.position
  if (!here) return bot.pause(500)
  if (bot.dead) {
    errand.deadSince ??= now
    if (now - errand.deadSince > 45000) {
      errand.deadSince = undefined
      bot.session.respawn()
      errand.stage = "back"
      return bot.pause(3500)
    }
    return bot.pause(900)
  }
  errand.deadSince = undefined

  switch (errand.stage) {
    case "out":
    case "back": {
      const goal = errand.stage === "out" ? errand.field.map : errand.town
      if (bot.map === goal) {
        if (errand.stage === "out") {
          errand.stage = "roll"
          errand.stageAt = now
        } else {
          if (partyLagging(bot, now)) return bot.pause(1200)
          bot.say(pick(lines.partyThanks, bot.random))
          errand.stage = "disband"
          errand.stageAt = now
        }
        return bot.pause(800)
      }
      if (defendOnTheWay(bot, now)) return bot.pause(550)
      if (partyLagging(bot, now)) return bot.pause(1100)
      if (await travelStep(bot, goal, now)) return bot.pause(between(650, 950, bot.random))
      if (errand.stage === "out") errand.stage = "back"
      else return endErrand(bot)
      return bot.pause(800)
    }
    case "roll": {
      const companions = companionsAbout(bot)
      if (bot.map !== errand.field.map || companions.length < 2) {
        errand.stage = "back"
        return bot.pause(800)
      }
      const spot = errand.field
      if (distance(here, spot) > 10) {
        if (defendOnTheWay(bot, now)) return bot.pause(550)
        walkToward(bot, spot)
        return bot.pause(between(700, 1000, bot.random))
      }
      const ctx = combatContext(bot, now, spot)
      const mobs = visibleMonsters(ctx, 22)
      const mvp = mobs.find(m => isMvpMob(m.job))
      // Keep 1-2 normal bait mobs held by the Tank alive for SA_CLASSCHANGE; only pause Abracadabra for an MVP or 3+ mobs swarming camp!
      const closeTrash = mobs.filter(m => !isMvpMob(m.job) && distance(here, m.position) <= 6)
      const threats = mvp ? [mvp, ...closeTrash] : (closeTrash.length >= 3 ? closeTrash : [])
      if (mvp && !errand.sawBoss) {
        errand.sawBoss = true
        bot.partySay(pick(lines.hocusBoss, bot.random))
        if (mvp.name) questNews(bot, `summoned ${mvp.name} with Hocus Pocus on ${bot.crew.mapName(bot.map)}!`)
      } else if (!mvp && errand.sawBoss) {
        errand.sawBoss = false
        bot.partySay(pick(lines.mvpDown, bot.random))
      }
      // When an MVP spawns or 3+ mobs crowd the camp, pause Abracadabra and fight cleanly with the party!
      if (threats.length) {
        if (now < bot.castingUntil) return bot.pause(300)
        const action = decideAction(ctx)
        if (action) {
          executeAction(bot, action, now)
          return bot.pause(action.type === "useItem" ? 300 : between(500, 800, bot.random))
        }
        const nearestThreat = threats.sort((a, b) => distance(here, a.position) - distance(here, b.position))[0]
        if (nearestThreat?.position && distance(here, nearestThreat.position) > 4) walkToward(bot, nearestThreat.position)
        return bot.pause(600)
      }
      if (maybeLoot(bot)) return bot.pause(700)
      const yellowGems = findItem(bot.inventory, consumables.yellowGem)?.count ?? 0
      if (errand.casts >= hocusRules.maxCasts || yellowGems < 1) {
        bot.partySay(pick(lines.partyReturn, bot.random))
        errand.stage = "back"
        return bot.pause(1200)
      }
      const squad = [bot, ...companions]
      // Fast Bragi Hocus Pocus spam (~1.2s per roll, 1 Yellow Gem with Mistress Card) until SA_CLASSCHANGE procs an MVP!
      if (now - errand.lastRollAt >= 1200 && canCastAbracadabra(ctx, mobs, squad)) {
        if (!errand.startedRoll) {
          errand.startedRoll = true
          bot.partySay(pick(lines.hocusStart, bot.random))
        }
        const skillLv = Math.min(10, bot.learnedSkills.get(skills.abracadabra) ?? 10)
        executeAction(bot, { type: "useSkill", skill: skills.abracadabra, level: skillLv, targetId: bot.accountId }, now)
        errand.casts++
        errand.lastRollAt = now
        return bot.pause(between(1100, 1600, bot.random))
      }
      // Let SP recover / teammates gather cleanly between rolls.
      const support = decideAction(ctx)
      if (support) executeAction(bot, support, now)
      return bot.pause(1000)
    }
    case "disband":
      if (now - errand.stageAt > 4000) return endErrand(bot)
      return bot.pause(1000)
  }
  return bot.pause(800)
}

/**
 * Organized Bloody Branch (12103) / Dead Branch (604) party runner:
 * travels to a verified open non-nobranch field, pops strictly ONE branch at a time when the squad is
 * healthy and gathered, kills the spawned MVP/mob together, loots drops, then pops the next branch.
 * @param {Bot} bot
 */
export async function branchTick(bot, now) {
  const errand = bot.errand
  if (["create", "creating", "invite", "gather"].includes(errand.stage)) {
    return advanceSquadSetup(bot, errand, now, "out")
  }
  if (now - errand.since > branchRules.maxDurationMs && errand.stage !== "back" && errand.stage !== "disband") errand.stage = "back"
  const here = livePosition(bot, now) ?? bot.position
  if (!here) return bot.pause(500)
  if (bot.dead) {
    errand.deadSince ??= now
    if (now - errand.deadSince > 45000) {
      errand.deadSince = undefined
      bot.session.respawn()
      errand.stage = "back"
      return bot.pause(3500)
    }
    return bot.pause(900)
  }
  errand.deadSince = undefined

  switch (errand.stage) {
    case "out":
    case "back": {
      const goal = errand.stage === "out" ? errand.field.map : errand.town
      if (bot.map === goal) {
        if (errand.stage === "out") {
          errand.stage = "pop"
          errand.stageAt = now
        } else {
          if (partyLagging(bot, now)) return bot.pause(1200)
          bot.say(pick(lines.partyThanks, bot.random))
          errand.stage = "disband"
          errand.stageAt = now
        }
        return bot.pause(800)
      }
      if (defendOnTheWay(bot, now)) return bot.pause(550)
      if (partyLagging(bot, now)) return bot.pause(1100)
      if (await travelStep(bot, goal, now)) return bot.pause(between(650, 950, bot.random))
      if (errand.stage === "out") errand.stage = "back"
      else return endErrand(bot)
      return bot.pause(800)
    }
    case "pop": {
      const companions = companionsAbout(bot)
      if (bot.map !== errand.field.map || companions.length < 2) {
        errand.stage = "back"
        return bot.pause(800)
      }
      const spot = errand.field
      if (distance(here, spot) > 10) {
        if (defendOnTheWay(bot, now)) return bot.pause(550)
        walkToward(bot, spot)
        return bot.pause(between(700, 1000, bot.random))
      }
      const ctx = combatContext(bot, now, spot)
      const mobs = visibleMonsters(ctx, 18)
      const threats = mobs.filter(m => isMvpMob(m.job) || distance(here, m.position) <= 10 || bot.aggroTargets.has(m.id))
      if (threats.length) {
        errand.fightingSummon = true
        if (now < bot.castingUntil) return bot.pause(300)
        const action = decideAction(ctx)
        if (action) {
          executeAction(bot, action, now)
          return bot.pause(action.type === "useItem" ? 300 : between(500, 800, bot.random))
        }
        const nearestThreat = threats.sort((a, b) => distance(here, a.position) - distance(here, b.position))[0]
        if (nearestThreat?.position && distance(here, nearestThreat.position) > 4) walkToward(bot, nearestThreat.position)
        return bot.pause(600)
      }
      if (errand.fightingSummon) {
        errand.fightingSummon = false
        bot.partySay(pick(lines.branchDown, bot.random))
      }
      if (maybeLoot(bot)) return bot.pause(750)
      const itemId = errand.branchKind === "bloody" ? consumables.bloodyBranch : consumables.deadBranch
      const branchItem = findItem(bot.inventory, itemId)
      if (errand.popped >= errand.maxPops || !branchItem) {
        bot.partySay(pick(lines.partyReturn, bot.random))
        errand.stage = "back"
        return bot.pause(1200)
      }
      const squad = [bot, ...companions]
      if (now - errand.lastPopAt >= 6000 && canPopNextBranch(ctx, mobs, squad, errand.branchKind)) {
        bot.partySay(pick(lines.branchPop, bot.random).replace("%b", errand.label))
        executeAction(bot, { type: "useItem", index: branchItem.index }, now)
        errand.popped++
        errand.lastPopAt = now
        return bot.pause(2200)
      }
      const support = decideAction(ctx)
      if (support) executeAction(bot, support, now)
      return bot.pause(1000)
    }
    case "disband":
      if (now - errand.stageAt > 4000) return endErrand(bot)
      return bot.pause(1000)
  }
  return bot.pause(800)
}
