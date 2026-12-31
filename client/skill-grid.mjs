// Where the skills of a job go in the Skill Tree window.

// The game's skill tree is seven skills wide.
export const skillColumns = 7

/**
 * Where each skill goes on the grid: its own place where the game gives it one (`slot`, counted row by
 * row from 0), and the free places after the last such row for the rest, in their order.
 * @param {{slot?: number}[]} entries
 * @returns {{column: number, row: number}[]} one for each entry, counted from 1
 */
export function gridPlaces(entries) {
  const taken = new Set()
  const places = entries.map(entry => {
    if (entry.slot === undefined || !Number.isInteger(entry.slot) || entry.slot < 0 || taken.has(entry.slot)) return undefined
    taken.add(entry.slot)
    return entry.slot
  })
  let next = taken.size ? (Math.floor(Math.max(...taken) / skillColumns) + 1) * skillColumns : 0
  return places.map(place => {
    const slot = place ?? next++
    return { column: (slot % skillColumns) + 1, row: Math.floor(slot / skillColumns) + 1 }
  })
}
