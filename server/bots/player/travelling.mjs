// @ts-check
// A bot's way from map to map (../travel.mjs plans it): portals, Kafras, the Warper and wings, the doors it found shut,
// and what it does when it cannot get home.
import { isBattlegroundMap } from "../battle.mjs"
import { consumables, fitsLevel, huntZones, levelOf, places, townZones } from "../builds.mjs"
import { findItem } from "../combat.mjs"
import {
  distance, findNamedNpc, findReachablePortal, isTowerMap, normalizeMapName, portalSprites, towerGateFor,
} from "../navigation.mjs"
import { pick } from "../random.mjs"
import { deadlyMaps } from "../recovery.mjs"
import { pruneTimedMap } from "../scale.mjs"
import { isCastleMap } from "../siege.mjs"
import { lines } from "../social.mjs"
import { stillness } from "../telemetry.mjs"
import {
  blockedForMs, edgeKey, npcSprites, planWorldRoute, renewRoute, stepFailing, worldCostsFrom,
} from "../travel.mjs"
import { talkTo } from "./actions.mjs"
import { livePosition } from "./place.mjs"
import { walkToward } from "./walking.mjs"
import { endErrand } from "./errands.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * A Warper NPC standing in view right now, as `planWorldRoute` takes it (only when the host allows them).
 * @param {Bot} bot
 */
export function visibleWarper(bot) {
  if (!bot.crew.warperConfig.enabled) return undefined
  const npc = findNamedNpc(bot.units.values(), { sprites: [npcSprites.warper, npcSprites.townWarper], namePattern: /warper/i })
  if (!npc?.position) return undefined
  bot.noWarperMaps.delete(bot.map)
  return { id: npc.id, job: npc.job, position: npc.position, mode: npc.job === npcSprites.warper ? "all" : "towns_only" }
}

/**
 * The ways out this bot found shut lately, as the planner takes them. Each opens again after a while.
 * @param {Bot} bot
 */
export function blocked(bot) {
  const now = Date.now()
  const { blockedShortcuts, blockedEdges } = bot
  for (const shut of [blockedShortcuts, blockedEdges]) pruneTimedMap(shut, now, until => until)
  return { blockedShortcuts, blockedEdges }
}

/**
 * Takes the next step toward `goal` the way a player would: through the map's own warp portals, Kafra
 * teleports, ships and ferries, a Butterfly Wing home, or a town Warper when enabled on the host. A step
 * that does not work (a portal that cannot be reached, an NPC that is absent or will not send this character)
 * is ruled out for half an hour and the route is planned again. Returns false when no route is known, so the caller can do something else.
 * @param {Bot} bot
 */
