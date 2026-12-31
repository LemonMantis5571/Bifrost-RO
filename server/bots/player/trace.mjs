// @ts-check
// What a bot writes down for the telemetry of a hunt (telemetry.mjs): what happened to it, what it did, and now and
// then its health and place. Nothing is written when no telemetry was asked for.
import { skills } from "../builds.mjs"
import { visibleMonsters } from "../combat.mjs"
import { distance, hasLineOfSight } from "../navigation.mjs"
import { stillness } from "../telemetry.mjs"
import { livePosition } from "./place.mjs"
import { combatContext } from "./actions.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Hunt telemetry for one packet (bots/telemetry.mjs). Each bot writes only what it did or suffered itself, so
 * a hit seen by ten bots is still one event; the MVP's own casts come from the leader's view alone.
 * @param {Bot} bot
 */
export function traceEvent(bot, event, now) {
  const { crew } = bot
  const who = bot.plan.name
  const mvp = crew.activeHunt.mvpGid
  switch (event.type) {
    case "attack":
      if (mvp !== undefined && event.source === bot.accountId && event.target === mvp) {
        crew.trace("dmg", who, { target: "mvp", skill: event.skill, amount: event.damage, critical: event.critical || undefined })
      } else if (mvp !== undefined && event.source === mvp && event.target === bot.accountId) {
        crew.trace("mvp.hit", who, { target: who, skill: event.skill, amount: event.damage })
      } else if (mvp !== undefined && event.target === mvp && bot.errand?.kind === "mvp" && event.source !== bot.accountId && !bot.party?.members.has(event.source)) {
        // A ground spell (Storm Gust, Meteor Storm, Lord of Vermilion) hits as the skill unit it made, not as the
        // caster, so the leader's view is where its damage is seen once; the report counts it as "area".
        // The MVP's own Heal (Baphomet's skill 28) comes as a hit on itself with a negative amount; it is a
        // heal, not damage, and the report adds it up apart.
        if (event.damage > 0) crew.trace("dmg", "area", { target: "mvp", skill: event.skill, amount: event.damage })
        else if (event.damage < 0) crew.trace("mvp.heal", who, { skill: event.skill, amount: -event.damage })
      }
      break
    case "cast":
      if (event.source === bot.accountId) crew.trace("cast", who, { skill: event.skill, duration: event.duration })
      if (mvp !== undefined && event.source === mvp && bot.errand?.kind === "mvp") {
        crew.trace("mvp.cast", who, { skill: event.skill, ground: !event.target || undefined, duration: event.duration, x: event.x, y: event.y, target: event.target ? bot.units.get(event.target)?.name || event.target : undefined })
      }
      break
    case "skillFailed":
      crew.trace("skill.fail", who, { skill: event.skill, cause: event.cause })
      break
    case "groundSkill":
      if (event.source === bot.accountId && event.skill === skills.gravitationField) crew.trace("anchor", who, { skill: event.skill, ms: 4000 + 1000 * (event.level || 5) })
      break
    case "vanish":
      if (event.id === bot.accountId && event.reason === 1) crew.trace("death", who, { map: bot.map, x: bot.position?.x, y: bot.position?.y })
      break
    case "revive":
      if (event.id === bot.accountId) crew.trace("revive", who, { map: bot.map })
      break
    case "mvp":
      crew.trace("mvp.exp", who, {})
      break
    case "itemAdded":
      crew.trace("loot", who, { item: event.item?.id, amount: event.item?.count })
      break
  }
}

/**
 * Hunt telemetry for an action the class AI chose, other than walking and waiting.
 * @param {Bot} bot
 */
export function traceAction(bot, action) {
  if (action.type === "move" || action.type === "waitDead") return
  const target = action.targetId === undefined ? undefined : action.targetId === bot.crew.activeHunt.mvpGid ? "mvp" : bot.units.get(action.targetId)?.name || bot.party?.members.get(action.targetId)?.name || undefined
  // How far the target or the spot is from where the bot stands, and whether a straight line reaches it: a
  // spell that never shows a cast bar was dropped by the server for one or the other (battle_check_range).
  const here = livePosition(bot, Date.now())
  const spot = action.x !== undefined ? action : action.targetId !== undefined && action.targetId !== bot.accountId ? bot.units.get(action.targetId)?.position : undefined
  const reach = here && spot ? { dist: Math.round(Math.max(Math.abs(spot.x - here.x), Math.abs(spot.y - here.y))), los: bot.grid ? hasLineOfSight(bot.grid, here, spot) : undefined } : {}
  bot.crew.trace("act", bot.plan.name, { action: action.type, skill: action.skill, level: action.level, target, tag: action.tag, item: action.itemId, ...reach })
}

