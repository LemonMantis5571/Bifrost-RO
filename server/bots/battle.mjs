// How a bot player sees a battleground (Bifrost's own bot logic). The class AI in combat.mjs fights monsters and
// looks after its party, so in a battleground the other team is shown to it as monsters and its own team as its
// party: Storm Gust, Sanctuary, Devotion and kiting then work against players the way they do in the field.
//
// On top of that it fights the way players fight each other: it steps out of an enemy's area spell once it sees the
// casting circle, goes after the enemy who is casting or keeping the other team alive rather than the nearest
// one, and a healer stays with its team instead of walking into the enemy.
import { canReach, distance, isWalkable } from "./navigation.mjs"

// Enemy area spells worth stepping out of: how far from the aimed cell they reach and how long they keep hurting
// once they land. The reach is the spell's area in rAthena's pre-renewal skill_db (Storm Gust's 9x9 is 4 cells
// out) with a cell more where the spell scatters or pushes (Meteor Storm's meteors, Lord of Vermilion's bolts,
// Storm Gust's knockback). Grand Cross is aimed at its caster's own cell.
export const groundDangers = Object.freeze({
  21: { radius: 2, lasts: 1500 }, // Thunderstorm, 5x5
  83: { radius: 5, lasts: 3000 }, // Meteor Storm, meteors over 7x7 with 7x7 splashes
  85: { radius: 5, lasts: 4000 }, // Lord of Vermilion
  89: { radius: 5, lasts: 4600 }, // Storm Gust, 9x9, ten hits 450 ms apart
  91: { radius: 2, lasts: 600 }, // Heaven's Drive, 5x5
  92: { radius: 2, lasts: 10000 }, // Quagmire, 5x5
  229: { radius: 1, lasts: 20000 }, // Bomb (Acid Demonstration's fire), 3x3
  254: { radius: 2, lasts: 1200 }, // Grand Cross, a cross inside 5x5
  404: { radius: 2, lasts: 12000 }, // Wall of Fog, 5x3, blinds
  484: { radius: 2, lasts: 9000 }, // Gravitation Field, 5x5
})

const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/**
 * Remembers an enemy's area spell, from its casting circle (`castMs` before it lands) or from its landing. It
 * counts from `seen`, so a bot reacts as late as a player who has to notice the circle first.
 */
export function noteDanger(dangers, { source, skill, x, y, now, castMs = 0, seen = now }) {
  const look = groundDangers[skill]
  if (!look || !Number.isFinite(x) || !Number.isFinite(y)) return
  // A spell seen while it was cast and seen again when it lands keeps the moment it was first noticed.
  const key = `${source}:${skill}:${x},${y}`
  const from = Math.min(dangers.get(key)?.from ?? seen, seen)
  dangers.set(key, { x, y, radius: look.radius, from, until: now + castMs + look.lasts })
}

/** The enemy spell `cell` stands in, if any. Spells that are over are forgotten. */
export function dangerAt(dangers, cell, now, margin = 0) {
  if (!cell) return undefined
  for (const [key, danger] of dangers) {
    if (danger.until <= now) {
      dangers.delete(key)
      continue
    }
    if (danger.from <= now && chebyshev(cell, danger) <= danger.radius + margin) return danger
  }
  return undefined
}

/**
 * The nearest cell out of every enemy spell that the bot can walk to, leaning towards `towards` (its own team or
 * base) so that it does not dodge into the other team.
 */
export function escapeCell(grid, from, dangers, now, { towards, reach = 9 } = {}) {
  if (!grid || !from) return undefined
  const cells = []
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const cell = { x: from.x + dx, y: from.y + dy }
      if (!isWalkable(grid, cell.x, cell.y) || dangerAt(dangers, cell, now, 1)) continue
      cells.push({ cell, score: chebyshev(from, cell) * 2 + (towards ? chebyshev(cell, towards) * 0.25 : 0) })
    }
  }
  cells.sort((a, b) => a.score - b.score)
  for (const { cell } of cells.slice(0, 12)) if (canReach(grid, from, cell, 1500)) return cell
  return undefined
}

// The part each job plays, for picking whom to go after: the bot roster's own jobs, and the other Transcendent
// and 2nd jobs a player may bring.
const roleOf = new Map([
  [8, "support"], [4009, "support"], [9, "caster"], [4010, "caster"], [16, "caster"], [4017, "caster"],
  [11, "ranged"], [4012, "ranged"], [19, "ranged"], [20, "ranged"], [4020, "ranged"], [4021, "ranged"],
  [7, "tank"], [4008, "tank"], [14, "tank"], [4015, "tank"],
])

