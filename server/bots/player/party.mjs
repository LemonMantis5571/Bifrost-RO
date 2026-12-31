// @ts-check
// A bot's turn in a party: following a player and fighting beside them, leading a hunting party of bots, or being a
// member of one.
import { isMvpMob } from "../../../client/mvp.mjs"
import { remember } from "../../world/life.mjs"
import { fitsLevel, huntZones, levelOf, skills } from "../builds.mjs"
import { decideAction, decideSurvival, regroupAfterDefeat, visibleMonsters } from "../combat.mjs"
import { partyName, potionCount } from "../errands.mjs"
import { decideHocusMemberAction } from "../events.mjs"
import {
  canReach, distance, findNamedNpc, findReachablePortal, formationSpot, isTowerMap, normalizeMapName, towerGateFor,
} from "../navigation.mjs"
import { between, pick } from "../random.mjs"
import { lines } from "../social.mjs"
import { battleLine, expeditionGround, levelingParty, squadAction } from "../squads.mjs"
import { npcSprites, worldCostsFrom } from "../travel.mjs"
import { combatContext, executeAction, maybeLoot, talkTo, tickHomunculus } from "./actions.mjs"
import { partyLeader } from "./chat.mjs"
import { defendOnTheWay, endErrand, isFree } from "./errands.mjs"
import { livePosition } from "./place.mjs"
import { needsMapTravel, travelStep, travelToLeader } from "./travelling.mjs"
import { dodgeArea, escapeWhenCornered, intoArea, walkRandom, walkToward } from "./walking.mjs"
import { questNews } from "./questing.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/**
 * Whether this bot may put a hunting party together now: one party at a time per town, a few in the world.
 * @param {Bot} bot
 */
export function mayLeadParty(bot) {
  const { crew } = bot
  if (!isFree(bot) || bot.plan.role === "hunter" || bot.plan.role === "buffer" || bot.party || !bot.position) return false
  if (crew.population.count("party") >= Math.max(1, Math.floor(crew.bots.length / 40)) || crew.population.activeOnMap("party", bot.map)) return false
  return levelingCandidates(bot).length >= 2
}

/** @param {Bot} bot */
export function levelingCandidates(bot) {
  return bot.crew.population.onMap(bot.map).filter(other => other !== bot && isFree(other) && other.plan.role !== "buffer"
    && Math.abs(other.plan.level - bot.plan.level) <= 15 && potionCount(other.inventory) >= 10)
}

/**
 * The bots of this bot's hunting party that are still with it.
 * @param {Bot} bot
 */
export function companionsAbout(bot) {
  const errand = bot.errand
  return (errand?.members ?? []).filter(other => other.errand?.kind === "member" && other.errand.leader === bot)
}

/**
 * Whether a member of this bot's party is still on another map or far behind, and has not been for long.
 * @param {Bot} bot
 */
export function partyLagging(bot, now) {
  const here = livePosition(bot, now)
  // An MVP squad of ten spreads out as it fights its way along; a member twenty cells off swinging at a
  // monster is with the squad. Twelve cells held the leader in gl_step for most of twelve minutes, waiting on
  // one member or another a few cells too far. Its members start catching up from eighteen (partyTick).
  const far = ["mvp", "biolab", "hocus", "branch"].includes(bot.errand.kind) ? 20 : 12
  const behind = companionsAbout(bot).some(other => !other.dead && !(bot.crew.activeHunt && other.sittingOut === bot.crew.activeHunt.id && other.map !== bot.map) && (other.map !== bot.map || !other.position || distance(livePosition(other, now), here) > far))
  if (!behind) {
    bot.errand.waitSince = 0
    return false
  }
  bot.errand.waitSince ||= now
  // A minute is long enough for a party near town: whoever is still behind follows the party's leader on its
  // own (partyTick). An MVP squad waits three: on a long march (Prontera to the Glast Heim churchyard is a
  // dozen maps) a member left a map behind walks the rest alone and dies on the way. And it waits again after
  // a minute on the move, or a maze sweep strings the squad out across every room.
  if (bot.errand.kind === "mvp") {
    if (now - bot.errand.waitSince >= 240000) bot.errand.waitSince = now
    return now - bot.errand.waitSince < 180000
  }
  return now - bot.errand.waitSince < 60000
}

