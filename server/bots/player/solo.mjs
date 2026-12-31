// @ts-check
// A bot by itself: fighting where it hunts, resting, walking about town, and what it takes up next.
import { supportBuffs } from "../buffs.mjs"
import { consumables, emotes, places, townZones } from "../builds.mjs"
import { train } from "../careers.mjs"
import { districtsFor, pickCityDistrict, pickNeighborCity, pickUncrowdedCell } from "../cities.mjs"
import { decideAction, decideSurvival, findItem, visibleMonsters } from "../combat.mjs"
import { marketTick } from "../market.mjs"
import { distance, findNamedNpc, normalizeMapName } from "../navigation.mjs"
import { between, pick } from "../random.mjs"
import { lines } from "../social.mjs"
import { npcSprites, planWorldRoute } from "../travel.mjs"
import { workshopTick } from "../workshop.mjs"
import { routineRole } from "../world.mjs"
import { combatContext, executeAction, maybeLoot, tickHomunculus } from "./actions.mjs"
import { chat, partyLeader, withParty } from "./chat.mjs"
import { errandTick, keptItems, startErrand } from "./errands.mjs"
import { upgradeEquipment } from "./gear.mjs"
import { canGive, forStranger, orderBuffs, serveBuffOrder } from "./help.mjs"
import { partyTick } from "./party.mjs"
import { livePosition } from "./place.mjs"
import { avoids, reachableHome, strandedRescue, travelStep, visibleWarper } from "./travelling.mjs"
import { face, walkRandom, walkToward } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export async function soloTick(bot) {
  const { crew } = bot
  const now = Date.now()
  train(bot, now)
  if (strandedRescue(bot, now)) return bot.pause(1500)
  if (serveBuffOrder(bot, now)) return bot.pause(450)
  if (workshopTick(bot, now)) return bot.pause(1200)
  if (now >= bot.foundingUntil && marketTick(bot, now, {
    keep: () => keptItems(bot), occupied: () => occupiedPlayerPositions(bot),
    walk: spot => walkToward(bot, spot), stopped: () => crew.stopping, later: crew.later,
  })) return bot.pause(1200)
  if (bot.life?.goal === "rest" && !bot.errand && !bot.dead && !visibleMonsters(combatContext(bot, now,bot.position),10).length) {
    // Not on the cell it came in on: bots arrive on the same few cells (the save point, a Warper's landing),
    // and every resting bot sat down where it stood, a dozen to a cell. It picks a free cell close by first.
    if (!bot.sitting && bot.position && findRestSpot(bot, now)) return bot.pause(700)
    if(!bot.sitting)bot.session.sit(true)
    return bot.pause(3000)
  }
  // Errands come first: a trip to town, or a hunting party (bots/errands.mjs).
  if (bot.errand) return errandTick(bot, now)
  if (crew.combatData.equipment && bot.position && now > bot.enteredMapAt + 2500 && now > bot.walkEnd
    && now >= (bot.nextUpgradeAt ?? 0) && now >= bot.castingUntil
    && await upgradeEquipment(bot, now)) return bot.pause(700)
  if(bot.worldExplore && now>=bot.worldExplore.until)bot.worldExplore=undefined
  if (!bot.worldExplore && now >= bot.nextErrandAt && !bot.dead && bot.position && bot.grid && startErrand(bot, now)) return bot.pause(300)
  if (bot.worldExplore && avoids(bot, bot.worldExplore.zone.map, now)) bot.worldExplore = undefined
  const homeZone = bot.worldExplore?.zone ?? bot.plan.home ?? (bot.plan.role === "hunter" ? { map: places.field.map, ...places.field.home, radius: 28 } : { map: places.town.map, ...places.town.home, radius: 14 })
  const homeAnchor = bot.map === homeZone.map ? { x: homeZone.x, y: homeZone.y } : (bot.position ?? places.town.home)

  // Away from home (after a respawn at the save point, say): head back on foot, by Kafra or by ship, and fight
  // back on the way when something picks on this bot. Without a known way home it lives where it is.
  if (bot.position && !bot.dead && bot.map !== normalizeMapName(homeZone.map) && now >= bot.homeUnreachableUntil) {
    const attacker = [...bot.aggroTargets].some(([mob, victim]) => victim === bot.accountId && bot.units.has(mob))
    if (attacker && now >= bot.castingUntil) {
      const action = decideAction(combatContext(bot, now, bot.position))
      if (action) {
        executeAction(bot, action, now)
        return bot.pause(action.type === "useItem" ? 350 : 700)
      }
    }
    const survival = decideSurvival({ ...combatContext(bot, now, bot.position), traveling: true })
    if (survival && survival.type !== "waitDead" && survival.type !== "respawn") {
      executeAction(bot, survival, now)
      return bot.pause(400)
    }
    if (await travelStep(bot, homeZone.map, now)) return bot.pause(between(600, 900, bot.random))
    // Home sits behind a door this character has not opened (a quest-locked dungeon): settle somewhere it can reach.
    const nextHome = reachableHome(bot)
    if (nextHome) {
      bot.plan.home = nextHome
      bot.route = undefined
      return bot.pause(500)
    }
    bot.homeUnreachableUntil = now + 300000
  }
  // A hunter between homes, or a town wanderer who reached a field, still fights there. The old
  // role switch made an unreachable home turn a field bot into a permanent peaceful wanderer.
  const role = bot.life?.goal==="help" && bot.job.archetype==="support" && townZones.some(zone=>zone.map===bot.map) ? "buffer" : routineRole(bot.plan.role, bot.map)

  if (role === "hunter") {
    // Real tactical Pre-Renewal hunting loop across all 59 fields & dungeons:
    // engages targets/clusters cleanly, loots promptly, sits safely when low SP, and pops Fly Wing
    // when a sector goes dry — just like a real RO player farming a map.
    tickHomunculus(bot, now, homeAnchor)
    const combatCtx = combatContext(bot, now, homeAnchor)
    const nearbyMobs = visibleMonsters(combatCtx, 15)
    if (nearbyMobs.length) bot.lastMobSeenAt = now
    if (now >= bot.castingUntil) {
      const action = decideAction(combatCtx)
      if (action) {
        executeAction(bot, action, now)
        return bot.pause(action.type === "useItem" ? 350 : between(700, 1150, bot.random))
      }
    } else {
      return bot.pause(350)
    }
    if (maybeLoot(bot)) return bot.pause(850)
    // Sit briefly if low on SP between fights, standing right back up if a mob walks close.
    if (bot.maxSp > 0 && bot.sp / bot.maxSp < 0.45 && !bot.sitting && !visibleMonsters(combatCtx, 7).length) {
      bot.session.sit(true)
      await bot.pause(between(4000, 8000, bot.random))
      if (!withParty(bot) && !crew.stopping) bot.session.sit(false)
      return
    }
    // Sector dry for 16-22s? Pop a Fly Wing to hop to a fresh active spawn area instead of walking empty halls.
    const dryMs = bot.lastMobSeenAt ? now - bot.lastMobSeenAt : now - bot.enteredMapAt
    const flyWing = findItem(bot.inventory, consumables.flyWing)
    if (dryMs > 18000 && now - bot.lastFlyWingAt > 25000 && flyWing && !nearbyMobs.length && bot.random() < 0.45) {
      bot.lastFlyWingAt = now
      bot.lastMobSeenAt = now
      if (bot.random() < 0.25 && crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.huntFlyWing, bot.random))
      executeAction(bot, { type: "useItem", index: flyWing.index }, now)
      return bot.pause(between(1200, 2000, bot.random))
    }
    const anchor = bot.random() >= 0.45 ? homeAnchor : bot.position
    walkRandom(bot, anchor, Math.min(22, homeZone.radius ?? 18))
    chat(bot, 0.08)
    return bot.pause(between(1000, 2200, bot.random))
  }

  if (role === "buffer") {
    // Town Priest: roams across city districts, keeps personal space, heals & buffs nearby players.
    const occupied = occupiedPlayerPositions(bot)
    if (bot.random() < 0.35) {
      const district = pickCityDistrict(bot.map, bot.position, { occupiedPositions: occupied, preferKinds: ["plaza", "avenue", "gate"], random: bot.random })
      const spot = pickUncrowdedCell(bot.walkGrid ?? bot.grid, district ?? homeAnchor, district?.radius ?? 10, occupied, bot.random)
      if (spot) walkToward(bot, spot)
    }
    const players = [...bot.units.values()].filter(u => u.kind === 0 && !u.dead && u.position && distance(u.position, bot.position) <= 9)
    const familiar=players.filter(player=>(bot.life?.relationships[player.name]?.trust??0)>0)
    const target = players.length && bot.random() < 0.85 ? pick(familiar.length&&bot.random()<0.7?familiar:players, bot.random) : { id: bot.accountId, position: bot.position }
    // As players expect of a Priest: every common buff that one person lacks, and a Heal for the hurt. Someone
    // who has them all is left alone.
    const hurt = target.maxHp > 0 && target.hp < target.maxHp
    const heal = supportBuffs.filter(buff => hurt && buff.id === "heal" && canGive(bot, buff))
    orderBuffs(bot, [...heal, ...forStranger(bot, { buffs: [], common: true })], { askerId: target.id, refresh: false })
    chat(bot, 0.12)
    return bot.pause(between(9000, 20000, bot.random))
  }

  if (role === "sitter") {
    // Pick an uncrowded spot across ANY district of this city (never clumping on top of Prontera fountain), sit & chat!
    const occupied = occupiedPlayerPositions(bot)
    const district = pickCityDistrict(bot.map, bot.position, { occupiedPositions: occupied, random: bot.random })
    const spot = pickUncrowdedCell(bot.walkGrid ?? bot.grid, district ?? homeAnchor, district?.radius ?? 12, occupied, bot.random) ?? homeAnchor
    if (spot) walkToward(bot, spot)
    await bot.pause(between(2500, 5500, bot.random))
    if (withParty(bot) || crew.stopping) return
    face(bot, district ?? homeAnchor)
    bot.session.sit(true)
    const end = Date.now() + between(30000, 85000, bot.random)
    while (!crew.stopping && !withParty(bot) && Date.now() < end && !bot.session.idle && !bot.buffOrders.length) {
      chat(bot, 0.25)
      if (bot.random() < 0.12) bot.session.emote(pick([emotes.smile, emotes.think, emotes.music], bot.random))
      await bot.pause(between(8000, 15000, bot.random))
    }
    if (!withParty(bot)) bot.session.sit(false)
    return bot.pause(1500)
  }

  // Wanderer: actively explores ALL districts of its city (avenues, markets, docks, sanctuaries, gates)
  // with anti-clumping cell dispersion, and occasionally takes sightseeing trips to neighboring cities!
  if (!bot.townGoal || (bot.position && distance(bot.position, bot.townGoal) <= 4)) {
    // Occasionally visit another Pre-Renewal city for 6-12 minutes so towns circulate naturally.
    if (!bot.worldExplore && crew.townMapSet.has(bot.map) && bot.random() < 0.06 && now >= bot.cityTourEndsAt) {
      const visitMap = pickNeighborCity(bot.map, bot.random)
      const visitDistricts = districtsFor(visitMap)
      if (visitDistricts.length && planWorldRoute(crew.travelGraph, bot.map, visitMap, { maxCost: 8, visibleWarper: visibleWarper(bot) })) {
        const targetDistrict = pick(visitDistricts, bot.random)
        bot.worldExplore = {
          zone: { map: visitMap, x: targetDistrict.x, y: targetDistrict.y, radius: targetDistrict.radius ?? 14 },
          until: now + between(6 * 60000, 12 * 60000, bot.random),
        }
        bot.cityTourEndsAt = bot.worldExplore.until + between(10 * 60000, 20 * 60000, bot.random)
        bot.townGoal = undefined
        return bot.pause(1200)
      }
    }
    const occupied = occupiedPlayerPositions(bot)
    const district = pickCityDistrict(bot.map, bot.position, { occupiedPositions: occupied, random: bot.random })
    if (district) {
      bot.cityDistrict = district
      bot.townGoal = pickUncrowdedCell(bot.walkGrid ?? bot.grid, district, district.radius ?? 12, occupied, bot.random) ?? district
      if (bot.random() < 0.14 && crew.pacerFor(bot.map).take(bot.plan.name)) {
        bot.say(pick(lines.cityExplore, bot.random).replace("%s", district.name))
      }
    } else {
      bot.townGoal = pickUncrowdedCell(bot.walkGrid ?? bot.grid, homeAnchor, homeZone.radius ?? 14, occupied, bot.random) ?? homeAnchor
    }
    if (bot.map === "prontera" && bot.random() < 0.15 && now >= bot.nextNpcAttemptAt) {
      const healer = findNamedNpc(bot.units.values(), { sprites: [npcSprites.healer], namePattern: /healer/i })
      if (healer && distance(bot.position, healer.position) <= 6) {
        bot.nextNpcAttemptAt = now + 30000
        bot.session.talkToNpc(healer.id)
      }
    }
    chat(bot, 0.14)
    if (bot.random() < 0.12) bot.session.emote(pick([emotes.smile, emotes.music, emotes.nod], bot.random))
    return bot.pause(between(4500, 12000, bot.random))
  }
  walkToward(bot, bot.townGoal)
  return bot.pause(between(2000, 4000, bot.random))
}

