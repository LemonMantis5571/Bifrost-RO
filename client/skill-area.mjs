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

// The size of the game's turning cast circle (magic_target.tga) on a spot a skill is cast at: the game
// keeps an area for each skill (the 2025 client's table, as roBrowser records it), the same for every
// level and every caster, and draws a square `area + 2` cells across. A skill it does not list has area 0;
// area -2 draws nothing.
const castAreas = {
  3: [11, 25, 47, 69, 80, 86, 88, 110, 129, 130, 137, 140, 381, 483, 2261, 5410, 5412],
  5: [17, 21, 70, 91, 92, 484, 770, 2005, 2032, 2044, 5409, 5411],
  7: [79, 478, 733, 739, 2237, 2450, 2452, 2453, 2454, 5006, 5013, 5028, 5042, 5227, 5229, 5230, 5279, 5422, 5455, 5501],
  9: [83, 89, 723, 731, 769, 2008, 2260, 2446, 5004, 5218, 5222, 5267, 5319, 5369, 5370, 5371, 5372, 5373, 5415, 5429, 5445],
  11: [85, 5217],
  18: [708, 2213],
  19: [5278],
  [-2]: [736, 2447, 2449, 5457],
}
const castAreaOf = new Map(Object.entries(castAreas).flatMap(([area, skills]) => skills.map(skill => [skill, Number(area)])))

/** Cells across the cast circle for `skill` on a spot; 0 for none. */
export function castTargetSize(skill) {
  return Math.max(0, (castAreaOf.get(skill) ?? 0) + 2)
}
