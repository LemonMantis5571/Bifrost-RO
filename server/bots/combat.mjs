// Pure tactical decision engine for Pre-Renewal bot combat, support, survival, and Endless Tower teamwork.
//
// `decideAction(ctx)` takes a plain snapshot of a bot's live state and returns one concrete action object
// (`useItem`, `autoRevive`, `respawn`, `useSkill`, `useSkillAt`, `attack`, `move`, `sit`, `pickUp`, `equip`,
// or `undefined`), making every class AI cleanly unit-testable without a live server.
import { isMvpMob } from "../../client/mvp.mjs"
import { approachCell } from "../../client/controls.mjs"
import { consumables, efst, emotes, skills } from "./builds.mjs"
import { canReach, distance, findDenseCluster, isInstanceMap, isWalkable, kiteCell, nearest, stepToward } from "./navigation.mjs"

// opt1 values in rAthena (entity / stateChange): 1=Stone, 2=Freeze, 3=Stun, 4=Sleep, 6=Petrifying.
const hardControlOpt1 = new Set([1, 2, 3, 4, 6])
// opt2 bitflags: 0x01=Poison, 0x02=Curse, 0x04=Silence, 0x10=Blind, 0x40=Bleeding, 0x80=DPoison.
const curableOpt2Mask = 0x01 | 0x02 | 0x04 | 0x10

const pct = (cur, max) => (max > 0 ? cur / max : 1)

/** Finds an inventory item by item ID (with count > 0). */
export function findItem(inventory, itemId) {
  for (const item of inventory.values()) {
    if (item.id === itemId && item.count > 0) return item
  }
  return undefined
}

/** Whether a bot currently knows `skillId` at level >= 1 and is not on cooldown for it. */
export function canCast(ctx, skillId, minSp = 0) {
  const { self, learnedSkills, cooldowns, now } = ctx
  if (learnedSkills?.size && !learnedSkills.has(skillId)) return false
  if (self.maxSp > 0 && self.sp < minSp) return false
  const readyAt = cooldowns?.get(skillId) ?? 0
  return now >= readyAt
}

/** Whether unit `id` currently has EFST status `statusId` active (not expired). */
export function hasStatus(statuses, id, statusId, now) {
  const map = statuses?.get(id)
  if (!map) return false
  const until = map.get(statusId)
  if (until === undefined) return false
  return until === Infinity || until > now + 4000
}

/** Whether an ally suffers a hard crowd-control ailment curable by Status Recovery. */
export function hasHardAilment(unit, statuses, now) {
  if (hardControlOpt1.has(unit.opt1)) return true
  return hasStatus(statuses, unit.id, efst.sleep, now)
}

/** Whether a character has a soft ailment curable by Green Potion / Panacea / Cure. */
export function hasSoftAilment(unit, statuses, now) {
  if ((unit.opt2 ?? 0) & curableOpt2Mask) return true
  return hasStatus(statuses, unit.id, efst.silence, now)
    || hasStatus(statuses, unit.id, efst.poison, now)
    || hasStatus(statuses, unit.id, efst.curse, now)
}

/** Returns visible, living monsters (kind === 5) reachable in the current room within `range`. */
export function visibleMonsters(ctx, range = 16) {
  const { self, units, grid, map } = ctx
  const inInstance = isInstanceMap(map)
  const mobs = []
  for (const unit of units.values()) {
    if (unit.kind !== 5 || unit.dead || !unit.position) continue
    if (distance(self.position, unit.position) > range) continue
    if (inInstance && grid && !canReach(grid, self.position, unit.position, 4000)) continue
    mobs.push(unit)
  }
  return mobs
}

/** Collects party members visible on the same map (including self), enriched with HP, position, and dead state. */
export function partyAllies(ctx) {
  const { self, party, units } = ctx
  const list = [{
    id: self.accountId,
    name: self.name,
    isSelf: true,
    position: self.position,
    hp: self.hp,
    maxHp: self.maxHp,
    sp: self.sp,
    maxSp: self.maxSp,
    dead: self.dead,
    opt1: self.opt1 ?? 0,
    opt2: self.opt2 ?? 0,
    job: self.jobId,
    archetype: ctx.job.archetype,
    leader: Boolean(party?.members.get(self.accountId)?.leader),
  }]
  if (!party) return list
  for (const member of party.members.values()) {
    if (member.accountId === self.accountId || !member.online) continue
    if (member.map && ctx.map && member.map !== ctx.map) continue
    const unit = units.get(member.accountId)
    const position = unit?.position ?? (member.x || member.y ? { x: member.x, y: member.y } : undefined)
    if (!position) continue
    const hp = member.hp ?? unit?.hp ?? 0
    const maxHp = member.maxHp ?? unit?.maxHp ?? 0
    const dead = Boolean(unit?.dead || (maxHp > 0 && hp === 0))
    list.push({
      id: member.accountId,
      name: member.name || unit?.name || "",
      isSelf: false,
      position,
      hp,
      maxHp,
      dead,
      opt1: unit?.opt1 ?? 0,
      opt2: unit?.opt2 ?? 0,
      job: member.job || unit?.job || 0,
      leader: Boolean(member.leader),
      visible: Boolean(unit),
    })
  }
  return list
}

