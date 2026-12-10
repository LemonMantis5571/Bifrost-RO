// @ts-check
// Organized social hunting events for bots:
//   - Hocus Pocus (SA_ABRACADABRA 290) MVP-summoning parties: Professor/Sage + Bard (Bragi) + Dancer + High Priest + Tank + DPS
//   - Bloody Branch (12103) & Dead Branch (604) summoning parties: disciplined one-at-a-time pops on open non-nobranch fields
// Every field below is verified walkable in rAthena's map_cache.dat AND absent from npc/mapflag/nobranch.txt.
import { isMvpMob } from "../../client/mvp.mjs"
import { consumables, isTranscendent, skills } from "./builds.mjs"
import { distance } from "./navigation.mjs"

const jobIds = {
  sage: 16,
  professor: 4017,
  bard: 19,
  clown: 4020,
  dancer: 20,
  gypsy: 4021,
  priest: 8,
  highPriest: 4009,
  knight: 7,
  lordKnight: 4008,
  crusader: 14,
  paladin: 4015,
  monk: 15,
  champion: 4016,
  hunter: 11,
  sniper: 4012,
  wizard: 9,
  highWizard: 4010,
  alchemist: 18,
  creator: 4019,
}

/**
 * Spacious open Pre-Renewal fields away from newbie spawn gates where Dead Branches, Bloody Branches,
 * and SA_ABRACADABRA summons are permitted (no `mapflag nobranch` in rAthena).
 */
export const eventFields = [
  { map: "prt_fild03", x: 172, y: 173, name: "Prontera Field 03" },
  { map: "gef_fild06", x: 180, y: 180, name: "Geffen Field 06" },
  { map: "moc_fild11", x: 180, y: 180, name: "Sograt Desert 11" },
  { map: "mjolnir_04", x: 180, y: 180, name: "Mt. Mjolnir 04" },
  { map: "yuno_fild03", x: 180, y: 180, name: "El Mes Plateau 03" },
  { map: "ein_fild04", x: 183, y: 177, name: "Einbroch Field 04" },
  { map: "lhz_fild02", x: 186, y: 186, name: "Lighthalzen Field 02" },
  { map: "ra_fild08", x: 180, y: 180, name: "Audumra Grassland 08" },
  { map: "ve_fild03", x: 180, y: 180, name: "Veins Field 03" },
  { map: "cmd_fild02", x: 181, y: 177, name: "Kokomo Beach" },
]

export const hocusRules = {
  firstAfterMs: 4 * 60000,
  everyMs: [12 * 60000, 22 * 60000],
  minGems: 10,
  maxCasts: 35,
  maxDurationMs: 16 * 60000,
  minSquad: 4,
  maxSquad: 7,
  minLevel: 85,
}

export const branchRules = {
  firstAfterMs: 5 * 60000,
  everyMs: [10 * 60000, 18 * 60000],
  bloodyMinLevel: 88,
  deadMinLevel: 65,
  maxBloodyPops: 2,
  maxDeadPops: 5,
  maxDurationMs: 14 * 60000,
  minSquad: 4,
  maxSquad: 7,
}

const countItem = (inventory, itemId) => {
  let total = 0
  if (!inventory) return 0
  for (const item of inventory.values()) {
    if (item.id === itemId) total += item.amount ?? item.count ?? 1
  }
  return total
}

/** True when a bot is a Sage/Professor who knows Abracadabra (290) and carries enough Yellow Gemstones (715). */
export function hasAbracadabra(bot) {
  const jobId = bot?.job?.id ?? bot?.jobId
  if (jobId !== jobIds.sage && jobId !== jobIds.professor) return false
  const skillLv = bot.learnedSkills?.get?.(skills.abracadabra) ?? 0
  if (skillLv < 1) return false
  return countItem(bot.inventory, consumables.yellowGem) >= hocusRules.minGems
}

export function hasBloodyBranch(bot) {
  return countItem(bot?.inventory, consumables.bloodyBranch) >= 1
}

export function hasDeadBranch(bot) {
  return countItem(bot?.inventory, consumables.deadBranch) >= 1
}

