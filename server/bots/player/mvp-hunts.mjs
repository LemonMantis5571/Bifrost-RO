// @ts-check
// A squad of bots after an MVP (../mvps.mjs plans it): the bots that set out by themselves, the leader's turn from
// gathering to the kill, and how a hunt and a campaign end.
import { gearScore, isTranscendent, levelOf } from "../builds.mjs"
import { castleWaypoint } from "../castles.mjs"
import { visibleMonsters } from "../combat.mjs"
import { partyName, pickCompanions, potionCount } from "../errands.mjs"
import {
  chooseWorldHunt, chooseWorldSquad, engageWalk, loadMvpCatalog, searchWaypoints, spawnArea, worldHuntRules,
} from "../mvps.mjs"
import { distance } from "../navigation.mjs"
import { between, pick } from "../random.mjs"
import { lines } from "../social.mjs"
import { squadAction } from "../squads.mjs"
import { worldCostsFrom } from "../travel.mjs"
import { combatContext, executeAction, maybeLoot, tickHomunculus } from "./actions.mjs"
import { defendOnTheWay, endErrand, freeNear } from "./errands.mjs"
import { companionsAbout, partyLagging } from "./party.mjs"
import { livePosition } from "./place.mjs"
import { travelStep, visibleWarper } from "./travelling.mjs"
import { dodgeArea, intoArea, walkToward } from "./walking.mjs"
import { questNews } from "./questing.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Sets out on an MVP hunt of the world's own (bots/mvps.mjs worldHuntRules) when it is time for one: this bot
 * leads, the free strong bots around it go along, and the squad goes the way a script-led one does (mvpTick).
 * @param {Bot} bot
 */
export function startWorldHunt(bot, now) {
  const { crew } = bot
  if (!crew.worldHunts.allowed || !crew.worldHunts.enabled || now < crew.worldHunts.nextAt || crew.activeHunt) return false
  if (bot.party || bot.guildOrder || bot.plan.role === "buffer" || bot.plan.role === "hunter" || !bot.position) return false
  if (levelOf(bot.plan) < worldHuntRules.leaderLevel || potionCount(bot.inventory) < 15) return false
  if (crew.population.count("mvp")) return false
  const chosen = chooseWorldSquad(
    { level: levelOf(bot.plan), archetype: bot.job.archetype },
    freeNear(bot).filter(other => potionCount(other.inventory) >= 10).map(other => ({ bot: other, level: levelOf(other.plan), archetype: other.job.archetype })),
    pickCompanions,
    bot.random,
  )
  if (!chosen) return false
  try {
    crew.worldHunts.catalog ??= loadMvpCatalog(crew.root, crew.combatData.stats)
  } catch (error) {
    crew.worldHunts.allowed = false
    crew.log(`Bot MVP hunts are off: ${error.message}`)
    return false
  }
  // What the squad can take (bots/mvps.mjs canTake) comes from each member's level, gear and job.
  const strengthOf = other => ({ level: levelOf(other.plan), gear: gearScore(other.plan, other.inventory), transcendent: isTranscendent(other.job), archetype: other.job.archetype })
  const cost = worldCostsFrom(crew.travelGraph, bot.map, { maxCost: worldHuntRules.maxCost, visibleWarper: visibleWarper(bot) })
  const target = chooseWorldHunt(crew.worldHunts.catalog, {
    start: bot.map, now, random: bot.random, recent: crew.worldHunts.recent, squad: [bot, ...chosen.map(entry => entry.bot)].map(strengthOf),
    travel: (from, to) => cost(to),
  })
  if (!target) {
    crew.worldHunts.nextAt = now + 10 * 60000
    return false
  }
  crew.worldHunts.nextAt = now + between(...worldHuntRules.everyMs, bot.random)
  crew.worldHunts.recent.set(target.mob.id, now)
  const name = partyName(bot.plan.name, bot.random)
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
  bot.say(pick(lines.mvpRecruit, bot.random).replace("%m", target.mob.name).replace("%s", crew.mapName(target.spawn.map)).replace("%n", who))
  bot.route = undefined
  if (bot.sitting) bot.session.sit(false)
  bot.errand = {
    kind: "mvp", since: now, stage: "assemble", stageAt: now, name, members, campaign: [target], index: -1, results: [], world: true,
    done: results => {
      // A hunt that found nothing leaves that MVP alone for a while too.
      crew.worldHunts.recent.set(target.mob.id, Date.now())
      if (crew.roster.length <= 16) crew.log(`${bot.plan.name}'s MVP hunt for ${target.mob.name}: ${results.map(entry => entry.outcome).join(", ")}.`)
    },
  }
  questNews(bot, `leads ${named.length} bots after ${target.mob.name} on ${crew.mapName(target.spawn.map)}.`)
  return true
}