/**
 * Leads a hunting party of bots: asks two or three free bots nearby along (a healer and a front line first),
 * makes the party, walks it to a hunting ground near town, hunts there a while and brings it back.
 * @param {Bot} bot
 */
export async function leadPartyTick(bot, now) {
  const { crew } = bot
  const errand = bot.errand
  const town = normalizeMapName(bot.plan.home?.map)
  if (now - errand.since > 40 * 60000 && errand.stage !== "back" && errand.stage !== "disband") errand.stage = "back"
  switch (errand.stage) {
    case "recruit": {
      const chosen = levelingParty(bot, levelingCandidates(bot), 2 + Math.floor(bot.random() * 2))
      // Ground the party's weakest can hold: monsters not far above its level (world.mjs fitsLevel).
      const weakest = Math.min(levelOf(bot.plan), ...chosen.map(other => levelOf(other.plan)))
      const cost = worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 7 })
      const grounds = huntZones.filter(zone => fitsLevel(zone.map, weakest)).map(zone => ({ ...zone, cost: cost(zone.map) }))
      const ground = expeditionGround([bot, ...chosen], grounds, bot.random)
      if (!chosen.length || !ground) return endErrand(bot)
      errand.ground = ground
      errand.name = partyName(bot.plan.name, bot.random)
      errand.members = chosen
      for (const other of errand.members) {
        other.errand = { kind: "member", party: errand.name, leader: bot, since: now }
        other.invitedTo = errand.name
        other.route = undefined
        other.townGoal = undefined
        if (other.sitting) other.session.sit(false)
      }
      const named = errand.members.map(other => other.plan.name)
      const who = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0]
      bot.say(pick(lines.partyRecruit, bot.random).replace("%s", crew.mapName(ground.map)).replace("%n", who))
      const created = bot.until(event => event.type === "partyCreated", "the new party", 8000).catch(() => undefined)
      bot.session.partyCreate(errand.name)
      errand.stage = "create"
      const result = await created
      // 0 is made; anything else (the name taken, already in a party) gives the hunt up.
      if (result?.result !== 0) return endErrand(bot)
      errand.stage = "invite"
      return bot.pause(between(1200, 2500, bot.random))
    }
    case "create":
      return bot.pause(500)
    case "invite":
      for (const other of companionsAbout(bot)) {
        bot.session.partyInvite(other.plan.name)
        await bot.pause(between(600, 1400, bot.random))
      }
      errand.stage = "gather"
      errand.stageAt = Date.now()
      return bot.pause(1500)
    case "gather": {
      const companions = companionsAbout(bot)
      const joined = companions.filter(other => other.party?.name === errand.name)
      if (joined.length < companions.length && now - errand.stageAt < 20000) return bot.pause(800)
      if (!joined.length) return endErrand(bot)
      for (const other of companions) if (!joined.includes(other)) endErrand(other)
      errand.members = joined
      bot.session.partyOption({ expShare: true, itemPickup: true, itemShare: true })
      questNews(bot, "formed a leveling party for " + crew.mapName(errand.ground.map) + " with " + joined.map(other => other.plan.name).join(", ") + ".")
      const voice = pick(joined, bot.random)
      crew.later(() => voice.say(pick(lines.partyAccept, voice.random)), between(800, 2000, bot.random))
      crew.later(() => bot.errand === errand && bot.say(pick(lines.partyOff, bot.random).replace("%s", crew.mapName(errand.ground.map))), between(3000, 4500, bot.random))
      errand.stage = "out"
      return bot.pause(4500)
    }
    case "out":
    case "back": {
      const goal = errand.stage === "out" ? errand.ground.map : town
      if (bot.dead) return bot.pause(1000)
      if (bot.map === goal) {
        if (errand.stage === "out") {
          errand.stage = "hunt"
          for (const member of companionsAbout(bot)) {
            if (member.map !== bot.map || !member.life || !bot.life) continue
            remember(bot.life, { kind: "expedition", who: member.plan.name, map: bot.map }, now)
            remember(member.life, { kind: "expedition", who: bot.plan.name, map: bot.map }, now)
          }
          errand.huntUntil ||= now + between(6 * 60000, 12 * 60000, bot.random)
        } else {
          // Home: the thanks wait for the party to come in (a Butterfly Wing is quicker for some than others).
          if (partyLagging(bot, now)) return bot.pause(1500)
          errand.stage = "disband"
          errand.stageAt = now
          bot.say(pick(lines.partyThanks, bot.random))
        }
        return bot.pause(800)
      }
      if (defendOnTheWay(bot, now)) return bot.pause(600)
      if (partyLagging(bot, now)) return bot.pause(1200)
      if (await travelStep(bot, goal, now)) return bot.pause(between(700, 1000, bot.random))
      // No way there after all: home again, or straight to the end when home itself cannot be reached.
      if (errand.stage === "out") errand.stage = "back"
      else return endErrand(bot)
      return bot.pause(800)
    }
    case "hunt": {
      const ground = errand.ground
      if (bot.dead) errand.died = true
      // The party is gone, or the leader died and is back at its save point: the hunt is over. Off the ground
      // any other way (a step onto the field's exit in a fight), it leads the party back in.
      if (bot.map !== ground.map || !companionsAbout(bot).length) {
        // A party pulled out three times gives that ground up and goes home.
        const pulledOut = !errand.died && companionsAbout(bot).length && ++errand.reentries <= 3
        errand.stage = pulledOut ? "out" : "back"
        errand.died = false
        errand.settled = false
        errand.settleTries = 0
        return bot.pause(800)
      }
      const heavy = bot.maxWeight > 0 && bot.weight / bot.maxWeight >= 0.45
      if (now >= errand.huntUntil || heavy || potionCount(bot.inventory) < 10) {
        bot.say(pick(lines.partyReturn, bot.random))
        errand.stage = "back"
        return bot.pause(1500)
      }
      const anchor = { x: ground.x, y: ground.y }
      // In from the edge first: a party arrives beside the field's exit, and the server walks a bot that
      // attacks straight to its target, over the exit if that is the way. Only what attacks it is fought.
      const here = livePosition(bot, now)
      if (!errand.settled) {
        if (distance(here, anchor) <= 10 || ++errand.settleTries > 60) errand.settled = true
        else {
          if (defendOnTheWay(bot, now)) return bot.pause(600)
          if (partyLagging(bot, now)) return bot.pause(1000)
          if (!walkToward(bot, anchor)) errand.settled = true
          return bot.pause(between(700, 1000, bot.random))
        }
      }
      tickHomunculus(bot, now, anchor)
      if (now < bot.castingUntil) return bot.pause(300)
      const action = decideAction(combatContext(bot, now, anchor))
      if (action) {
        executeAction(bot, action, now)
        return bot.pause(action.type === "useItem" ? 350 : between(600, 1000, bot.random))
      }
      if (maybeLoot(bot)) return bot.pause(800)
      if (partyLagging(bot, now)) return bot.pause(1000)
      if (bot.maxSp > 0 && bot.sp / bot.maxSp < 0.4 && !bot.sitting) {
        bot.session.sit(true)
        await bot.pause(between(4000, 7000, bot.random))
        if (!crew.stopping) bot.session.sit(false)
        return
      }
      walkRandom(bot, bot.random() < 0.6 ? anchor : bot.position, Math.min(14, ground.radius ?? 14))
      if (bot.random() < 0.05 && crew.pacerFor(bot.map).take(bot.plan.name)) bot.say(pick(lines.partyHunt, bot.random))
      return bot.pause(between(2500, 4500, bot.random))
    }
    case "disband":
      if (now - errand.stageAt > 4000) return endErrand(bot)
      return bot.pause(1000)
  }
  return bot.pause(800)
}

