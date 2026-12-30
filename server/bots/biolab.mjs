// @ts-check
// Pro-grade Pre-Renewal Bio Lab 3 (lhz_dun03) tactical AI, ground-cell discipline, and expedition squad builder.
//
// Follows classic Pre-Renewal Lighthalzen Somatology Laboratory F3 party mechanics (rAthena db/pre-re/mob_db.yml,
// npc/pre-re/mobs/dungeons/lhz_dun.txt, and npc/warps/dungeons/lhz_dun.txt at RATHENA_REF):
//   - Entry requirement (lhz_dun5-1): Transcendent Lv 90+ or 2nd Class Lv 95+.
//   - Zero Pneuma / Safety Wall overlap: Pneuma (3x3, 10s) vs ranged Cecil Damon; Safety Wall (1x1) vs melee
//     Seyren / Eremes / Howard / Margaretha; never cast one on top of the other (Pre-Renewal blocks/cancels it).
//   - Element & immunity discipline: High Wizard never wastes elemental magic on high-MDEF Ghost-3 Kathryne Keyron;
//     Champion never wastes Neutral Asura Strike on Ghost-3 Kathryne (0 dmg); Sniper swaps to Ghost/Fire/Silver
//     arrows vs Kathryne, Fire arrows vs Earth-4 Howard, and never shoots Holy arrows at Holy-3 Margaretha.
//   - Professor plays textbook support: Spell Breaker on casting Kathryne/Margaretha, Dispell on Seyren/Howard/
//     Margaretha buffs, Spider Web on loose melee mobs threatening backline, Indulge + Soul Exhale SP battery.
//   - Clean camp & tactical Fly Wing retreat when swarmed with a fallen tank or healer.
import { consumables, efst, isTranscendent, jobOf, levelOf, skills } from "./builds.mjs"
import { distance, findDenseCluster, hasLineOfSight, isWalkable, kiteCell, normalizeMapName, stepToward } from "./navigation.mjs"

export const isBiolabMap = map => /^lhz_dun0[1-3]$/.test(normalizeMapName(map))
export const isBiolab3 = map => normalizeMapName(map) === "lhz_dun03"

// Exact Bio Lab 3 mob & MVP tactical profiles (db/pre-re/mob_db.yml & npc/pre-re/mobs/dungeons/lhz_dun.txt).
export const biolabMobs = Object.freeze({
  // Normal Bio Lab 3 spawns
  1634: { key: "seyren", name: "Seyren Windsor", role: "melee", element: "Fire", eleLv: 3, mvp: false, dispell: true },
  1635: { key: "eremes", name: "Eremes Guile", role: "melee", element: "Poison", eleLv: 4, mvp: false, dispell: false },
  1636: { key: "howard", name: "Howard Alt-Eisen", role: "melee", element: "Earth", eleLv: 4, mvp: false, dispell: true },
  1637: { key: "margaretha", name: "Margaretha Sorin", role: "support", element: "Holy", eleLv: 3, mvp: false, dispell: true },
  1638: { key: "cecil", name: "Cecil Damon", role: "ranged", element: "Wind", eleLv: 3, mvp: false, dispell: false },
  1639: { key: "kathryne", name: "Kathryne Keyron", role: "magic", element: "Ghost", eleLv: 3, mvp: false, dispell: false, magicImmune: true, neutralImmune: true },
  // Mini-boss / MVP / Aura Bio Lab 3 variants
  1640: { key: "seyren", name: "Lord Knight Seyren", role: "melee", element: "Fire", eleLv: 3, mvp: true, dispell: true },
  1641: { key: "eremes", name: "Assassin Cross Eremes", role: "melee", element: "Poison", eleLv: 4, mvp: true, dispell: true },
  1642: { key: "howard", name: "Whitesmith Howard", role: "melee", element: "Earth", eleLv: 4, mvp: true, dispell: true },
  1643: { key: "margaretha", name: "High Priest Margaretha", role: "support", element: "Holy", eleLv: 3, mvp: true, dispell: true },
  1644: { key: "cecil", name: "Sniper Cecil", role: "ranged", element: "Wind", eleLv: 3, mvp: true, dispell: true },
  1645: { key: "kathryne", name: "High Wizard Kathryne", role: "magic", element: "Ghost", eleLv: 3, mvp: true, dispell: true, magicImmune: true, neutralImmune: true },
  1646: { key: "seyren", name: "Lord Knight Seyren", role: "melee", element: "Fire", eleLv: 3, mvp: true, dispell: true },
  1647: { key: "eremes", name: "Assassin Cross Eremes", role: "melee", element: "Poison", eleLv: 4, mvp: true, dispell: true },
  1648: { key: "howard", name: "Whitesmith Howard", role: "melee", element: "Earth", eleLv: 4, mvp: true, dispell: true },
  1649: { key: "margaretha", name: "High Priest Margaretha", role: "support", element: "Holy", eleLv: 3, mvp: true, dispell: true },
  1650: { key: "cecil", name: "Sniper Cecil", role: "ranged", element: "Wind", eleLv: 3, mvp: true, dispell: true },
  1651: { key: "kathryne", name: "High Wizard Kathryne", role: "magic", element: "Ghost", eleLv: 3, mvp: true, dispell: true, magicImmune: true, neutralImmune: true },
})

