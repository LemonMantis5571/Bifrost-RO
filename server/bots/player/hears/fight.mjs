// @ts-check
// What a bot hears of a fight: attacks and skills, its own and those of others, and why one of its own did not come off.
import { remember } from "../../../world/life.mjs"
import { noteDanger } from "../../battle.mjs"
import { noteGroundProtection } from "../../biolab.mjs"
import { efst, skills, wear } from "../../builds.mjs"
import { missingItemCauses } from "../../combat.mjs"
import { noteBossDanger } from "../../mvps.mjs"
import { isWalkable } from "../../navigation.mjs"
import { isCastleMap } from "../../siege.mjs"
import { isEnemy, startActDelay } from "../actions.mjs"
import { livePosition } from "../place.mjs"
import { confirmMark, holdUntilRestocked, namedForTarget, takeBackMark } from "../statuses.mjs"
import { landingCell } from "../walking.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function skillLands(bot, event, now) {
  const { crew } = bot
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
}

/** @type {import("../../bot.mjs").Hears} */
export const fight = {
  cast(bot, event, now) {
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
  },
  castCancel(bot, event, now) {
    const { crew } = bot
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
  },
  skillFailed(bot, event, now) {
    const { crew } = bot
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
  },
  actionFailure(bot, event, now) {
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
  },
  skillEffect: skillLands,
  groundSkill: skillLands,
  attack(bot, event, now) {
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
  },
  attackOutOfRange(bot, event) {
    const { crew } = bot
    // The server does not walk a character into range: the client does, then asks again.
    if (bot.target) {
      const walkable = /** @type {(...cell: number[]) => boolean} */ ((x, y) => isWalkable(bot.grid, x, y))
      const cell = crew.approachCell(event.position, event.targetPosition, event.range, walkable)
      bot.session.move(cell.x, cell.y)
      crew.later(() => bot.target && bot.session.attack(bot.target), 650)
    }
  },
}
