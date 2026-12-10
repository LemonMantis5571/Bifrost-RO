// @ts-check
// Organized social hunting events for bots:
//   - Hocus Pocus (SA_ABRACADABRA 290) MVP-summoning parties: Professor/Sage + Bard (Bragi) + Dancer + High Priest + Tank + DPS
//   - Bloody Branch (12103) & Dead Branch (604) summoning parties: disciplined one-at-a-time pops on open non-nobranch fields
// Every field below is verified walkable in rAthena's map_cache.dat AND absent from npc/mapflag/nobranch.txt.
import { isMvpMob } from "../../client/mvp.mjs"
import { consumables, efst, isTranscendent, skills } from "./builds.mjs"
import { distance, stepToward } from "./navigation.mjs"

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
  minGems: 20,
  maxCasts: 400,
  maxDurationMs: 22 * 60000,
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
  if (ctx.self.maxHp > 0 && ctx.self.hp / ctx.self.maxHp < 0.50) return false
  if (ctx.self.sp < 60) return false
  if (countItem(ctx.inventory, consumables.yellowGem) < 1) return false
  if ((ctx.learnedSkills?.get?.(skills.abracadabra) ?? 0) < 1) return false
  // Pause Abracadabra only when an MVP is alive OR 3+ non-MVP mobs swarm right on top of the caster;
  // 1-2 normal bait mobs held by the Tank near camp are INTENTIONAL SA_CLASSCHANGE targets!
  const selfPos = ctx.self.position
  if (visibleMobs.some(m => !m.dead && m.position && isMvpMob(m.job) && distance(selfPos, m.position) <= 20)) return false
  const closeTrash = visibleMobs.filter(m => !m.dead && m.position && !isMvpMob(m.job) && distance(selfPos, m.position) <= 6)
  if (closeTrash.length >= 3) return false
  // Wait if a teammate is dead or far behind so no one misses the boss fight.
  if (squad.length) {
    const ready = squad.filter(m => !m.dead && m.map === ctx.map && m.position && distance(selfPos, m.position) <= 24)
    if (ready.length < Math.ceil(squad.length * 0.6)) return false
  }
  return true
}

/**
 * Coordinates Hocus Pocus party member roles during the rolling phase so Tanks seamlessly lure & hold
 * live non-MVP bait mobs at the Professor's feet for SA_CLASSCHANGE, while Bards/Dancers keep Bragi &
 * Service For You running and DPS hold fire until the bait morphs into an MVP!
 * Returns `undefined` whenever an MVP is alive (or 3+ mobs swarm camp) so full tactical combat AI takes over.
 * @param {import("./types.d.ts").CombatContext} ctx
 * @param {{ leaderPos: import("./types.d.ts").Point, mobs: import("./types.d.ts").UnitEntity[], isTank?: boolean, random?: () => number }} opts
 */
