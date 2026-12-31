// @ts-check
// What a bot does with its hands: it carries out what the class brains (../combat.mjs, ../playbooks.mjs) decide, from
// the picture of the fight it gives them, looks after its homunculus, picks up loot and talks to NPCs.
import { isBattlegroundMap } from "../battle.mjs"
import { noteGroundProtection } from "../biolab.mjs"
import { emotes, skills, wear } from "../builds.mjs"
import { afterCastDelays, decideHomunculus, reuseDelays } from "../combat.mjs"
import { talkNpc } from "../dialogue.mjs"
import { distance } from "../navigation.mjs"
import { pick } from "../random.mjs"
import { siegeEnemy, siegeView } from "../siege.mjs"
import { lines } from "../social.mjs"
import { openBuffOrder } from "./help.mjs"
import { livePosition } from "./place.mjs"
import { markBuff } from "./statuses.mjs"
import { traceAction } from "./trace.mjs"
import { face, walkToward } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Executes a single tactical action produced by `decideAction()`.
 * @param {Bot} bot
 */
export function executeAction(bot, action, now) {
  const { crew } = bot
  if (!action) return false
  if (bot.plan.career && (action.type === "useSkill" || action.type === "useSkillAt")) {
    const learned = bot.learnedSkills.get(action.skill)
    if (!learned) return false
    action = { ...action, level: Math.min(action.level, learned) }
  }
  if (crew.telemetry && crew.activeHunt) traceAction(bot, action)
  switch (action.type) {
    case "wait":
    case "waitDead":
      return true
    case "autoRevive":
      bot.session.autoRevive()
      crew.aid.sent(bot.party, bot.accountId, action, now)
      if (action.emote !== undefined) crew.later(() => bot.session.emote(action.emote), 400)
      bot.lastActionAt = now
      return true
    case "respawn":
      bot.session.respawn()
      bot.lastActionAt = now
      return true
    case "useItem":
      bot.session.use(action.index)
      bot.lastItemAt = now
      if (action.urgent && bot.party && crew.partyPacer.take(bot.plan.name)) {
        bot.session.emote(emotes.sweat)
        bot.partySay(pick(lines.lowHp, bot.random))
      }
      return true
    case "useItemOn":
      if (bot.sitting) bot.session.sit(false)
      bot.pendingItemSkillTarget = { targetId: action.targetId, expiresAt: now + 3500 }
      bot.session.use(action.index)
      crew.aid.sent(bot.party, bot.accountId, action, now)
      bot.lastItemAt = now
      bot.lastActionAt = now
      if (action.callout === "resurrecting" && bot.party && crew.partyPacer.take(bot.plan.name)) {
        bot.partySay(pick(lines.resurrecting, bot.random).replace("%s", action.targetName || "teammate"))
      }
      return true
    case "equip":
      if (action.location === wear.arrow) bot.nextAmmoAt = now + 1500
      bot.session.equip(action.index, action.location)
      bot.lastActionAt = now
      return true
    case "move":
      if (bot.opt1 === 1 || bot.opt1 === 2 || bot.opt1 === 3 || bot.opt1 === 4 || bot.opt1 === 6) return true
      // rAthena moves no one who is casting or held by Gravitation Field (unit_can_move); wait for it to end.
      if (now < bot.castingUntil) return true
      if (bot.sitting) bot.session.sit(false)
      if (bot.walkConfirmed && bot.walkTo && now < bot.walkEnd - 250 && distance(bot.walkTo, action) <= 2) {
        return true
      }
      bot.walkConfirmed = false
      bot.pendingMoveAt = now
      bot.session.move(action.x, action.y)
      bot.lastMoveAt = now
      return true
    case "useSkill": {
      if (bot.sitting) bot.session.sit(false)
      const unit = bot.units.get(action.targetId)
      if (unit?.position) face(bot, unit.position)
      bot.session.useSkill(action.skill, action.level, action.targetId)
      crew.aid.sent(bot.party, bot.accountId, action, now)
      bot.lastSkillSent = { skill: action.skill, targetId: action.targetId, at: now }
      const reuse = reuseDelays.get(action.skill)
      if (reuse) bot.cooldowns.set(action.skill, Math.max(bot.cooldowns.get(action.skill) ?? 0, now + reuse))
      bot.lastActionAt = now
      if (action.tracksStatus !== undefined || action.ordered) markBuff(bot, action)
      if (action.ordered && action.tag === "song") bot.encoreUntil = now + 60000
      if (action.tag === "magnificat") bot.lastMagniAt = now
      if (action.tag === "lex") bot.lastLexAt = now
      if (action.tag === "exhale") bot.lastExhaleAt = now
      if (action.tag === "song") {
        bot.lastSongAt = now
        bot.performingUntil = now + 180000
      }
      if (action.tag === "cancelSong") bot.performingUntil = 0
      if (action.tag === "dispell") bot.lastDispellAt = now
      if (action.tag === "spiderWeb") bot.lastWebAt = now
      if (action.tag === "joke") bot.lastJokeAt = now
      if (action.tag === "memorize") bot.lastMemorizeAt = now
      if (action.tag === "gloria") bot.lastGloriaAt = now
      if (action.tag === "pressure") bot.lastPressureAt = now
      if (action.tag === "grandCross") bot.lastGrandCrossAt = now
      if (action.tag === "headCrush") bot.lastHeadCrushAt = now
      if (action.tag === "pitcher") bot.lastPitcherAt = now
      if (action.tag === "coat") bot.lastCoatAt = now
      if (action.tag === "aoe") bot.aoeCycle++
      if (action.callout === "resurrecting" && bot.party && crew.partyPacer.take(bot.plan.name)) {
        bot.partySay(pick(lines.resurrecting, bot.random).replace("%s", action.targetName || "teammate"))
      }
      return true
    }
    case "useSkillAt": {
      if (action.skill === skills.bodyRelocation) {
        // The last Snap left the bot where it stood (the server would not move it there): leave Snap alone
        // for a while instead of trying it every turn.
        const tried = bot.snapTried
        if (tried && now - tried.at < 6000 && bot.position && distance(tried.from, bot.position) < 1) {
          bot.cooldowns.set(action.skill, now + 10000)
          bot.snapTried = undefined
          return false
        }
        if (bot.position) bot.snapTried = { at: now, from: { ...bot.position } }
      }
      if (bot.sitting) bot.session.sit(false)
      face(bot, action)
      bot.session.useSkillAt(action.skill, action.level, action.x, action.y)
      bot.lastSkillSent = { skill: action.skill, at: now }
      bot.lastActionAt = now
      if (action.tag === "safetyWall" || action.skill === skills.safetyWall) {
        bot.lastSafetyWallAt = now
        noteGroundProtection(crew.groundCellsFor(bot.map), { kind: "sw", x: action.x, y: action.y, now, casting: true })
      }
      if (action.tag === "pneuma" || action.skill === skills.pneuma) {
        bot.lastPneumaAt = now
        noteGroundProtection(crew.groundCellsFor(bot.map), { kind: "pneuma", x: action.x, y: action.y, now, casting: true })
      }
      if (action.tag === "sanctuary") bot.lastSanctuaryAt = now
      if (action.tag === "lp") bot.lastLpAt = now
      if (action.tag === "quagmire") bot.lastQuagAt = now
      if (action.tag === "fogWall") bot.lastFogAt = now
      if (action.tag === "hammer") bot.lastHammerAt = now
      if (action.tag === "demo") bot.lastDemoAt = now
      if (action.tag === "pitcher") bot.lastPitcherAt = now
      if (action.tag === "aoe") bot.aoeCycle++
      return true
    }
    case "attack":
      if (bot.sitting) bot.session.sit(false)
      bot.target = action.targetId
      if (now - bot.lastAttack > 1800) {
        bot.session.attack(action.targetId)
        bot.lastAttack = now
      }
      bot.lastActionAt = now
      return true
  }
  return false
}