/**
 * The living MVP of the hunt under way, as this bot sees it, or undefined while it is out of view.
 * @param {Bot} bot
 */
export function huntedMvp(bot) {
  const { crew } = bot
  if (!crew.activeHunt) return undefined
  for (const unit of bot.units.values()) {
    if (unit.kind === 5 && !unit.dead && unit.position && (unit.job === crew.activeHunt.mobId || unit.id === crew.activeHunt.mvpGid)) return unit
  }
  return undefined
}

/**
 * Closes the hunt under way with its outcome, and goes on to the next MVP of the campaign (or ends it).
 * @param {Bot} bot
 * @param {string} outcome
 * @param {string} [reason]
 */
export function finishHunt(bot, outcome, reason) {
  const { crew } = bot
  const errand = bot.errand
  const now = Date.now()
  crew.trace("hunt.end", bot.plan.name, { outcome, reason, ms: now - crew.activeHunt.startedAt, waitedMs: Math.round(crew.activeHunt.waitedMs ?? 0) })
  errand.results.push({ hunt: crew.activeHunt.id, name: crew.activeHunt.name, map: crew.activeHunt.map, outcome, reason })
  crew.activeHunt = undefined
  for (const other of errand.members) other.target = undefined
  errand.search = undefined
  errand.stage = "next"
  errand.stageAt = now
  return bot.pause(1500)
}

/**
 * The leader of an MVP squad (`startMvpHunt` below). For each MVP of the campaign, in order: the squad
 * recovers, walks to the MVP's map by the ways players have (the members follow their leader as in a player's
 * party, partyTick), buffs, sweeps the spawn area stop by stop until anyone sees the MVP, fights it with the
 * class AI, picks up what it dropped, and goes on. Every step is written to the telemetry (bots/telemetry.mjs),
 * and a hunt that cannot go on says why in its `hunt.end` event instead of stopping the campaign.
 * @param {Bot} bot
 */