/**
 * A bot in a hunting party led by another bot: it follows and fights as in a player's party (partyTick).
 * @param {Bot} bot
 */
export async function memberTick(bot, now) {
  const { crew } = bot
  const errand = bot.errand
  const lead = errand.leader.errand
  if (!["party", "mvp", "biolab", "hocus", "branch"].includes(lead?.kind) || lead.name !== errand.party || lead.stage === "disband") return endErrand(bot)
  if (bot.party?.name !== errand.party) {
    // Still waiting for the invitation.
    if (now - errand.since > 30000) return endErrand(bot)
    return bot.pause(600)
  }
  // An MVP squad picks up what the MVP dropped, once it is dead.
  if (lead.kind === "mvp" && lead.stage === "loot" && !bot.dead && maybeLoot(bot)) return bot.pause(800)
  // During a Hocus Pocus rolling phase on the event field, Tanks lure & hold live bait mobs at the Professor's
  // feet for SA_CLASSCHANGE while Bard/Dancer keep Bragi/SFY up and DPS hold fire until an MVP spawns!
  if (lead.kind === "hocus" && lead.stage === "roll" && !bot.dead && bot.map === errand.leader.map && bot.position && errand.leader.position) {
    const leaderPos = livePosition(errand.leader, now) ?? errand.leader.position
    const ctx = combatContext(bot, now, leaderPos)
    const survival = decideSurvival(ctx)
    if (survival && survival.type !== "waitDead") {
      executeAction(bot, survival, now)
      return bot.pause(survival.type === "useItem" ? 300 : 650)
    }
    const mobs = visibleMonsters(ctx, 28)
    const hocusAction = decideHocusMemberAction(ctx, {
      leaderPos,
      mobs,
      isTank: bot.job.archetype === "tank",
      random: bot.random,
    })
    if (hocusAction) {
      if (hocusAction.type !== "wait") executeAction(bot, hocusAction, now)
      return bot.pause(hocusAction.type === "wait" ? 900 : between(600, 950, bot.random))
    }
  }
  // A healer that died twice in this hunt and is back in town sits the rest of it out: walking alone through
  // the Prontera maze to the squad, Ragnhild died there three times in five minutes. It rejoins for the next.
  if (lead.kind === "mvp" && crew.activeHunt && bot.job.archetype === "support" && !bot.dead
    && (bot.huntDeaths?.hunt === crew.activeHunt.id ? bot.huntDeaths.count : 0) >= 2 && bot.map !== errand.leader.map) {
    if (bot.sittingOut !== crew.activeHunt.id) {
      bot.sittingOut = crew.activeHunt.id
      crew.trace("sitout", bot.plan.name, { map: bot.map, deaths: bot.huntDeaths.count })
    }
    if (!bot.sitting) bot.session.sit(true)
    return bot.pause(2000)
  }
  return partyTick(bot)
}

