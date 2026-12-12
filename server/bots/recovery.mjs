// Bifrost bots share brief reservations only after sending a skill or item packet. A missing
// reply must never leave a party waiting for a heal, resurrection or token indefinitely.
import { consumables, skills } from "./builds.mjs"
import { distance } from "./navigation.mjs"

// Durations include a short allowance for the server to report the result. A leaf
// casts Resurrection at level 1, which takes longer than the Priests' level 4.
const reservations = new Map([
  [skills.resurrection, { kind: "revive", duration: 3000 }],
  [skills.heal, { kind: "heal", duration: 750 }],
  [skills.spellBreaker, { kind: "interrupt", duration: 1000 }],
  [skills.lexAeterna, { kind: "lex", duration: 3000 }],
])

export function createAidPlan() {
  const claims = new Map()
  const key = (party, kind, target) => JSON.stringify([party.name, kind, target])
  let nextSweep = 0
  return {
    pending(party, kind, target, now) {
      return Boolean(party && claims.get(key(party, kind, target))?.until > now)
    },
    sent(party, caster, action, now) {
      if (!party) return
      const reservation = action.type === "autoRevive" ? { kind: "token", duration: 7000 }
        : action.itemId === consumables.yggLeaf ? { kind: "revive", duration: 7500 }
        : reservations.get(action.skill)
      if (!reservation) return
      const { kind, duration } = reservation
      if (now >= nextSweep) {
        for (const [id, entry] of claims) if (entry.until <= now) claims.delete(id)
        nextSweep = now + 15000
      }
      claims.set(key(party, kind, action.targetId), { caster, until: now + duration })
    },
    failed(party, caster, skill, target) {
      const kind = reservations.get(skill)?.kind
      if (!party || !kind) return
      const id = key(party, kind, target)
      if (claims.get(id)?.caster === caster) claims.delete(id)
    },
  }
}

/** Pull a wounded attacker or the survivors of a rout back to a common ally. The tank
 * keeps covering the retreat, and a bot pinned in melee still fights its way free. */
export function rallyPoint(ctx, allies, mobs) {
  if (!ctx.party || ctx.holdPosition || !mobs.length || mobs.some(m => m.player || m.objective)) return
  if ([ctx.companionDuty, ctx.job.archetype].some(role => role === "tank" || role === "support")) return
  const { self } = ctx
  const wounded = self.maxHp > 0 && self.hp / self.maxHp < 0.35
  const lost = allies.filter(a => a.dead).length
  if (!wounded && (lost < 2 || lost * 2 < allies.length)) return
  if (mobs.some(m => distance(self.position, m.position) <= 2)) return
  const live = allies.filter(a => !a.isSelf && !a.dead && distance(self.position, a.position) <= 18)
  const rally = live.find(a => a.job === 4009 || a.job === 8) ?? live.find(a => a.leader)
  if (!rally || distance(rally.position, self.position) <= 5) return
  if (mobs.some(m => distance(rally.position, m.position) <= 2)) return
  return rally.position
}