export async function travelStep(bot, goal, now) {
  const { crew } = bot
  goal = normalizeMapName(goal)
  if (!goal || goal === bot.map || !bot.position || bot.dead) return false
  // A map where this bot died twice lately is off its list for a while: every caller then does something else.
  if (avoids(bot, goal, now)) {
    bot.routeNote = `keeps away from ${goal}, where it died twice lately`
    return false
  }
  if (!bot.grid) {
    bot.routeNote = "the map's cells are still loading"
    return true
  }
  // Every MVP hunt starts with a clean slate: a door found shut on the way to one hunting ground must not
  // close the way to the next.
  if (crew.activeHunt && bot.blockedEdgesHunt !== crew.activeHunt.id) {
    bot.blockedEdgesHunt = crew.activeHunt.id
    bot.blockedEdges.clear()
    bot.route = undefined
  }
  let route = bot.route
  if (!route || route.goal !== goal || route.map !== bot.map || now >= route.replanAt) {
    const activeNoWarper = new Set()
    for (const [map, until] of bot.noWarperMaps) {
      if (now < until) activeNoWarper.add(map)
      else bot.noWarperMaps.delete(map)
    }
    const plan = planWorldRoute(crew.travelGraph, bot.map, goal, {
      // A Butterfly Wing takes the bot to where it last saved with a Kafra.
      saveMap: bot.plan.saveMap ?? "prontera",
      hasButterflyWing: Boolean(findItem(bot.inventory, consumables.butterflyWing)),
      position: livePosition(bot, now),
      visibleWarper: visibleWarper(bot),
      warperHubs: crew.warperConfig.enabled ? { mode: crew.warperConfig.mode, blockedMaps: activeNoWarper } : undefined,
      ...blocked(bot),
      towerCooldownBlocked: now < bot.towerCooldownUntil,
      maxCost: 30,
    })
    route = bot.route = renewRoute(route, { goal, map: bot.map, step: plan?.steps[0], now })
    if (!plan && bot.unreachableWarnedMap !== `${bot.map}>${goal}`) {
      bot.unreachableWarnedMap = `${bot.map}>${goal}`
      if (crew.roster.length <= 16) crew.log(`${bot.plan.name} knows no way from ${bot.map} to ${goal}.`)
    }
  }
  const step = route.step
  if (!step) {
    bot.routeNote = `no way from ${bot.map} to ${goal}`
    if (crew.activeHunt && bot.routeTraced !== `${bot.map}>${goal}`) {
      bot.routeTraced = `${bot.map}>${goal}`
      crew.trace("route.none", bot.plan.name, { from: bot.map, to: goal })
    }
    return false
  }
  bot.routeNote = `${step.kind} ${step.to ?? ""} at ${step.spot ? `${step.spot.x},${step.spot.y}` : "?"}, try ${route.tries}`
  const giveUp = () => {
    if (crew.activeHunt) crew.trace("route.giveup", bot.plan.name, { map: bot.map, goal, step: step.kind, to: step.to, spot: step.spot, tries: route.tries, ms: now - route.since })
    if (step.kind === "warper") bot.blockedShortcuts.set(step.shortcutKey, now + blockedForMs)
    else bot.blockedEdges.set(edgeKey(step, bot.map), now + blockedForMs)
    bot.route = undefined
    return true
  }
  // Three minutes on one step means it is not working (blocked path, a door that stays shut).
  if (stepFailing(route, step.spot ? distance(livePosition(bot, now), step.spot) : 0, now)) return giveUp()

  if (step.kind === "butterflyWing") {
    const wing = findItem(bot.inventory, consumables.butterflyWing)
    if (!wing) return giveUp()
    if (now - bot.lastItemAt > 2500) {
      bot.session.use(wing.index)
      bot.lastItemAt = now
    }
    return true
  }

  if (step.kind === "portal") {
    // The portal's own unit sits on the same cell when it is in view; walk right onto it.
    const here = livePosition(bot, now)
    const portal = [...bot.units.values()].find(unit => portalSprites.has(unit.job) && unit.position && distance(unit.position, step.spot) <= 2)
    const spot = portal?.position ?? step.spot
    if (walkToward(bot, spot, { exact: true })) return true
    if (distance(here, spot) > 1.5 && ++route.tries > 6) return giveUp()
    // Standing on it: the server sends the change of map; nudge once in case the step landed beside it.
    if (distance(here, spot) <= 1.5 && now - bot.lastMoveAt > 3000) {
      bot.session.move(spot.x, spot.y)
      bot.lastMoveAt = now
      if (++route.tries > 8) return giveUp()
    }
    return true
  }

  // An NPC: a Kafra, a ship's captain, the Tower Protection Stone, or a town Warper.
  const here = livePosition(bot, now)
  const npc = step.kind === "warper"
    ? (step.npcId ? bot.units.get(step.npcId) : undefined)
      ?? findNamedNpc(bot.units.values(), { sprites: [npcSprites.warper, npcSprites.townWarper], namePattern: /warper/i, near: step.spot, maxDist: 8 })
    : findNamedNpc(bot.units.values(), { sprites: step.sprites, namePattern: step.namePattern, near: step.spot, maxDist: 6 })
  const spot = npc?.position ?? step.spot
  if (distance(here, spot) > 5) {
    if (walkToward(bot, spot)) return true
    return ++route.tries > 6 ? giveUp() : true
  }
  if (!npc) {
    // Wait for the in-flight walk leg to actually bring the NPC into view before counting a miss.
    if (bot.walkConfirmed && now < bot.walkEnd + 300) return true
    if (step.kind === "warper" && ++route.tries > 2) {
      bot.noWarperMaps.set(bot.map, now + 120000)
      bot.route = undefined
      return true
    }
    return ++route.tries > 6 ? giveUp() : true
  }
  if (step.kind === "warper" && npc.job === npcSprites.townWarper && step.mode === "all") {
    // The server is running Towns-Only Warper; replan immediately with town-only rules instead of clicking dead dungeon menus.
    crew.warperConfig = { enabled: crew.allowWarper, mode: "towns_only" }
    bot.route = undefined
    return true
  }
  if (now < bot.nextNpcAttemptAt) return true
  bot.nextNpcAttemptAt = now + 4000
  const result = await talkTo(bot, npc.id, step.matchers, { repeatLast: Boolean(step.multiTalk) })
  // Captain Janssen's first trip takes four talks in a row (donation, story, the question, the boat), each
  // a full conversation that ends without a warp; advance quickly without counting completed chapters as failures.
  if (!result.warped) {
    if (step.multiTalk && result.ok) {
      bot.nextNpcAttemptAt = Date.now() + 900
      if (++route.tries >= 8) return giveUp()
    } else if (++route.tries >= (step.multiTalk ? 6 : 3)) {
      return giveUp()
    }
  }
  return true
}

