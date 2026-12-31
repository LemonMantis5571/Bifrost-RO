// @ts-check
// What a bot makes of each event of its session (client/map-events.mjs decodes them): it keeps what it was told and
// wakes when there is something to do at once.
import { isWalkableType } from "../../../client/formats/gat.mjs"
import { isMvpMob } from "../../../client/mvp.mjs"
import { mapProperty, nonStackableKinds } from "../../../client/state.mjs"
import { remember } from "../../world/life.mjs"
import { parseAdventureProgress } from "../adventures.mjs"
import { hasObjectives, isBattlegroundMap, noteAnnouncement, noteDanger } from "../battle.mjs"
import { noteGroundProtection } from "../biolab.mjs"
import { efst, emotes, huntZones, skills, wear } from "../builds.mjs"
import { careerJob, trainingGround } from "../careers.mjs"
import { missingItemCauses } from "../combat.mjs"
import { handleWorldTradeEvent } from "../companion.mjs"
import { marketEvent, purchaseReceipt } from "../market.mjs"
import { noteBossDanger } from "../mvps.mjs"
import {
  distance, facingAfter, isTowerMap, isWalkable, normalizeMapName, trackWalks, walkDurationMs,
} from "../navigation.mjs"
import { equipmentResult } from "../progression.mjs"
import { applyQuestEvent, sparedMonsters } from "../quests.mjs"
import { between, pick } from "../random.mjs"
import { noteDeath } from "../recovery.mjs"
import { isCastleMap } from "../siege.mjs"
import { lines, readableChat } from "../social.mjs"
import { workshopEvent } from "../workshop.mjs"
import { isEnemy, startActDelay } from "./actions.mjs"
import {
  greet, onGuildChat, onGuildInvite, onPartyChat, onPartyInvite, onPublicChat, onWhisper, partyLeader,
} from "./chat.mjs"
import { endErrand } from "./errands.mjs"
import { gearPlan } from "./gear.mjs"
import { resetGuild } from "./guild.mjs"
import { clearWalk, livePosition, onMapEntered, raiseWalls } from "./place.mjs"
import { questNews } from "./questing.mjs"
import {
  confirmMark, forgetStatuses, holdUntilRestocked, namedForTarget, restocked, setStatus, takeBackMark,
} from "./statuses.mjs"
import { traceEvent } from "./trace.mjs"
import { landingCell } from "./walking.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function hear(bot, event) {
  const { crew } = bot
  const now = Date.now()
  if (crew.telemetry && crew.activeHunt) traceEvent(bot, event, now)
  if (event.text?.includes?.("<ITEML>")) event = { ...event, text: readableChat(event.text, crew.combatData?.equipment?.items) }
  switch (event.type) {
    case "map":
      bot.accountId = event.accountId
      onMapEntered(bot, event.map, event.position)
      break
    case "changeMap":
      onMapEntered(bot, event.map, { x: event.x, y: event.y })
      break
    case "cellChange": {
      // A cell of an Ice Wall or of a castle's gate, as the wall rises and as it goes. A late one may still be
      // about the map before.
      if (normalizeMapName(event.map) !== bot.map) break
      const cell = `${event.x},${event.y}`
      if (isWalkableType(event.cellType)) bot.walls.delete(cell)
      else bot.walls.set(cell, event.cellType)
      // The cells of one wall come together, so the grids are made once for all of them.
      if (!bot.wallsDue) {
        bot.wallsDue = true
        queueMicrotask(() => {
          bot.wallsDue = false
          try {
            raiseWalls(bot)
          } catch (error) {
            crew.reportOnce("bot walls", error)
          }
        })
      }
      break
    }
    case "mapProperty":
      bot.siege = event.property === mapProperty.siege
      break
    case "camp":
      if (event.id === bot.accountId) bot.camp = event.camp
      if (event.camp) bot.camps.set(event.id, event.camp)
      else bot.camps.delete(event.id)
      break
    case "campHealth":
      bot.teamHealth.set(event.id, { hp: event.hp, maxHp: event.maxHp })
      break
    case "campPosition":
      if (event.position) bot.teamPositions.set(event.id, { position: event.position, job: event.job, name: event.name })
      else bot.teamPositions.delete(event.id)
      break
    case "battlegroundScore":
      if (isBattlegroundMap(bot.map)) crew.scoreNews(bot.map, event.lion, event.eagle)
      break
    case "battlegroundApplied":
      if (event.result === "accepted" || event.result === "duplicate") {
        if (bot.queue !== "waiting") crew.queuedFor(event.name)(bot.plan.name)
        bot.queue = "waiting"
        bot.queueSince = now
      } else {
        bot.queue = "idle"
        bot.assignment = undefined
        bot.nextQueueAt = now + 60000
        // "reconnect" is the queue saying a match is being called in just now; it is not worth a line.
        if (event.result !== "reconnect") crew.log(`${bot.plan.name} could not queue for ${event.name}: ${event.result}.`)
      }
      break
    case "battlegroundQueue":
      if (bot.plan.role === "battleground" && event.waiting > 0) {
        bot.session.battlegroundAnnounce("queue", event.name, event.waiting)
      }
      break
    case "battlegroundReady":
      if (bot.plan.role === "battleground") bot.session.battlegroundAnnounce("ready", event.name)
      // Accept the call to enter at a human pace, well inside rAthena's 20 seconds.
      bot.queue = "entering"
      crew.later(() => bot.session.battlegroundAnswer(true, event.name, event.lobby), between(800, 4000, bot.random))
      break
    case "battlegroundCancelled":
    case "battlegroundQueueEnded":
      if (!isBattlegroundMap(bot.map)) {
        bot.queue = "idle"
        bot.assignment = undefined
        // Leaving a queue keeps a character out of every queue for a minute (SC_ENTRY_QUEUE_APPLY_DELAY).
        const rest = bot.leavingSince ? between(70000, 120000, bot.random) : between(3000, 8000, bot.random)
        bot.leavingSince = 0
        bot.nextQueueAt = Math.max(bot.nextQueueAt, now + rest)
      }
      break
    case "selfWalk": {
      const from = event.from ?? livePosition(bot, now) ?? bot.position
      const to = event.position
      bot.walkFrom = from
      bot.walkTo = to
      bot.lastConfirmedFrom = from
      bot.walkStart = now
      bot.walkEnd = now + walkDurationMs(bot.grid, from, to, bot.speed)
      bot.walkConfirmed = true
      bot.pendingMoveAt = 0
      bot.moveMisses = 0
      bot.position = to
      bot.sitting = false
      bot.lastMoveAt = now
      break
    }
    case "stats":
      if (bot.plan.career) bot.training = { ...bot.training, ...event }
      break
    case "parameter":
      if (bot.plan.career) {
        if (event.values.jobLevel) bot.jobLevel = event.values.jobLevel
        bot.training = { ...bot.training, ...event.values }
      }
      if (event.values.speed !== undefined && event.values.speed > 0) bot.speed = event.values.speed
      if (event.values.hp !== undefined) bot.hp = event.values.hp
      if (event.values.maxHp !== undefined) bot.maxHp = event.values.maxHp
      if (event.values.sp !== undefined) bot.sp = event.values.sp
      if (event.values.maxSp !== undefined) bot.maxSp = event.values.maxSp
      if (event.values.zeny !== undefined) bot.zeny = event.values.zeny
      if (event.values.weight !== undefined) bot.weight = event.values.weight
      if (event.values.maxWeight !== undefined) bot.maxWeight = event.values.maxWeight
      // A bot grows as a player does (its hunts and quests give EXP): the roster keeps the level it has reached.
      if (event.values.baseLevel > 0 && bot.plan.role !== "battleground" && event.values.baseLevel !== bot.plan.level) {
        bot.plan.level = event.values.baseLevel
        if (bot.plan.career) bot.plan.home = trainingGround(bot.plan.level, huntZones)
        crew.saveSoon()
      }
      break
    case "quests":
    case "questHunts":
    case "questRemoved":
      applyQuestEvent(bot.questLog, event)
      bot.spared = sparedMonsters(bot.questLog)
      break
    case "recovery": {
      // A potion, Indulge or another heal shown to the player comes as the amount gained, with no new total
      // (client/state.mjs reads it the same way). A Professor whose SP was filled so still counted it low and
      // sent Indulge for minutes, which rAthena refuses without a word while SP is full.
      const limit = event.stat === "sp" ? bot.maxSp : bot.maxHp
      bot[event.stat] = Math.min(limit || Infinity, bot[event.stat] + Math.max(0, event.amount))
      break
    }
    case "spirits":
      if (event.id === bot.accountId) bot.spirits = event.count
      break
    case "look": {
      if (event.id !== bot.accountId) break
      const lookKeys = { 0: "job", 1: "hair", 2: "weapon", 3: "headBottom", 4: "headTop", 5: "headMid", 6: "hairColor", 7: "clothesColor", 8: "shield", 12: "robe" }
      const key = lookKeys[event.part]
      if (key) {
        bot.look[key] = event.value
        if (key === "weapon" && event.value2 !== undefined) bot.look.shield = event.value2
      }
      break
    }
    case "tradeRequest":
    case "tradeReply":
    case "tradeItem":
    case "tradeItemAck":
    case "tradeLocked":
    case "tradeCancelled":
    case "tradeDone":
      handleWorldTradeEvent(bot, event, now, partyLeader(bot))
      break
    case "makingResult":
    case "makableItems": workshopEvent(bot, event, now); break
    case "vendingSign":
    case "vendingSignGone":
    case "vendingBuyFailed":
    case "cartInfo":
    case "cartAdded":
    case "cartRemoved":
    case "cartOff":
    case "vendingSetup":
    case "vendingOpened":
    case "vendingResult":
    case "vendingSold":
    case "vendingList":
      marketEvent(bot, event, now, crew.quotes, () => gearPlan(bot)?.goals)
      break
    case "inventoryStart":
      if (event.inventory === 0) bot.inventory.clear()
      if (event.inventory === 1) bot.marketCart.clear()
      break
    case "inventoryItems":
      if(event.inventory===1)for(const item of event.items)bot.marketCart.set(item.index,{...item})
      if (event.inventory === 0) {
        for (const item of event.items) bot.inventory.set(item.index, { ...item })
        restocked(bot)
      }
      break
    case "itemAdded": {
      workshopEvent(bot, event, now)
      purchaseReceipt(bot, event.item, now)
      // The server sends how many were added: a stackable item joins its stack, as in the player's own
      // inventory (client/state.mjs), which keeps the count and the arrows worn in the ammunition slot.
      const known = bot.inventory.get(event.item.index)
      const stacks = known?.id === event.item.id && !nonStackableKinds.has(event.item.kind)
      bot.inventory.set(event.item.index, stacks ? { ...known, count: known.count + event.item.count } : { ...event.item })
      restocked(bot)
      break
    }
    case "itemUsed":
      if (event.user === bot.accountId && event.ok) {
        const entry = bot.inventory.get(event.index)
        if (entry) {
          entry.count = event.remaining
          if (entry.count <= 0) bot.inventory.delete(event.index)
        }
      }
      break
    case "itemRemoved": {
      const entry = bot.inventory.get(event.index)
      if (entry) {
        entry.count -= event.count
        if (entry.count <= 0) bot.inventory.delete(event.index)
      }
      break
    }
    case "smithResult":
    case "itemIdentified":
    case "cardCompounded":
      equipmentResult(bot.inventory, event)
      break
    case "equipResult":
      if (event.ok) {
        const entry = bot.inventory.get(event.index)
        if (entry) entry.equipped = event.location
      }
      break
    case "unequipResult":
      if (event.ok) {
        const entry = bot.inventory.get(event.index)
        if (entry) entry.equipped = 0
      }
      break
    case "ammoEquipped":
      for (const item of bot.inventory.values()) {
        if (item.location === 0x8000) item.equipped = item.index === event.index ? 0x8000 : 0
      }
      break
    case "skills":
      if (event.replace) bot.learnedSkills.clear()
      for (const sk of event.skills) {
        if (sk.level > 0) bot.learnedSkills.set(sk.id, sk.level)
      }
      break
    case "skillRemoved":
      bot.learnedSkills.delete(event.id)
      break
    case "itemSkill":
      // ZC_AUTORUN_SKILL: Delayconsume items (Butterfly Wing, Yggdrasil Leaf) AND SA_ABRACADABRA's rolled skills!
      // Target masks from rAthena skill.hpp (INF_*): 1 = Enemy, 2 = Ground, 4 = Self, 16 = Friend.
      if (event.skill) {
        const { id, level, kind } = event.skill
        if (kind & 4) {
          bot.session.useSkill(id, level, bot.accountId)
        } else if (kind & 16) {
          if (bot.pendingItemSkillTarget && now <= bot.pendingItemSkillTarget.expiresAt) {
            const targetId = bot.pendingItemSkillTarget.targetId
            bot.pendingItemSkillTarget = undefined
            bot.session.useSkill(id, level, targetId)
          } else {
            bot.session.useSkill(id, level, bot.accountId)
          }
        } else if (kind & 1) {
          // Enemy skill (e.g. SA_CLASSCHANGE turning a normal field mob into an MVP!): pick nearest living mob.
          const here = livePosition(bot, now) ?? bot.position
          const mobs = [...bot.units.values()]
            .filter(u => u.kind === 5 && !u.dead && u.position && (!here || distance(here, u.position) <= 14))
            .sort((a, b) => (isMvpMob(a.job) ? 1 : 0) - (isMvpMob(b.job) ? 1 : 0) || (here ? distance(here, a.position) - distance(here, b.position) : 0))
          const target = mobs[0]
          if (target) bot.session.useSkill(id, level, target.id)
        } else if (kind & 2) {
          // Ground skill (e.g. SA_SUMMONMONSTER, Storm Gust, Meteor Storm): cast on nearest mob or beside self.
          const here = livePosition(bot, now) ?? bot.position
          const mob = [...bot.units.values()]
            .filter(u => u.kind === 5 && !u.dead && u.position && (!here || distance(here, u.position) <= 12))
            .sort((a, b) => (here ? distance(here, a.position) - distance(here, b.position) : 0))[0]
          const cell = mob?.position ?? (here ? { x: Math.round(here.x) + 1, y: Math.round(here.y) } : undefined)
          if (cell) bot.session.useSkillAt(id, level, Math.round(cell.x), Math.round(cell.y))
        }
      }
      break
    case "warpList":
      if (event.maps?.includes("SavePoint")) {
        bot.session.selectWarp(event.skill, "SavePoint")
      }
      break
    case "skillCooldown":
      bot.cooldowns.set(event.skill, now + event.duration)
      break
    case "statusEffect":
      setStatus(bot, event.id, event.status, event.on, event.remaining)
      // A song can end early when SP runs out or the performer changes equipment.
      if (event.id === bot.accountId && event.status === efst.performing && !event.on) bot.performingUntil = 0
      break
    case "stateChange":
      if (event.id === bot.accountId) {
        bot.opt1 = event.opt1
        bot.opt2 = event.opt2
      } else {
        const unit = bot.units.get(event.id)
        if (unit) {
          unit.opt1 = event.opt1
          unit.opt2 = event.opt2
        }
      }
      break
    case "entity": {
      if (event.id === bot.accountId) break
      const pos = event.to ?? event.from
      const unit = trackWalks({
        id: event.id, kind: event.kind, job: event.job, speed: event.speed,
        name: event.name || bot.units.get(event.id)?.name || "",
        position: pos,
        hp: event.hp, maxHp: event.maxHp, dead: event.dead, sitting: event.sitting,
        opt1: event.opt1, opt2: event.opt2,
        // Which way it faces, for Back Stab (bots/combat.mjs decideMelee).
        facing: facingAfter(bot.units.get(event.id), event),
        // A player's guild, for telling friend from foe in the War of Emperium (bots/siege.mjs).
        guildId: event.guildId ?? bot.units.get(event.id)?.guildId,
      })
      // A unit that comes into sight walking is on its way from `from` to `to`.
      if (event.from && event.to && (event.from.x !== event.to.x || event.from.y !== event.to.y)) unit.walk = { from: event.from, to: event.to, at: now, speed: event.speed }
      bot.units.set(event.id, unit)
      if (event.kind === 5 && !event.dead && !bot.busyDialog && bot.plan.role !== "battleground" && now - bot.lastHuntWake >= 700) {
        bot.lastHuntWake = now
        bot.wake()
      }
      if (event.kind === 0) {
        const member = bot.party?.members.get(event.id)
        if (member) {
          member.dead = Boolean(event.dead)
          if (event.dead) member.hp = 0
          else if (event.hp > 0) member.hp = event.hp
          if (event.maxHp > 0) member.maxHp = event.maxHp
          if (pos) {
            member.x = pos.x
            member.y = pos.y
          }
        }
        if (event.name) greet(bot, event)
      }
      if (event.kind === 8 && bot.homun && bot.homun.gid === event.id && pos) {
        bot.homun.position = pos
      }
      if (event.kind === 5 && !event.dead && isMvpMob(event.job, event.maxHp) && bot.party && !crew.announcedMvps.has(event.id)) {
        crew.announcedMvps.add(event.id)
        if (crew.partyPacer.take(bot.plan.name)) {
          bot.session.emote(emotes.surprise)
          bot.partySay(pick(lines.mvpSpotted, bot.random))
        }
      }
      break
    }
    case "name": {
      const unit = bot.units.get(event.id)
      if (unit) unit.name = event.name
      break
    }
    case "turn": {
      const unit = bot.units.get(event.id)
      if (unit) unit.facing = event.direction
      break
    }
    case "health": {
      const unit = bot.units.get(event.id)
      if (unit) {
        unit.hp = event.hp
        unit.maxHp = event.maxHp
      }
      break
    }
    case "walk":
    case "stop":
    case "jump":
    case "fastMove": {
      if (event.id === bot.accountId) {
        clearWalk(bot, event.position)
      } else {
        const unit = bot.units.get(event.id)
        if (unit && (event.type === "walk" || event.type === "stop")) unit.facing = facingAfter(unit, event)
        if (unit && event.type === "walk" && event.from && event.position) unit.walk = { from: event.from, to: event.position, at: now, speed: unit.speed }
        else if (unit) unit.position = event.position
        const member = bot.party?.members.get(event.id)
        if (member && event.position) {
          member.x = event.position.x
          member.y = event.position.y
        }
        if (bot.homun && bot.homun.gid === event.id && event.position) {
          bot.homun.position = event.position
        }
      }
      break
    }
    case "cast": {
      const until = now + Math.max(400, event.duration || 800)
      if (event.source === bot.accountId) {
        if (event.skill === bot.pendingMark?.skill) confirmMark(bot)
        bot.castingUntil = until
        bot.castingSkill = event.skill
        bot.castTimes.set(event.skill, event.duration)
      } else {
        const unit = bot.units.get(event.source)
        if (unit) {
          unit.castingUntil = until
          unit.castingSkill = event.skill
        }
        // An enemy's casting circle on the ground: step out before the spell lands.
        if (!event.target && (isEnemy(bot, event.source) || unit?.kind === 5)) {
          noteDanger(bot.dangers, { ...event, now, castMs: event.duration || 0, seen: now + bot.reactionMs })
        }
        // A monster's own big spell (Baphomet's Earthquake, its Brandish Spear): step out while it casts.
        if (unit?.kind === 5 && unit.position) {
          const target = event.target === bot.accountId ? livePosition(bot, now) ?? bot.position : bot.units.get(event.target)?.position
          noteBossDanger(bot.dangers, { source: event.source, skill: event.skill, caster: unit.position, target, now, castMs: event.duration || 0, seen: now + bot.reactionMs })
        }
      }
      break
    }
    case "castCancel":
      if (event.id === bot.accountId) {
        bot.castingUntil = 0
        if (bot.lastSkillSent) crew.aid.failed(bot.party, bot.accountId, bot.lastSkillSent.skill, bot.lastSkillSent.targetId)
        // Something hit the bot: it holds its long casts until it is clear (combat.mjs castWouldBreak), so it
        // does not start the same one again at once from the same spot.
        bot.lastHitAt = now
        takeBackMark(bot)
      } else {
        const unit = bot.units.get(event.id)
        if (unit) unit.castingUntil = 0
      }
      break
    case "skillFailed":
      bot.castingUntil = 0
      if (event.skill === bot.pendingMark?.skill) takeBackMark(bot)
      if (event.skill === bot.lastSkillSent?.skill) crew.aid.failed(bot.party, bot.accountId, event.skill, bot.lastSkillSent?.targetId)
      if (bot.job.song && event.skill === bot.job.song) bot.performingUntil = 0
      // Raging Palm Strike is refused only without Explosion Spirits: whatever the bot thought, Fury is off.
      if (event.skill === skills.palmStrike) bot.statuses.get(bot.accountId)?.delete(efst.explosionSpirits)
      if (event.skill) {
        if (missingItemCauses.has(event.cause)) {
          holdUntilRestocked(bot, event.skill)
        } else if (event.skill === skills.resurrection && bot.lastSkillSent?.skill === skills.resurrection && now - bot.lastSkillSent.at < 3000) {
          // Mark only this target as briefly failed so the Priest rotates to other dead teammates or walks closer!
          bot.failedResTargets.set(bot.lastSkillSent.targetId, now + 6000)
          bot.cooldowns.set(event.skill, Math.max(bot.cooldowns.get(event.skill) ?? 0, now + 700))
        } else {
          // Short backoff on failed skill so a bot never freezes spamming a rejected weapon/catalyst/delay skill.
          bot.cooldowns.set(event.skill, Math.max(bot.cooldowns.get(event.skill) ?? 0, now + (event.cause === 0 ? 1200 : 4500)))
        }
      }
      break
    case "actionFailure":
      // 0 is rAthena's ARROWFAIL_NO_AMMO (clif_arrow_fail): nothing in the ammunition slot, sent for a shot or,
      // as its cast ends, for a skill that shoots. A player puts on another kind of arrow it carries; with none
      // left, the skill waits until the bot is restocked.
      if (event.reason === 0) {
        // The skill whose cast just ended, or one without a cast bar (Arrow Shower) sent a moment ago.
        const sent = bot.lastSkillSent
        const casting = sent && ((bot.castingUntil && now <= bot.castingUntil + 1000) || now - sent.at < 500) ? sent.skill : undefined
        bot.castingUntil = 0
        const spare = [...bot.inventory.values()].find(item => item.location === wear.arrow && !item.equipped && item.count > 0)
        if (spare) bot.session.equip(spare.index, wear.arrow)
        else if (casting) holdUntilRestocked(bot, casting)
      }
      break
    case "skillEffect":
    case "groundSkill":
      if (bot.life && event.source !== bot.accountId && event.target === bot.accountId && event.skill === skills.resurrection) {
        const helper = bot.party?.members.get(event.source)
        if (helper) remember(bot.life, { kind: "rescued", who: helper.name, map: bot.map }, now)
      }
      // A Safety Wall or Pneuma that landed keeps its whole time, whoever cast it.
      if (event.type === "groundSkill" && (event.skill === skills.safetyWall || event.skill === skills.pneuma)) {
        noteGroundProtection(crew.groundCellsFor(bot.map), { kind: event.skill === skills.pneuma ? "pneuma" : "sw", x: event.x, y: event.y, now })
      }
      if (event.source === bot.accountId || namedForTarget(bot, event)) {
        const landing = landingCell(bot, event.skill, now)
        if (landing) bot.castingUntil = 0
        startActDelay(bot, event.skill, now)
        // The field lasts 4 s plus 1 s a level (skill_db HW_GRAVITATION Duration1); the bot casts level 5.
        if (event.type === "groundSkill" && event.skill === skills.gravitationField) bot.anchoredUntil = now + 4000 + 1000 * (event.level || 5)
        if (event.skill === bot.pendingMark?.skill) confirmMark(bot, true)
        // Amplify Magic Power is consumed on the next offensive spell cast.
        if (landing && event.skill !== skills.magicPower) bot.statuses.get(bot.accountId)?.delete(efst.magicPower)
      } else {
        const unit = bot.units.get(event.source)
        if (unit) unit.castingUntil = 0
        if (event.type === "groundSkill" && (isEnemy(bot, event.source) || unit?.kind === 5)) {
          noteDanger(bot.dangers, { ...event, now, seen: now + bot.reactionMs })
        }
      }
      break
    case "attack": {
      if (event.source === bot.accountId && event.skill) {
        const landing = landingCell(bot, event.skill, now)
        if (landing) bot.castingUntil = 0
        startActDelay(bot, event.skill, now)
        if (event.skill === bot.pendingMark?.skill) confirmMark(bot, true)
        if (landing && event.skill !== skills.magicPower) bot.statuses.get(bot.accountId)?.delete(efst.magicPower)
        // Asura Strike spends Explosion Spirits (rAthena's MO_EXTREMITYFIST ends SC_EXPLOSIONSPIRITS). A bot that
        // still counted Fury as on asked for Raging Palm Strike, which needs it, and was refused again and again.
        if (event.skill === skills.asuraStrike) bot.statuses.get(bot.accountId)?.delete(efst.explosionSpirits)
      }
      if (event.target === bot.accountId && event.source !== bot.accountId) {
        bot.lastHitAt = now
        // Damage taken ends the bot's own Gravitation Field and frees it (rAthena status.cpp, status_damage).
        if (event.damage > 0) bot.anchoredUntil = 0
        // Taking damage mid-walk triggers rAthena's damageMotion hitlock (~550ms without Endure); extend walkEnd
        // so the bot does not assume it arrived early and fire an out-of-range (>17-step) next leg.
        if (bot.walkConfirmed && now < bot.walkEnd && !bot.statuses.get(bot.accountId)?.has(efst.endure)) {
          bot.walkEnd = Math.min(now + 4500, bot.walkEnd + 550)
        }
      }
      const attacker = bot.units.get(event.source)
      if (bot.life && attacker?.kind === 0 && attacker.name && event.target === bot.accountId && event.damage > 0 && isCastleMap(bot.map)) {
        remember(bot.life, { kind: "rival", who: attacker.name, map: bot.map }, now)
      }
      // Whom each monster, or in a battleground each enemy player, is hitting, so tanks can peel it off.
      if ((attacker?.kind === 5 || isEnemy(bot, event.source)) && event.target) bot.aggroTargets.set(event.source, event.target)
      break
    }
    case "vanish":
      if (event.id === bot.accountId) {
        if (event.reason === 1) {
          bot.dead = true
          bot.deadSince = now
          bot.performingUntil = 0
          if (crew.activeHunt) bot.huntDeaths = { hunt: crew.activeHunt.id, count: (bot.huntDeaths?.hunt === crew.activeHunt.id ? bot.huntDeaths.count : 0) + 1 }
          if(bot.life)remember(bot.life,{kind:"died",map:bot.map},now)
          bot.deaths = noteDeath(bot.deaths, bot.map, now)
        }
      } else {
        const unit = bot.units.get(event.id)
        const member = bot.party?.members.get(event.id)
        // The MVP a squad hunts left this bot's view: 1 means it died, anything else that it went out of sight
        // or teleported (mvpTick tells a kill from a loss by this).
        if (crew.activeHunt && event.id === crew.activeHunt.mvpGid && !crew.activeHunt.gone && bot.errand?.kind === "mvp") crew.activeHunt.gone = { reason: event.reason, at: now }
        // A camp's object that fell is no longer worth walking to.
        if (event.reason === 1 && bot.side) crew.sightingsFor(bot.map, bot.side).delete(event.id)
        if (bot.homun && event.id === bot.homun.gid) {
          if (event.reason === 1) {
            bot.homun.alive = false
            bot.homun.hp = 0
            bot.homun.target = undefined
          } else {
            bot.homun.position = undefined
          }
        }
        if (event.reason === 1 && (unit?.kind === 0 || member)) {
          // Keep dead player/party state on BOTH unit and party member so Priests know where to Resurrect them
          // even if the corpse briefly leaves the 14-cell view radius!
          if (unit) {
            unit.dead = true
            unit.hp = 0
          }
          if (member) {
            member.dead = true
            member.hp = 0
            if (unit?.position) {
              member.x = unit.position.x
              member.y = unit.position.y
            }
          }
        } else {
          bot.units.delete(event.id)
          forgetStatuses(bot, event.id, now)
          bot.aggroTargets.delete(event.id)
          if (bot.target === event.id) bot.target = undefined
          if (bot.homun?.target === event.id) bot.homun.target = undefined
        }
      }
      break
    case "revive":
      if (event.id === bot.accountId) {
        bot.dead = false
        bot.recoverUntil = now + 12000
        bot.deadSince = 0
      } else {
        const unit = bot.units.get(event.id)
        if (unit) unit.dead = false
        const member = bot.party?.members.get(event.id)
        if (member) member.dead = false
        bot.failedResTargets.delete(event.id)
      }
      break
    case "posture":
      if (event.id === bot.accountId) bot.sitting = event.sitting
      else {
        const unit = bot.units.get(event.id)
        if (unit) unit.sitting = event.sitting
      }
      break
    case "groundItem":
      bot.groundItems.set(event.id, event)
      break
    case "groundItemGone":
      bot.groundItems.delete(event.id)
      bot.lootAttempts.delete(event.id)
      break
    case "mvp":
      if (bot.party && crew.partyPacer.take(bot.plan.name)) {
        bot.session.emote(emotes.gg)
        bot.partySay(pick(lines.mvpDown, bot.random))
      }
      break
    case "party": {
      const prevLeader = partyLeader(bot)
      const prev = bot.party?.members ?? new Map()
      const members = new Map()
      for (const m of event.members) {
        const old = prev.get(m.accountId)
        const nextMap = normalizeMapName(m.map)
        const sameMap = old && old.map === nextMap
        members.set(m.accountId, {
          ...old,
          ...m,
          map: nextMap,
          dead: sameMap ? Boolean(old.dead) : false,
          x: m.x ?? (sameMap ? old.x : 0),
          y: m.y ?? (sameMap ? old.y : 0),
        })
      }
      const wasInParty = Boolean(bot.party)
      bot.party = { name: event.name, members }
      const nextLeader = partyLeader(bot)
      if (!wasInParty || prevLeader?.map !== nextLeader?.map) bot.wake()
      // rAthena keeps a party over a sign-out: a hunting party of bots that a stopped host left behind is
      // left at sign-in. A party with a player in it is kept, online or not.
      if (!wasInParty && !bot.errand && bot.plan.role !== "battleground" && [...members.values()].every(m => crew.names.has(m.name))) {
        crew.later(() => {
          if (bot.party?.name === event.name && !bot.errand && [...bot.party.members.values()].every(m => crew.names.has(m.name))) bot.session.partyLeave()
        }, between(2000, 5000, bot.random))
      }
      break
    }
    case "partyMember": {
      const prevLeader = partyLeader(bot)
      if (!bot.party) bot.party = { name: event.name, members: new Map() }
      const m = event.member
      const old = bot.party.members.get(m.accountId)
      const nextMap = normalizeMapName(m.map)
      const sameMap = old && old.map === nextMap
      bot.party.members.set(m.accountId, {
        ...old,
        ...m,
        map: nextMap,
        dead: sameMap ? Boolean(old.dead) : false,
        x: m.x || m.y ? m.x : (sameMap ? (old.x ?? 0) : 0),
        y: m.x || m.y ? m.y : (sameMap ? (old.y ?? 0) : 0),
      })
      const nextLeader = partyLeader(bot)
      if (prevLeader?.map !== nextLeader?.map) bot.wake()
      break
    }
    case "instanceQueue":
      if (bot.party && /Endless Tower/i.test(event.name || "")) {
        bot.wantTower = true
        bot.wake()
      }
      break
    case "instanceInfo":
      if (bot.party && /Endless Tower/i.test(event.name || "")) {
        bot.wantTower = true
        bot.portalRequested = true
        bot.wake()
      }
      break
    case "instanceNotify":
      if (event.kind === 1 || event.kind === 2) {
        bot.wantTower = false
        bot.portalRequested = false
      }
      break
    case "partyHealth": {
      const member = bot.party?.members.get(event.accountId)
      if (member) {
        member.hp = event.hp
        member.maxHp = event.maxHp
        if (event.maxHp > 0) member.dead = event.hp === 0
      }
      const unit = bot.units.get(event.accountId)
      if (unit) {
        unit.hp = event.hp
        unit.maxHp = event.maxHp
        if (event.maxHp > 0) unit.dead = event.hp === 0
      }
      if (event.hp > 0) bot.failedResTargets.delete(event.accountId)
      break
    }
    // Sent for a member out of sight too, whom nothing else tells of falling or getting up.
    case "partyAlive": {
      const member = bot.party?.members.get(event.accountId)
      if (!member) break
      member.dead = event.dead
      if (event.dead) {
        member.hp = 0
        // Death ends every buff a bot casts on others (status_change_clear), which is told only to who sees it.
        bot.statuses.delete(event.accountId)
      } else {
        // Its health follows in a packet of its own; a 0 kept until then would count it as fallen (partyAllies).
        if (member.hp === 0) Object.assign(member, { hp: undefined, maxHp: undefined })
        bot.failedResTargets.delete(event.accountId)
      }
      break
    }
    case "partyJobLevel": {
      const member = bot.party?.members.get(event.accountId)
      if (member) Object.assign(member, { job: event.job, level: event.level })
      break
    }
    case "homunInfo": {
      const prev = bot.homun
      bot.homun = {
        gid: prev?.gid,
        position: prev?.position,
        skills: prev?.skills ?? new Map(),
        lastSkillAt: prev?.lastSkillAt ?? 0,
        lastAttackAt: prev?.lastAttackAt ?? 0,
        lastFollowAt: prev?.lastFollowAt ?? 0,
        lastBuffAt: prev?.lastBuffAt ?? 0,
        lastBloodlustAt: prev?.lastBloodlustAt ?? 0,
        target: prev?.target,
        name: event.name,
        vaporized: event.vaporized,
        alive: event.alive,
        level: event.level,
        hunger: event.hunger,
        intimacy: event.intimacy,
        hp: event.hp,
        maxHp: event.maxHp,
        sp: event.sp,
        maxSp: event.maxSp,
      }
      break
    }
    case "homunParam":
      if (bot.homun) {
        if (event.stat === 5) {
          bot.homun.hp = event.value
          bot.homun.alive = event.value > 0
        } else if (event.stat === 6) bot.homun.maxHp = event.value
        else if (event.stat === 7) bot.homun.sp = event.value
        else if (event.stat === 8) bot.homun.maxSp = event.value
      }
      break
    case "homunState":
      if (event.kind === 0 && event.gid) {
        if (!bot.homun) {
          bot.homun = {
            gid: event.gid, alive: true, vaporized: false, hp: 1, maxHp: 1, sp: 0, maxSp: 0,
            skills: new Map(), lastSkillAt: 0, lastAttackAt: 0, lastFollowAt: 0, lastBuffAt: 0, lastBloodlustAt: 0,
          }
        } else {
          bot.homun.gid = event.gid
        }
        const unit = bot.units.get(event.gid)
        if (unit?.position) bot.homun.position = unit.position
      }
      break
    case "homunSkills":
      if (!bot.homun) {
        bot.homun = {
          alive: true, vaporized: false, hp: 1, maxHp: 1, sp: 0, maxSp: 0,
          skills: new Map(), lastSkillAt: 0, lastAttackAt: 0, lastFollowAt: 0, lastBuffAt: 0, lastBloodlustAt: 0,
        }
      }
      bot.homun.skills = new Map()
      for (const sk of event.skills) {
        if (sk.level > 0) bot.homun.skills.set(sk.id, sk.level)
      }
      break
    case "partyPosition": {
      const member = bot.party?.members.get(event.accountId)
      if (member) {
        member.x = event.x
        member.y = event.y
      }
      break
    }
    case "partyLeave":
      if (event.accountId === bot.accountId) {
        bot.party = undefined
        bot.partyOrder = "follow"
        bot.stance = "balanced"
        bot.wantTower = false
        bot.portalRequested = false
        if (bot.errand?.kind === "member") endErrand(bot)
      } else {
        bot.party?.members.delete(event.accountId)
      }
      break
    case "guildChat":
      onGuildChat(bot, event)
      break
    case "guildInvite":
      onGuildInvite(bot, event)
      break
    case "guildInfo":
    case "guildBelong":
      if (bot.guildId !== (event.guildId || 0)) resetGuild(bot)
      bot.guildId = event.guildId || 0
      bot.guildName = event.name
      bot.guildMaster = event.masterCharId === bot.session.characterId || event.master === true
      // The emblem's version: 0 until the master sets one (bots/guilds.mjs gives a bot guild its own).
      if (event.emblem !== undefined) bot.guildEmblem = event.emblem
      break
    case "guildRelations":
      bot.guildAllies = new Set(event.relations.filter(entry => entry.relation === 0).map(entry => entry.guildId))
      break
    case "guildRelationRemoved":
      bot.guildAllies.delete(event.guildId)
      bot.guildRivals?.delete(event.guildId)
      break
    case "guildBroken":
    case "guildLeave":
      // guildLeave names the character that left or was expelled; guildBroken is the whole guild gone.
      if ((event.type === "guildBroken" && event.result === 0) || event.charId === bot.session.characterId) {
        resetGuild(bot)
      }
      break
    case "partyInvite":
      onPartyInvite(bot, event)
      break
    case "partyChat":
      onPartyChat(bot, event)
      break
    case "whisper":
      onWhisper(bot, event)
      break
    case "chat":
      if (!event.self) onPublicChat(bot, event)
      break
    case "message": {
      if (event.channel === "system" && event.text === "Wait for your party leader to open this challenge.") bot.hallUnavailable = true
      const career = bot.plan.career && event.channel === "system" && /^bifrost:career (\d+) (\d+) (\d+)$/.exec(event.text)
      if (career) {
        bot.job = careerJob(bot.plan, Number(career[1]), bot.job)
        bot.look.job = bot.job.id
        bot.plan.level = Number(career[2])
        bot.jobLevel = Number(career[3])
        bot.plan.home = trainingGround(bot.plan.level, huntZones)
        questNews(bot, "became a " + bot.job.name + ".")
        crew.saveSoon()
        break
      }
      const progress = parseAdventureProgress(event.text)
      if (progress) {
        bot.adventureProgress = progress
        bot.adventureCheckedAt = Date.now()
        break
      }
    }
      // Flavius tells the map when a Crystal loses its Guardians and when a round ends.
      if (bot.plan.role === "battleground" && hasObjectives(bot.map) && noteAnnouncement(bot.field, event.text)) {
        bot.longWalk = undefined
        break
      }
      if (isTowerMap(bot.map) && /All Monsters on the .* Level have been defeated/i.test(event.text)) {
        bot.floorCleared = true
        bot.wake()
        if (bot.party && crew.partyPacer.take(bot.plan.name)) {
          bot.session.emote(emotes.ok)
          bot.partySay(pick(lines.floorClear, bot.random))
        }
      }
      break
    case "attackOutOfRange":
      // The server does not walk a character into range: the client does, then asks again.
      if (bot.target) {
        const walkable = /** @type {(...cell: number[]) => boolean} */ ((x, y) => isWalkable(bot.grid, x, y))
        const cell = crew.approachCell(event.position, event.targetPosition, event.range, walkable)
        bot.session.move(cell.x, cell.y)
        crew.later(() => bot.target && bot.session.attack(bot.target), 650)
      }
      break
    case "error":
      // While it signs in, whoever asked for the sign-in reports it, once for all the bots of an outage. A restart
      // of the game server ends every bot's game at the same moment, which is one line for a crowd too.
      if (crew.stopping || bot.entering) break
      if (crew.quiet) crew.reportOnce("signed out", event.message)
      else crew.log(`${bot.plan.name}: ${event.message}`)
      break
  }
  if (bot.busyDialog && (event.type === "npcSay" || event.type === "npcNext" || event.type === "npcMenu" || event.type === "npcInput" || event.type === "npcClose" || event.type === "map" || event.type === "changeMap")) {
    bot.npcQueue.push(event)
    bot.npcWake?.()
  } else if (!bot.busyDialog && event.type === "npcClose" && bot.touchedNpc !== event.id) {
    // A close with no dialogue before it: rAthena's script end command sends one to the attached player
    // (script.cpp BUILDIN_FUNC(end)), so every kill that runs Bifrost's OnNPCKillEvent scripts (Rested EXP,
    // the Bounty Board) sends two. No window is open, so there is nothing to answer.
  } else if (!bot.busyDialog && (event.type === "npcSay" || event.type === "npcNext" || event.type === "npcMenu" || event.type === "npcClose")) {
    // A dialogue the bot did not open: an NPC that speaks to whoever walks by (an OnTouch area). rAthena
    // refuses every walk while it is open (pc_cant_act checks npc_id), and Geffen's Continental Messenger
    // (128,90, three cells around) held one bot after another for a minute on the way north. Read it through
    // and close it, as a player clicks past it.
    if (bot.touchedNpc !== event.id) {
      bot.touchedNpc = event.id
      if (crew.activeHunt) crew.trace("npc.touch", bot.plan.name, { map: bot.map, npc: bot.units.get(event.id)?.name ?? event.id })
    }
    const id = event.id
    if (event.type === "npcSay") {
      // Only marks the dialogue as open; its next, menu or close answer it.
    } else if (event.type === "npcNext") crew.later(() => bot.session.npcContinue(id), between(250, 600, bot.random))
    else if (event.type === "npcMenu") {
      bot.session.npcSelect(id, 255)
      bot.touchedNpc = undefined
    } else {
      bot.session.npcCancel(id)
      bot.touchedNpc = undefined
    }
  }
  if (crew.guilds && (event.type.startsWith("guild") || event.type === "message")) crew.guilds.onEvent(bot, event)
  for (const waiter of [...bot.waiters]) waiter(event)
}