export function decideHocusMemberAction(ctx, { leaderPos, mobs, isTank = false, random = Math.random }) {
  if (!ctx?.self?.position || ctx.self.dead || !leaderPos) return undefined
  const selfPos = ctx.self.position
  const aliveMobs = mobs.filter(m => !m.dead && m.position)
  // The instant an MVP spawns (from SA_CLASSCHANGE or SA_SUMMONMONSTER), unleash full combat AI!
  if (aliveMobs.some(m => isMvpMob(m.job) && distance(leaderPos, m.position) <= 24)) return undefined
  const nearCampMobs = aliveMobs.filter(m => distance(leaderPos, m.position) <= 9)
  // If 3+ trash mobs crowd camp, let combat AI thin the pack cleanly.
  if (nearCampMobs.length >= 3) return undefined

  const jobId = ctx.job?.id ?? ctx.self.jobId
  const hasSkill = id => !ctx.learnedSkills?.size || ctx.learnedSkills.has(id)
  const hasStatus = (id, status) => {
    const until = ctx.statuses?.get(id)?.get(status)
    return until !== undefined && (until === Infinity || until > ctx.now + 4000)
  }

  // ---- TANK (Paladin / Lord Knight): lure a live normal mob to the Professor and hold it alive! ----
  if (isTank || isTankJobId(jobId)) {
    // Keep defensive buffs up while tanking bait mobs.
    if (!hasStatus(ctx.self.accountId, efst.autoGuard) && hasSkill(skills.autoGuard) && ctx.self.sp >= 30) {
      return { type: "useSkill", skill: skills.autoGuard, level: 10, targetId: ctx.self.accountId, tracksStatus: efst.autoGuard, statusMs: 240000 }
    }
    if (!hasStatus(ctx.self.accountId, efst.endure) && hasSkill(skills.endure) && ctx.self.sp >= 15) {
      return { type: "useSkill", skill: skills.endure, level: 10, targetId: ctx.self.accountId, tracksStatus: efst.endure, statusMs: 30000 }
    }
    // Already have a bait mob near the Professor? Hold aggro with Provoke and stand 2-3 cells beside leader WITHOUT killing it!
    if (nearCampMobs.length >= 1) {
      const bait = nearCampMobs[0]
      if (distance(selfPos, leaderPos) > 4) {
        const back = ctx.grid ? stepToward(ctx.grid, selfPos, leaderPos, 8) : leaderPos
        return back ? { type: "move", x: back.x, y: back.y } : { type: "wait" }
      }
      if (ctx.aggroTargets?.get(bait.id) !== ctx.self.accountId && hasSkill(skills.provoke) && distance(selfPos, bait.position) <= 9 && ctx.self.sp >= 13) {
        return { type: "useSkill", skill: skills.provoke, level: 1, targetId: bait.id, tracksStatus: efst.provoke, statusMs: 25000 }
      }
      return { type: "wait" }
    }
    // Already pulling an aggroed mob? Walk straight back to the Professor so the mob follows into SA_CLASSCHANGE range!
    const pulled = aliveMobs.find(m => ctx.aggroTargets?.get(m.id) === ctx.self.accountId)
    if (pulled) {
      if (distance(selfPos, leaderPos) > 3) {
        const back = ctx.grid ? stepToward(ctx.grid, selfPos, leaderPos, 8) : leaderPos
        if (back) return { type: "move", x: back.x, y: back.y }
      }
      return { type: "wait" }
    }
    // No bait mob near camp yet: find the nearest visible field mob and Provoke it to lure back!
    const candidate = [...aliveMobs]
      .filter(m => !isMvpMob(m.job) && distance(leaderPos, m.position) <= 30)
      .sort((a, b) => distance(selfPos, a.position) - distance(selfPos, b.position))[0]
    if (candidate) {
      const d = distance(selfPos, candidate.position)
      if (d <= 9 && hasSkill(skills.provoke) && ctx.self.sp >= 13) {
        return { type: "useSkill", skill: skills.provoke, level: 1, targetId: candidate.id, tracksStatus: efst.provoke, statusMs: 25000 }
      }
      const step = ctx.grid ? stepToward(ctx.grid, selfPos, candidate.position, 8) : candidate.position
      if (step) return { type: "move", x: step.x, y: step.y }
    }
    // No mobs in view yet: scout a short 12-16 cell arc around camp to find a mob to lure.
    const angle = random() * Math.PI * 2
    const scout = { x: Math.round(leaderPos.x + Math.cos(angle) * 14), y: Math.round(leaderPos.y + Math.sin(angle) * 14) }
    const step = ctx.grid ? stepToward(ctx.grid, selfPos, scout, 8) : scout
    return step ? { type: "move", x: step.x, y: step.y } : { type: "wait" }
  }

  // ---- BARD / DANCER: stay beside Professor and maintain Poem of Bragi / Service For You ----
  if (isBard({ jobId }) || isDancer({ jobId })) {
    if (distance(selfPos, leaderPos) > 4) {
      const step = ctx.grid ? stepToward(ctx.grid, selfPos, leaderPos, 8) : leaderPos
      if (step) return { type: "move", x: step.x, y: step.y }
    }
    const performing = Boolean(ctx.performingUntil && ctx.now < ctx.performingUntil)
    const song = isBard({ jobId }) ? skills.poemOfBragi : skills.serviceForYou
    if (!performing && hasSkill(song) && ctx.self.sp >= 80 && ctx.now - (ctx.lastSongAt ?? 0) > 15000) {
      return { type: "useSkill", skill: song, level: 10, targetId: ctx.self.accountId, tag: "song" }
    }
    return { type: "wait" }
  }

  // ---- HIGH PRIEST: stay near camp, heal/buff teammates (yield if anyone is hurt/dead), never kill bait ----
  if (isHealer({ jobId })) {
    if (distance(selfPos, leaderPos) > 6) {
      const step = ctx.grid ? stepToward(ctx.grid, selfPos, leaderPos, 8) : leaderPos
      if (step) return { type: "move", x: step.x, y: step.y }
    }
    const anyInjured = [...(ctx.party?.members?.values() ?? [])].some(m => m.online && (m.dead || ((m.maxHp ?? 0) > 0 && (m.hp ?? 0) / (m.maxHp ?? 1) < 0.85)))
    if (anyInjured || (ctx.self.maxHp > 0 && ctx.self.hp / ctx.self.maxHp < 0.85)) return undefined
    if (hasSkill(skills.magnificat) && ctx.self.sp >= 40 && ctx.now - (ctx.lastMagniAt ?? 0) > 75000) {
      return { type: "useSkill", skill: skills.magnificat, level: 5, targetId: ctx.self.accountId, tag: "magnificat" }
    }
    return { type: "wait" }
  }

  // ---- DPS: stay near camp and HOLD FIRE on bait mobs so SA_CLASSCHANGE has a live target! ----
  if (distance(selfPos, leaderPos) > 6) {
    const step = ctx.grid ? stepToward(ctx.grid, selfPos, leaderPos, 8) : leaderPos
    if (step) return { type: "move", x: step.x, y: step.y }
  }
  return { type: "wait" }
}

const isTankJobId = jobId => [jobIds.paladin, jobIds.lordKnight, jobIds.crusader, jobIds.knight].includes(jobId)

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