/**
 * Every few seconds, while a hunt is on: this bot's vitals and place, and whether it has stood still too long
 * (a stuck walker) or trails its leader too far (a straggler). A bot is "stuck" only where it should be moving:
 * the leader on the march, a member more than twenty cells from the leader, or anyone dead-still on a walk.
 * @param {Bot} bot
 */
export function sample(bot, now) {
  const { crew } = bot
  if (!bot.position || bot.session.idle) return
  const who = bot.plan.name
  const here = livePosition(bot, now) ?? bot.position
  const fighting = crew.activeHunt.stage === "engage"
  if (now - bot.lastSampleAt >= (fighting ? 2000 : 5000)) {
    bot.lastSampleAt = now
    // opt1 (stone, frozen, stunned, asleep) and the turn's last branch say why a bot that did nothing stood by.
    crew.trace("vitals", who, { hp: bot.hp, maxHp: bot.maxHp, sp: bot.sp, maxSp: bot.maxSp, map: bot.map, x: Math.round(here.x), y: Math.round(here.y), dead: bot.dead || undefined, opt1: bot.opt1 || undefined, branch: bot.tickBranch || undefined })
  }
  const leaderBot = bot.errand?.kind === "mvp" ? bot : bot.errand?.leader
  // How long the leader has stood waiting for its squad in this hunt (hunt.end's `waitedMs`).
  if (leaderBot === bot) {
    if (crew.activeHunt.waiting && bot.lastWaitSample) crew.activeHunt.waitedMs = (crew.activeHunt.waitedMs ?? 0) + Math.min(5000, now - bot.lastWaitSample)
    bot.lastWaitSample = now
  }
  const leaderPos = leaderBot && leaderBot !== bot && leaderBot.map === bot.map ? livePosition(leaderBot, now) : undefined
  const away = leaderPos ? distance(here, leaderPos) : 0
  // A member a map behind its leader has somewhere to go as surely as one far behind on the same map: the
  // Dark Lord hunt lost Thorgrim for ten minutes on gef_fild05 without a word, because only same-map stalls counted.
  const elsewhere = Boolean(leaderBot && leaderBot !== bot && leaderBot.map !== bot.map)
  // A bot that attacked or cast in the last few seconds is fighting, not stuck.
  const busy = now - bot.lastActionAt < 5000
  const mustMove = !bot.dead && !bot.sitting && !busy && now >= bot.castingUntil && (leaderBot === bot ? ["travel", "search"].includes(crew.activeHunt.stage) && !crew.activeHunt.waiting : away > 14 || elsewhere)
  // Standing still counts only from when the bot was meant to move: a leader that looted or recovered for two
  // minutes has not been stuck for two minutes the moment it sets out.
  if (!mustMove) bot.stillFor = stillness()
  const stillMs = mustMove ? bot.stillFor(here, now) : 0
  if (!mustMove || stillMs === 0) bot.stuckMark = 12000
  else if (stillMs >= bot.stuckMark) {
    bot.stuckMark = stillMs * 3
    crew.trace("stuck", who, {
      ms: stillMs, map: bot.map, x: Math.round(here.x), y: Math.round(here.y),
      why: leaderBot === bot ? `leader in ${crew.activeHunt.stage}` : elsewhere ? `the leader is on ${leaderBot.map}` : `${Math.round(away)} cells from the leader`,
      // What the bot was trying when it stood still: the last branch of its turn (partyTick, travelStep).
      branch: bot.tickBranch, route: bot.routeNote, grid: bot.grid ? undefined : "not loaded",
      // For finding the cause: monsters close by, failed walks in a row, whether the last walk was confirmed.
      foes: visibleMonsters(combatContext(bot, now, here), 10).length, misses: bot.moveMisses, walking: bot.walkConfirmed || undefined, idleMs: bot.lastActionAt ? now - bot.lastActionAt : undefined,
    })
  }
  if (leaderBot && leaderBot !== bot && leaderPos && away > 20 && !bot.dead) {
    bot.lagSince ||= now
    if (now - bot.lagSince >= bot.lagMark) {
      bot.lagMark = (now - bot.lagSince) * 2
      crew.trace("lag", who, { away, ms: now - bot.lagSince })
    }
  } else {
    bot.lagSince = 0
    bot.lagMark = 20000
  }
}
