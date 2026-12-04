// Pure client-side helpers for Homunculus AI automation (Aggressive / Defensive / Passive + auto-feed)
// and crafting bag-stock counting, kept free of DOM dependencies so both UI windows and Node tests use them.

/** Picks the next Homunculus command (`feed`, `follow`, `skill`, `attack`) or undefined when idle. */
export function pickHomunculusStep({ homunculus, selfPos, entities, prefs, now, lastFeedAt = 0, lastSkillAt = 0, lastTargetId = 0, lastAttackAt = 0 }) {
  if (!homunculus || !homunculus.gid || homunculus.vaporized || homunculus.alive === false) return undefined
  // Auto-feed safely at <=25% hunger (well above starving at 10, never overfeeding past 75).
  if (prefs.autoFeed && (homunculus.hunger ?? 100) <= 25 && now - lastFeedAt >= 6000) {
    return { type: "feed" }
  }
  const homunPos = entities.get(homunculus.gid)?.to ?? entities.get(homunculus.gid)?.from ?? selfPos
  const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity)
  if (prefs.mode === "passive") {
    return dist(homunPos, selfPos) > 6 ? { type: "follow", gid: homunculus.gid } : undefined
  }
  const leash = prefs.mode === "aggressive" ? 10 : 6
  let nearest
  let bestDist = Infinity
  for (const entity of entities.values()) {
    if (entity.kind !== 5 || entity.dead) continue
    const pos = entity.to ?? entity.from
    if (!pos) continue
    const dOwner = dist(selfPos, pos)
    if (dOwner > leash) continue
    const dHomun = dist(homunPos, pos)
    if (dHomun < bestDist) {
      bestDist = dHomun
      nearest = entity
    }
  }
  if (!nearest) {
    return dist(homunPos, selfPos) > 6 ? { type: "follow", gid: homunculus.gid } : undefined
  }
  if (now - lastSkillAt >= 2600) {
    for (const sk of homunculus.skills ?? []) {
      if (!prefs.autoSkills?.[sk.id] || sk.kind === 0 || sk.level <= 0) continue
      if ((homunculus.sp ?? 0) < (sk.sp ?? 0)) continue
      const isSelfOrSupport = Boolean(sk.kind & 4) || Boolean(sk.kind & 16)
      if (isSelfOrSupport) {
        return { type: "skill", skillId: sk.id, level: sk.level, targetId: homunculus.gid }
      }
      if (bestDist <= Math.max(1, sk.range || 1) + 1) {
        return { type: "skill", skillId: sk.id, level: sk.level, targetId: nearest.id }
      }
    }
  }
  if (nearest.id !== lastTargetId || now - lastAttackAt >= 3500) {
    return { type: "attack", gid: homunculus.gid, targetId: nearest.id }
  }
  return undefined
}

/** Counts how many unequipped copies of `itemId` exist in the character's live bag. */
export function bagCount(items, itemId) {
  let total = 0
  for (const item of items.values()) {
    if (item.id === itemId && !item.equipped) total += item.count || 1
  }
  return total
}