const isSupportJob = jobId => jobId === 8 || jobId === 4009
const isTankJob = jobId => jobId === 7 || jobId === 4008 || jobId === 14 || jobId === 4015
const isCasterJob = jobId => jobId === 9 || jobId === 4010 || jobId === 16 || jobId === 4017

/** Moves closer to `targetPos` so it comes within `range` cells, or returns undefined if already in range. */
function moveIntoRange(ctx, targetPos, range) {
  const { self, grid } = ctx
  if (!self.position || !targetPos) return undefined
  if (distance(self.position, targetPos) <= range) return undefined
  const walk = (x, y) => isWalkable(grid, x, y)
  const cell = grid ? stepToward(grid, self.position, approachCell(self.position, targetPos, range, walk)) : targetPos
  return cell ? { type: "move", x: cell.x, y: cell.y } : undefined
}

/** Step 1: Death & self-preservation (potions, ailment cure, Token of Siegfried). */
export function decideSurvival(ctx) {
  const { self, job, inventory, map, now, deadSince, party, units } = ctx
  if (self.dead) {
    const elapsed = now - (deadSince || now)
    const inInstance = isInstanceMap(map)
    const hasLivingPriest = party && [...party.members.values()].some(m =>
      m.accountId !== self.accountId && m.online && (!m.map || !map || m.map === map) && isSupportJob(m.job)
      && !(units.get(m.accountId)?.dead || (m.maxHp > 0 && m.hp === 0)))
    // Inside Endless Tower (or when a living Priest is on the same map), wait for Resurrection instead of leaving.
    if (inInstance) {
      if (!hasLivingPriest && elapsed > 16000 && findItem(inventory, consumables.token)) {
        return { type: "autoRevive", emote: emotes.sweat }
      }
      return { type: "waitDead" }
    }
    if (hasLivingPriest && !ctx.traveling && elapsed < 14000) return { type: "waitDead" }
    if (elapsed > (ctx.traveling ? 1500 : 4000)) return { type: "respawn" }
    return { type: "waitDead" }
  }

  // Potions obey a short human/server cooldown (500ms).
  if (now - (ctx.lastItemAt ?? 0) < 550) return undefined
  const hpRatio = pct(self.hp, self.maxHp)
  const spRatio = pct(self.sp, self.maxSp)
  const potThreshold = job.archetype === "tank" ? 0.72 : 0.60
  const spThreshold = job.archetype === "support" || job.archetype === "caster" || job.archetype === "utility" ? 0.35 : 0.22

  // Emergency Yggdrasil Berry when HP is critical.
  if (self.maxHp > 0 && hpRatio < 0.28) {
    const berry = findItem(inventory, consumables.yggBerry) ?? findItem(inventory, consumables.yggSeed)
    if (berry) return { type: "useItem", index: berry.index, itemId: berry.id, urgent: true }
  }
  // Regular heal potion.
  if (self.maxHp > 0 && hpRatio < potThreshold) {
    const pot = findItem(inventory, consumables.whitePot) ?? findItem(inventory, consumables.mastela)
    if (pot) return { type: "useItem", index: pot.index, itemId: pot.id }
  }
  // Cure silence/blind/poison/curse on self so casting and attacks aren't blocked.
  if (hasSoftAilment({ opt2: self.opt2 ?? 0, id: self.accountId }, ctx.statuses, now)) {
    const cure = findItem(inventory, consumables.greenPot) ?? findItem(inventory, consumables.panacea)
    if (cure) return { type: "useItem", index: cure.index, itemId: cure.id }
  }
  // SP recovery potion.
  if (self.maxSp > 0 && spRatio < spThreshold) {
    const blue = findItem(inventory, consumables.bluePot)
    if (blue) return { type: "useItem", index: blue.index, itemId: blue.id }
    if (spRatio < 0.12) {
      const berry = findItem(inventory, consumables.yggBerry) ?? findItem(inventory, consumables.yggSeed)
      if (berry) return { type: "useItem", index: berry.index, itemId: berry.id }
    }
  }
  return undefined
}