/**
 * The after-cast delay starts when the skill the bot last sent lands (rAthena skill_castend sets canact_tick).
 * @param {Bot} bot
 */
export function startActDelay(bot, skill, now) {
  const sent = bot.lastSkillSent
  const delay = afterCastDelays.get(skill)
  if (!delay || sent?.skill !== skill || bot.actDelayFor === sent.at || now - sent.at > 20000) return
  bot.actDelayFor = sent.at
  bot.actDelayUntil = now + delay
  if (bot.crew.activeHunt) bot.crew.trace("delay", bot.plan.name, { skill, ms: delay })
}

/**
 * Talks to an NPC, choosing from its menus what `matchers` match, in turn (../dialogue.mjs).
 * @param {Bot} bot
 * @param {number} npcId
 * @param {RegExp[]} [matchers]
 * @param {any} [options]
 */
export function talkTo(bot, npcId, matchers, options) {
  return talkNpc(bot, () => bot.crew.stopping, npcId, matchers, options)
}

/**
 * Runs the Alchemist/Creator's active Homunculus independently alongside the master's turn.
 * @param {Bot} bot
 */
export function tickHomunculus(bot, now, anchor) {
  if (!bot.job.homunculus || bot.dead || !bot.homun?.gid || !bot.homun.alive || bot.homun.vaporized) return
  const action = decideHomunculus(combatContext(bot, now, anchor))
  if (!action) return
  switch (action.type) {
    case "homunSkill":
      bot.session.useSkill(action.skill, action.level, action.targetId)
      bot.homun.lastSkillAt = now
      if (action.isBuff) bot.homun.lastBuffAt = now
      if (action.isBloodlust) bot.homun.lastBloodlustAt = now
      break
    case "homunAttack":
      bot.session.homunAttack(action.gid, action.targetId, true)
      bot.homun.lastAttackAt = now
      bot.homun.target = action.targetId
      break
    case "homunFollow":
      bot.session.homunFollow(action.gid)
      bot.homun.lastFollowAt = now
      bot.homun.target = undefined
      break
  }
}

