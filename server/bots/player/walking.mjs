// @ts-check
// A bot's steps on the map it is on: to a place, about, out of a gate, out of a spell's area, away from a corner, and
// a nudge when the server did not take a step.
import { dangerAt, escapeCell, isBattlegroundMap } from "../battle.mjs"
import { consumables, skills } from "../builds.mjs"
import { castleWaypoint } from "../castles.mjs"
import { findItem, visibleMonsters } from "../combat.mjs"
import { canClear } from "../mvps.mjs"
import {
  cutOff, distance, facingDirection, followRoute, isWalkable, normalizeMapName, planPortalWalk, planWalk,
  portalSprites, stepToward, wanderTarget,
} from "../navigation.mjs"
import { isCastleMap } from "../siege.mjs"
import { livePosition } from "./place.mjs"
import { combatContext, executeAction } from "./actions.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function face(bot, targetPos) {
  if (!bot.position || !targetPos) return
  if (bot.position.x === targetPos.x && bot.position.y === targetPos.y) return
  bot.session.turn(facingDirection(bot.position, targetPos))
}

/**
 * Whether a hit or effect of the bot's own skill is the cast the bot is in the middle of landing, and not a late
 * hit of an earlier spell: Meteor Storm's meteors and Storm Gust's waves keep coming for seconds after the cast
 * ends. Each one used to end the next cast early in the bot's eyes, so a High Wizard sent walks the server
 * refused (it walks no one who casts, unit_can_move) and took its new Amplify Magic Power as spent.
 * @param {Bot} bot
 */
export function landingCell(bot, skill, now) {
  if (now >= bot.castEnd || !bot.castingSkill || bot.castingSkill === skill) {
    bot.castingSkill = undefined
    return true
  }
  return false
}

/**
 * Walks smoothly toward `target` using multi-leg server-exact A* pathfinding (`nextLeg`) with desync recovery.
 * @param {Bot} bot
 */