export async function mvpTick(bot, now) {
  const { crew } = bot
  const errand = bot.errand
  if (crew.activeHunt) crew.activeHunt.waiting = false
  const squad = [bot, ...companionsAbout(bot).filter(other => !other.session.idle)]
  const here = livePosition(bot, now) ?? bot.position
  const stage = name => {
    errand.stage = name
    errand.stageAt = now
    if (crew.activeHunt) {
      crew.activeHunt.stage = name
      crew.trace("hunt.stage", bot.plan.name, { stage: name })
    }
  }
  if (!here) return bot.pause(500)

  // Down: a healer's Resurrection brings the leader back within a minute, or it goes to its save point and
  // finds the squad again by the same ways as the others.
  if (bot.dead) {
    errand.deadSince ??= now
    if (now - errand.deadSince > 60000) {
      errand.deadSince = undefined
      if (crew.activeHunt) crew.trace("respawn", bot.plan.name, { map: bot.map })
      bot.session.respawn()
      return bot.pause(4000)
    }
    return bot.pause(1000)
  }
  errand.deadSince = undefined

  // Off the hunt's map in the middle of it (a step onto a portal in a fight, or a respawn at the save point):
  // the sweep's stops belong to the other map, so go back there first. The squad follows its leader.
  if (crew.activeHunt && ["gather", "search", "engage"].includes(errand.stage) && bot.map !== crew.activeHunt.map) {
    crew.activeHunt.offMap = (crew.activeHunt.offMap ?? 0) + 1
    crew.trace("hunt.offmap", bot.plan.name, { map: bot.map, wanted: crew.activeHunt.map, times: crew.activeHunt.offMap, from: errand.stage })
    if (crew.activeHunt.offMap > 4) return finishHunt(bot, "error", `the leader kept leaving ${crew.activeHunt.map} (${crew.activeHunt.offMap} times)`)
    errand.search = undefined
    stage("travel")
    return bot.pause(500)
  }

  switch (errand.stage) {
    case "assemble": {
      if (!bot.party || bot.party.name !== errand.name) {
        if (bot.party) {
          bot.session.partyLeave()
          return bot.pause(1500)
        }
        if (!errand.creating) {
          errand.creating = true
          const created = bot.until(event => event.type === "partyCreated", "the new party", 8000).catch(() => undefined)
          bot.session.partyCreate(errand.name)
          const result = await created
          if (result?.result !== 0) {
            errand.results.push({ outcome: "error", reason: "the squad's party could not be made" })
            return finishCampaign(bot)
          }
        }
        return bot.pause(800)
      }
      if (!errand.invited) {
        for (const other of companionsAbout(bot)) {
          bot.session.partyInvite(other.plan.name)
          await bot.pause(between(500, 900, bot.random))
        }
        errand.invited = true
        errand.stageAt = now
        return bot.pause(1500)
      }
      const companions = companionsAbout(bot)
      const joined = companions.filter(other => other.party?.name === errand.name)
      if (joined.length < companions.length && now - errand.stageAt < 30000) return bot.pause(800)
      for (const other of companions) if (!joined.includes(other)) endErrand(other)
      errand.members = joined
      crew.trace("squad.ready", bot.plan.name, { members: [bot, ...joined].map(other => other.plan.name), left: companions.length - joined.length || undefined })
      stage("next")
      return bot.pause(500)
    }
    case "next": {
      const target = errand.campaign[++errand.index]
      if (!target) return finishCampaign(bot)
      errand.target = target
      const { mob, spawn } = target
      crew.activeHunt = { id: ++crew.huntsStarted, mobId: mob.id, name: mob.name, map: spawn.map, spawn, stage: "recover", startedAt: now, mvpGid: undefined, gone: undefined, lost: 0 }
      crew.trace("hunt.start", bot.plan.name, { mvp: mob.id, name: mob.name, map: spawn.map, cost: target.cost, level: mob.level, hp: mob.hp, element: `${mob.element} ${mob.elementLevel}`, race: mob.race, atkMax: mob.atk[1], spawnRect: spawn.xs || spawn.ys ? `${spawn.x},${spawn.y} +-${spawn.xs},${spawn.ys}` : "anywhere" })
      stage("recover")
      return bot.pause(300)
    }
    case "recover": {
      const weak = squad.filter(other => !other.dead && ((other.maxHp && other.hp / other.maxHp < 0.8) || (other.maxSp && other.sp / other.maxSp < 0.6)))
      const down = squad.filter(other => other.dead)
      const healer = squad.some(other => !other.dead && other.job.archetype === "support")
      if ((weak.length || (down.length && healer)) && now - errand.stageAt < 90000) {
        crew.activeHunt.waiting = true
        if (bot.maxSp > 0 && bot.sp / bot.maxSp < 0.6 && !bot.sitting && !visibleMonsters(combatContext(bot, now, here), 12).length) bot.session.sit(true)
        return bot.pause(1500)
      }
      if (bot.sitting) bot.session.sit(false)
      stage("travel")
      return bot.pause(300)
    }
    case "travel": {
      const goal = errand.target.spawn.map
      if (bot.map === goal) {
        crew.trace("hunt.arrived", bot.plan.name, { map: goal, ms: now - crew.activeHunt.startedAt })
        stage("gather")
        return bot.pause(500)
      }
      if (now - errand.stageAt > 25 * 60000) return finishHunt(bot, "timeout", `${bot.map} is still not ${goal} after 25 minutes of travel`)
      if (defendOnTheWay(bot, now)) return bot.pause(600)
      if (partyLagging(bot, now)) {
        crew.activeHunt.waiting = true
        return bot.pause(1200)
      }
      if (await travelStep(bot, goal, now)) return bot.pause(between(700, 1000, bot.random))
      return finishHunt(bot, "error", `no way from ${bot.map} to ${goal}`)
    }
    case "gather": {
      // Everyone on the spot and buffed before the sweep: a hunt that starts with half the squad behind
      // meets the MVP with it.
      // Three minutes is time for one more map: a member a map behind arrives, one lost on the way does not
      // hold the hunt for good. (Forty-five seconds sent the leader of the Dark Lord hunt in with 2 of 10.)
      const near = squad.filter(other => other.map === bot.map && other.position && distance(livePosition(other, now), here) <= 15)
      const expected = squad.filter(other => other.sittingOut !== crew.activeHunt.id).length
      if (near.length < expected && now - errand.stageAt < 180000) {
        crew.activeHunt.waiting = true
        return bot.pause(1000)
      }
      for (const other of squad) other.refreshBuffs(squad, now + 15000)
      // Whoever is still on another map after the wait sits this hunt out of the leader's waiting
      // (partyLagging): it keeps travelling to the squad, but the sweep no longer stops every minute for it.
      // Thorgrim, stuck twelve maps back on gef_fild10, held the Stormy Knight sweep three minutes in four.
      for (const other of squad) if (other !== bot && other.map !== bot.map) other.sittingOut = crew.activeHunt.id
      const missing = squad.filter(other => !near.includes(other)).map(other => `${other.plan.name}@${other.map}${other.dead ? " (down)" : ""}`)
      crew.trace("hunt.gathered", bot.plan.name, { near: near.length, of: squad.length, ms: now - errand.stageAt, missing: missing.length ? missing : undefined })
      stage("search")
      return bot.pause(5000)
    }
    case "search": {
      const witness = squad.find(other => huntedMvp(other))
      const seen = witness ? huntedMvp(witness) : undefined
      if (seen) {
        crew.activeHunt.mvpGid = seen.id
        crew.activeHunt.engagedAt = now
        crew.activeHunt.seenAt = now
        crew.activeHunt.lastSeen = { x: seen.position.x, y: seen.position.y }
        crew.trace("mvp.seen", witness.plan.name, { x: seen.position.x, y: seen.position.y, hp: seen.hp, maxHp: seen.maxHp, gid: seen.id, ms: now - crew.activeHunt.startedAt })
        stage("engage")
        return bot.pause(200)
      }
      if (defendOnTheWay(bot, now)) return bot.pause(600)
      if (!errand.search) {
        const grid = bot.walkGrid ?? bot.grid
        if (!grid) return bot.pause(500)
        // A map split into rooms by its own warps (the Prontera maze, Geffen Tower) is swept room by room.
        // After a loss the sweep begins where the MVP was last seen, and goes outward from there.
        const from = errand.searchFrom ?? here
        errand.searchFrom = undefined
        const options = { area: spawnArea(grid, errand.target.spawn), gates: crew.roomWarps.get(bot.map) }
        let plan = searchWaypoints(grid, from, options)
        if (!plan.stops.length && from !== here) plan = searchWaypoints(grid, here, options)
        errand.search = { stops: plan.stops, i: 0, lap: 1, since: now, stopSince: now, skipped: 0, fails: 0 }
        crew.trace("hunt.search", bot.plan.name, { stops: plan.stops.length, coverage: Math.round(plan.coverage * 100) / 100, cells: plan.cells, rooms: plan.rooms > 1 ? plan.rooms : undefined, from: `${Math.round(from.x)},${Math.round(from.y)}` })
        if (!plan.stops.length) return finishHunt(bot, "not-found", "no cell of the spawn area can be walked to from where the squad arrived")
      }
      const search = errand.search
      if (now - search.since > 14 * 60000) return finishHunt(bot, "not-found", `the sweep took 14 minutes and found nothing (stop ${search.i} of ${search.stops.length} on lap ${search.lap}, ${search.skipped} skipped)`)
      const stop = search.stops[search.i]
      if (!stop) {
        if (search.lap >= 2) return finishHunt(bot, "not-found", `two laps of ${search.stops.length} stops, ${search.skipped} skipped, and no ${crew.activeHunt.name}`)
        // It may have walked on since: sweep again.
        search.lap++
        search.i = 0
        crew.trace("hunt.lap", bot.plan.name, { lap: search.lap })
        return bot.pause(500)
      }
      if (partyLagging(bot, now)) {
        crew.activeHunt.waiting = true
        return bot.pause(1000)
      }
      const arrived = distance(here, stop) <= 3
      if (arrived || now - search.stopSince > 25000 || (!walkToward(bot, stop) && distance(here, stop) > 3 && ++search.fails > 3)) {
        if (!arrived) search.skipped++
        search.i++
        search.fails = 0
        search.stopSince = now
        if (search.i % 5 === 0) crew.trace("hunt.progress", bot.plan.name, { stop: search.i, of: search.stops.length })
        return bot.pause(200)
      }
      return bot.pause(between(500, 800, bot.random))
    }
    case "engage": {
      const mvp = squad.map(other => huntedMvp(other)).find(Boolean)
      if (!squad.some(other => !other.dead)) return finishHunt(bot, "wipe", "every member of the squad was down at once")
      if (crew.activeHunt.gone) {
        const { reason } = crew.activeHunt.gone
        const fought = now - crew.activeHunt.engagedAt
        if (reason === 1) {
          crew.trace("mvp.killed", bot.plan.name, { ms: fought })
          stage("loot")
          return bot.pause(800)
        }
        crew.trace("mvp.lost", bot.plan.name, { reason: `left the view of the leader (vanish reason ${reason})`, ms: fought })
        crew.activeHunt.lost++
        crew.activeHunt.mvpGid = undefined
        crew.activeHunt.gone = undefined
        if (crew.activeHunt.lost > 3) return finishHunt(bot, "lost", `the MVP slipped away ${crew.activeHunt.lost} times`)
        errand.search = undefined
        stage("search")
        return bot.pause(500)
      }
      if (now - crew.activeHunt.engagedAt > 25 * 60000) return finishHunt(bot, "timeout", "the fight went on for 25 minutes")
      // Out of everyone's sight with no vanish seen (the leader hopped a gate, or it walked off while nobody
      // looked): the Baphomet of the Prontera maze was last seen at minute 7 and the squad stood "in the fight"
      // for 23 minutes more. Twenty seconds unseen is a loss; the sweep starts again from where it was last.
      if (mvp) {
        crew.activeHunt.seenAt = now
        crew.activeHunt.lastSeen = { x: mvp.position.x, y: mvp.position.y }
      } else if (now - (crew.activeHunt.seenAt ?? crew.activeHunt.engagedAt) > 20000) {
        crew.trace("mvp.lost", bot.plan.name, { reason: "out of sight of the whole squad for 20 s", ms: now - crew.activeHunt.engagedAt, x: crew.activeHunt.lastSeen?.x, y: crew.activeHunt.lastSeen?.y })
        crew.activeHunt.lost++
        crew.activeHunt.mvpGid = undefined
        crew.activeHunt.seenAt = undefined
        if (crew.activeHunt.lost > 3) return finishHunt(bot, "lost", `the MVP slipped away ${crew.activeHunt.lost} times`)
        errand.search = undefined
        errand.searchFrom = crew.activeHunt.lastSeen
        stage("search")
        return bot.pause(500)
      }
      // Seen across a maze wall: close by as the crow flies, and out of reach of a blade or a spell. Go round by
      // the room's gates first (walkToward finds them); the squad follows its leader through.
      const gates = crew.roomWarps.get(bot.map)
      if (mvp && gates && bot.grid && castleWaypoint(bot.grid, here, mvp.position, gates)?.portal) {
        bot.tickBranch = "engage: to the MVP's room"
        if (walkToward(bot, mvp.position)) return bot.pause(500)
      }
      if (mvp && now - (crew.activeHunt.stateAt ?? 0) >= 1000) {
        crew.activeHunt.stateAt = now
        crew.trace("mvp.state", bot.plan.name, { hp: mvp.hp, maxHp: mvp.maxHp, x: mvp.position.x, y: mvp.position.y, casting: mvp.castingUntil > now || undefined })
      }
      if (dodgeArea(bot, now, here, undefined)) return bot.pause(between(300, 450, bot.random))
      tickHomunculus(bot, now, mvp?.position ?? here)
      if (now < bot.castingUntil) return bot.pause(250)
      const action = squadAction(combatContext(bot, now, mvp?.position ?? here), crew.controls, now)
      if (action && intoArea(bot, action, now)) {
        bot.tickBranch = "hold: outside a monster's spell"
        return bot.pause(300)
      }
      if (action) {
        executeAction(bot, action, now)
        return bot.pause(action.type === "useItem" ? 300 : between(450, 700, bot.random))
      }
      if (maybeLoot(bot)) return bot.pause(800)
      const toward = engageWalk(here, mvp?.position, crew.activeHunt.lastSeen)
      if (toward) {
        if (!mvp) bot.tickBranch = "engage: to where the MVP was last seen"
        walkToward(bot, toward)
      }
      return bot.pause(500)
    }
    case "loot": {
      if (now - errand.stageAt < 25000) {
        if (maybeLoot(bot)) return bot.pause(800)
        crew.activeHunt.waiting = true
        return bot.pause(1000)
      }
      return finishHunt(bot, "killed")
    }
  }
  return bot.pause(800)
}

/**
 * Ends the campaign: its results go to whoever awaits `startMvpHunt`, and the squad is let go.
 * @param {Bot} bot
 */
export function finishCampaign(bot) {
  const errand = bot.errand
  bot.crew.trace("campaign.end", bot.plan.name, { hunts: errand.results.length, killed: errand.results.filter(entry => entry.outcome === "killed").length })
  bot.crew.activeHunt = undefined
  errand.done?.(errand.results)
  endErrand(bot)
  return bot.pause(500)
}