/**
 * One responsive tick (~400ms) while in Party Mode (Endless Tower, MVP hunting, or dungeon co-op).
 * @param {Bot} bot
 */
export async function partyTick(bot) {
  const now = Date.now()
  if (!bot.position) return bot.pause(500)

  const leader = partyLeader(bot)
  const leaderUnit = leader ? bot.units.get(leader.accountId) : undefined
  // In a squad led by a bot, the leader's own place: what a player's party map shows every second. The party
  // packets this bot holds went stale when the leader hopped a warp in the Prontera maze, and Leif2 stood
  // "beside" a leader 128 cells away.
  const leaderBot = bot.errand?.kind === "member" ? bot.errand.leader : undefined
  const leaderPos = leaderBot && leaderBot.map === bot.map && leader?.accountId === leaderBot.accountId
    ? livePosition(leaderBot, now) ?? leaderBot.position
    : leader && leader.map === bot.map
      ? (leaderUnit?.position ?? (leader.x || leader.y ? { x: leader.x, y: leader.y } : undefined))
      : undefined

  // Pinned: hit in the last moments with a monster at arm's reach. Each hit stops a walk (rAthena's damage
  // motion), so a bot that only walks on is held in place until it dies: Bjorn and Ingrid in the Prontera maze,
  // walking after their leader through a dozen monsters without striking back. A pinned bot fights first.
  // A healer has nothing to strike back with: standing to fight, it only drinks potions until they run out
  // (Ragnhild, alone in a maze room with nine monsters). It keeps walking to the squad instead.
  const pinned = !bot.dead && bot.job.archetype !== "support" && now - bot.lastHitAt < 2500
    && visibleMonsters(combatContext(bot, now, bot.position), 2).length > 0
  if (escapeWhenCornered(bot, now)) return bot.pause(700)

  if (!bot.dead && now < bot.recoverUntil) {
    if (now < bot.castingUntil) return bot.pause(250)
    const recovery = regroupAfterDefeat(combatContext(bot, now, bot.position), bot.recoverUntil)
    if (recovery) {
      executeAction(bot, recovery, now)
      return bot.pause(400)
    }
    bot.recoverUntil = 0
  }

  // Priority 1: Rejoin the party leader when on another map (or entering Endless Tower from `e_tower`).
  // Run survival checks (potions / respawn if dead) first, then travel immediately instead of stalling on local mobs/buffs.
  if (!pinned && needsMapTravel(bot, leader, now)) {
    const survival = decideSurvival({ ...combatContext(bot, now, bot.position), traveling: true })
    if (survival) {
      executeAction(bot, survival, now)
      return bot.pause(survival.type === "useItem" ? 300 : 750)
    }
    if (bot.dead) return bot.pause(900)
    bot.tickBranch = "travel"
    if (await travelToLeader(bot, leader, now)) return bot.pause(650)
    bot.tickBranch = "travel: nothing to do"
  }

  // Priority 2: Inside Endless Tower when the leader already crossed into the next room/floor, head straight
  // through this room's exit gate (even if the gate is outside the 14-cell client view radius!).
  const leaderFarRoom = Boolean(isTowerMap(bot.map) && leaderPos && bot.grid && !canReach(bot.grid, bot.position, leaderPos, 3500))
  if (leaderFarRoom) {
    const survival = decideSurvival(combatContext(bot, now, bot.position))
    if (survival) {
      executeAction(bot, survival, now)
      return bot.pause(survival.type === "useItem" ? 300 : 750)
    }
    if (bot.dead) return bot.pause(900)
    const portal = findReachablePortal(bot.grid, bot.position, bot.units.values(), 60)
    const gatePos = portal?.position ?? towerGateFor(bot.map, bot.grid, bot.position)
    if (gatePos && walkToward(bot, gatePos, { exact: true })) return bot.pause(600)
  }

  // Priority 2.5: Catch up to a far-away party leader on the same map instead of stalling on corridor trash mobs.
  // Hysteresis (enter >18 cells, finish <=10 cells) keeps bots moving smoothly around dungeon mazes like ama_dun03,
  // while still letting them finish an MVP fight already happening beside them.
  const here = livePosition(bot, now) ?? bot.position
  const awayToLeader = leaderPos ? distance(here, leaderPos) : 0
  const mvpRightHere = !bot.dead && [...bot.units.values()].some(
    u => u.kind === 5 && !u.dead && u.position && isMvpMob(u.job, u.maxHp) && distance(here, u.position) <= 13,
  )
  if (!leaderPos || bot.partyOrder !== "follow" || awayToLeader <= 10 || (mvpRightHere && awayToLeader <= 26)) {
    bot.catchingUp = false
  } else if (awayToLeader > 18 && (!mvpRightHere || awayToLeader > 26)) {
    bot.catchingUp = true
  }
  if (bot.catchingUp && leaderPos && !pinned) {
    const survival = decideSurvival({ ...combatContext(bot, now, here), traveling: true })
    if (survival) {
      executeAction(bot, survival, now)
      return bot.pause(survival.type === "useItem" ? 300 : 750)
    }
    if (bot.dead) return bot.pause(900)
    // Cancel an active Bard/Dancer song so movement speed returns to normal while catching up.
    if (bot.performingUntil && now < bot.performingUntil && now - bot.lastSongAt >= 5500
      && bot.learnedSkills.has(skills.adaptation) && now >= bot.castingUntil) {
      executeAction(bot, { type: "useSkill", skill: skills.adaptation, level: 1, targetId: bot.accountId, tag: "cancelSong" }, now)
      return bot.pause(400)
    }
    bot.tickBranch = "catch up"
    if (walkToward(bot, leaderPos)) return bot.pause(500)
    bot.tickBranch = "catch up: no walk"
  }

  // Priority 2.8: out of a monster's area spell while it is cast (Earthquake, Lord of Vermilion).
  if (dodgeArea(bot, now, here, leaderPos)) return bot.pause(between(300, 450, bot.random))

  // Priority 3: Survival, Homunculus, & class tactical AI (healing, res, buffs, kiting, spells, tanking).
  tickHomunculus(bot, now, leaderPos ?? bot.position)
  if (now >= bot.castingUntil) {
    // A pinned bot fights what holds it, wherever its leader is.
    const ctx = combatContext(bot, now, pinned ? here : leaderPos ?? bot.position)
    const action = squadAction(ctx, bot.crew.controls, now)
    if (action && intoArea(bot, action, now)) {
      bot.tickBranch = "hold: outside a monster's spell"
      return bot.pause(300)
    }
    if (action) {
      bot.tickBranch = `${pinned ? "pinned, " : ""}fight: ${action.type}`
      executeAction(bot, action, now)
      return bot.pause(action.type === "useItem" ? 300 : 450)
    }
  } else {
    return bot.pause(250)
  }

  if (bot.dead) return bot.pause(1000)

  // Inside Endless Tower: step through the unlocked floor gate once the room is cleared or commanded.
  if (isTowerMap(bot.map)) {
    const roomMobs = visibleMonsters(combatContext(bot, now, bot.position), 22)
    if ((bot.floorCleared || bot.portalRequested) && roomMobs.length === 0) {
      if (bot.map === "5@tower" && bot.portalRequested) {
        const crystalSpot = { x: 106, y: 109 }
        const crystal = findNamedNpc(bot.units.values(), {
          sprites: [npcSprites.invisibleNpc],
          namePattern: /lucid crystal/i,
          near: crystalSpot,
          maxDist: 4,
        })
        if (distance(bot.position, crystalSpot) > 5) {
          walkToward(bot, crystalSpot)
          return bot.pause(650)
        }
        if (crystal && now >= bot.nextNpcAttemptAt) {
          bot.nextNpcAttemptAt = now + 4000
          await talkTo(bot, crystal.id, [])
          bot.portalRequested = false
          return bot.pause(800)
        }
      }
      const portal = findReachablePortal(bot.grid, bot.position, bot.units.values(), 60)
      const gatePos = portal?.position ?? towerGateFor(bot.map, bot.grid, bot.position)
      if (gatePos && walkToward(bot, gatePos, { exact: true })) return bot.pause(600)
    }
  }

  // Recruited companions have their own rest thresholds. Ordinary party members who sat
  // for SP can finish recovering even when their leader never takes another step.
  if (!bot.companion?.settings && bot.partyOrder !== "sit" && bot.sitting && bot.maxSp > 0 && bot.sp / bot.maxSp >= 0.9) {
    bot.session.sit(false)
    return bot.pause(300)
  }
  // Told to sit, it sits back down whenever nothing else needs doing, until told to stand or follow.
  if (bot.partyOrder === "sit") {
    if (!bot.sitting) bot.session.sit(true)
    return bot.pause(1000)
  }
  if (bot.partyOrder === "stay") {
    if (!bot.companion?.settings && !bot.sitting && bot.maxSp > 0 && bot.sp / bot.maxSp < 0.85) bot.session.sit(true)
    return bot.pause(1000)
  }

  // Follow the leader in a natural non-overlapping formation when on the same map & room.
  bot.tickBranch = leaderPos ? "follow" : leader?.map === bot.map ? "idle: the leader's place is unknown" : "idle"
  if (leaderPos && now - bot.lastMoveAt > 900) {
    const away = distance(here, leaderPos)
    const leash = bot.job.archetype === "tank" ? 4.5 : bot.job.archetype === "support" ? 5 : 6.5
    if (away > leash) {
      // Walk straight to the leader until close so random formation cells don't thrash longWalk around walls.
      let spot = leaderPos
      if (away <= 12) {
        const occupied = [...bot.party.members.values()]
          .filter(m => m.accountId !== bot.accountId && m.map === bot.map)
          .map(m => bot.units.get(m.accountId)?.position ?? { x: m.x, y: m.y })
        const threat = visibleMonsters(combatContext(bot, now, leaderPos), 14)[0]
        const line = threat && battleLine(bot.walkGrid ?? bot.grid, leaderPos, threat.position, bot.job.archetype, occupied)
        spot = line ?? formationSpot(bot.walkGrid ?? bot.grid, leaderPos, bot.job.archetype, occupied, bot.random) ?? leaderPos
      }
      walkToward(bot, spot)
      return bot.pause(650)
    }
    // When standing quietly beside the leader with low SP, sit for a moment like a real player.
    if (!bot.companion?.settings && bot.maxSp > 0 && bot.sp / bot.maxSp < 0.65 && !bot.sitting && visibleMonsters(combatContext(bot, now, bot.position), 14).length === 0) {
      bot.session.sit(true)
      return bot.pause(1200)
    }
  }

  return bot.pause(450)
}
