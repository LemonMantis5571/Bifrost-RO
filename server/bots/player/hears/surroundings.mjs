// @ts-check
// What a bot sees around it: who comes, moves and goes, who falls and rises, and what lies on the ground.
import { isMvpMob } from "../../../../client/mvp.mjs"
import { remember } from "../../../world/life.mjs"
import { emotes } from "../../builds.mjs"
import { facingAfter, trackWalks } from "../../navigation.mjs"
import { pick } from "../../random.mjs"
import { noteDeath } from "../../recovery.mjs"
import { lines } from "../../social.mjs"
import { greet } from "../chat.mjs"
import { clearWalk } from "../place.mjs"
import { forgetStatuses } from "../statuses.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function moves(bot, event, now) {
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
}

/** @type {import("../../bot.mjs").Hears} */
export const surroundings = {
  entity(bot, event, now) {
    const { crew } = bot
    if (event.id === bot.accountId) return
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
  },
  name(bot, event) {
    const unit = bot.units.get(event.id)
    if (unit) unit.name = event.name
  },
  turn(bot, event) {
    const unit = bot.units.get(event.id)
    if (unit) unit.facing = event.direction
  },
  health(bot, event) {
    const unit = bot.units.get(event.id)
    if (unit) {
      unit.hp = event.hp
      unit.maxHp = event.maxHp
    }
  },
  walk: moves,
  stop: moves,
  jump: moves,
  fastMove: moves,
  vanish(bot, event, now) {
    const { crew } = bot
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
  },
  revive(bot, event, now) {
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
  },
  posture(bot, event) {
    if (event.id === bot.accountId) bot.sitting = event.sitting
    else {
      const unit = bot.units.get(event.id)
      if (unit) unit.sitting = event.sitting
    }
  },
  groundItem(bot, event) {
    bot.groundItems.set(event.id, event)
  },
  groundItemGone(bot, event) {
    bot.groundItems.delete(event.id)
    bot.lootAttempts.delete(event.id)
  },
  mvp(bot) {
    const { crew } = bot
    if (bot.party && crew.partyPacer.take(bot.plan.name)) {
      bot.session.emote(emotes.gg)
      bot.partySay(pick(lines.mvpDown, bot.random))
    }
  },
}
