// @ts-check
// What a bot hears of others by word: its party, its guild, an instance, and what is said to it.
import { parseAdventureProgress } from "../../adventures.mjs"
import { hasObjectives, noteAnnouncement } from "../../battle.mjs"
import { emotes, huntZones } from "../../builds.mjs"
import { careerJob, trainingGround } from "../../careers.mjs"
import { isTowerMap, normalizeMapName } from "../../navigation.mjs"
import { between, pick } from "../../random.mjs"
import { lines } from "../../social.mjs"
import {
  onGuildChat, onGuildInvite, onPartyChat, onPartyInvite, onPublicChat, onWhisper, partyLeader,
} from "../chat.mjs"
import { endErrand } from "../errands.mjs"
import { resetGuild } from "../guild.mjs"
import { questNews } from "../questing.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function guildKnown(bot, event) {
  if (bot.guildId !== (event.guildId || 0)) resetGuild(bot)
  bot.guildId = event.guildId || 0
  bot.guildName = event.name
  bot.guildMaster = event.masterCharId === bot.session.characterId || event.master === true
  // The emblem's version: 0 until the master sets one (bots/guilds.mjs gives a bot guild its own).
  if (event.emblem !== undefined) bot.guildEmblem = event.emblem
}

/** @param {Bot} bot */
function guildGone(bot, event) {
  // guildLeave names the character that left or was expelled; guildBroken is the whole guild gone.
  if ((event.type === "guildBroken" && event.result === 0) || event.charId === bot.session.characterId) {
    resetGuild(bot)
  }
}

/** @type {import("../../bot.mjs").Hears} */
export const company = {
  party(bot, event) {
    const { crew } = bot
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
  },
  partyMember(bot, event) {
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
  },
  instanceQueue(bot, event) {
    if (bot.party && /Endless Tower/i.test(event.name || "")) {
      bot.wantTower = true
      bot.wake()
    }
  },
  instanceInfo(bot, event) {
    if (bot.party && /Endless Tower/i.test(event.name || "")) {
      bot.wantTower = true
      bot.portalRequested = true
      bot.wake()
    }
  },
  instanceNotify(bot, event) {
    if (event.kind === 1 || event.kind === 2) {
      bot.wantTower = false
      bot.portalRequested = false
    }
  },
  partyHealth(bot, event) {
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
  },
  // Sent for a member out of sight too, whom nothing else tells of falling or getting up.
  partyAlive(bot, event) {
    const member = bot.party?.members.get(event.accountId)
    if (!member) return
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
  },
  partyJobLevel(bot, event) {
    const member = bot.party?.members.get(event.accountId)
    if (member) Object.assign(member, { job: event.job, level: event.level })
  },
  partyPosition(bot, event) {
    const member = bot.party?.members.get(event.accountId)
    if (member) {
      member.x = event.x
      member.y = event.y
    }
  },
  partyLeave(bot, event) {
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
  },
  guildChat(bot, event) {
    onGuildChat(bot, event)
  },
  guildInvite(bot, event) {
    onGuildInvite(bot, event)
  },
  guildInfo: guildKnown,
  guildBelong: guildKnown,
  guildRelations(bot, event) {
    bot.guildAllies = new Set(event.relations.filter(entry => entry.relation === 0).map(entry => entry.guildId))
  },
  guildRelationRemoved(bot, event) {
    bot.guildAllies.delete(event.guildId)
    bot.guildRivals?.delete(event.guildId)
  },
  guildBroken: guildGone,
  guildLeave: guildGone,
  partyInvite(bot, event) {
    onPartyInvite(bot, event)
  },
  partyChat(bot, event) {
    onPartyChat(bot, event)
  },
  whisper(bot, event) {
    onWhisper(bot, event)
  },
  chat(bot, event) {
    if (!event.self) onPublicChat(bot, event)
  },
  message(bot, event) {
    const { crew } = bot
    {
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
      return
    }
    const progress = parseAdventureProgress(event.text)
    if (progress) {
      bot.adventureProgress = progress
      bot.adventureCheckedAt = Date.now()
      return
    }
  }
    // Flavius tells the map when a Crystal loses its Guardians and when a round ends.
    if (bot.plan.role === "battleground" && hasObjectives(bot.map) && noteAnnouncement(bot.field, event.text)) {
      bot.longWalk = undefined
      return
    }
    if (isTowerMap(bot.map) && /All Monsters on the .* Level have been defeated/i.test(event.text)) {
      bot.floorCleared = true
      bot.wake()
      if (bot.party && crew.partyPacer.take(bot.plan.name)) {
        bot.session.emote(emotes.ok)
        bot.partySay(pick(lines.floorClear, bot.random))
      }
    }
  },
}
