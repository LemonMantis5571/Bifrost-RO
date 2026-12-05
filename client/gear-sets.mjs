// Equipment swap sets: save up to three worn gear loadouts per character in preferences and compute the
// standard equip/unequip packets needed to switch between them (e.g. elemental armor, shield or weapon swaps).
import { preferences } from "./preferences.mjs"

export const setCount = 3
const keyOf = charId => `bifrost.gearSets.${charId || "default"}`

const cardsKey = cards => (Array.isArray(cards) ? cards.map(Number).join(",") : "")

/** Captures the character's currently equipped items into a compact preset array. */
export function captureGearSet(items) {
  const entries = []
  for (const item of items) {
    if (!item?.equipped) continue
    entries.push({
      id: item.id,
      equipped: item.equipped,
      refine: item.refine ?? 0,
      cards: Array.isArray(item.cards) ? item.cards.map(Number) : [0, 0, 0, 0],
    })
  }
  entries.sort((a, b) => a.equipped - b.equipped)
  return entries
}

/**
 * Plans the equip packets required to wear `preset` given the character's current inventory `items`.
 * Already-worn exact matches are skipped; each remaining preset piece picks an unequipped matching item
 * (preferring exact refine + card match, then same item id).
 */
export function planGearSwap(preset, items) {
  if (!Array.isArray(preset) || !preset.length) return { equip: [], missing: 0 }
  const list = [...items]
  const used = new Set()
  const equip = []
  let missing = 0

  for (const want of preset) {
    const wantCards = cardsKey(want.cards)
    // Already wearing this exact item in the desired slot.
    const already = list.find(item => !used.has(item.index) && item.equipped && (item.equipped & want.equipped) === want.equipped
      && item.id === want.id && (item.refine ?? 0) === (want.refine ?? 0) && cardsKey(item.cards) === wantCards)
    if (already) {
      used.add(already.index)
      continue
    }
    const exact = list.find(item => !used.has(item.index) && !item.equipped && item.id === want.id
      && (item.refine ?? 0) === (want.refine ?? 0) && cardsKey(item.cards) === wantCards)
    const fallback = exact ?? list.find(item => !used.has(item.index) && !item.equipped && item.id === want.id)
    if (!fallback) {
      missing++
      continue
    }
    used.add(fallback.index)
    equip.push({ index: fallback.index, location: fallback.location || want.equipped })
  }
  return { equip, missing }
}

/** Persistent store of 3 gear loadouts per character. */
export function createGearSets({ storage = preferences } = {}) {
  const read = charId => {
    try {
      const parsed = JSON.parse(storage?.getItem(keyOf(charId)) ?? "null")
      if (Array.isArray(parsed)) return Array.from({ length: setCount }, (_, i) => (Array.isArray(parsed[i]) ? parsed[i] : null))
    } catch { /* corrupt or private storage */ }
    return new Array(setCount).fill(null)
  }
  const write = (charId, sets) => {
    try { storage?.setItem(keyOf(charId), JSON.stringify(sets)) } catch { /* private mode */ }
  }
  return {
    list(charId) { return read(charId) },
    save(charId, slot, items) {
      if (slot < 0 || slot >= setCount) return null
      const sets = read(charId)
      const captured = captureGearSet(items)
      sets[slot] = captured
      write(charId, sets)
      return captured
    },
    clear(charId, slot) {
      if (slot < 0 || slot >= setCount) return
      const sets = read(charId)
      sets[slot] = null
      write(charId, sets)
    },
  }
}