// Verified walkable Bio Lab 3 camp anchors (db/map_cache.dat).
export const biolabCamps = Object.freeze([
  { name: "Center Entry", x: 140, y: 133 },
  { name: "North Hall", x: 140, y: 195 },
  { name: "West Hall", x: 65, y: 140 },
  { name: "East Hall", x: 215, y: 140 },
  { name: "South Hall", x: 140, y: 70 },
])

export const biolabProfile = mob => biolabMobs[mob?.job]

/** Whether a bot meets rAthena's official lhz_dun5-1 level gate (Transcendent 90+, 2nd Class 95+). */
export function canEnterBiolab3(bot) {
  const job = typeof bot?.job === "string" ? jobOf(bot.job) : bot?.job
  const level = levelOf(bot)
  if (!job) return false
  return isTranscendent(job) ? level >= 90 : level >= 95
}

/**
 * Selects a balanced pro Bio Lab 3 expedition squad (5 to 8 members total including leader):
 * Tank (Paladin/LK) + High Priest + High Wizard + Physical DPS (Sniper/Champion/SinX) + Professor + optional Bard/Dancer.
 * Returns the companion list (excluding leader) or undefined if minimum core roles cannot be filled.
 *
 * Each entry names its job as `jobName` or in `job` (builds.mjs jobOf). The bots only gave `job` and the roles only
 * read `jobName`, so no squad ever took a Professor, a Bard or a Dancer.
 */
export function chooseBiolabSquad(leader, candidates, random = Math.random) {
  if (!canEnterBiolab3(leader)) return undefined
  const eligible = candidates.filter(entry => canEnterBiolab3(entry))
  const picked = []
  const used = new Set()
  const take = predicate => {
    const matches = eligible.filter(entry => !used.has(entry) && predicate(entry))
    if (!matches.length) return undefined
    const choice = matches[Math.floor(random() * matches.length)]
    used.add(choice)
    picked.push(choice)
    return choice
  }
  const jobNameOf = entry => entry.jobName ?? entry.job?.name
  const hasRole = predicate => predicate(leader) || picked.some(predicate)
  const isTank = e => jobNameOf(e) === "Paladin" || jobNameOf(e) === "Lord Knight" || e.archetype === "tank"
  const isHealer = e => jobNameOf(e) === "High Priest" || e.archetype === "support"
  const isWiz = e => jobNameOf(e) === "High Wizard" || e.archetype === "caster"
  const isProf = e => jobNameOf(e) === "Professor" || jobNameOf(e) === "Sage"
  const isPhysDps = e => jobNameOf(e) === "Sniper" || jobNameOf(e) === "Champion" || jobNameOf(e) === "Assassin Cross" || e.archetype === "ranged" || e.archetype === "melee"
  const isPerformer = e => Boolean(jobOf(jobNameOf(e))?.song)

  // Core pro Bio Lab 3 spine: Tank + High Priest + High Wizard + Physical DPS (for Kathryne!) + Professor (SP/Dispell).
  if (!hasRole(isTank)) take(e => jobNameOf(e) === "Paladin") ?? take(isTank)
  if (!hasRole(isHealer)) take(e => jobNameOf(e) === "High Priest") ?? take(isHealer)
  if (!hasRole(isWiz)) take(e => jobNameOf(e) === "High Wizard") ?? take(isWiz)
  if (!hasRole(isPhysDps)) take(e => jobNameOf(e) === "Sniper") ?? take(e => jobNameOf(e) === "Champion") ?? take(isPhysDps)
  if (!hasRole(isProf)) take(e => jobNameOf(e) === "Professor") ?? take(isProf)

  // Verify the non-negotiable core: Tank + Healer + Physical DPS (or High Wizard) and at least 4 companions (5 total).
  if (!hasRole(isTank) || !hasRole(isHealer) || !hasRole(isPhysDps)) return undefined

  // Optional pro slots up to 7 companions (8-person party): Bard (Bragi), 2nd High Priest, Sniper/Champion, Dancer.
  if (picked.length < 7 && !hasRole(isPerformer)) take(e => jobOf(jobNameOf(e))?.song === skills.poemOfBragi) ?? take(isPerformer)
  if (picked.length < 7) take(e => jobNameOf(e) === "Sniper" || jobNameOf(e) === "Champion" || jobNameOf(e) === "High Priest")
  while (picked.length < 6) {
    if (!take(e => isPhysDps(e) || isWiz(e) || isHealer(e) || isProf(e) || isPerformer(e))) break
  }
  return picked.length >= 4 ? picked : undefined
}

