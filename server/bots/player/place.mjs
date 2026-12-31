// @ts-check
// Where a bot is: its cell while it walks, the map it can walk on with the walls raised there, and what it forgets
// and asks for when it comes to another map.
import {
  enemyBaseFor, freshFieldState, isBattlegroundMap, ownBaseFor, queueForMap, sideFor, withBattlefieldWalls,
} from "../battle.mjs"
import { isTowerMap, isWalkable, normalizeMapName, withoutDoors, withRaisedWalls } from "../navigation.mjs"
import { between } from "../random.mjs"
import { forgetStatuses } from "./statuses.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function livePosition(bot, now = Date.now()) {
  if (!bot.walkFrom || !bot.walkTo || now >= bot.walkEnd || bot.walkEnd <= bot.walkStart) {
    return bot.position
  }
  const t = Math.max(0, Math.min(1, (now - bot.walkStart) / (bot.walkEnd - bot.walkStart)))
  return {
    x: Math.round(bot.walkFrom.x + (bot.walkTo.x - bot.walkFrom.x) * t),
    y: Math.round(bot.walkFrom.y + (bot.walkTo.y - bot.walkFrom.y) * t),
  }
}

/** @param {Bot} bot */
export function clearWalk(bot, pos) {
  bot.walkFrom = undefined
  bot.walkTo = undefined
  bot.walkStart = 0
  bot.walkEnd = 0
  bot.walkConfirmed = false
  bot.pendingMoveAt = 0
  bot.moveMisses = 0
  if (pos) {
    bot.position = pos
    bot.lastConfirmedFrom = pos
  }
}

/**
 * The map's cells to walk on: shared raw + door-masked grids across all bots on the same map.
 * @param {Bot} bot
 */
export function setGrid(bot, map, entry) {
  if (entry?.raw && entry?.walk) bot.openGrids = entry
  else {
    const raw = withBattlefieldWalls(map, entry)
    const clean = normalizeMapName(map)
    bot.openGrids = { raw, walk: withoutDoors(raw, bot.crew.portalAreas[clean] ?? bot.crew.worldWarps[clean]) }
  }
  raiseWalls(bot)
}

/**
 * Lays the walls this bot was told of (Ice Walls, a castle's gates) over the map's shared grids. A long walk they
 * do not touch goes on; any other is planned again.
 * @param {Bot} bot
 */
export function raiseWalls(bot) {
  if (!bot.openGrids) return
  const grid = withRaisedWalls(bot.openGrids.raw, bot.walls)
  const walkGrid = withRaisedWalls(bot.openGrids.walk, bot.walls)
  if (bot.longWalk) {
    const next = bot.longWalk.grid === bot.walkGrid ? walkGrid : grid
    if (bot.longWalk.route?.every(cell => isWalkable(next, cell.x, cell.y))) bot.longWalk.grid = next
    else if (bot.longWalk.grid !== next) bot.longWalk = undefined
  }
  bot.grid = grid
  bot.walkGrid = walkGrid
}

/** @param {Bot} bot */
export function onMapEntered(bot, rawMap, position) {
  const { crew } = bot
  const map = normalizeMapName(rawMap)
  const prevMap = bot.map
  bot.hallUnavailable = false
  bot.map = map
  bot.siege = false
  crew.population.move(bot, prevMap)
  bot.enteredMapAt = Date.now()
  bot.worldResting = false
  clearWalk(bot, position)
  bot.units.clear()
  for (const id of [...bot.statuses.keys()]) if (id !== bot.accountId) forgetStatuses(bot, id, bot.enteredMapAt)
  bot.touchedNpc = undefined
  bot.groundItems.clear()
  bot.lootAttempts.clear()
  bot.aggroTargets.clear()
  bot.failedResTargets.clear()
  if (bot.dead) bot.recoverUntil = bot.enteredMapAt + 12000
  bot.dead = false
  bot.deadSince = 0
  bot.sitting = false
  bot.target = undefined
  if (bot.homun) {
    bot.homun.position = undefined
    bot.homun.target = undefined
  }
  bot.castingUntil = 0
  bot.anchoredUntil = 0
  bot.actDelayUntil = 0
  bot.performingUntil = 0
  bot.catchingUp = false
  bot.lastHitAt = 0
  bot.pendingMark = undefined
  bot.buffOrders = []
  bot.floorCleared = false
  bot.portalRequested = false
  bot.townGoal = undefined
  bot.route = undefined
  bot.nextNpcAttemptAt = 0
  // The server sends the team again on arrival in a battleground.
  bot.camp = 0
  bot.camps.clear()
  bot.teamHealth.clear()
  // The server only sends a teammate's place again when it moves; a respawn on the same field keeps them.
  if (prevMap !== map) bot.teamPositions.clear()
  bot.dangers.clear()
  bot.focus = undefined
  // The bases, like the side, are known from where the battle first puts the bot: a team that took Tierra
  // Gorge's flag respawns beside the middle (301,209), nearer Guillaume's base whichever team it is.
  if (prevMap !== map) {
    bot.enemyBase = enemyBaseFor(map, position)
    bot.ownBase = ownBaseFor(map, position)
  }
  bot.longWalk = undefined
  bot.march = {}
  bot.waitingSince = 0
  bot.backingOff = false
  // Every arrival in a match (its start, a respawn, the Battle Therapist's release of a respawn wave) is a
  // moment to gather and buff before going in.
  if (isBattlegroundMap(map)) bot.regroupUntil = Date.now() + between(6000, 10000, bot.random)
  if (bot.plan.role === "battleground" && isBattlegroundMap(map) && prevMap !== map) {
    crew.enteredFor(map)(bot.plan.name)
    // The camp is known from where the battle first puts the bot; a respawn later can be anywhere (a team that
    // took Tierra Gorge's flag respawns beside it).
    bot.side = sideFor(map, position)
    bot.field = freshFieldState()
    bot.playedAt = Date.now()
    bot.assignment = queueForMap(map)?.name ?? bot.assignment
  }
  if (bot.plan.role === "battleground" && !isBattlegroundMap(map) && prevMap && isBattlegroundMap(prevMap)) {
    // Back in the lobby after a match: rest, then wait to be sent to a queue again.
    bot.queue = "idle"
    bot.assignment = undefined
    bot.side = undefined
    bot.nextQueueAt = Date.now() + between(20000, 60000, bot.random)
  }
  if (isTowerMap(map)) bot.wantTower = false
  if (prevMap !== map) {
    if (bot.party) {
      for (const member of bot.party.members.values()) {
        if (member.accountId !== bot.accountId) {
          member.x = 0
          member.y = 0
          if (member.map !== map) member.dead = false
        }
      }
    }
    bot.grid = undefined
    bot.walkGrid = undefined
    bot.openGrids = undefined
    bot.walls.clear()
    crew.sharedMapGrids.get(map).then(entry => {
      if (bot.map === map && entry) {
        setGrid(bot, map, entry)
        bot.wake()
      }
    }).catch(() => {})
  }
  bot.wake()
}