/** Support (Priest / High Priest) tactical AI: Res > Emergency Heal > Status Recovery > Safety Wall > Buffs > Lex Aeterna. */
function decideSupport(ctx, allies, mobs) {
  const { self, inventory, statuses, now, forceBuff, forceHeal, forceRes } = ctx
  const hasGem = Boolean(findItem(inventory, consumables.blueGem))
  const mvp = mobs.find(m => isMvpMob(m.job, m.maxHp))
  const inCombat = mobs.length > 0

  // 1. Resurrection on dead party members (requires Blue Gemstone).
  if (hasGem && canCast(ctx, skills.resurrection, 60)) {
    const fallen = allies
      .filter(a => !a.isSelf && a.dead && distance(self.position, a.position) <= 18)
      .sort((a, b) => (b.leader ? 1 : 0) - (a.leader ? 1 : 0) || distance(self.position, a.position) - distance(self.position, b.position))[0]
    if (fallen) {
      return moveIntoRange(ctx, fallen.position, 8)
        ?? { type: "useSkill", skill: skills.resurrection, level: 4, targetId: fallen.id, callout: "resurrecting", targetName: fallen.name }
    }
  }
  if (forceRes && !hasGem) return undefined

  // 2. Emergency Heal on anyone below 68% HP (lowest HP% first).
  const urgentHeal = allies
    .filter(a => !a.dead && a.maxHp > 0 && pct(a.hp, a.maxHp) < 0.68 && distance(self.position, a.position) <= 14)
    .sort((a, b) => pct(a.hp, a.maxHp) - pct(b.hp, b.maxHp))[0]
  if (urgentHeal && canCast(ctx, skills.heal, 40)) {
    return moveIntoRange(ctx, urgentHeal.position, 8)
      ?? { type: "useSkill", skill: skills.heal, level: 10, targetId: urgentHeal.id }
  }

  // 3. Status Recovery on Frozen / Stunned / Stone Cursed / Asleep allies.
  const ccAlly = allies.find(a => !a.isSelf && !a.dead && hasHardAilment(a, statuses, now) && distance(self.position, a.position) <= 12)
  if (ccAlly && canCast(ctx, skills.statusRecovery, 5)) {
    return moveIntoRange(ctx, ccAlly.position, 8)
      ?? { type: "useSkill", skill: skills.statusRecovery, level: 1, targetId: ccAlly.id }
  }

  // 4. Safety Wall under self or tank during an MVP fight when melee danger is right on top.
  if (mvp && hasGem && canCast(ctx, skills.safetyWall, 40) && now - (ctx.lastSafetyWallAt ?? 0) > 10000) {
    const tankOrSelf = allies.find(a => !a.dead && isTankJob(a.job) && distance(a.position, mvp.position) <= 3 && distance(self.position, a.position) <= 9)
      ?? (distance(self.position, mvp.position) <= 3 ? allies[0] : undefined)
    if (tankOrSelf) {
      return { type: "useSkillAt", skill: skills.safetyWall, level: 10, x: tankOrSelf.position.x, y: tankOrSelf.position.y, tag: "safetyWall" }
    }
  }

  // 5. Top-off Heal (< 86% HP) or Sanctuary when multiple allies are injured.
  const injured = allies.filter(a => !a.dead && a.maxHp > 0 && pct(a.hp, a.maxHp) < (forceHeal ? 0.96 : 0.86) && distance(self.position, a.position) <= 12)
  if (injured.length >= 2 && hasGem && canCast(ctx, skills.sanctuary, 45) && now - (ctx.lastSanctuaryAt ?? 0) > 12000) {
    const spot = injured[0].position
    return { type: "useSkillAt", skill: skills.sanctuary, level: 7, x: spot.x, y: spot.y, tag: "sanctuary" }
  }
  if (injured.length && canCast(ctx, skills.heal, 40)) {
    injured.sort((a, b) => pct(a.hp, a.maxHp) - pct(b.hp, b.maxHp))
    return moveIntoRange(ctx, injured[0].position, 8)
      ?? { type: "useSkill", skill: skills.heal, level: 10, targetId: injured[0].id }
  }

  // 6. Party buff upkeep (track statuses so buffs are refreshed cleanly rather than spammed).
  const inRangeAllies = allies.filter(a => !a.dead && distance(self.position, a.position) <= 9)
  // Magnificat (party-wide SP regen).
  if ((!hasStatus(statuses, self.accountId, efst.magnificat, now) || forceBuff) && canCast(ctx, skills.magnificat, 40) && now - (ctx.lastMagniAt ?? 0) > 45000) {
    return { type: "useSkill", skill: skills.magnificat, level: 5, targetId: self.accountId, tag: "magnificat" }
  }

  // Blessing & Increase AGI on self and party members.
  for (const ally of inRangeAllies) {
    if ((forceBuff || !hasStatus(statuses, ally.id, efst.blessing, now)) && canCast(ctx, skills.blessing, 64)) {
      return { type: "useSkill", skill: skills.blessing, level: 10, targetId: ally.id, tracksStatus: efst.blessing, statusMs: 220000 }
    }
    if ((forceBuff || !hasStatus(statuses, ally.id, efst.incAgi, now)) && canCast(ctx, skills.agility, 45)) {
      return { type: "useSkill", skill: skills.agility, level: 10, targetId: ally.id, tracksStatus: efst.incAgi, statusMs: 220000 }
    }
  }

  // Assumptio (High Priest) or Kyrie Eleison (Priest) on tank, leader, and self.
  const hasAssumptio = ctx.learnedSkills?.has(skills.assumptio) || ctx.job.name === "High Priest"
  const defSkill = hasAssumptio ? skills.assumptio : skills.kyrie
  const defStatus = hasAssumptio ? efst.assumptio : efst.kyrie
  const defLevel = hasAssumptio ? 5 : 10
  const defPriority = inRangeAllies.filter(a => a.leader || isTankJob(a.job) || a.isSelf || mvp)
  for (const ally of defPriority) {
    if ((forceBuff || !hasStatus(statuses, ally.id, defStatus, now)) && canCast(ctx, defSkill, 60)) {
      return { type: "useSkill", skill: defSkill, level: defLevel, targetId: ally.id, tracksStatus: defStatus, statusMs: 90000 }
    }
  }

  // 7. Lex Aeterna on an MVP (or strong monster) so the squad's next hit deals 2x damage!
  if (inCombat && canCast(ctx, skills.lexAeterna, 10) && now - (ctx.lastLexAt ?? 0) > 4500) {
    const lexTarget = (mvp && distance(self.position, mvp.position) <= 9 ? mvp : undefined)
      ?? mobs.find(m => distance(self.position, m.position) <= 9 && (m.maxHp >= 15000 || mobs.length === 1))
    if (lexTarget && !hasStatus(statuses, lexTarget.id, efst.lexAeterna, now)) {
      return { type: "useSkill", skill: skills.lexAeterna, level: 1, targetId: lexTarget.id, tag: "lex" }
    }
  }

  // 8. Kite away if monsters crowd the Priest directly.
  const closeThreats = mobs.filter(m => distance(self.position, m.position) <= 2.5)
  if (closeThreats.length && ctx.grid) {
    const safe = kiteCell(ctx.grid, self.position, closeThreats, { anchor: ctx.anchor, desired: 6 })
    if (safe) return { type: "move", x: safe.x, y: safe.y }
  }
  return undefined
}