/** @param {Bot} bot */
export function siegeAllies(bot) {
  return (bot.guildOrder?.automatic ? bot.crew.guilds?.alliesFor(bot.guildId) : undefined) ?? bot.guildAllies
}

/** @param {Bot} bot */
export function isEnemy(bot, id) {
  if (bot.siege && id !== bot.accountId) {
    return siegeEnemy(bot.units.get(id), { guildId: bot.guildId, allies: siegeAllies(bot), party: bot.party?.members })
  }
  if (!bot.camp || !isBattlegroundMap(bot.map)) return false
  const side = bot.camps.get(id)
  return Boolean(side) && side !== bot.camp
}

/** @param {Bot} bot */
export function combatContext(bot, now, anchor) {
  const { crew } = bot
  const livePos = livePosition(bot, now) ?? bot.position
  const ctx = {
    now,
    map: bot.map,
    // An MVP / Bio Lab / social event squad keeps off the map's portals when stepping in combat (walkGrid).
    grid: ["mvp", "biolab", "hocus", "branch"].includes(bot.errand?.kind)
      || (bot.errand?.kind === "member" && ["mvp", "biolab", "hocus", "branch"].includes(bot.errand.leader?.errand?.kind))
      ? bot.walkGrid ?? bot.grid : bot.grid,
    groundCells: crew.groundCellsFor(bot.map),
    damageRates: crew.combatData.rates,
    aid: crew.battleground ? undefined : crew.aid,
    holdPosition: bot.partyOrder !== "follow",
    nextAmmoAt: bot.nextAmmoAt,
    job: bot.job,
    anchor: anchor ?? livePos,
    stance: bot.stance,
    self: {
      accountId: bot.accountId,
      name: bot.plan.name,
      jobId: bot.job.id,
      position: livePos,
      hp: bot.hp,
      maxHp: bot.maxHp,
      sp: bot.sp,
      maxSp: bot.maxSp,
      spirits: bot.spirits,
      dead: bot.dead,
      opt1: bot.opt1,
      opt2: bot.opt2,
    },
    party: bot.party,
    units: bot.units,
    inventory: bot.inventory,
    learnedSkills: bot.companion?.settings?.disabledSkills?.length ? new Map([...bot.learnedSkills].filter(([id]) => !bot.companion.settings.disabledSkills.includes(id))) : bot.learnedSkills,
    companionDuty: bot.companion?.settings?.duty,
    healAt: (bot.companion?.settings?.healAt ?? 86) / 100,
    statuses: bot.statuses,
    cooldowns: bot.cooldowns,
    aggroTargets: bot.aggroTargets,
    failedResTargets: bot.failedResTargets,
    homun: bot.homun,
    homunReady: bot.enteredMapAt > 0 && now - bot.enteredMapAt > 4000,
    deadSince: bot.deadSince,
    lastItemAt: bot.lastItemAt,
    lastSafetyWallAt: bot.lastSafetyWallAt,
    lastPneumaAt: bot.lastPneumaAt,
    lastWebAt: bot.lastWebAt,
    lastSanctuaryAt: bot.lastSanctuaryAt,
    lastMagniAt: bot.lastMagniAt,
    lastLexAt: bot.lastLexAt,
    lastExhaleAt: bot.lastExhaleAt,
    lastLpAt: bot.lastLpAt,
    lastSongAt: bot.lastSongAt,
    performingUntil: bot.performingUntil,
    encoreUntil: bot.encoreUntil,
    actDelayUntil: bot.actDelayUntil,
    // A squad on the move leaves a High Wizard behind while its Gravitation Field holds it in place.
    mayAnchor: !crew.activeHunt || crew.activeHunt.stage === "engage",
    lastQuagAt: bot.lastQuagAt,
    lastFogAt: bot.lastFogAt,
    lastDispellAt: bot.lastDispellAt,
    lastJokeAt: bot.lastJokeAt,
    lastMemorizeAt: bot.lastMemorizeAt,
    lastGloriaAt: bot.lastGloriaAt,
    lastPressureAt: bot.lastPressureAt,
    lastGrandCrossAt: bot.lastGrandCrossAt,
    lastHeadCrushAt: bot.lastHeadCrushAt,
    lastHammerAt: bot.lastHammerAt,
    lastDemoAt: bot.lastDemoAt,
    lastPitcherAt: bot.lastPitcherAt,
    lastCoatAt: bot.lastCoatAt,
    aoeCycle: bot.aoeCycle,
    forceHeal: now < bot.forceHealUntil,
    forceRes: now < bot.forceResUntil,
    forceSp: now < bot.forceSpUntil,
    // A hunting quest (bots/quests.mjs): monsters it forbids, and while its hunt is on, the one it counts.
    spare: bot.spared.size ? bot.spared : undefined,
    quarry: ["quest", "adventure", "gear"].includes(bot.errand?.kind) && bot.errand.stage === "hunt" ? bot.errand.quarry : undefined,
  }
  ctx.buffOrder = openBuffOrder(bot, ctx)
  ctx.forceBuff = Boolean(ctx.buffOrder?.coats)
  // In a castle during the War of Emperium, other guilds are the enemy (bots/siege.mjs).
  return siegeView(ctx, { guildId: bot.guildId, allies: siegeAllies(bot), siege: bot.siege })
}