export function walkToward(bot, target, { exact = false } = {}) {
  const { crew } = bot
  // Do not send doomed walks or count desync misses while Stone Cursed, Frozen, Stunned, or Asleep.
  if (bot.opt1 === 1 || bot.opt1 === 2 || bot.opt1 === 3 || bot.opt1 === 4 || bot.opt1 === 6) return false
  // A walk sent while the bot casts is refused (unit_can_move) and would count as a miss: wait for the cast.
  if (Date.now() < bot.castingUntil) return true
  // So is one sent while it sits (unit_can_move's pc_issit): stand up first. Thorgrim sat down beside his leader
  // with low SP on gef_fild10 and, once the squad warped on, sent walks the server dropped for half an hour.
  if (bot.sitting) {
    bot.session.sit(false)
    return true
  }
  const gates = crew.castleWarps.get(bot.map) ?? crew.roomWarps.get(bot.map)
  const walled = Boolean(bot.grid && bot.openGrids && bot.grid !== bot.openGrids.raw)
  if (gates && bot.grid && bot.position) {
    // Cut off by a wall, it still heads for the wall, as a player does.
    const next = castleWaypoint(bot.grid, livePosition(bot, Date.now()), target, gates)
      ?? (walled ? castleWaypoint(bot.openGrids.raw, livePosition(bot, Date.now()), target, gates) : undefined)
    if (next?.portal && stepOutOfGate(bot, next)) return true
    if (next) {
      target = next
      if (next.portal) exact = true
    } else if (isCastleMap(bot.map)) return false
  }
  const now = Date.now()
  let here = livePosition(bot, now)
  if (!bot.grid || !here || !target) return false
  if (distance(here, target) <= (exact ? 0.5 : 1.2)) return false
  if (distance(here, target) > 2) bot.walkWantedAt = now

  // Detect silent server walk refusals (e.g. hitlock/freeze left the server behind `this.position`, pushing the
  // next leg past rAthena's 17-step `max_walk_path`): step shorter, then snap back to `lastConfirmedFrom` to resync.
  // A walk just sent and not yet answered: wait for the answer. A turn every half second that sent another
  // walk first restarted this clock before it ran out, so a refused walk was never counted and the recovery
  // below never ran: Sigrun stood at 57,28 in the Prontera maze for minutes, asking again twice a second.
  if (!bot.walkConfirmed && bot.pendingMoveAt > 0 && now - bot.pendingMoveAt < 900) return true
  if (!bot.walkConfirmed && bot.pendingMoveAt > 0 && now - bot.pendingMoveAt >= 900) {
    bot.moveMisses++
    bot.longWalk = undefined
    if (crew.activeHunt && bot.moveMisses === 3) crew.trace("walk.refused", bot.plan.name, { map: bot.map, x: Math.round(here.x), y: Math.round(here.y), confirmed: bot.lastConfirmedFrom ? `${bot.lastConfirmedFrom.x},${bot.lastConfirmedFrom.y}` : undefined, to: `${Math.round(target.x)},${Math.round(target.y)}` })
    if (bot.moveMisses >= 2 && bot.lastConfirmedFrom) {
      here = bot.position = bot.lastConfirmedFrom
    }
  }

  // A long walk (across a town to its Kafra, across a dungeon maze, or across Tierra Gorge/Flavius) is planned
  // once and reused while the goal stays within a few cells, so a moving leader or maze detour never thrashes A*.
  const longDist = distance(here, target) > 20
  // Walking keeps off the map's doors. A walk onto a portal on purpose (exact) does too until it is beside
  // that portal's cells; only the last steps may cross them, so no other door is stepped on on the way.
  const area = exact ? crew.portalAreas[normalizeMapName(bot.map)]?.find(([x, y, w, h]) => Math.abs(target.x - x) <= w && Math.abs(target.y - y) <= h) : undefined
  const reach = area ? Math.max(area[2], area[3]) + 3 : 3
  const beside = Math.max(Math.abs(here.x - target.x), Math.abs(here.y - target.y)) <= reach
  const grid = bot.walkGrid && (!exact || !beside) ? bot.walkGrid : bot.grid
  const reusableLongWalk = bot.longWalk && bot.longWalk.grid === grid && bot.longWalk.route
    && distance(bot.longWalk.target, target) <= 6
  // Let an in-flight confirmed leg heading toward `target` finish cleanly before sending the next leg,
  // so we never request a >17-step leg from a destination the character has not yet reached on the server.
  if (bot.walkConfirmed && bot.walkTo && now < bot.walkEnd - 300) {
    if (reusableLongWalk) return true
    if (distance(bot.walkTo, target) < distance(here, target) - 0.5 || distance(bot.walkTo, target) <= 2) {
      return true
    }
  }
  let leg
  if (bot.moveMisses >= 3) {
    leg = recoveryNudge(bot, bot.grid, bot.lastConfirmedFrom ?? here, bot.moveMisses)
  } else if (bot.moveMisses >= 1) {
    leg = stepToward(grid, here, target, 4) ?? stepToward(bot.grid, here, target, 4)
  } else if (walled && cutOff(bot.grid, bot.openGrids.raw, here, target)) {
    // No way round a wall: up to it, along the way there would be without it, and there it waits until a wall
    // changes. The spot beside a leader changes at every turn, and following each paced up and down the gate.
    if (bot.wallWalk?.grid !== bot.grid || distance(bot.wallWalk.target, target) > 10) {
      const route = planWalk(bot.openGrids.walk, here, target) ?? planWalk(bot.openGrids.raw, here, target)
      bot.wallWalk = { target: { x: target.x, y: target.y }, grid: bot.grid, route }
    }
    leg = followRoute(bot.grid, here, bot.wallWalk.route)
    // Pushed off the way there (a fight, a knock-back): find it again next time.
    if (!leg && bot.wallWalk.route?.every(cell => distance(here, cell) > 3)) bot.wallWalk = undefined
  } else {
    if (longDist || reusableLongWalk) {
      if (!reusableLongWalk && (!bot.longWalk || bot.longWalk.grid !== grid || distance(bot.longWalk.target, target) > 6)) {
        const plan = exact ? planPortalWalk : planWalk
        bot.longWalk = { target: { x: target.x, y: target.y }, grid, route: plan(grid, here, target) }
      }
      leg = followRoute(grid, here, bot.longWalk.route)
      // Strayed from the route (a fight, a knock-back): plan it again next time. With no route at all the
      // step below finds what it can, without planning again until the goal changes.
      if (!leg && bot.longWalk.route) bot.longWalk = undefined
    }
    if (grid !== bot.grid) leg ??= stepToward(grid, here, target)
    leg ??= stepToward(bot.grid, here, target)
  }
  if (!leg) return false
  if (bot.sitting) bot.session.sit(false)
  bot.walkConfirmed = false
  bot.pendingMoveAt = now
  bot.session.move(leg.x, leg.y)
  bot.lastMoveAt = now
  return true
}

