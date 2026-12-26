// @ts-check
// How a bot player sees a castle during the War of Emperium (Bifrost's own bot logic). As in a battleground
// (battle.mjs), the class AI fights monsters, so players of other guilds are shown to it as monsters; the
// Emperium and the guardians already are monsters. A bot in no guild, or outside the castles, fights no players.
//
// The castles are the Pre-Renewal War of Emperium 1 ones in rAthena's npc/guild/ (five each in Prontera,
// Payon, Geffen and Aldebaran's guild realms), whose maps carry the gvg_castle mapflag.

import { castleDefenders } from "../../client/mvp.mjs"
import { skills } from "./builds.mjs"

export const isCastleMap = map => /^(prtg|payg|gefg|aldeg)_cas0[1-5]$/i.test(String(map ?? "").replace(/\.gat$/i, ""))

// rAthena's monster ids: the Emperium, and the guardians a castle's owner can hire (soldier, knight, archer).
export const emperiumId = 1288
const guardianIds = new Set([1285, 1286, 1287])
export const isGuardian = job => guardianIds.has(job)

/**
 * Skills the bots know that rAthena refuses in a castle at any time, war or not (flag 4 in
 * db/pre-re/skill_nocast_db.txt). It answers with a chat line only (skill_isNotOk), which a bot does not take for a
 * refusal: a High Priest went on believing in an Assumptio it never got, and did without Kyrie Eleison.
 */
export const forbiddenInCastle = new Set([skills.teleport, skills.intimidate, skills.assumptio])

// How close the other guild's players must be for a bot to deal with them before the Emperium.
const defendersReach = 10

/**
 * Whether rAthena lets a member of `guildId` fight `unit`, a player, in a castle at war (battle_check_target in
 * battle.cpp): everyone but its own party, its guild and that guild's `allies`. A player of no guild is an enemy to
 * all, and may strike them as well. One whose guild is not known yet is left alone.
 */
export function siegeEnemy(unit, { guildId, allies = new Set(), party }) {
  if (unit?.kind !== 0 || unit.guildId === undefined || party?.has(unit.id)) return false
  return !unit.guildId || (unit.guildId !== guildId && !allies.has(unit.guildId))
}

/**
 * The combat context the class AI should see in a castle: `guildId` is this bot's guild, `allies` the guild ids
 * allied with it (guildRelations, relation 0), and `siege` whether the server says guilds fight here now
 * (ZC_MAPPROPERTY_R2, MAPPROPERTY_AGITZONE). During a war the players it may fight (`siegeEnemy`) become monsters to
 * fight; in peace nobody can hurt anybody, so they stay players. While enemy players are close, the Emperium is kept
 * out of sight, so the bots clear its defenders before they strike it, as a guild does. The Emperium and guardians of
 * the bot's own or an allied castle, which it cannot hurt, are never shown, nor is any Emperium in peace or to a bot
 * in no guild. The skills no castle allows are left out for everyone in one, so a High Priest falls back to Kyrie.
 */
export function siegeView(ctx, { guildId, allies = new Set(), siege = false }) {
  if (!siege && !isCastleMap(ctx.map)) return ctx
  const learnedSkills = ctx.learnedSkills && new Map([...ctx.learnedSkills].filter(([skill]) => !forbiddenInCastle.has(skill)))
  const units = new Map()
  let defended = false
  for (const [id, unit] of ctx.units) {
    if (castleDefenders.has(unit.job)) {
      if (unit.guildId && (unit.guildId === guildId || allies.has(unit.guildId))) continue
      if (unit.job === emperiumId && (!siege || !guildId)) continue
    }
    const enemy = siege && guildId && id !== ctx.self.accountId && siegeEnemy(unit, { guildId, allies, party: ctx.party?.members })
    if (enemy && !unit.dead && unit.position && ctx.self.position
      && Math.max(Math.abs(unit.position.x - ctx.self.position.x), Math.abs(unit.position.y - ctx.self.position.y)) <= defendersReach) defended = true
    units.set(id, enemy ? { ...unit, kind: 5, player: true } : unit)
  }
  if (defended) for (const [id, unit] of units) if (unit.job === emperiumId) units.delete(id)
  return { ...ctx, units, learnedSkills, stance: siege && guildId ? "aggressive" : ctx.stance }
}