/**
 * The enemy player this bot should go after (an id), or undefined. A player who is casting, a healer and a
 * spellcaster come before the tank in front of them, then whoever is hurt and close; a melee bot leaves alone
 * an enemy who stands inside its own team's area spell. The choice holds for a few seconds, as a player's does.
 */
export function chooseFocus(view, { now, previous, melee = false, dangers, range = 14 } = {}) {
  let best
  let bestScore = -Infinity
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    const away = distance(view.self.position, unit.position)
    if (away > range) continue
    let score = -away
    if ((unit.castingUntil ?? 0) > now) score += 6
    const role = roleOf.get(unit.job)
    if (role === "support") score += 6
    else if (role === "caster") score += 5
    else if (role === "ranged") score += 2
    else if (role === "tank") score -= 3
    if (unit.maxHp > 0 && unit.hp >= 0) score += (1 - unit.hp / unit.maxHp) * 6
    if (unit.opt1 === 1 || unit.opt1 === 2) score -= 4
    if (melee && dangers && dangerAt(dangers, unit.position, now)) score -= 12
    if (previous && unit.id === previous.id && now < previous.until) score += 4
    if (score > bestScore) {
      bestScore = score
      best = unit
    }
  }
  return best?.id
}

/** Where a badly hurt bot falls back to: its team's nearest living healer, if one is on the field. */
export function nearestHealer(view) {
  let best
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || roleOf.get(member.job) !== "support") continue
    const at = view.units.get(member.accountId)?.position ?? (member.x || member.y ? { x: member.x, y: member.y } : undefined)
    if (!at) continue
    const away = distance(view.self.position, at)
    if (!best || away < best.away) best = { at, away }
  }
  return best?.at
}

/** Where a healer goes when it has no one to heal: next to the nearest teammate who is not a healer. */
export function followTeammate(view) {
  let best
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || roleOf.get(member.job) === "support") continue
    const at = view.units.get(member.accountId)?.position ?? (member.x || member.y ? { x: member.x, y: member.y } : undefined)
    if (!at) continue
    const away = distance(view.self.position, at)
    if (!best || away < best.away) best = { at, away }
  }
  return best?.at
}

// The two team bases of each KVM arena (RespawnX/RespawnY in rAthena's db/battleground_db.yml).
const bases = Object.freeze({
  bat_c01: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
  bat_c02: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
  bat_c03: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
})

export const isBattlegroundMap = map => /^bat_[abc]0\d$/i.test(String(map ?? "").replace(/\.gat$/i, ""))

/** The base of the other team: the one farther from where this bot arrived. */
export function enemyBaseFor(map, arrival) {
  const pair = bases[String(map).replace(/\.gat$/i, "").toLowerCase()]
  if (!pair || !arrival) return undefined
  return distance(arrival, pair[0]) > distance(arrival, pair[1]) ? pair[0] : pair[1]
}

/** This bot's own base: the one nearer to where it arrived. */
export function ownBaseFor(map, arrival) {
  const pair = bases[String(map).replace(/\.gat$/i, "").toLowerCase()]
  if (!pair || !arrival) return undefined
  return distance(arrival, pair[0]) > distance(arrival, pair[1]) ? pair[1] : pair[0]
}

/**
 * The combat context the class AI should see in a battleground. `camp` is this bot's team, `camps` every known
 * character's team, `teamHealth` teammates' HP from the server's team packets.
 */
export function battleView(ctx, { camp, camps, teamHealth = new Map(), focus }) {
  if (!camp) return ctx
  const units = new Map()
  const members = new Map([[ctx.self.accountId, { accountId: ctx.self.accountId, name: ctx.self.name, online: true, map: ctx.map, leader: false }]])
  for (const [id, unit] of ctx.units) {
    const side = camps.get(id)
    if (unit.kind === 0 && side && side !== camp) {
      // An enemy player, shown to the class AI as a monster it may fight.
      units.set(id, { ...unit, kind: 5, player: true })
      continue
    }
    units.set(id, unit)
    if (unit.kind === 0 && side === camp && id !== ctx.self.accountId) {
      const health = teamHealth.get(id)
      members.set(id, {
        accountId: id, name: unit.name, online: true, map: ctx.map, leader: false, job: unit.job,
        x: unit.position?.x ?? 0, y: unit.position?.y ?? 0, dead: Boolean(unit.dead),
        hp: health?.hp ?? unit.hp, maxHp: health?.maxHp ?? unit.maxHp,
      })
    }
  }
  return { ...ctx, units, party: { id: -camp, name: "", members }, stance: "aggressive", focus }
}

/** The nearest living enemy player this bot can see, for walking towards when the class AI has nothing to do. */
export function nearestEnemy(view, range = 30) {
  let best
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    const d = distance(view.self.position, unit.position)
    if (d <= range && (!best || d < best.d)) best = { unit, d }
  }
  return best?.unit
}
