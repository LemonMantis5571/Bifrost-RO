// Which quests the player keeps on screen (Bifrost's quest list beside the map, ui/quest-tracker.mjs), kept per
// character in the browser. A character seen for the first time shows its active quests that hunt monsters, and
// a quest taken up while playing is shown at once; the player hides or shows each one from the Quest Log.

import { preferences } from "./preferences.mjs"
const prefix = "bifrost.quests.shown."

/** `storage` is localStorage, or anything with getItem and setItem. */
export function createQuestTracking(storage = preferences) {
  let key
  let shown = new Set()
  let seeded = false
  const listeners = new Set()
  const save = () => {
    try { storage?.setItem(key, JSON.stringify([...shown])) } catch { /* private mode: kept for this visit */ }
  }
  const changed = () => {
    save()
    for (const listener of listeners) listener()
  }
  storage?.onRestore?.(() => {
    if (!key) return
    try {
      const saved = JSON.parse(storage.getItem(key) ?? "null")
      shown = new Set(Array.isArray(saved) ? saved.filter(Number.isInteger) : [])
      seeded = Array.isArray(saved)
    } catch { shown = new Set(); seeded = false }
    for (const listener of listeners) listener()
  })
  return {
    /** Reads what was kept for the character called `name`. */
    use(name) {
      key = prefix + name
      shown = new Set()
      seeded = false
      try {
        const saved = JSON.parse(storage?.getItem(key) ?? "null")
        if (Array.isArray(saved)) {
          shown = new Set(saved.filter(Number.isInteger))
          seeded = true
        }
      } catch { /* unreadable: start afresh */ }
      for (const listener of listeners) listener()
    },
    /** The quest log as the server first lists it: the first time, its active hunting quests are shown. */
    seed(quests) {
      if (seeded || !key) return
      seeded = true
      for (const quest of quests) if (quest.active && quest.objectives?.length) shown.add(quest.id)
      changed()
    },
    has(id) { return shown.has(id) },
    set(id, on) {
      if (on === shown.has(id)) return
      if (on) shown.add(id)
      else shown.delete(id)
      changed()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** How long is left, from `seconds`, as "2d 4h", "2h 13m", "45m" or "30s". */
export function formatTimeLeft(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  if (days) return `${days}d ${hours}h`
  if (hours) return `${hours}h ${minutes}m`
  if (minutes) return `${minutes}m`
  return `${s}s`
}

/** A quest's time line: "Ends in 2h 13m", the time-up line, or "" for a quest without a time limit. */
export function questTimeLine(quest, words, now = Date.now()) {
  if (!quest?.expires) return ""
  const left = quest.expires - now / 1000
  return left > 0 ? words.timeLeft(formatTimeLeft(left)) : words.timeUp
}
