// How wide a skill used on a spot reaches.
//
// The host works it out from the game server's skill table (server/locale/skills.mjs) and puts it in
// skills.json as `area`: the number of cells the skill reaches from the spot in every direction, the same
// for every level, or a list with one number for each level. A skill with no `area` reaches the spot's
// own cell only.

/** The reach in cells at `level`. With no level, the widest the skill gets. */
export function areaRadius(area, level) {
  if (area === undefined || area === null) return 0
  if (typeof area === "number") return area
  if (!area.length) return 0
  if (level === undefined) return Math.max(...area)
  return area[Math.min(Math.max(1, level), area.length) - 1]
}

/**
 * The cells within `radius` of `cell`, a square of them, row by row. Those outside a map `width` cells
 * wide and `height` cells deep are left out.
 */
export function areaCells(cell, radius, width = Infinity, height = Infinity) {
  const cells = []
  for (let y = Math.max(0, cell.y - radius); y <= Math.min(height - 1, cell.y + radius); y++) {
    for (let x = Math.max(0, cell.x - radius); x <= Math.min(width - 1, cell.x + radius); x++) cells.push({ x, y })
  }
  return cells
}