/** Picks the best combat target: enemies attacking squishy allies first (for tanks), otherwise MVP or closest mob. */
function pickTarget(ctx, mobs, allies) {
  if (!mobs.length) return undefined
  const { self, job, aggroTargets } = ctx
  // Tanks prioritize peeling monsters that are hitting non-tank party members.
  if (job.archetype === "tank" && aggroTargets?.size) {
    const peeling = mobs.find(m => {
      const victimId = aggroTargets.get(m.id)
      if (!victimId || victimId === self.accountId) return false
      const victim = allies.find(a => a.id === victimId)
      return victim && !isTankJob(victim.job)
    })
    if (peeling) return peeling
  }
  // Focus MVP if in reach; otherwise nearest monster.
  const mvp = mobs.find(m => isMvpMob(m.job, m.maxHp) && distance(self.position, m.position) <= 13)
  if (mvp) return mvp
  return nearest(mobs, self.position, () => true, 16)
}

/** Tank (Knight / Lord Knight / Crusader / Paladin) tactical AI. */
function decideTank(ctx, allies, mobs) {
  const { self, statuses, now } = ctx
  const target = pickTarget(ctx, mobs, allies)
  const mvp = mobs.find(m => isMvpMob(m.job, m.maxHp))

  // Maintain defensive & combat self-buffs when fighting or preparing.
  if (mobs.length) {
    if (!hasStatus(statuses, self.accountId, efst.endure, now) && canCast(ctx, skills.endure, 10)) {
      return { type: "useSkill", skill: skills.endure, level: 10, targetId: self.accountId, tracksStatus: efst.endure, statusMs: 35000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.autoGuard, now) && canCast(ctx, skills.autoGuard, 30)) {
      return { type: "useSkill", skill: skills.autoGuard, level: 10, targetId: self.accountId, tracksStatus: efst.autoGuard, statusMs: 240000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.twoHandQuicken, now) && canCast(ctx, skills.twoHandQuicken, 50)) {
      return { type: "useSkill", skill: skills.twoHandQuicken, level: 10, targetId: self.accountId, tracksStatus: efst.twoHandQuicken, statusMs: 240000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.auraBlade, now) && canCast(ctx, skills.auraBlade, 50)) {
      return { type: "useSkill", skill: skills.auraBlade, level: 5, targetId: self.accountId, tracksStatus: efst.auraBlade, statusMs: 110000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.lkConcentration, now) && canCast(ctx, skills.lkConcentration, 30)) {
      return { type: "useSkill", skill: skills.lkConcentration, level: 5, targetId: self.accountId, tracksStatus: efst.lkConcentration, statusMs: 42000 }
    }
    // Paladin / Crusader Devotion on Priest or Human Leader during MVP battles.
    if (mvp && canCast(ctx, skills.devotion, 25)) {
      const ward = allies.find(a => !a.isSelf && !a.dead && (isSupportJob(a.job) || a.leader) && distance(self.position, a.position) <= 8 && !hasStatus(statuses, a.id, efst.devotion, now))
      if (ward) return { type: "useSkill", skill: skills.devotion, level: 5, targetId: ward.id, tracksStatus: efst.devotion, statusMs: 75000 }
    }
  }
  if (!target) return undefined

  const dist = distance(self.position, target.position)
  // Provoke non-MVP mobs that are chasing allies (or at range to pull aggro).
  if (!isMvpMob(target.job, target.maxHp) && dist > 2 && dist <= 9 && !hasStatus(statuses, target.id, efst.provoke, now) && canCast(ctx, skills.provoke, 13)) {
    return { type: "useSkill", skill: skills.provoke, level: 10, targetId: target.id, tracksStatus: efst.provoke, statusMs: 25000 }
  }
  // Spiral Pierce (LK) or Shield Boomerang (Crusader/Paladin) when closing in or bursting MVP.
  if (dist <= 4 && canCast(ctx, skills.spiralPierce, 30) && (isMvpMob(target.job, target.maxHp) || pct(self.sp, self.maxSp) > 0.4)) {
    return { type: "useSkill", skill: skills.spiralPierce, level: 5, targetId: target.id }
  }
  if (dist > 2 && dist <= 9 && canCast(ctx, skills.shieldBoomerang, 12)) {
    return { type: "useSkill", skill: skills.shieldBoomerang, level: 5, targetId: target.id }
  }
  // Bowling Bash when 2+ monsters are nearby in melee.
  const adjacentMobs = mobs.filter(m => distance(self.position, m.position) <= 3)
  if (adjacentMobs.length >= 2 && dist <= 2.5 && canCast(ctx, skills.bowlingBash, 22)) {
    return { type: "useSkill", skill: skills.bowlingBash, level: 10, targetId: target.id }
  }
  // Bash when SP is comfortable, otherwise step in and auto-attack.
  if (dist <= 2 && pct(self.sp, self.maxSp) > 0.45 && canCast(ctx, skills.bash, 15)) {
    return { type: "useSkill", skill: skills.bash, level: 10, targetId: target.id }
  }
  return moveIntoRange(ctx, target.position, 2) ?? { type: "attack", targetId: target.id }
}