// ---- Strict Safety Wall / Pneuma ground-cell tracking ----

/**
 * Records a Safety Wall ("sw": 1x1, 20s) or Pneuma ("pneuma": 3x3, 10s) on the shared ground-cell map. One that is
 * still being cast counts only for the time a cast takes, because it may be interrupted.
 */
export function noteGroundProtection(groundCells, { kind, x, y, now, casting = false }) {
  if (!groundCells) return
  const rx = Math.round(x)
  const ry = Math.round(y)
  const key = `${kind}:${rx},${ry}`
  const until = now + (casting ? 2500 : kind === "pneuma" ? 10000 : 20000)
  groundCells.set(key, { kind, x: rx, y: ry, until: Math.max(until, groundCells.get(key)?.until ?? 0) })
  for (const [key, entry] of groundCells) {
    if (entry.until <= now) groundCells.delete(key)
  }
}

/** Whether `cell` is currently covered by an active Pneuma (3x3 block). */
export function hasActivePneuma(groundCells, cell, now) {
  if (!groundCells || !cell) return false
  for (const entry of groundCells.values()) {
    if (entry.kind === "pneuma" && entry.until > now && Math.abs(entry.x - cell.x) <= 1 && Math.abs(entry.y - cell.y) <= 1) {
      return true
    }
  }
  return false
}

/** Whether `cell` is currently covered by an active Safety Wall (exact cell). */
export function hasActiveSafetyWall(groundCells, cell, now) {
  if (!groundCells || !cell) return false
  const rx = Math.round(cell.x)
  const ry = Math.round(cell.y)
  for (const entry of groundCells.values()) {
    if (entry.kind === "sw" && entry.until > now && entry.x === rx && entry.y === ry) {
      return true
    }
  }
  return false
}

/** Pre-Renewal rule: Safety Wall fails if placed inside a 3x3 Pneuma zone. */
export function canPlaceSafetyWall(groundCells, cell, now) {
  return !hasActiveSafetyWall(groundCells, cell, now) && !hasActivePneuma(groundCells, cell, now)
}

/** Pre-Renewal rule: Pneuma fails or cancels if its 3x3 zone overlaps an active Safety Wall cell. */
export function canPlacePneuma(groundCells, cell, now) {
  if (!cell) return false
  if (hasActivePneuma(groundCells, cell, now)) return false
  if (!groundCells) return true
  const rx = Math.round(cell.x)
  const ry = Math.round(cell.y)
  for (const entry of groundCells.values()) {
    if (entry.kind === "sw" && entry.until > now && Math.abs(entry.x - rx) <= 1 && Math.abs(entry.y - ry) <= 1) {
      return false
    }
  }
  return true
}

// ---- Helpers ----

const pct = (value, max) => (max > 0 ? value / max : 1)
const findItem = (inventory, id) => {
  for (const item of inventory?.values() ?? []) if (item.id === id && item.count > 0) return item
  return undefined
}
const hasStatus = (statuses, id, status, now) => {
  const until = statuses?.get(id)?.get(status)
  return until !== undefined && (until === Infinity || until > now + 4000)
}
const canCast = (ctx, skillId, minSp = 0) => {
  if (ctx.actDelayUntil && ctx.now < ctx.actDelayUntil) return false
  if (ctx.learnedSkills?.size && !ctx.learnedSkills.has(skillId)) return false
  if (ctx.self.maxSp > 0 && ctx.self.sp < minSp) return false
  if (ctx.now < (ctx.cooldowns?.get(skillId) ?? 0)) return false
  return true
}
const isTankJob = jobId => [7, 14, 4008, 4015].includes(jobId)
const isSupportJob = jobId => [8, 4009].includes(jobId)
const isCasterJob = jobId => [9, 16, 4010, 4017].includes(jobId)

function moveIntoRange(ctx, targetPos, range) {
  const d = distance(ctx.self.position, targetPos)
  if (d <= range && hasLineOfSight(ctx.grid, ctx.self.position, targetPos)) return undefined
  const step = stepToward(ctx.grid, ctx.self.position, targetPos, 8)
  return step ? { type: "move", x: step.x, y: step.y } : undefined
}