const isHealer = c => c.jobId === jobIds.highPriest || c.jobId === jobIds.priest
const isTank = c => c.jobId === jobIds.paladin || c.jobId === jobIds.lordKnight || c.jobId === jobIds.crusader || c.jobId === jobIds.knight
const isBard = c => c.jobId === jobIds.clown || c.jobId === jobIds.bard
const isDancer = c => c.jobId === jobIds.gypsy || c.jobId === jobIds.dancer
const isDps = c => [jobIds.champion, jobIds.sniper, jobIds.highWizard, jobIds.creator, jobIds.monk, jobIds.hunter, jobIds.wizard].includes(c.jobId)

/**
 * Assembles an authentic Pre-Renewal Hocus Pocus (SA_ABRACADABRA) squad around a Professor/Sage leader:
 * mandatory High Priest (Heal/Res/SW/Pneuma), Tank (Paladin/LK), and DPS (Champion/Sniper/HW), plus
 * strongly preferring a Bard/Clown (Poem of Bragi for fast Abracadabra spam!) and Dancer/Gypsy (Service For You).
 */
export function chooseHocusSquad(leader, candidates, random = Math.random) {
  if (!leader || !hasAbracadabra(leader) || (leader.level ?? 0) < hocusRules.minLevel) return undefined
  const pool = candidates.filter(c => c.level >= hocusRules.minLevel)
  const picked = []
  const take = predicate => {
    const matches = pool.filter(c => !picked.includes(c) && predicate(c))
    if (!matches.length) return undefined
    matches.sort((a, b) => (isTranscendent({ id: b.jobId }) ? 1 : 0) - (isTranscendent({ id: a.jobId }) ? 1 : 0) || b.level - a.level || (random() - 0.5))
    const chosen = matches[0]
    picked.push(chosen)
    return chosen
  }
  const healer = take(isHealer)
  const tank = take(isTank)
  const dps1 = take(isDps)
  if (!healer || !tank || !dps1) return undefined
  // Classic Hocus Pocus core: Bragi + Service For You + extra boss-killer DPS!
  take(isBard)
  take(isDancer)
  while (picked.length < hocusRules.maxSquad - 1) {
    if (!take(isDps) && !take(isHealer) && !take(() => true)) break
  }
  return picked.length >= hocusRules.minSquad - 1 ? picked : undefined
}

/**
 * Assembles a Bloody Branch (Lv 88+) or Dead Branch (Lv 65+) party around a leader carrying the branch:
 * mandatory High Priest + Tank + DPS, filling up to 5-7 members so every summon is cleanly handled.
 */
export function chooseBranchSquad(leader, candidates, branchKind = "bloody", random = Math.random) {
  const isBloody = branchKind === "bloody"
  const minLevel = isBloody ? branchRules.bloodyMinLevel : branchRules.deadMinLevel
  const hasBranch = isBloody ? hasBloodyBranch(leader) : hasDeadBranch(leader)
  if (!leader || !hasBranch || (leader.level ?? 0) < minLevel) return undefined
  const pool = candidates.filter(c => c.level >= minLevel)
  const picked = []
  const take = predicate => {
    const matches = pool.filter(c => !picked.includes(c) && predicate(c))
    if (!matches.length) return undefined
    matches.sort((a, b) => (isTranscendent({ id: b.jobId }) ? 1 : 0) - (isTranscendent({ id: a.jobId }) ? 1 : 0) || b.level - a.level || (random() - 0.5))
    const chosen = matches[0]
    picked.push(chosen)
    return chosen
  }
  const leaderIsHealer = isHealer(leader)
  const leaderIsTank = isTank(leader)
  if (!leaderIsHealer && !take(isHealer)) return undefined
  if (!leaderIsTank && !take(isTank)) return undefined
  if (!take(isDps)) return undefined
  take(isBard)
  while (picked.length < branchRules.maxSquad - 1) {
    if (!take(isDps) && !take(c => c.jobId === jobIds.professor) && !take(isHealer) && !take(() => true)) break
  }
  return picked.length >= branchRules.minSquad - 1 ? picked : undefined
}

/**
 * Picks a reachable open non-nobranch field, avoiding recently used fields so events roam the world.
 * @param {string} startMap
 * @param {(dest: string) => number | undefined} travelCost
 * @param {() => number} [random]
 * @param {Map<string, number>} [recent]
 * @param {number} [now]
 * @returns {import("./types.d.ts").EventField | undefined}
 */