/**
 * Human-like solo routines when not in a party (world-wide towns, fountain buffs, and dungeon/field hunting).
 * @param {Bot} bot
 */
export async function roamTick(bot){
  const leader=partyLeader(bot)
  if(!leader || normalizeMapName(leader.map)!==bot.map)return partyTick(bot)
  const now=Date.now(),ctx=combatContext(bot, now,bot.position)
  const action=decideAction(ctx)
  if(action)executeAction(bot, action,now)
  else if(bot.position && !bot.sitting)walkRandom(bot, bot.position,12)
  return bot.pause(1000)
}

/**
 * Walks a resting bot to a free cell within five of where it stands when another character is within a cell
 * of it. True while it is on its way; false once it is there, or after eight seconds of trying.
 * @param {Bot} bot
 */
export function findRestSpot(bot, now) {
  if (bot.restSpot && bot.restSpot.map === bot.map && now < bot.restSpot.until) {
    if (distance(livePosition(bot, now), bot.restSpot) <= 1.2) {
      bot.restSpot.until = 0
      return false
    }
    return walkToward(bot, bot.restSpot)
  }
  if (bot.restSpot?.map === bot.map && now - bot.restSpot.chosenAt < 60000) return false
  const occupied = occupiedPlayerPositions(bot)
  if (!occupied.some(pos => distance(pos, bot.position) < 1.5)) return false
  const spot = pickUncrowdedCell(bot.walkGrid ?? bot.grid, bot.position, 5, occupied, bot.random)
  if (!spot || distance(spot, bot.position) < 1.5) return false
  bot.restSpot = { map: bot.map, x: spot.x, y: spot.y, until: now + 8000, chosenAt: now }
  return walkToward(bot, bot.restSpot)
}

/**
 * Positions of other standing/sitting/vending characters on this map, used to avoid clumping in cities.
 * @param {Bot} bot
 */
export function occupiedPlayerPositions(bot) {
  const positions = []
  for (const u of bot.units.values()) {
    if (u.kind === 0 && u.id !== bot.accountId && !u.dead && u.position) positions.push(u.position)
  }
  return positions
}