/**
 * Tactical wipe-prevention check in Bio Lab 3: if 4+ Bio Lab mobs swarm simultaneously while the tank or healer
 * is dead, or a non-tank is critically low (<32% HP) with a melee Bio Lab mob within 2 cells and no Safety Wall,
 * cleanly Fly Wing or Teleport instead of feeding one-by-one.
 */
export function shouldRetreatBiolab(ctx, allies, mobs) {
  const { self, inventory, groundCells, now } = ctx
  if (self.dead || !isBiolab3(ctx.map) || !mobs.length) return undefined
  const bioMobs = mobs.filter(m => biolabProfile(m) && distance(self.position, m.position) <= 10)
  if (!bioMobs.length) return undefined

  const tankDead = allies.some(a => isTankJob(a.job) && a.dead)
  const healerDead = allies.some(a => isSupportJob(a.job) && a.dead)
  const swarmed = bioMobs.length >= 4 && (tankDead || healerDead)
  const closeMelee = bioMobs.some(m => biolabProfile(m)?.role === "melee" && distance(self.position, m.position) <= 2.5)
  const squishyInDanger = !isTankJob(self.jobId) && pct(self.hp, self.maxHp) < 0.32 && closeMelee && !hasActiveSafetyWall(groundCells, self.position, now)
  if (!swarmed && !squishyInDanger) return undefined

  if (canCast(ctx, skills.teleport, 10)) {
    return { type: "useSkill", skill: skills.teleport, level: 1, targetId: self.accountId, tag: "biolabRetreat" }
  }
  const flyWing = findItem(inventory, consumables.flyWing)
  if (flyWing && now - (ctx.lastItemAt ?? 0) >= 600) {
    return { type: "useItem", index: flyWing.index, itemId: flyWing.id, tag: "biolabRetreat" }
  }
  return undefined
}

/**
 * Picks the optimal Pre-Renewal Sniper arrow ID for a Bio Lab 3 target:
 * - Kathryne (Ghost 3): Immaterial Arrow (Ghost, 200%) -> Silver Arrow (Holy, 100%) -> Fire Arrow (100%) — NEVER Neutral (0%)!
 * - Howard (Earth 4): Fire Arrow (200%)
 * - Margaretha (Holy 3): Fire Arrow / Immaterial Arrow / Neutral Arrow — NEVER Silver Arrow (Holy 0%!)
 * - Seyren / Eremes / Cecil: Silver / Neutral / Fire (never wasted immune element).
 */
export function chooseBiolabArrow(profile, inventory) {
  if (!profile || !inventory) return undefined
  let prefs
  if (profile.key === "kathryne") {
    prefs = [consumables.immaterialArrow, consumables.silverArrow, consumables.fireArrow]
  } else if (profile.key === "howard") {
    prefs = [consumables.fireArrow, consumables.silverArrow, consumables.arrow]
  } else if (profile.key === "margaretha") {
    prefs = [consumables.fireArrow, consumables.immaterialArrow, consumables.arrow]
  } else {
    prefs = [consumables.silverArrow, consumables.fireArrow, consumables.arrow]
  }
  for (const id of prefs) {
    const stack = findItem(inventory, id)
    if (stack) return stack
  }
  return undefined
}

/**
 * Pro Bio Lab 3 (`lhz_dun03`) tactical decision engine. Runs BEFORE generic class AI when on `lhz_dun03` so
 * bots make zero rookie mistakes while retaining full healing/resurrection/survival from combat.mjs.
 * @param {import("./types.d.ts").CombatContext} ctx
 * @param {import("./types.d.ts").PartyAlly[]} allies
 * @param {import("./types.d.ts").UnitEntity[]} mobs
 */
