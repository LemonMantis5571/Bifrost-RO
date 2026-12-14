// Party decisions shared by Bifrost's leveling parties and raid groups.
import { distance, isWalkable, kiteCell } from "./navigation.mjs"
import { skills } from "./builds.mjs"
import { decideAction, visibleMonsters } from "./combat.mjs"

// Keep the entire range within the default party_share_level_difference in rAthena inter_conf.txt.
// A balanced group takes priority over familiarity. Leave a place for a new acquaintance.
export function levelingParty(leader, candidates, limit = 3) {
  const group = [leader]
  let low = leader.plan.level, high = low
  while (group.length <= limit) {
    const roles = new Set(group.map(member => member.job.archetype))
    const eligible = candidates.filter(bot => !group.includes(bot) && Math.max(high, bot.plan.level) - Math.min(low, bot.plan.level) <= 15)
    const rank = bot => {
      const role = bot.job.archetype
      const affinity = leader.life?.relationships?.[bot.plan.name]?.trust
      const social = group.length === limit && affinity === undefined ? 12 : affinity ?? 0
      return (roles.has(role) ? 0 : role === "support" ? 60 : role === "tank" ? 40 : 25) + social
    }
    const pick = eligible.sort((a, b) => rank(b) - rank(a))[0]
    if (!pick) break
    group.push(pick)
    low = Math.min(low, pick.plan.level)
    high = Math.max(high, pick.plan.level)
  }
  return group.slice(1)
}

export function expeditionGround(group, grounds, random) {
  const level = Math.min(...group.map(member => member.plan.level))
  const ready = group.length >= 3 && ["support", "tank"].every(role => group.some(member => member.job.archetype === role))
  const choices = grounds.filter(zone => Number.isFinite(zone.cost) && zone.cost <= (ready ? 7 : 4)
    && zone.level <= level + 3 && !/^lhz_dun|^abyss_|^prt_sewb|^ama_dun|^ayo_dun/.test(zone.map))
  const score = zone => Math.abs(level - zone.level) + zone.cost * 2 - (zone.kind === "dungeon" && ready ? 14 : 0)
  choices.sort((a, b) => score(a) - score(b))
  const close = choices.filter(zone => score(zone) <= score(choices[0]) + 5)
  return close[Math.floor(random() * close.length)]
}

// Stand between the threat and the leader as a tank. Leave an escape lane for ranged classes.
export function battleLine(grid, anchor, threat, role, occupied) {
  const length = Math.hypot(threat.x - anchor.x, threat.y - anchor.y)
  if (!length || !grid) return
  const offset = role === "tank" ? Math.min(3, length) : role === "support" ? -4 : -2
  const dx = (threat.x - anchor.x) / length, dy = (threat.y - anchor.y) / length
  for (const side of [0, -2, 2]) {
    const x = Math.round(anchor.x + dx * offset - dy * side), y = Math.round(anchor.y + dy * offset + dx * side)
    if (isWalkable(grid, x, y) && occupied.every(p => !p || distance(p, { x, y }) > 1)) return { x, y }
  }
}

const control = new Set([skills.quagmire, skills.frostDiver, skills.hammerFall, skills.provoke, skills.frostJoke, skills.scream])
export function squadAction(ctx, claims, now) {
  const action = decideAction(ctx)
  if (!ctx.party || ctx.self.dead || ctx.stance === "passive" || ctx.self.opt1 || !action || action.type === "useItem") return action
  const { self, grid, anchor } = ctx
  if (!ctx.holdPosition && self.hp < self.maxHp * 0.28 && action.type === "attack" && grid) {
    const threats = visibleMonsters(ctx, 4)
    const cell = kiteCell(grid, self.position, threats, { anchor, desired: 6 })
    if (cell && threats.every(m => distance(m.position, cell) >= 3)) return { type: "move", ...cell }
  }
  if (!control.has(action.skill)) return action
  const key = [ctx.party.name, ctx.map, action.skill, action.targetId === self.accountId ? "party" : action.targetId ?? "area"].join("/")
  if (claims.get(key) > now) {
    // An empty learnedSkills map means the skill list has not arrived yet.
    const cooldowns = new Map(ctx.cooldowns)
    cooldowns.set(action.skill, claims.get(key))
    return decideAction({ ...ctx, cooldowns })
  }
  if (claims.size > 256) for (const [id, until] of claims) if (until <= now) claims.delete(id)
  claims.set(key, now + 2500)
  return action
}