/** Caster (Wizard / High Wizard) tactical AI: Energy Coat, Safety Wall, Kite, Amplify Magic Power, AoE Clusters. */
function decideCaster(ctx, allies, mobs) {
  const { self, inventory, statuses, now, grid } = ctx
  // Keep Energy Coat up.
  if (!hasStatus(statuses, self.accountId, efst.energyCoat, now) && canCast(ctx, skills.energyCoat, 30)) {
    return { type: "useSkill", skill: skills.energyCoat, level: 1, targetId: self.accountId, tracksStatus: efst.energyCoat, statusMs: 270000 }
  }
  if (!mobs.length) return undefined

  // Self-defense when monsters close in within 3 cells.
  const closeThreats = mobs.filter(m => distance(self.position, m.position) <= 3)
  if (closeThreats.length) {
    if (findItem(inventory, consumables.blueGem) && canCast(ctx, skills.safetyWall, 40) && now - (ctx.lastSafetyWallAt ?? 0) > 10000) {
      return { type: "useSkillAt", skill: skills.safetyWall, level: 10, x: self.position.x, y: self.position.y, tag: "safetyWall" }
    }
    const safe = kiteCell(grid, self.position, closeThreats, { anchor: ctx.anchor, desired: 7 })
    if (safe) return { type: "move", x: safe.x, y: safe.y }
  }

  // Amplify Magic Power (High Wizard) before big AoE casts.
  if (!hasStatus(statuses, self.accountId, efst.magicPower, now) && canCast(ctx, skills.magicPower, 50)) {
    return { type: "useSkill", skill: skills.magicPower, level: 10, targetId: self.accountId, tracksStatus: efst.magicPower, statusMs: 25000 }
  }

  const cluster = findDenseCluster(mobs, self.position, 9, 4)
  if (cluster) {
    const isBoss = isMvpMob(cluster.target.job, cluster.target.maxHp)
    if (cluster.count >= 2 || isBoss) {
      // Rotate Storm Gust / Meteor Storm / Lord of Vermilion so elemental immunities never stall a floor!
      const rotation = [skills.stormGust, skills.meteorStorm, skills.lordOfVermilion]
      const pickIndex = (ctx.aoeCycle ?? 0) % rotation.length
      const chosen = rotation.slice(pickIndex).concat(rotation.slice(0, pickIndex)).find(id => canCast(ctx, id, 78))
      if (chosen) {
        return { type: "useSkillAt", skill: chosen, level: 10, x: cluster.x, y: cluster.y, tag: "aoe" }
      }
    }
    // Single-target burst: Jupitel Thunder or Elemental Bolt.
    if (canCast(ctx, skills.jupitelThunder, 47)) {
      return { type: "useSkill", skill: skills.jupitelThunder, level: 10, targetId: cluster.target.id }
    }
    const bolt = [skills.coldBolt, skills.fireBolt, skills.lightningBolt][(ctx.aoeCycle ?? 0) % 3]
    if (canCast(ctx, bolt, 30)) {
      return { type: "useSkill", skill: bolt, level: 10, targetId: cluster.target.id, tag: "aoe" }
    }
  }

  const target = pickTarget(ctx, mobs, allies)
  if (!target) return undefined
  return moveIntoRange(ctx, target.position, 8)
}

