// @ts-check
// How a bot player sees a castle during the War of Emperium (Bifrost's own bot logic). As in a battleground
// (battle.mjs), the class AI fights monsters, so players of other guilds are shown to it as monsters; the
// Emperium and the guardians already are monsters, and rAthena decides which of them a guild may hit. A bot in
// no guild, or outside the castles, sees the world as it is.
//
// The castles are the Pre-Renewal War of Emperium 1 ones in rAthena's npc/guild/ (five each in Prontera,
// Payon, Geffen and Aldebaran's guild realms), whose maps carry the gvg_castle mapflag.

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
 * The combat context the class AI should see in a castle: `guildId` is this bot's guild, `allies` the guild ids
 * allied with it (guildRelations, relation 0). Players of any other guild become monsters to fight; players
 * of no guild are left alone, as rAthena does not let a guild fight them in the War of Emperium. While enemy
 * players are close, the Emperium is kept out of sight, so the bots clear its defenders before they strike it,
 * as a guild does. The skills no castle allows are left out for everyone in one, so a High Priest falls back to Kyrie.
 */
export function siegeView(ctx, { guildId, allies = new Set() }) {
  if (!isCastleMap(ctx.map)) return ctx
  const learnedSkills = ctx.learnedSkills && new Map([...ctx.learnedSkills].filter(([skill]) => !forbiddenInCastle.has(skill)))
  if (!guildId) return { ...ctx, learnedSkills }
  const units = new Map()
  let defended = false
  for (const [id, unit] of ctx.units) {
    const enemy = unit.kind === 0 && id !== ctx.self.accountId && unit.guildId && unit.guildId !== guildId && !allies.has(unit.guildId)
    if (enemy && !unit.dead && unit.position && ctx.self.position
      && Math.max(Math.abs(unit.position.x - ctx.self.position.x), Math.abs(unit.position.y - ctx.self.position.y)) <= defendersReach) defended = true
    units.set(id, enemy ? { ...unit, kind: 5, player: true } : unit)
  }
  if (defended) for (const [id, unit] of units) if (unit.kind === 5 && unit.job === emperiumId) units.delete(id)
  return { ...ctx, units, learnedSkills, stance: "aggressive" }
}