export function decideBiolabAction(ctx, allies, mobs) {
  if (!isBiolab3(ctx.map) || !ctx.self?.position || ctx.self.dead) return undefined
  const { self, job, inventory, statuses, now, groundCells, grid } = ctx
  const selfPos = ctx.self.position
  const bioMobs = mobs.filter(m => Boolean(biolabProfile(m)))
  if (!bioMobs.length) return undefined

  // 0. Clean tactical retreat if swarmed or about to be one-shot without Safety Wall.
  const retreat = shouldRetreatBiolab(ctx, allies, bioMobs)
  if (retreat) return retreat

  const losBio = bioMobs.filter(m => hasLineOfSight(ctx.grid, self.position, m.position))
  const cecil = losBio.find(m => biolabProfile(m)?.key === "cecil" && distance(self.position, m.position) <= 13)
  const kathryne = losBio.find(m => biolabProfile(m)?.key === "kathryne" && distance(self.position, m.position) <= 13)
  const margaretha = losBio.find(m => biolabProfile(m)?.key === "margaretha" && distance(self.position, m.position) <= 13)
  const meleeBio = losBio.filter(m => biolabProfile(m)?.role === "melee")

  // ---- 1. HIGH PRIEST / PRIEST ----
  if (job.archetype === "support") {
    // 1a. Emergency heal/res remain top priority (yield to combat.mjs if anyone is dead or critical < 65%).
    const deadAlly = allies.find(a => a.dead && !a.isSelf && a.position && distance(self.position, a.position) <= 14)
    const criticalAlly = allies.find(a => !a.dead && a.position && a.maxHp > 0 && pct(a.hp, a.maxHp) < 0.65 && distance(self.position, a.position) <= 12)
    if (deadAlly || criticalAlly) return undefined

    // 1b. Strict Pneuma vs Safety Wall discipline (NEVER overlap!).
    const tank = allies.find(a => !a.dead && a.position && isTankJob(a.job) && distance(selfPos, a.position) <= 9) ?? allies.find(a => a.isSelf)
    const tankPos = tank?.position ?? selfPos
    const meleeOnTank = meleeBio.some(m => distance(tankPos, m.position) <= 3.5)
    const cecilNear = Boolean(cecil)

    // Against melee Bio Lab mobs (Seyren/Eremes/Howard) on tank -> Safety Wall (only if no Pneuma blocks it!).
    if (meleeOnTank && findItem(inventory, consumables.blueGem) && canCast(ctx, skills.safetyWall, 40)
      && canPlaceSafetyWall(groundCells, tankPos, now) && now - (ctx.lastSafetyWallAt ?? 0) > 4500) {
      return { type: "useSkillAt", skill: skills.safetyWall, level: 10, x: Math.round(tankPos.x), y: Math.round(tankPos.y), tag: "safetyWall" }
    }
    // Against ranged Cecil Damon (when no SW occupies the 3x3 zone) -> Pneuma!
    if (cecilNear && !meleeOnTank && canCast(ctx, skills.pneuma, 10)
      && canPlacePneuma(groundCells, tankPos, now) && now - (ctx.lastPneumaAt ?? 0) > 6000) {
      return { type: "useSkillAt", skill: skills.pneuma, level: 1, x: Math.round(tankPos.x), y: Math.round(tankPos.y), tag: "pneuma" }
    }
    // Protect self/backline with Pneuma if Cecil threatens us and our own tile has no Safety Wall.
    if (cecilNear && tank && !tank.isSelf && distance(selfPos, tankPos) > 2 && canCast(ctx, skills.pneuma, 10)
      && canPlacePneuma(groundCells, selfPos, now) && now - (ctx.lastPneumaAt ?? 0) > 6000) {
      return { type: "useSkillAt", skill: skills.pneuma, level: 1, x: Math.round(selfPos.x), y: Math.round(selfPos.y), tag: "pneuma" }
    }

    // 1c. Mandatory Assumptio upkeep on Tank & key party members in Bio Lab 3.
    if (canCast(ctx, skills.assumptio, 60)) {
      const needAssump = allies.find(a => !a.dead && a.position && distance(self.position, a.position) <= 9
        && (a.isSelf || isTankJob(a.job) || isCasterJob(a.job) || a.leader)
        && !hasStatus(statuses, a.id, efst.assumptio, now))
      if (needAssump) {
        return { type: "useSkill", skill: skills.assumptio, level: 5, targetId: needAssump.id, tracksStatus: efst.assumptio, statusMs: 90000 }
      }
    }

    // 1d. Lex Aeterna priority: Kathryne (so Sniper deletes her) > Margaretha > Bio Lab MVP > any Bio Lab mob!
    if (canCast(ctx, skills.lexAeterna, 10) && now - (ctx.lastLexAt ?? 0) > 3500) {
      const lexPick = [kathryne, margaretha, losBio.find(m => biolabProfile(m)?.mvp), losBio[0]]
        .find(m => m && distance(self.position, m.position) <= 9 && !hasStatus(statuses, m.id, efst.lexAeterna, now))
      if (lexPick) return { type: "useSkill", skill: skills.lexAeterna, level: 1, targetId: lexPick.id, tag: "lex" }
    }
    return undefined
  }

  // ---- 2. PROFESSOR / SAGE ----
  if (job.name === "Professor" || job.name === "Sage") {
    // 2a. Spell Breaker IMMEDIATELY on casting Kathryne or Margaretha (stops Storm Gust / Meteor / Heal!).
    const castingBio = losBio.find(m => m.castingUntil && m.castingUntil > now && distance(self.position, m.position) <= 9)
    if (castingBio && canCast(ctx, skills.spellBreaker, 10)) {
      return { type: "useSkill", skill: skills.spellBreaker, level: 5, targetId: castingBio.id, tag: "spellBreaker" }
    }

    // 2b. Spider Web (Fiber Lock) on any loose melee Bio Lab mob charging a non-tank squishy!
    if (findItem(inventory, consumables.cobweb) && canCast(ctx, skills.spiderWeb, 50) && now - (ctx.lastWebAt ?? 0) > 5000) {
      const looseMelee = meleeBio.find(m => distance(self.position, m.position) <= 9 && allies.some(a =>
        !a.dead && a.position && !isTankJob(a.job) && distance(a.position, m.position) <= 4.5,
      ))
      if (looseMelee) return { type: "useSkill", skill: skills.spiderWeb, level: 1, targetId: looseMelee.id, tag: "spiderWeb" }
    }

    // 2c. Dispell on Seyren (Two-Hand Quicken / Berserk), Howard (Adrenaline / Power Up), Margaretha (Assumptio), or MVPs.
    if (findItem(inventory, consumables.yellowGem) && canCast(ctx, skills.dispell, 15) && now - (ctx.lastDispellAt ?? 0) > 10000) {
      const dispellTarget = losBio.find(m => biolabProfile(m)?.dispell && distance(self.position, m.position) <= 9)
      if (dispellTarget) return { type: "useSkill", skill: skills.dispell, level: 5, targetId: dispellTarget.id, tag: "dispell" }
    }

    // 2d. Pro SP Battery: Indulge when SP < 55% & HP > 55%; Soul Exhale to High Priest / High Wizard / Champion / Sniper < 60% SP!
    if (canCast(ctx, skills.hpConversion, 1) && pct(self.sp, self.maxSp) < 0.55 && pct(self.hp, self.maxHp) > 0.55) {
      return { type: "useSkill", skill: skills.hpConversion, level: 5, targetId: self.accountId }
    }
    if (pct(self.sp, self.maxSp) > 0.50 && canCast(ctx, skills.soulChange, 5) && now - (ctx.lastExhaleAt ?? 0) > 6500) {
      const thirsty = allies
        .filter(a => !a.isSelf && !a.dead && a.position && distance(selfPos, a.position) <= 9
          && (isSupportJob(a.job) || isCasterJob(a.job) || a.job === 4016 || a.job === 4012 || a.leader)
          && ((a.maxSp ?? 0) > 0 ? pct(a.sp ?? 0, a.maxSp ?? 0) < 0.65 : true))
        .sort((a, b) => (isSupportJob(b.job) ? 1 : 0) - (isSupportJob(a.job) ? 1 : 0))[0]
      if (thirsty) return { type: "useSkill", skill: skills.soulChange, level: 1, targetId: thirsty.id, tag: "exhale" }
    }

    // 2e. Land Protector when 2+ Kathryne Keyron threaten camp (never overwrite active Safety Wall under tank!).
    const kathCount = losBio.filter(m => biolabProfile(m)?.key === "kathryne" && distance(selfPos, m.position) <= 11).length
    if (kathCount >= 2 && findItem(inventory, consumables.blueGem) && findItem(inventory, consumables.yellowGem)
      && canCast(ctx, skills.landProtector, 60) && now - (ctx.lastLpAt ?? 0) > 35000
      && !hasActiveSafetyWall(groundCells, selfPos, now)) {
      return { type: "useSkillAt", skill: skills.landProtector, level: 5, x: Math.round(selfPos.x), y: Math.round(selfPos.y), tag: "lp" }
    }

    // 2f. Fog Wall against Cecil when backline isn't covered by Pneuma.
    if (cecil && !hasActivePneuma(groundCells, selfPos, now) && canCast(ctx, skills.fogWall, 25) && now - (ctx.lastFogAt ?? 0) > 16000) {
      return { type: "useSkillAt", skill: skills.fogWall, level: 1, x: Math.round(selfPos.x), y: Math.round(selfPos.y), tag: "fogWall" }
    }
    return undefined
  }

  // ---- 3. PALADIN / LORD KNIGHT (TANK) ----
  if (job.archetype === "tank") {
    // 3a. Defender (-80% ranged dmg!) whenever Cecil Damon is in view!
    if (cecil && !hasStatus(statuses, self.accountId, efst.defender, now) && canCast(ctx, skills.defender, 30)) {
      return { type: "useSkill", skill: skills.defender, level: 5, targetId: self.accountId, tracksStatus: efst.defender, statusMs: 180000 }
    }
    // 3b. Auto Guard & Parrying & Endure before taking hits.
    if (!hasStatus(statuses, self.accountId, efst.autoGuard, now) && canCast(ctx, skills.autoGuard, 30)) {
      return { type: "useSkill", skill: skills.autoGuard, level: 10, targetId: self.accountId, tracksStatus: efst.autoGuard, statusMs: 240000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.parrying, now) && canCast(ctx, skills.parrying, 50)) {
      return { type: "useSkill", skill: skills.parrying, level: 10, targetId: self.accountId, tracksStatus: efst.parrying, statusMs: 55000 }
    }
    // 3c. Devotion on High Priest / High Wizard / Bard so stray Bio Lab spikes never one-shot backline.
    if (canCast(ctx, skills.devotion, 25)) {
      const ward = allies.find(a => !a.isSelf && !a.dead && a.position && distance(self.position, a.position) <= 8
        && (isSupportJob(a.job) || isCasterJob(a.job) || a.job === 19 || a.job === 20 || a.leader)
        && !hasStatus(statuses, a.id, efst.devotion, now))
      if (ward) return { type: "useSkill", skill: skills.devotion, level: 5, targetId: ward.id, tracksStatus: efst.devotion, statusMs: 75000 }
    }
    // 3d. Peel any non-MVP Bio Lab mob attacking a backline ally immediately via Provoke!
    const loose = losBio.find(m => !biolabProfile(m)?.mvp && distance(self.position, m.position) <= 9
      && ctx.aggroTargets?.get(m.id) && ctx.aggroTargets.get(m.id) !== self.accountId
      && !hasStatus(statuses, m.id, efst.provoke, now))
    if (loose && canCast(ctx, skills.provoke, 13)) {
      return { type: "useSkill", skill: skills.provoke, level: 10, targetId: loose.id, tracksStatus: efst.provoke, statusMs: 25000 }
    }
    return undefined
  }

  // ---- 4. HIGH WIZARD / WIZARD ----
  if (job.archetype === "caster") {
    if (!hasStatus(statuses, self.accountId, efst.energyCoat, now) && canCast(ctx, skills.energyCoat, 30)) {
      return { type: "useSkill", skill: skills.energyCoat, level: 1, targetId: self.accountId, tracksStatus: efst.energyCoat, statusMs: 270000 }
    }
    // Self-defense Safety Wall (ONLY if not overlapping Pneuma!).
    const closeMelee = meleeBio.filter(m => distance(self.position, m.position) <= 3.5)
    if (closeMelee.length) {
      if (findItem(inventory, consumables.blueGem) && canCast(ctx, skills.safetyWall, 40)
        && canPlaceSafetyWall(groundCells, selfPos, now) && now - (ctx.lastSafetyWallAt ?? 0) > 6000) {
        return { type: "useSkillAt", skill: skills.safetyWall, level: 10, x: Math.round(selfPos.x), y: Math.round(selfPos.y), tag: "safetyWall" }
      }
      const safe = grid && kiteCell(grid, selfPos, closeMelee, { anchor: ctx.anchor, desired: 8 })
      if (safe) return { type: "move", x: safe.x, y: safe.y }
    }

    // NEVER waste Storm Gust / Meteor / LoV / Jupitel on magic-immune Kathryne Keyron!
    const magicTargets = losBio.filter(m => !biolabProfile(m)?.magicImmune)
    if (magicTargets.length) {
      if (!hasStatus(statuses, self.accountId, efst.magicPower, now) && canCast(ctx, skills.magicPower, 50)) {
        return { type: "useSkill", skill: skills.magicPower, level: 10, targetId: self.accountId, tracksStatus: efst.magicPower, statusMs: 20000 }
      }
      const cluster = findDenseCluster(magicTargets, self.position, 9, 4)
      if (cluster) {
        // Quagmire strips Seyren's Two-Hand Quicken & slows melee Bio Lab mobs.
        const hasFastMelee = magicTargets.some(m => (biolabProfile(m)?.key === "seyren" || biolabProfile(m)?.key === "howard" || biolabProfile(m)?.key === "eremes") && distance(cluster, m.position) <= 4)
        if (hasFastMelee && canCast(ctx, skills.quagmire, 25) && now - (ctx.lastQuagAt ?? 0) > 15000) {
          return { type: "useSkillAt", skill: skills.quagmire, level: 5, x: cluster.x, y: cluster.y, tag: "quagmire" }
        }
        // Storm Gust is king in Bio Lab 3 (freezes crowd + 175% Water dmg vs Fire-3 Seyren!).
        if (canCast(ctx, skills.stormGust, 78)) {
          return { type: "useSkillAt", skill: skills.stormGust, level: 10, x: cluster.x, y: cluster.y, tag: "aoe" }
        }
        if (canCast(ctx, skills.jupitelThunder, 47)) {
          return { type: "useSkill", skill: skills.jupitelThunder, level: 10, targetId: cluster.target.id, tag: "aoe" }
        }
      }
      return moveIntoRange(ctx, magicTargets[0].position, 8)
    }

    // Only Kathryne Keyron in sight: use Magic Crasher (physical MATK attack — actually hurts Kathryne!) instead of wasted elemental magic.
    if (kathryne) {
      if (canCast(ctx, skills.magicCrasher, 8)) {
        return moveIntoRange(ctx, kathryne.position, 8) ?? { type: "useSkill", skill: skills.magicCrasher, level: 1, targetId: kathryne.id }
      }
      // Otherwise hold safe range and let Sniper/physical DPS finish her.
      return { type: "wait" }
    }
    return undefined
  }

  // ---- 5. SNIPER / HUNTER (PRIMARY KATHRYNE & MARGARETHA KILLER) ----
  if (job.archetype === "ranged") {
    const closeMelee = meleeBio.filter(m => distance(self.position, m.position) <= 4)
    if (closeMelee.length && grid) {
      const safe = kiteCell(grid, self.position, closeMelee, { anchor: ctx.anchor, desired: 9 })
      if (safe) return { type: "move", x: safe.x, y: safe.y }
    }
    // Target priority: Kathryne Keyron (magic-immune!) > Margaretha Sorin > Cecil Damon > remaining Bio Lab mobs.
    const priorityTarget = kathryne ?? margaretha ?? cecil ?? losBio[0]
    if (!priorityTarget) return undefined
    const profile = biolabProfile(priorityTarget)
    const bestArrow = chooseBiolabArrow(profile, inventory)
    if (bestArrow && !bestArrow.equipped) {
      return { type: "equip", index: bestArrow.index, location: 0x8000 }
    }
    const move = moveIntoRange(ctx, priorityTarget.position, 9)
    if (move) return move
    if (canCast(ctx, skills.sharpShooting, 30)) {
      return { type: "useSkill", skill: skills.sharpShooting, level: 5, targetId: priorityTarget.id }
    }
    if (canCast(ctx, skills.doubleStrafe, 12)) {
      return { type: "useSkill", skill: skills.doubleStrafe, level: 10, targetId: priorityTarget.id }
    }
    return { type: "attack", targetId: priorityTarget.id }
  }

  // ---- 6. CHAMPION / MONK ----
  if (job.name === "Champion" || job.name === "Monk") {
    // NEVER waste Forced-Neutral Asura Strike on Ghost-3 Kathryne Keyron (deals 0 damage in Pre-Renewal!).
    const asuraCandidates = losBio.filter(m => !biolabProfile(m)?.neutralImmune)
    const target = asuraCandidates.find(m => hasStatus(statuses, m.id, efst.lexAeterna, now))
      ?? asuraCandidates.find(m => biolabProfile(m)?.mvp)
      ?? asuraCandidates.find(m => biolabProfile(m)?.key === "margaretha" || biolabProfile(m)?.key === "cecil")
      ?? asuraCandidates[0]
    if (!target) {
      // Only Ghost-3 Kathryne around: don't waste Asura Strike! Stay out of her melee/SG or support heal.
      return { type: "wait" }
    }
    const spheres = self.spirits ?? 0
    if (spheres < 5) {
      if (distance(self.position, target.position) > 8 && canCast(ctx, skills.zen, 20)) {
        return { type: "useSkill", skill: skills.zen, level: 1, targetId: self.accountId }
      }
      if (canCast(ctx, skills.callSpirits, 8)) return { type: "useSkill", skill: skills.callSpirits, level: 5, targetId: self.accountId }
    }
    if (!hasStatus(statuses, self.accountId, efst.explosionSpirits, now) && spheres >= 5 && canCast(ctx, skills.explosionSpirits, 15)) {
      return { type: "useSkill", skill: skills.explosionSpirits, level: 5, targetId: self.accountId, tracksStatus: efst.explosionSpirits, statusMs: 170000 }
    }
    if (hasStatus(statuses, self.accountId, efst.explosionSpirits, now) && spheres >= 5 && pct(self.sp, self.maxSp) >= 0.45 && canCast(ctx, skills.asuraStrike, 1)) {
      return moveIntoRange(ctx, target.position, 2) ?? { type: "useSkill", skill: skills.asuraStrike, level: 5, targetId: target.id }
    }
    return undefined
  }

  // ---- 7. BARD / DANCER (CAMP BRAGI / SERVICE FOR YOU) ----
  if (job.song) {
    const performing = Boolean(ctx.performingUntil && now < ctx.performingUntil)
    if (!performing && now - (ctx.lastSongAt ?? 0) > 20000) {
      const song = job.song
      if (canCast(ctx, song, 85)) return { type: "useSkill", skill: song, level: 10, targetId: self.accountId, tag: "song" }
    }
    return undefined
  }

  return undefined
}