/** Ranged DPS (Hunter / Sniper) tactical AI: Buffs, Kiting, Silver Arrow on MVPs, Sharp Shooting / Double Strafe. */
function decideRanged(ctx, allies, mobs) {
  const { self, inventory, statuses, now, grid } = ctx
  if (mobs.length) {
    if (!hasStatus(statuses, self.accountId, efst.concentration, now) && canCast(ctx, skills.concentration, 70)) {
      return { type: "useSkill", skill: skills.concentration, level: 10, targetId: self.accountId, tracksStatus: efst.concentration, statusMs: 220000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.trueSight, now) && canCast(ctx, skills.trueSight, 60)) {
      return { type: "useSkill", skill: skills.trueSight, level: 10, targetId: self.accountId, tracksStatus: efst.trueSight, statusMs: 28000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.windWalk, now) && canCast(ctx, skills.windWalk, 90)) {
      return { type: "useSkill", skill: skills.windWalk, level: 10, targetId: self.accountId, tracksStatus: efst.windWalk, statusMs: 360000 }
    }
  }
  if (!mobs.length) return undefined

  // Kite away if melee threats get within 3 cells.
  const closeThreats = mobs.filter(m => distance(self.position, m.position) <= 3)
  if (closeThreats.length && grid) {
    const safe = kiteCell(grid, self.position, closeThreats, { anchor: ctx.anchor, desired: 8 })
    if (safe) return { type: "move", x: safe.x, y: safe.y }
  }

  const target = pickTarget(ctx, mobs, allies)
  if (!target) return undefined

  // Equip Silver Arrows on MVPs if carrying them and not already equipped.
  if (isMvpMob(target.job, target.maxHp)) {
    const silver = findItem(inventory, consumables.silverArrow)
    if (silver && !silver.equipped) return { type: "equip", index: silver.index, location: 0x8000 }
  }

  const dist = distance(self.position, target.position)
  if (dist > 9) return moveIntoRange(ctx, target.position, 8)

  // Sharp Shooting (Sniper) on MVPs or clustered targets.
  const cluster = findDenseCluster(mobs, self.position, 9, 3)
  if (canCast(ctx, skills.sharpShooting, 30) && (isMvpMob(target.job, target.maxHp) || (cluster?.count ?? 0) >= 2)) {
    return { type: "useSkill", skill: skills.sharpShooting, level: 5, targetId: target.id }
  }
  // Arrow Shower on 3+ tightly packed mobs.
  if (cluster && cluster.count >= 3 && canCast(ctx, skills.arrowShower, 15)) {
    return { type: "useSkillAt", skill: skills.arrowShower, level: 10, x: cluster.x, y: cluster.y }
  }
  // Double Strafe while SP is healthy, otherwise steady bow attacks.
  if (pct(self.sp, self.maxSp) > 0.30 && canCast(ctx, skills.doubleStrafe, 12)) {
    return { type: "useSkill", skill: skills.doubleStrafe, level: 10, targetId: target.id }
  }
  return { type: "attack", targetId: target.id }
}

