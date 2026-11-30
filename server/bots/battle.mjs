// How a bot player sees a battleground (Bifrost's own bot logic). The class AI in combat.mjs fights monsters and
// looks after its party, so in a battleground the other team is shown to it as monsters and its own team as its
// party: Storm Gust, Sanctuary, Devotion and kiting then work against players the way they do in the field.
import { distance } from "./navigation.mjs"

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

/**
 * The combat context the class AI should see in a battleground. `camp` is this bot's team, `camps` every known
 * character's team, `teamHealth` teammates' HP from the server's team packets.
 */
export function battleView(ctx, { camp, camps, teamHealth = new Map() }) {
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
  return { ...ctx, units, party: { id: -camp, name: "", members }, stance: "aggressive" }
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