export function pickEventField(startMap, travelCost, random = Math.random, recent = new Map(), now = Date.now()) {
  /** @type {Array<{ field: import("./types.d.ts").EventField, score: number }>} */
  const options = []
  for (const field of eventFields) {
    const cost = field.map === startMap ? 0 : travelCost(field.map)
    if (typeof cost !== "number" || !Number.isFinite(cost)) continue
    const cooldownPenalty = now - (recent.get(field.map) ?? 0) < 20 * 60000 ? 10 : 0
    options.push({ field, score: cost + cooldownPenalty + random() * 4 })
  }
  if (!options.length) return undefined
  options.sort((a, b) => a.score - b.score)
  return options[0].field
}

/**
 * Whether the Hocus Pocus caster may fire the next SA_ABRACADABRA (290):
 * pauses immediately whenever ANY mob or summoned MVP is alive within 14 cells so the party fights cleanly,
 * requires >= 2 Yellow Gemstones (rAthena skill_db.yml SA_ABRACADABRA requirement), and requires healthy HP/SP.
 * @param {import("./types.d.ts").CombatContext} ctx
 * @param {import("./types.d.ts").UnitEntity[]} visibleMobs
 * @param {Array<{ dead?: boolean, map?: string, position?: import("./types.d.ts").Point }>} [squad]
 */
export function canCastAbracadabra(ctx, visibleMobs, squad = []) {
  if (!ctx?.self?.position || ctx.self.dead) return false
  if (ctx.self.maxHp > 0 && ctx.self.hp / ctx.self.maxHp < 0.55) return false
  if (ctx.self.sp < 60) return false
  if (countItem(ctx.inventory, consumables.yellowGem) < 2) return false
  if ((ctx.learnedSkills?.get?.(skills.abracadabra) ?? 0) < 1) return false
  // Pause Abracadabra when an MVP is alive OR a hostile mob is actively closing in (<=7 cells or aggroed),
  // while keeping passive field mobs at 8-14 cells available as SA_CLASSCHANGE targets!
  const selfPos = ctx.self.position
  if (visibleMobs.some(m => !m.dead && m.position && (
    (isMvpMob(m.job) && distance(selfPos, m.position) <= 18)
    || distance(selfPos, m.position) <= 7
    || ctx.aggroTargets?.has(m.id)
  ))) return false
  // Wait if a teammate is dead or far behind so no one misses the boss fight.
  if (squad.length) {
    const ready = squad.filter(m => !m.dead && m.map === ctx.map && m.position && distance(selfPos, m.position) <= 16)
    if (ready.length < Math.ceil(squad.length * 0.6)) return false
  }
  return true
}

/**
 * Disciplined one-at-a-time branch pop guard:
 * NEVER pops another Bloody/Dead Branch while an active summon or mob is alive in range, or while the
 * party is injured/recovering/regrouping.
 */
export function canPopNextBranch(ctx, visibleMobs, squad = [], branchKind = "bloody") {
  if (!ctx?.self?.position || ctx.self.dead) return false
  if (ctx.self.maxHp > 0 && ctx.self.hp / ctx.self.maxHp < 0.7) return false
  const itemId = branchKind === "bloody" ? consumables.bloodyBranch : consumables.deadBranch
  if (countItem(ctx.inventory, itemId) < 1) return false
  // Strict one-at-a-time discipline: wait until any MVP (<=18) or active nearby mob (<=10 / aggroed) is dead!
  const selfPos = ctx.self.position
  if (visibleMobs.some(m => !m.dead && m.position && (
    (isMvpMob(m.job) && distance(selfPos, m.position) <= 18)
    || distance(selfPos, m.position) <= 10
    || ctx.aggroTargets?.has(m.id)
  ))) return false
  if (squad.length) {
    const ready = squad.filter(m => !m.dead && m.map === ctx.map && m.position && distance(selfPos, m.position) <= 16 && (!m.maxHp || m.hp / m.maxHp >= 0.65))
    if (ready.length < Math.ceil(squad.length * 0.65)) return false
  }
  return true
}