/** Utility (Sage / Professor / Bard / Dancer) tactical AI: Spell Breaker, SP Battery, Land Protector, Bragi/Service. */
function decideUtility(ctx, allies, mobs) {
  const { self, inventory, statuses, now, grid, forceSp } = ctx
  const isBard = ctx.job.name === "Bard"
  const isDancer = ctx.job.name === "Dancer"

  // Bard / Dancer: keep Poem of Bragi or Service For You playing near party casters during fights!
  if (isBard || isDancer) {
    if (mobs.length && now - (ctx.lastSongAt ?? 0) > 25000) {
      const song = isBard ? skills.poemOfBragi : skills.serviceForYou
      if (canCast(ctx, song, 85)) return { type: "useSkill", skill: song, level: 10, targetId: self.accountId, tag: "song" }
    }
    const target = pickTarget(ctx, mobs, allies)
    if (!target) return undefined
    const dist = distance(self.position, target.position)
    if (dist > 8) return moveIntoRange(ctx, target.position, 7)
    if (pct(self.sp, self.maxSp) > 0.45 && canCast(ctx, skills.doubleStrafe, 12)) {
      return { type: "useSkill", skill: skills.doubleStrafe, level: 10, targetId: target.id }
    }
    return { type: "attack", targetId: target.id }
  }

  // Sage / Professor:
  // 1. Spell Breaker on ANY enemy currently casting (critical for stopping MVP Earthquake / Hell's Judgement!).
  const castingMob = mobs.find(m => m.castingUntil && m.castingUntil > now && distance(self.position, m.position) <= 9)
  if (castingMob && canCast(ctx, skills.spellBreaker, 10)) {
    return { type: "useSkill", skill: skills.spellBreaker, level: 5, targetId: castingMob.id }
  }

  // 2. SP Battery (Professor): Indulge when own SP < 55% & HP > 55%; Soul Change to Priests/Wizards/Leader!
  if (canCast(ctx, skills.hpConversion, 1) && pct(self.sp, self.maxSp) < 0.55 && pct(self.hp, self.maxHp) > 0.55) {
    return { type: "useSkill", skill: skills.hpConversion, level: 5, targetId: self.accountId }
  }
  if ((forceSp || now - (ctx.lastExhaleAt ?? 0) > 14000) && pct(self.sp, self.maxSp) > 0.55 && canCast(ctx, skills.soulChange, 5)) {
    const thirsty = allies.find(a => !a.isSelf && !a.dead && (isSupportJob(a.job) || isCasterJob(a.job) || a.leader) && distance(self.position, a.position) <= 9)
    if (thirsty) return { type: "useSkill", skill: skills.soulChange, level: 1, targetId: thirsty.id, tag: "exhale" }
  }

  // 3. Land Protector on MVP fights (requires Blue Gemstone).
  const mvp = mobs.find(m => isMvpMob(m.job, m.maxHp))
  if (mvp && findItem(inventory, consumables.blueGem) && canCast(ctx, skills.landProtector, 60) && now - (ctx.lastLpAt ?? 0) > 40000) {
    return { type: "useSkillAt", skill: skills.landProtector, level: 5, x: self.position.x, y: self.position.y, tag: "lp" }
  }

  // 4. Kite if crowded, then Bolt support.
  const closeThreats = mobs.filter(m => distance(self.position, m.position) <= 2.5)
  if (closeThreats.length && grid) {
    const safe = kiteCell(grid, self.position, closeThreats, { anchor: ctx.anchor, desired: 6 })
    if (safe) return { type: "move", x: safe.x, y: safe.y }
  }
  if (!hasStatus(statuses, self.accountId, efst.energyCoat, now) && canCast(ctx, skills.energyCoat, 30)) {
    return { type: "useSkill", skill: skills.energyCoat, level: 1, targetId: self.accountId, tracksStatus: efst.energyCoat, statusMs: 270000 }
  }
  if (mobs.length && !hasStatus(statuses, self.accountId, efst.doubleCasting, now) && canCast(ctx, skills.doubleCasting, 60)) {
    return { type: "useSkill", skill: skills.doubleCasting, level: 5, targetId: self.accountId, tracksStatus: efst.doubleCasting, statusMs: 85000 }
  }
  const target = pickTarget(ctx, mobs, allies)
  if (!target) return undefined
  const dist = distance(self.position, target.position)
  if (dist > 9) return moveIntoRange(ctx, target.position, 8)
  // Heaven's Drive on a pack (5x5 around the spot), Earth Spike in turn with the bolts on a single monster.
  const pack = findDenseCluster(mobs, self.position, 9, 2)
  if (pack && pack.count >= 3 && canCast(ctx, skills.heavensDrive, 28)) {
    return { type: "useSkillAt", skill: skills.heavensDrive, level: 5, x: pack.x, y: pack.y, tag: "aoe" }
  }
  if ((ctx.aoeCycle ?? 0) % 2 === 0 && canCast(ctx, skills.earthSpike, 22)) {
    return { type: "useSkill", skill: skills.earthSpike, level: 5, targetId: target.id, tag: "aoe" }
  }
  const bolt = [skills.coldBolt, skills.fireBolt, skills.lightningBolt][(ctx.aoeCycle ?? 0) % 3]
  if (canCast(ctx, bolt, 30)) return { type: "useSkill", skill: bolt, level: 10, targetId: target.id, tag: "aoe" }
  return { type: "attack", targetId: target.id }
}