/**
 * Picks up a nearby ground item when safe and not in combat.
 * @param {Bot} bot
 */
export function maybeLoot(bot) {
  if (!bot.position || bot.groundItems.size === 0) return false
  const now = Date.now()
  const here = livePosition(bot, now)
  let best
  let bestScore = Infinity
  let bestDist = Infinity
  for (const drop of bot.groundItems.values()) {
    if ((bot.lootAttempts.get(drop.id)?.after ?? 0) > now) continue
    const d = distance(here, drop)
    // Prioritize cards (4001-4699) and rare drops over common trash, stretching search range to 10 cells.
    const itemId = drop.item ?? drop.nameId ?? 0
    const isCard = itemId >= 4001 && itemId <= 4699
    const maxRange = isCard ? 11 : 8
    if (d >= maxRange) continue
    const score = bot.errand?.target?.id === itemId ? d - 15 : isCard ? d - 6 : d
    if (score < bestScore) {
      best = drop
      bestScore = score
      bestDist = d
    }
  }
  if (!best) return false
  if (bestDist <= 2) {
    if (now - (bot.lastLootAt ?? 0) >= 800) {
      if (bot.sitting) bot.session.sit(false)
      bot.session.pickUp(best.id)
      bot.lastLootAt = now
      const bestItemId = best.item ?? best.nameId ?? 0
      if (bestItemId >= 4001 && bestItemId <= 4699 && bot.random() < 0.6 && bot.crew.pacerFor(bot.map).take(bot.plan.name)) {
        bot.session.emote(emotes.surprise)
        bot.say(pick(lines.huntRareDrop, bot.random))
      }
      const attempts = (bot.lootAttempts.get(best.id)?.count ?? 0) + 1
      // Another player's drop may still be protected. Try other work before coming back to it.
      bot.lootAttempts.set(best.id, { count: attempts % 4, after: now + (attempts >= 4 ? 10000 : 800) })
    }
    // Keep the drop until ZC_ITEM_DISAPPEAR confirms pickup; a request can be refused while walking.
    return true
  }
  walkToward(bot, best)
  return true
}