/**
 * rAthena fires a warp's touch area only when a character walks into it (npc_touch_area), so a bot that landed
 * or stopped inside one stands beside the gate for good: the Prontera maze held Bjorn at 73,96 by the gate at
 * 74,97. After three seconds that close without crossing, walk four cells out; the next walk comes back in.
 * @param {Bot} bot
 */
export function stepOutOfGate(bot, gate) {
  const now = Date.now()
  const here = livePosition(bot, now)
  const key = `${bot.map}:${gate.x},${gate.y}`
  if (!here || distance(here, gate) > 2.5) {
    if (bot.gateTry?.key === key) bot.gateTry = undefined
    return false
  }
  if (bot.gateTry?.key !== key) {
    bot.gateTry = { key, since: now }
    return false
  }
  if (now - bot.gateTry.since < 3000) return false
  const grid = bot.walkGrid ?? bot.grid
  const out = wanderTarget(grid, here, 5, bot.random, 60, cell => distance(cell, gate) < 4)
  const leg = out && stepToward(grid, here, out, 6)
  bot.gateTry.since = now + 2500
  if (!leg) return false
  if (bot.crew.activeHunt) bot.crew.trace("gate.retry", bot.plan.name, { map: bot.map, gate: `${gate.x},${gate.y}`, from: `${Math.round(here.x)},${Math.round(here.y)}` })
  if (bot.sitting) bot.session.sit(false)
  bot.walkConfirmed = false
  bot.pendingMoveAt = now
  bot.session.move(leg.x, leg.y)
  bot.lastMoveAt = now
  return true
}

/**
 * A healer cornered alone (two monsters at arm's reach, hits landing, nobody of its party within eight cells)
 * gets out as a player does: Teleport, else a Fly Wing, else a Safety Wall under its own feet. Ragnhild and
 * Sigrun, alone in Prontera maze rooms, otherwise stood drinking potions until they fell.
 * @param {Bot} bot
 */
export function escapeWhenCornered(bot, now) {
  if (bot.dead || bot.job.archetype !== "support" || now - bot.lastHitAt > 2500 || now - (bot.lastEscapeAt ?? 0) < 12000) return false
  if (now < bot.castingUntil || !bot.position) return false
  const here = livePosition(bot, now) ?? bot.position
  if (visibleMonsters(combatContext(bot, now, here), 2).length < 2) return false
  const friendNear = [...(bot.party?.members.values() ?? [])].some(member => {
    if (member.accountId === bot.accountId || member.dead || member.map !== bot.map) return false
    const at = bot.units.get(member.accountId)?.position ?? (member.x || member.y ? member : undefined)
    return at && distance(at, here) <= 8
  })
  if (friendNear) return false
  let action
  const wing = findItem(bot.inventory, consumables.flyWing)
  if (bot.learnedSkills.has(skills.teleport) && bot.sp >= 10) action = { type: "useSkill", skill: skills.teleport, level: 1, targetId: bot.accountId, tag: "escape" }
  else if (wing) action = { type: "useItem", index: wing.index, itemId: wing.id }
  else if (bot.learnedSkills.has(skills.safetyWall) && findItem(bot.inventory, consumables.blueGem) && now - bot.lastSafetyWallAt > 10000) {
    action = { type: "useSkillAt", skill: skills.safetyWall, level: bot.learnedSkills.get(skills.safetyWall) ?? 1, x: Math.round(here.x), y: Math.round(here.y), tag: "safetyWall" }
  }
  if (!action) return false
  bot.lastEscapeAt = now
  if (bot.crew.activeHunt) bot.crew.trace("escape", bot.plan.name, { map: bot.map, x: Math.round(here.x), y: Math.round(here.y), by: action.skill === skills.teleport ? "teleport" : action.type === "useItem" ? "fly wing" : "safety wall" })
  bot.tickBranch = "cornered: escape"
  executeAction(bot, action, now)
  return true
}