/** Melee / Burst DPS (Monk/Champion, Assassin/SinX, Blacksmith, Rogue, Alchemist) tactical AI. */
function decideMelee(ctx, allies, mobs) {
  const { self, inventory, statuses, now, job } = ctx
  const target = pickTarget(ctx, mobs, allies)
  const isMonk = job.name === "Monk" || job.name === "Champion"

  // Monk / Champion: backup emergency heal on a critical ally if no Priest healed them yet.
  if (isMonk && canCast(ctx, skills.heal, 40)) {
    const critical = allies.find(a => !a.dead && a.maxHp > 0 && pct(a.hp, a.maxHp) < 0.45 && distance(self.position, a.position) <= 9)
    if (critical) return { type: "useSkill", skill: skills.heal, level: 10, targetId: critical.id }
  }

  // Blacksmith party melee buffs (Adrenaline Rush, Weapon Perfection, Overthrust).
  if (job.name === "Blacksmith" && mobs.length) {
    if (!hasStatus(statuses, self.accountId, efst.adrenaline, now) && canCast(ctx, skills.adrenalineRush, 32)) {
      return { type: "useSkill", skill: skills.adrenalineRush, level: 5, targetId: self.accountId, tracksStatus: efst.adrenaline, statusMs: 140000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.weaponPerfect, now) && canCast(ctx, skills.weaponPerfection, 10)) {
      return { type: "useSkill", skill: skills.weaponPerfection, level: 5, targetId: self.accountId, tracksStatus: efst.weaponPerfect, statusMs: 48000 }
    }
    if (!hasStatus(statuses, self.accountId, efst.overthrust, now) && canCast(ctx, skills.overthrust, 18)) {
      return { type: "useSkill", skill: skills.overthrust, level: 5, targetId: self.accountId, tracksStatus: efst.overthrust, statusMs: 95000 }
    }
  }

  if (!target) return undefined
  const isBoss = isMvpMob(target.job, target.maxHp)
  const dist = distance(self.position, target.position)

  // Monk / Champion: Zen -> Fury -> Asura Strike on MVPs, Investigate / Finger Offensive on regular mobs!
  if (isMonk) {
    const spheres = self.spirits ?? 0
    if (spheres < 5) {
      if (canCast(ctx, skills.zen, 20)) return { type: "useSkill", skill: skills.zen, level: 1, targetId: self.accountId }
      if (canCast(ctx, skills.callSpirits, 8)) return { type: "useSkill", skill: skills.callSpirits, level: 5, targetId: self.accountId }
    }
    if (isBoss && !hasStatus(statuses, self.accountId, efst.explosionSpirits, now) && spheres >= 5 && canCast(ctx, skills.explosionSpirits, 15)) {
      return { type: "useSkill", skill: skills.explosionSpirits, level: 5, targetId: self.accountId, tracksStatus: efst.explosionSpirits, statusMs: 170000 }
    }
    if (isBoss && hasStatus(statuses, self.accountId, efst.explosionSpirits, now) && spheres >= 5 && pct(self.sp, self.maxSp) >= 0.45 && canCast(ctx, skills.asuraStrike, 1)) {
      return moveIntoRange(ctx, target.position, 2)
        ?? { type: "useSkill", skill: skills.asuraStrike, level: 5, targetId: target.id }
    }
    if (dist <= 9 && spheres >= 3 && canCast(ctx, skills.fingerOffensive, 10)) {
      return { type: "useSkill", skill: skills.fingerOffensive, level: 5, targetId: target.id }
    }
    if (dist <= 2 && spheres >= 1 && canCast(ctx, skills.investigate, 20)) {
      return { type: "useSkill", skill: skills.investigate, level: 5, targetId: target.id }
    }
  }

  // Assassin Cross: EDP on MVPs, Meteor Assault in crowds, Soul Breaker at range, Sonic Blow in melee.
  if (job.name === "Assassin Cross" || job.name === "Assassin") {
    if (isBoss && findItem(inventory, consumables.poisonBottle) && !hasStatus(statuses, self.accountId, efst.edp, now) && canCast(ctx, skills.edp, 100)) {
      return { type: "useSkill", skill: skills.edp, level: 5, targetId: self.accountId, tracksStatus: efst.edp, statusMs: 55000 }
    }
    const nearby = mobs.filter(m => distance(self.position, m.position) <= 2.5)
    if (nearby.length >= 3 && canCast(ctx, skills.meteorAssault, 28)) {
      return { type: "useSkill", skill: skills.meteorAssault, level: 10, targetId: self.accountId }
    }
    if (dist > 2 && dist <= 9 && canCast(ctx, skills.soulBreaker, 30)) {
      return { type: "useSkill", skill: skills.soulBreaker, level: 10, targetId: target.id }
    }
    if (dist <= 2 && pct(self.sp, self.maxSp) > 0.35 && canCast(ctx, skills.sonicBlow, 34)) {
      return { type: "useSkill", skill: skills.sonicBlow, level: 10, targetId: target.id }
    }
  }

  // Alchemist: Acid Terror / Demonstration on MVPs when holding bottles.
  if (job.name === "Alchemist" && dist <= 9) {
    if (isBoss && findItem(inventory, consumables.acidBottle) && canCast(ctx, skills.acidTerror, 15)) {
      return { type: "useSkill", skill: skills.acidTerror, level: 5, targetId: target.id }
    }
    if (isBoss && findItem(inventory, consumables.fireBottle) && canCast(ctx, skills.demonstration, 10)) {
      return { type: "useSkillAt", skill: skills.demonstration, level: 5, x: target.position.x, y: target.position.y }
    }
  }

  return moveIntoRange(ctx, target.position, 2) ?? { type: "attack", targetId: target.id }
}

/**
 * Top-level tactical brain for one combat/support tick.
 * Returns an action object, or `undefined` when nothing urgent is needed (caller handles formation/follow/loot/idle).
 */
export function decideAction(ctx) {
  const survival = decideSurvival(ctx)
  if (survival) return survival
  if (ctx.stance === "passive") {
    // Even in passive/defensive hold, supports still heal, resurrect, and buff!
    if (ctx.job.archetype === "support") return decideSupport(ctx, partyAllies(ctx), [])
    return undefined
  }
  const allies = partyAllies(ctx)
  const mobs = visibleMonsters(ctx, ctx.stance === "aggressive" ? 18 : 13)
  switch (ctx.job.archetype) {
    case "support": return decideSupport(ctx, allies, mobs)
    case "tank": return decideTank(ctx, allies, mobs)
    case "caster": return decideCaster(ctx, allies, mobs)
    case "ranged": return decideRanged(ctx, allies, mobs)
    case "utility": return decideUtility(ctx, allies, mobs)
    default: return decideMelee(ctx, allies, mobs)
  }
}
