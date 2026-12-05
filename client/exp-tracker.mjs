// Session EXP/hr and time-to-level tracker: observes Base/Job EXP changes (including level-ups) and computes
// rolling hourly rates and ETA to the next Base level.

const formatNumber = n => Math.round(n).toLocaleString("en-US")

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "—"
  const totalSec = Math.round(ms / 1000)
  if (totalSec < 60) return `${totalSec}s`
  const mins = Math.floor(totalSec / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const rem = mins % 60
  return rem ? `${hrs}h ${rem}m` : `${hrs}h`
}

export function formatCompact(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
  return String(Math.round(n))
}

export function createExpTracker({ clock = () => Date.now() } = {}) {
  let startedAt = clock()
  let last
  let baseGained = 0
  let jobGained = 0
  let kills = 0

  function reset(snapshot) {
    startedAt = clock()
    baseGained = 0
    jobGained = 0
    kills = 0
    last = snapshot ? { ...snapshot } : undefined
  }

  function observe({ level = 0, jobLevel = 0, baseExp = 0, nextBaseExp = 0, jobExp = 0, nextJobExp = 0 } = {}) {
    if (!last) {
      last = { level, jobLevel, baseExp, nextBaseExp, jobExp, nextJobExp }
      startedAt = clock()
      return
    }
    if (level > last.level) {
      const carry = Math.max(0, (last.nextBaseExp || 0) - last.baseExp)
      baseGained += carry + Math.max(0, baseExp)
    } else if (level === last.level && baseExp > last.baseExp) {
      baseGained += baseExp - last.baseExp
    }
    if (jobLevel > last.jobLevel) {
      const carry = Math.max(0, (last.nextJobExp || 0) - last.jobExp)
      jobGained += carry + Math.max(0, jobExp)
    } else if (jobLevel === last.jobLevel && jobExp > last.jobExp) {
      jobGained += jobExp - last.jobExp
    }
    last = { level, jobLevel, baseExp, nextBaseExp, jobExp, nextJobExp }
  }

  function recordKill() {
    kills++
  }

  function stats() {
    const elapsedMs = Math.max(0, clock() - startedAt)
    const hours = elapsedMs / 3_600_000
    const basePerHour = hours > 1 / 3600 ? baseGained / hours : 0
    const jobPerHour = hours > 1 / 3600 ? jobGained / hours : 0
    const remainingBase = last && last.nextBaseExp > last.baseExp ? last.nextBaseExp - last.baseExp : 0
    const etaMs = basePerHour > 0 && remainingBase > 0 ? (remainingBase / basePerHour) * 3_600_000 : Infinity
    return { elapsedMs, baseGained, jobGained, basePerHour, jobPerHour, etaMs, kills }
  }

  function summary() {
    const s = stats()
    const basePart = `${formatCompact(s.basePerHour)} Base/hr`
    const jobPart = `${formatCompact(s.jobPerHour)} Job/hr`
    const etaPart = Number.isFinite(s.etaMs) ? ` · Next Lv: ${formatDuration(s.etaMs)}` : ""
    const killPart = s.kills > 0 ? ` · ${formatNumber(s.kills)} kills` : ""
    return `Session (${formatDuration(s.elapsedMs)}): ${basePart}, ${jobPart}${etaPart}${killPart}`
  }

  return { observe, recordKill, reset, stats, summary }
}