/**
 * A hunting ground (or, for town roles, a town) this bot can walk, sail or teleport to from here, near ones first.
 * @param {Bot} bot
 */
export function reachableHome(bot) {
  const now = Date.now()
  // After a death in the last half hour a hunter steps down to grounds at or below its own level, and leaves
  // out the maps where it keeps dying, until it is stronger: Zalyn2 (77) died seven times in a row in the
  // Cursed Abbey (81), warping back from Prontera each time.
  const level = levelOf(bot.plan) - (bot.deaths.some(death => now - death.at < 30 * 60000) ? 5 : 0)
  const zones = bot.plan.role === "hunter" ? huntZones.filter(zone => fitsLevel(zone.map, level) && !avoids(bot, zone.map, now)) : townZones
  const costTo = worldCostsFrom(bot.crew.travelGraph, bot.map, { maxCost: 12, ...blocked(bot) })
  const options = []
  for (const zone of zones) {
    if (zone.map === bot.map) {
      options.push({ zone, cost: 0 })
      continue
    }
    const cost = costTo(zone.map)
    if (cost !== undefined) options.push({ zone, cost })
  }
  if (!options.length) return undefined
  options.sort((a, b) => a.cost - b.cost)
  const { zone } = pick(options.slice(0, 6), bot.random)
  return { map: zone.map, x: zone.x, y: zone.y, radius: zone.radius }
}

/**
 * Whether this bot keeps away from `map` for now, because it died there twice lately (bots/recovery.mjs
 * deadlyMaps). Only its own choices count: a player's companion, an MVP squad, a party member following its
 * leader, and battleground or siege maps go where they are sent. Towns are never avoided.
 * @param {Bot} bot
 */
export function avoids(bot, map, now = Date.now()) {
  map = normalizeMapName(map)
  if (!map || !bot.deaths.length || bot.companion?.owner || bot.companion?.pending || bot.crew.activeHunt) return false
  if (bot.errand?.kind === "member" || bot.errand?.kind === "mvp") return false
  if (bot.crew.townMapSet.has(map) || isBattlegroundMap(map) || isCastleMap(map)) return false
  return deadlyMaps(bot.deaths, now).has(map)
}

/**
 * A bot that has asked to walk for 40 seconds and stayed within two cells cannot get where it is going from
 * where it stands: Lighthalzen's slums, where the Tool Dealer's door lets out, join no street of the city on
 * the server's map cache, and a dozen bots stood on that one cell for good. The first time it forgets the
 * walk and plans again (a wanderer's cell behind a wall, say); stranded again within three minutes, it uses a
 * Butterfly Wing, or else a Fly Wing, as a player would, or gives up what it was doing. Bifrost's own rescue.
 * @param {Bot} bot
 */
export function strandedRescue(bot, now) {
  if (now - bot.walkWantedAt > 3000 || bot.dead || bot.sitting || bot.busyDialog) {
    bot.strandedFor = stillness({ slack: 2 })
    return false
  }
  const stillMs = bot.strandedFor(bot.position, now)
  if (stillMs < 40000) return false
  if (bot.companion?.owner || bot.companion?.pending || bot.crew.activeHunt || isBattlegroundMap(bot.map) || isCastleMap(bot.map)) return false
  const again = now - bot.strandedRescueAt < 180000
  bot.strandedRescueAt = now
  bot.strandedFor = stillness({ slack: 2 })
  bot.route = undefined
  bot.longWalk = undefined
  bot.townGoal = undefined
  bot.restSpot = undefined
  if (!again) return true
  const wing = findItem(bot.inventory, consumables.butterflyWing) ?? findItem(bot.inventory, consumables.flyWing)
  if (wing) {
    bot.session.use(wing.index)
    bot.lastItemAt = now
    return true
  }
  // No wing to leave by: drop the goal it could not reach and stay away from it for a while.
  bot.worldExplore = undefined
  bot.homeUnreachableUntil = now + 300000
  if (bot.errand && bot.errand.kind !== "member" && bot.errand.kind !== "mvp") endErrand(bot)
  return true
}

/**
 * Whether this bot needs to travel to another map (or enter ET from `e_tower`) to rejoin its party leader.
 * @param {Bot} bot
 */
