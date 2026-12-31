// Bot guilds remember a castle changing hands only after two live map-server reports.
// The founder's bounded life record persists across sessions. An empty castle creates no feud.
export function observeConquest(chiefs, before, owners, now) {
  if (!before?.length) return
  for (const chief of chiefs) {
    if (!chief.life) continue
    const record = chief.life.campaigns ??= { grudges: {}, captures: 0 }
    owners.forEach((owner, i) => {
      if (!owner || before[i] === owner) return
      if (owner === chief.guildId) {
        record.captures++
        record.home = i
        delete record.grudges[before[i]]
      } else if (before[i] === chief.guildId) {
        record.grudges[owner] = { at: now, castle: i }
      }
    })
    record.grudges = Object.fromEntries(Object.entries(record.grudges)
      .filter(([, feud]) => now - feud.at < 7 * 86400000).sort((a,b) => b[1].at - a[1].at).slice(0, 8))
  }
}

const feud = (chief, id, now) => now - chief.life?.campaigns?.grudges?.[id]?.at < 7 * 86400000

// A coalition forms against the largest recent winner. A theft outweighs a common enemy.
// Equal newcomers rally against the median guild to avoid making the first founder a permanent target.
export function partners(a, b, chiefs, now) {
  if (feud(a, b.guildId, now) || feud(b, a.guildId, now)) return false
  const power = chief => (chief.guildSize ?? 1) + Math.min(12, (chief.life?.campaigns?.captures ?? 0) * 3)
  const sorted = [...chiefs].sort((x,y) => x.guildId - y.guildId)
  const middle = sorted[Math.floor(sorted.length / 2)]
  const strongest = sorted.reduce((best, chief) => power(chief) > power(best) ? chief : best, middle)
  return strongest && strongest !== a && strongest !== b
}

/**
 * @param {any} owners
 * @param {number} guildId
 * @param {any} allies
 * @param {any} rivals
 * @param {{ record?: any, rally?: any, now?: number, strength?: number }} [options]
 */
export function objective(owners, guildId, allies, rivals, { record, rally, now = Date.now(), strength = 0 } = {}) {
  const origin = record?.home ?? guildId % owners.length
  return owners.map((owner, i) => {
    const loss = record?.grudges?.[owner]
    const revenge = owner && now - loss?.at < 7 * 86400000
    // Smaller guilds reinforce allies. A full strike team can attack a second front.
    const value = owner === guildId ? 120 : owner && allies.has(owner) ? (strength < 7 ? 100 : 52)
      : revenge ? 95 : owner && rivals.has(owner) ? 80 : !owner ? 60 : 35
    const score = value + (i === rally ? 12 : 0) + (loss?.castle === i ? 3 : 0) - (i - origin + owners.length) % owners.length
    return { i, score }
  }).sort((a,b) => b.score - a.score)[0].i
}