/**
 * Picks a random walkable cell away from warp portals using multi-leg pathfinding.
 * @param {Bot} bot
 */
export function walkRandom(bot, home, radius) {
  if (!bot.grid || !bot.position) return false
  const portals = [...bot.units.values()].filter(unit => portalSprites.has(unit.job) && unit.kind !== 0 && unit.kind !== 5)
  const nearPortal = cell => portals.some(portal => distance(cell, portal.position) <= 4)
  const cell = wanderTarget(bot.walkGrid ?? bot.grid, home, radius, bot.random, 40, nearPortal)
  return cell ? walkToward(bot, cell) : false
}

/**
 * Builds the pure snapshot context for `decideAction()`.
 * @param {Bot} bot
 */
/** A player on the other battleground team (always false outside a battleground). */
/**
 * Out of a monster's area spell this bot stands in (noteBossDanger, noteDanger), towards `towards` when it can.
 * A player sees the casting circle and walks out; Baphomet's Earthquake took five of the squad at once in the
 * Prontera maze while they stood and swung.
 */
export function dodgeArea(bot, now, here, towards) {
  const { crew } = bot
  if (bot.dead || !bot.grid || !here || !bot.dangers.size || isBattlegroundMap(bot.map)) return false
  const danger = dangerAt(bot.dangers, here, now, 0, { soft: false })
  if (!danger) return false
  const key = danger.key ?? `${danger.x},${danger.y}:${danger.until}`
  if (!canClear(danger, here, now, bot.speed || 150)) {
    if (bot.dodged !== key) {
      bot.dodged = key
      if (crew.activeHunt) crew.trace("dodge", bot.plan.name, { skill: danger.skill, map: bot.map, x: Math.round(here.x), y: Math.round(here.y), stay: true })
    }
    return false
  }
  const safe = escapeCell(bot.grid, { x: Math.round(here.x), y: Math.round(here.y) }, bot.dangers, now, { towards, reach: danger.radius + 3 })
  if (!safe) return false
  if (bot.dodged !== key) {
    bot.dodged = key
    if (crew.activeHunt) crew.trace("dodge", bot.plan.name, { skill: danger.skill, map: bot.map, x: Math.round(here.x), y: Math.round(here.y), to: `${safe.x},${safe.y}`, ms: Math.max(0, danger.until - now) })
  }
  bot.tickBranch = "dodge"
  executeAction(bot, { type: "move", x: safe.x, y: safe.y }, now)
  return true
}

/**
 * Whether `action` would take this bot into a monster's area spell: a walk there, or a melee swing at a target in it.
 * @param {Bot} bot
 */
export function intoArea(bot, action, now) {
  if (!bot.dangers.size || isBattlegroundMap(bot.map)) return false
  const hard = { soft: false }
  if (action.type === "move") return Boolean(dangerAt(bot.dangers, action, now, 0, hard))
  if (action.type !== "attack") return false
  const target = bot.units.get(action.targetId)?.position
  // A bot already standing in a split spell it chose to share swings on; one outside does not walk in.
  const danger = target && dangerAt(bot.dangers, target, now, 0, hard)
  if (!danger?.boss) return false
  const here = livePosition(bot, now) ?? bot.position
  return !(danger.split && here && dangerAt(bot.dangers, here, now, 0, hard) === danger)
}

/**
 * Picks a nearby 1-2 cell walkable neighbor around `origin` to force a `selfWalk` position resync from rAthena.
 * @param {Bot} bot
 */
export function recoveryNudge(bot, grid, origin, attempt) {
  if (!grid || !origin) return undefined
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]
  const start = attempt % dirs.length
  for (const step of [1, 2]) {
    for (let i = 0; i < dirs.length; i++) {
      const [dx, dy] = dirs[(start + i) % dirs.length]
      const x = origin.x + dx * step
      const y = origin.y + dy * step
      if (isWalkable(grid, x, y)) return { x, y }
    }
  }
  return undefined
}