export function needsMapTravel(bot, leader, now) {
  const targetMap = leader?.map || (bot.wantTower ? "e_tower" : "")
  const headingToTower = isTowerMap(targetMap) || targetMap === "e_tower" || bot.wantTower
  if (headingToTower && !isTowerMap(bot.map) && now < bot.towerCooldownUntil) return false
  if (bot.map === "e_tower" && (isTowerMap(targetMap) || bot.portalRequested)) return true
  if (!targetMap || targetMap === bot.map) return false
  return true
}

/**
 * Handles travel between Prontera, Alberta, `e_tower`, and `1@tower`..`6@tower` to stay with the party leader.
 * @param {Bot} bot
 */
export async function travelToLeader(bot, leader, now) {
  const targetMap = leader?.map || (bot.wantTower ? "e_tower" : "")
  const leaderInTower = isTowerMap(targetMap)
  const leaderAtLobby = targetMap === "e_tower"
  const enterFromLobby = bot.map === "e_tower" && (leaderInTower || bot.portalRequested)
  if (!enterFromLobby && (!targetMap || targetMap === bot.map)) return false
  const challenge = /thana_boss$/.test(targetMap) ? "tower" : /moc_fild21$/.test(targetMap) ? "rift" : undefined
  if (challenge && bot.plan.level >= 90 && !bot.dead && !bot.hallUnavailable) {
    if (bot.map !== "prontera") return travelStep(bot, "prontera", now)
    if (now >= (bot.nextHallAt ?? 0)) {
      bot.session.whisper("npc:Bifrost Hall", challenge)
      bot.nextHallAt = now + 12000
    }
    return true
  }
  if (bot.dead) return false
  if ((leaderInTower || leaderAtLobby || bot.wantTower) && !isTowerMap(bot.map) && now < bot.towerCooldownUntil) {
    return false
  }

  // 1. Anywhere outside the tower: go where the leader is (or to the tower lobby when the party heads into
  //    Endless Tower) by portals, Kafras, ships, a Butterfly Wing, or a Warper only if one is in view.
  if (!isTowerMap(bot.map) && !enterFromLobby) {
    const goal = leaderInTower || ((leaderAtLobby || bot.wantTower) && bot.map !== "e_tower") ? "e_tower" : targetMap
    if (goal && goal !== bot.map) return travelStep(bot, goal, now)
  }

  // 4. In `e_tower` while leader is inside `1@tower`..`6@tower` (or instance ready) -> Tower Protection Stone!
  if (enterFromLobby) {
    const stone = findNamedNpc(bot.units.values(), {
      sprites: [npcSprites.towerStone],
      namePattern: /tower protection stone/i,
      near: places.towerLobby.stone,
      maxDist: 4,
    })
    const spot = stone?.position ?? places.towerLobby.stone
    if (distance(livePosition(bot, now), spot) > 6) {
      walkToward(bot, spot)
      return true
    }
    if (stone && now >= bot.nextNpcAttemptAt) {
      bot.nextNpcAttemptAt = now + 4500
      const res = await talkTo(bot, stone.id, [/Enter the/i])
      if (/aftereffects/i.test(res.text)) {
        bot.towerCooldownUntil = now + 600000
        bot.wantTower = false
        bot.portalRequested = false
        bot.partySay(pick(lines.cooldownBlocked, bot.random))
      } else if (/have been removed/i.test(res.text)) {
        bot.nextNpcAttemptAt = now + 1000
      } else if (res.warped && bot.crew.partyPacer.take(bot.plan.name)) {
        bot.partySay(pick(lines.enteringTower, bot.random))
      }
      return true
    }
    return true
  }

  // 5. Inside Endless Tower (`1@tower`..`5@tower`) and leader already climbed to the next map!
  if (isTowerMap(bot.map) && leaderInTower) {
    if (bot.map === "5@tower" && targetMap === "6@tower") {
      const crystalSpot = { x: 106, y: 109 }
      const crystal = findNamedNpc(bot.units.values(), {
        sprites: [npcSprites.invisibleNpc],
        namePattern: /lucid crystal/i,
        near: crystalSpot,
        maxDist: 4,
      })
      if (distance(bot.position, crystalSpot) > 5) {
        walkToward(bot, crystalSpot)
        return true
      }
      if (crystal && now >= bot.nextNpcAttemptAt) {
        bot.nextNpcAttemptAt = now + 4000
        await talkTo(bot, crystal.id, [])
        return true
      }
      return true
    }
    const portal = findReachablePortal(bot.grid, bot.position, bot.units.values(), 60)
    const gatePos = portal?.position ?? towerGateFor(bot.map, bot.grid, bot.position)
    if (gatePos) {
      walkToward(bot, gatePos, { exact: true })
      return true
    }
  }

  return false
}
