// @ts-check
// What a bot hears of itself: where it is, its numbers, skills, statuses and quests, and its homunculus.
import { isWalkableType } from "../../../../client/formats/gat.mjs"
import { isMvpMob } from "../../../../client/mvp.mjs"
import { efst, huntZones } from "../../builds.mjs"
import { trainingGround } from "../../careers.mjs"
import { distance, normalizeMapName, walkDurationMs } from "../../navigation.mjs"
import { applyQuestEvent, sparedMonsters } from "../../quests.mjs"
import { livePosition, onMapEntered, raiseWalls } from "../place.mjs"
import { setStatus } from "../statuses.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function questChange(bot, event) {
  applyQuestEvent(bot.questLog, event)
  bot.spared = sparedMonsters(bot.questLog)
}

/** @type {import("../../bot.mjs").Hears} */
export const own = {
  map(bot, event) {
    bot.accountId = event.accountId
    onMapEntered(bot, event.map, event.position)
  },
  changeMap(bot, event) {
    onMapEntered(bot, event.map, { x: event.x, y: event.y })
  },
  cellChange(bot, event) {
    const { crew } = bot
    // A cell of an Ice Wall or of a castle's gate, as the wall rises and as it goes. A late one may still be
    // about the map before.
    if (normalizeMapName(event.map) !== bot.map) return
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
  },
  selfWalk(bot, event, now) {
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
  },
  stats(bot, event) {
    if (bot.plan.career) bot.training = { ...bot.training, ...event }
  },
  parameter(bot, event) {
    const { crew } = bot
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
  },
  quests: questChange,
  questHunts: questChange,
  questRemoved: questChange,
  recovery(bot, event) {
    // A potion, Indulge or another heal shown to the player comes as the amount gained, with no new total
    // (client/state.mjs reads it the same way). A Professor whose SP was filled so still counted it low and
    // sent Indulge for minutes, which rAthena refuses without a word while SP is full.
    const limit = event.stat === "sp" ? bot.maxSp : bot.maxHp
    bot[event.stat] = Math.min(limit || Infinity, bot[event.stat] + Math.max(0, event.amount))
  },
  spirits(bot, event) {
    if (event.id === bot.accountId) bot.spirits = event.count
  },
  look(bot, event) {
    if (event.id !== bot.accountId) return
    const lookKeys = { 0: "job", 1: "hair", 2: "weapon", 3: "headBottom", 4: "headTop", 5: "headMid", 6: "hairColor", 7: "clothesColor", 8: "shield", 12: "robe" }
    const key = lookKeys[event.part]
    if (key) {
      bot.look[key] = event.value
      if (key === "weapon" && event.value2 !== undefined) bot.look.shield = event.value2
    }
  },
  skills(bot, event) {
    if (event.replace) bot.learnedSkills.clear()
    for (const sk of event.skills) {
      if (sk.level > 0) bot.learnedSkills.set(sk.id, sk.level)
    }
  },
  skillRemoved(bot, event) {
    bot.learnedSkills.delete(event.id)
  },
  itemSkill(bot, event, now) {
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
  },
  warpList(bot, event) {
    if (event.maps?.includes("SavePoint")) {
      bot.session.selectWarp(event.skill, "SavePoint")
    }
  },
  skillCooldown(bot, event, now) {
    bot.cooldowns.set(event.skill, now + event.duration)
  },
  statusEffect(bot, event) {
    setStatus(bot, event.id, event.status, event.on, event.remaining)
    // A song can end early when SP runs out or the performer changes equipment.
    if (event.id === bot.accountId && event.status === efst.performing && !event.on) bot.performingUntil = 0
  },
  stateChange(bot, event) {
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
  },
  homunInfo(bot, event) {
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
  },
  homunParam(bot, event) {
    if (bot.homun) {
      if (event.stat === 5) {
        bot.homun.hp = event.value
        bot.homun.alive = event.value > 0
      } else if (event.stat === 6) bot.homun.maxHp = event.value
      else if (event.stat === 7) bot.homun.sp = event.value
      else if (event.stat === 8) bot.homun.maxSp = event.value
    }
  },
  homunState(bot, event) {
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
  },
  homunSkills(bot, event) {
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
  },
  error(bot, event) {
    const { crew } = bot
    // While it signs in, whoever asked for the sign-in reports it, once for all the bots of an outage. A restart
    // of the game server ends every bot's game at the same moment, which is one line for a crowd too.
    if (crew.stopping || bot.entering) return
    if (crew.quiet) crew.reportOnce("signed out", event.message)
    else crew.log(`${bot.plan.name}: ${event.message}`)
  },
}
