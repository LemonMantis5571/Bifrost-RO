// Battleground bot decision loop: lobby queueing, Vintenar turn-ins, positioning, AoE dodging, retreats, and PvP moves.
// A bot takes this turn instead of its usual one while it plays for a battleground (bot.mjs battleTick).
import {
  battleSpot, battleView, castWindowMs, dangerAt, defenderReach, dutyFor, dutyPoint, escapeCell, flankCell,
  hasObjectives, isBattlegroundMap, marchIndependently, nearestEnemy, nearestSighting, noteArea, noteOpened,
  noteSightings, objectiveFocus, openCellNear, raiderReach, refugeFor, retreating, teamFocus, teamShape,
  unstackCell,
} from "./battle.mjs"
import { decideAction, decideSurvival } from "./combat.mjs"
import { distance, isWalkable, kiteCell } from "./navigation.mjs"
import { battleMove, lineOf, nextBuff, playbookOf } from "./playbooks.mjs"

const between = (min, max, random = Math.random) => min + Math.floor(random() * (max - min + 1))

/** Runs one decision tick for a battleground bot in the lobby or inside an active match. */
export async function runBattleTick(bot, {
  isStopping,
  teamPlanFor,
  sightingsFor,
  pause,
  livePosition,
  talkNpc,
  combatContext,
  executeAction,
  walkRandom,
  walkToward,
}) {
  const now = Date.now()
  if (!isBattlegroundMap(bot.map)) {
    // The lobby: queue for the battleground the roster sent this bot to, and mill about while waiting.
    if (bot.leavingSince && now - bot.leavingSince > 15000) {
      // The queue never said it let the bot go; it is free again all the same.
      bot.leavingSince = 0
      bot.queue = "idle"
      bot.assignment = undefined
    }
    const stale = bot.queue === "applying" && now - bot.queueSince > 12000
    if (bot.assignment && !bot.leavingSince && (bot.queue === "idle" || stale) && now >= bot.nextQueueAt) {
      bot.queue = "applying"
      bot.queueSince = now
      bot.session.battlegroundJoin(bot.assignment)
      return pause(1500)
    }
    if (bot.random() < 0.35) walkRandom(bot.plan.home ?? bot.position, bot.plan.home?.radius ?? 6)
    return pause(between(4000, 9000, bot.random))
  }

  // In a match.
  if (!bot.position || !bot.grid) return pause(500)
  if (now < bot.castingUntil) return pause(300)
  const here = livePosition(now) ?? bot.position
  // Tierra Gorge and Flavius are over when the winning camp's Vintenar appears by each team's respawn point
  // (enablenpc in tierra01.txt and flavius01.txt): talking to it hands out the badges and leaves the field.
  if (hasObjectives(bot.map) && !bot.busyDialog) {
    const vintenar = [...bot.units.values()].find(unit => unit.kind !== 0 && unit.kind !== 5 && /Vintenar/i.test(unit.name ?? "") && unit.position && distance(here, unit.position) <= 12)
    if (vintenar) {
      await pause(between(1500, 5000, bot.random))
      if (!isStopping() && isBattlegroundMap(bot.map)) await talkNpc(vintenar.id)
      return pause(1500)
    }
  }
  const playbook = playbookOf(bot.job.name) ?? { line: lineOf(bot.job.id), reach: 8, picks: "team", retreatAt: 0.3, buffs: [], moves: [] }
  const team = teamPlanFor(bot.map, bot.camp)
  bot.duty = dutyFor(team, bot.map, { name: bot.plan.name, group: bot.plan.group, line: playbook.line })
  bot.line = playbook.line
  const objectives = hasObjectives(bot.map)
  const melee = bot.job.archetype === "melee" || bot.job.archetype === "tank"
  const raider = bot.duty === "raid"
  // A defender fights what comes at its post and lets the rest of the field be.
  const post = bot.duty === "defend" ? dutyPoint(bot.map, bot.side, bot.duty, bot.field) : undefined
  // Where the team is going: the other base in KVM, the duty's point in Tierra Gorge and Flavius.
  const goal = !objectives ? bot.enemyBase
    : post ?? (bot.duty === "hold" && !bot.field.flag ? dutyPoint(bot.map, bot.side, bot.duty, bot.field)
      : nearestSighting(sightingsFor(bot.map, bot.side), here, now) ?? dutyPoint(bot.map, bot.side, bot.duty, bot.field))
  // A raider runs past the fight in the middle (Tierra Gorge's only open way between the camps leads by the
  // flag) and turns on an enemy in its way only near the other camp, where its defenders stand.
  const raidReach = raider && goal && distance(here, goal) <= 25 ? raiderReach : 0
  const context = combatContext(now, here)
  const sides = {
    camp: bot.camp, camps: bot.camps, teamHealth: bot.teamHealth, teamPositions: bot.teamPositions, side: bot.side,
    field: bot.field, duty: bot.duty, reach: raider ? raidReach : post ? defenderReach : Infinity, around: post,
  }
  const seen = battleView(context, sides)
  if (bot.side) noteSightings(sightingsFor(bot.map, bot.side), seen, now)
  // The team's called target (or the bot's own pick, for a front line or an assassin); with no enemy player in
  // reach, the other camp's object (Tierra Gorge, Flavius).
  const focusId = teamFocus(team, seen, {
    now, picks: bot.independentFocus ? "own" : playbook.picks, prey: playbook.prey, melee, dangers: bot.dangers, range: raider ? raidReach : 14, previous: bot.focus,
  }) ?? objectiveFocus(seen, { map: bot.map, side: bot.side, state: bot.field })
  if (focusId !== bot.focus?.id) bot.focus = focusId === undefined ? undefined : { id: focusId, until: now + between(3000, 6000, bot.random) }
  // Raiders, defenders and the main body each form up among themselves; a player's duty is unknown, and a
  // player is taken for one of the main body.
  const party = duty => (duty === "raid" || duty === "defend" ? duty : "body")
  const shape = teamShape(seen, playbook.line, { with: member => party(team.duties.get(member.name)) === party(bot.duty) })
  const advancing = !shape.enemy && marchIndependently(bot.march, { front: shape.front, goal, now, patience: bot.marchPatience })
  const spot = raider || advancing || (post && distance(here, post) > defenderReach) ? undefined
    : battleSpot({ line: playbook.line, reach: playbook.reach, front: shape.front, enemy: shape.enemy, goal, self: here, home: bot.ownBase, slot: shape.slot, slots: shape.slots })
  const rear = battleSpot({ line: "back", reach: 10, front: shape.front, enemy: shape.enemy, goal, self: here, home: bot.ownBase }) ?? bot.ownBase
  bot.spot = spot
  const view = { ...battleView(context, { ...sides, focus: focusId, spares: playbook.spares }), anchor: spot ?? rear }
  const enemies = [...view.units.values()].filter(unit => unit.player && !unit.dead && unit.position)
  const within = cells => enemies.filter(unit => distance(here, unit.position) <= cells)
  // A cast that lasts longer than this would likely be cut off, so the bot holds it (combat.mjs castWouldBreak).
  view.castWindowMs = castWindowMs(view, { now, lastHitAt: bot.lastHitAt })
  view.castTimes = bot.castTimes
  const exposed = view.castWindowMs < Infinity
  // Only the spells that hurt hard are stepped out of or kept clear of; Quagmire and the like are walked through.
  const hard = { soft: false }

  // A potion first.
  const survival = decideSurvival(view)
  if (survival) {
    executeAction(survival, now)
    return pause(300)
  }
  // Out of the other team's Storm Gust, Meteor Storm, LoV or Grand Cross BEFORE retreating or waiting on heals
  // so hurt bots never stand inside an active AoE while waiting at their healer.
  if (dangerAt(bot.dangers, here, now, 0, hard)) {
    const safe = escapeCell(bot.grid, here, bot.dangers, now, { towards: rear })
    if (safe) {
      executeAction({ type: "move", x: safe.x, y: safe.y }, now)
      return pause(between(320, 520, bot.random))
    }
  }
  // Hurt: back off to the team's healer (a healer to the rear of its team) until healed, then go back in.
  const health = bot.maxHp > 0 ? bot.hp / bot.maxHp : 1
  bot.backingOff = !raider && retreating(bot.backingOff, health, playbook.retreatAt, bot.map)
  const refuge = bot.backingOff && now >= bot.fallBackAfter ? refugeFor(view, playbook.line, rear) : undefined
  if (refuge) {
    if (!bot.fallingBack) bot.fallingBack = { at: now, from: here, since: now }
    else if ((now - bot.fallingBack.at > 4000 && distance(bot.fallingBack.from, here) < 2 && distance(here, refuge) > 2) || now - bot.fallingBack.since > 14000) {
      bot.fallingBack = undefined
      bot.fallBackAfter = now + 15000
    } else if (now - bot.fallingBack.at > 4000) bot.fallingBack = { ...bot.fallingBack, at: now, from: here }
    if (bot.fallingBack) {
      if (distance(here, refuge) > 2.5) {
        walkToward(refuge)
        return pause(between(400, 650, bot.random))
      }
      // Already near the healer: unstack if sharing a cell, heal if healer, or kite/counterattack threats in reach.
      const spread = unstackCell(bot.grid, here, view, bot.dangers, now, { towards: rear })
      if (spread) {
        executeAction({ type: "move", x: spread.x, y: spread.y }, now)
        return pause(between(350, 550, bot.random))
      }
      const nearThreat = within(playbook.line === "front" ? 2.5 : 4)
      if (playbook.line !== "front" && nearThreat.length) {
        const away = kiteCell(bot.grid, here, nearThreat, { anchor: rear, desired: playbook.reach })
        if (away) {
          executeAction({ type: "move", x: away.x, y: away.y }, now)
          return pause(between(350, 550, bot.random))
        }
      }
      const defensive = playbook.healsFirst
        ? decideAction(view)
        : (battleMove(view, playbook, { focus: focusId, team, lastMoves: bot.lastMoves })
          ?? (nearThreat.length ? decideAction(view) : undefined))
      if (defensive && defensive.type !== "move") {
        executeAction(defensive, now)
        if (defensive.type === "useSkill" || defensive.type === "useSkillAt") bot.lastMoves.set(defensive.skill, now)
      }
      return pause(between(450, 750, bot.random))
    }
  } else {
    bot.fallingBack = undefined
  }
  // After a death or at the start: gather with the respawn wave and put the buffs up before going in.
  const tactics = { focus: focusId, team, lastMoves: bot.lastMoves }
  if (now < bot.regroupUntil && !within(10).length) {
    const buff = nextBuff(view, playbook, { lastMoves: bot.lastMoves })
      ?? battleMove(view, { moves: playbook.moves.filter(move => move.on === "guard") }, tactics)
    if (buff) {
      executeAction(buff, now)
      bot.lastMoves.set(buff.skill, now)
      if (buff.guards) team.guarded.set(buff.targetId, now + buff.statusMs)
      return pause(between(600, 900, bot.random))
    }
    const wave = [...(view.party?.members.values() ?? [])].filter(member => (member.x || member.y) && !member.dead && distance(here, member) <= 6).length
    if (wave < 2) return pause(between(700, 1100, bot.random))
    bot.regroupUntil = 0
  }
  // A caster, archer or healer that an enemy reaches steps back towards its rows (a priest puts down Safety Wall).
  if (playbook.line !== "front" && within(2.5).length) {
    const wall = battleMove(view, { moves: playbook.moves.filter(move => move.if === "pressed") }, tactics)
    const away = wall ? undefined : kiteCell(bot.grid, here, within(4), { anchor: rear, desired: playbook.reach })
    if (wall || away) {
      executeAction(wall ?? { type: "move", x: away.x, y: away.y }, now)
      if (wall) bot.lastMoves.set(wall.skill, now)
      return pause(between(400, 650, bot.random))
    }
  }

  // A healer's heals and resurrections, then the job's buffs, openers and combos on players, then the class AI.
  const fighting = within(14).length > 0
  const action = (playbook.healsFirst ? decideAction(view) : undefined)
    ?? nextBuff(view, playbook, { fighting, lastMoves: bot.lastMoves })
    ?? battleMove(view, playbook, tactics)
    ?? (playbook.healsFirst ? undefined : decideAction(view))
  const target = action?.targetId !== undefined ? view.units.get(action.targetId) : undefined
  const intoDanger = (action?.type === "move" && dangerAt(bot.dangers, action, now, 0, hard))
    || (melee && target?.player && target.position && distance(here, target.position) > 2 && dangerAt(bot.dangers, target.position, now, 0, hard))
  const strays = playbook.line !== "front" && (
    (action?.type === "move" && (exposed || enemies.some(unit => distance(action, unit.position) < 4)))
    || (action?.type === "attack" && target?.player && target.position && distance(here, target.position) > (bot.job.archetype === "ranged" ? 9 : 2)))
  if (action && !intoDanger && !strays) {
    executeAction(action, now)
    if (action.type === "useSkill" || action.type === "useSkillAt") bot.lastMoves.set(action.skill, now)
    if (action.opens) noteOpened(team, action.targetId, now)
    if (action.guards) team.guarded.set(action.targetId, now + action.statusMs)
    if (action.area) noteArea(team, { skill: action.skill, x: action.x, y: action.y, now, castMs: 5000 })
    return pause(action.type === "useItem" ? 300 : between(420, 720, bot.random))
  }
  // When fighting, never stay stacked on the exact same tile as a teammate.
  if (fighting) {
    const spread = unstackCell(bot.grid, here, view, bot.dangers, now, { towards: playbook.line === "front" ? (target?.position ?? goal) : rear })
    if (spread) {
      executeAction({ type: "move", x: spread.x, y: spread.y }, now)
      return pause(between(350, 580, bot.random))
    }
  }
  // When the chosen move or melee target sat inside a hostile AoE, switch to a safe enemy or flank around it.
  if (intoDanger) {
    const safeEnemy = nearestEnemy(view, raider ? raiderReach : 16, { dangers: bot.dangers, now, avoidDanger: true })
    const flank = safeEnemy?.position ?? flankCell(bot.grid, here, target?.position ?? goal, bot.dangers, now, { towards: rear })
    if (flank && distance(here, flank) > 1.5) walkToward(flank)
    return pause(between(380, 620, bot.random))
  }
  const enemy = nearestEnemy(view, raider ? raiderReach : objectives ? 18 : 30, { dangers: bot.dangers, now, avoidDanger: melee })
    ?? nearestEnemy(view, raider ? raiderReach : objectives ? 18 : 30)
  if (playbook.line !== "front" && (spot || exposed || within(4).length)) {
    const threats = within(12)
    const cell = (exposed || within(4).length) && threats.length
      ? kiteCell(bot.grid, here, threats, { anchor: rear, desired: playbook.reach }) ?? openCellNear(bot.grid, rear, bot.dangers, now)
      : spot ? openCellNear(bot.grid, spot, bot.dangers, now) : undefined
    if (cell && distance(here, cell) > 1.5) walkToward(cell)
    return pause(between(450, 800, bot.random))
  }
  const marching = !enemy && playbook.line === "front" && (bot.duty === "attack" || bot.duty === "hold")
  if (marching && shape.rows > 10) {
    bot.waitingSince ||= now
    if (now - bot.waitingSince < bot.marchPatience) return pause(between(700, 1100, bot.random))
  } else {
    bot.waitingSince = 0
  }
  const to = enemy?.position ?? goal
  if (to) {
    const spread = enemy ? to : { x: to.x + bot.lane, y: to.y - bot.lane }
    const cell = isWalkable(bot.grid, spread.x, spread.y) && !dangerAt(bot.dangers, spread, now, 0, hard) ? spread : to
    if (distance(here, cell) > 2) walkToward(cell)
    else if (enemy && distance(here, enemy.position) <= 2 && !dangerAt(bot.dangers, enemy.position, now, 0, hard)) {
      executeAction({ type: "attack", targetId: enemy.id }, now)
    }
  }
  return pause(between(700, 1200, bot.random))
}
