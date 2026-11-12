// The one place that defines Bifrost's world frame and how Ragnarok's own coordinates map into it.
//
// Ragnarok stores everything in "RO units" in a right-handed frame whose axes are X = east, Y = DOWN
// and Z = NORTH (heights are negative when they go up; GAT/GND row 0 is the south edge, as on the
// minimap and in rAthena's cell coordinates). Bifrost's frame is the right-handed Y-up frame obtained
// by rotating 180 degrees about X:
//
//     world = ( roX / 5,  -roY / 5,  -roZ / 5 )          (plus the map-centre offset for RSW objects)
//
//   * 1 world unit = 5 RO units, so one GAT cell (5 RO units) is 1 world unit wide and one GND cube
//     (10 RO units) is 2 world units wide. Altitude uses the same /5, so the world is not distorted.
//   * +X = east, +Y = up, -Z = north. GAT cell (cx, cy) has its south-west corner at
//     world (cx, ., -cy) and its centre at (cx + 0.5, ., -(cy + 0.5)).
//   * GND cube (gx, gy) spans GAT cells (2gx..2gx+1, 2gy..2gy+1), so cube corners sit at (2gx, ., -2gy).
//   * RSW object positions are relative to the map centre in RO units: world = pos / 5 +
//     (gnd.width, 0, -gnd.height) after the axis flip, because the map is gnd.width * 2 units wide.
//
// Because the change of frame is a proper rotation (determinant +1), triangle winding is preserved:
// the front face of every ground quad is counter-clockwise seen from +Y.

/** RO units per world unit. */
export const RO_UNITS_PER_WORLD_UNIT = 5
/** World units per GAT cell. */
export const CELL_SIZE = 1
/** World units per GND cube (two GAT cells). */
export const CUBE_SIZE = 2

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value)

/** Converts a raw RO height (negative = up) to a world Y. */
export const roHeightToWorld = height => -height / RO_UNITS_PER_WORLD_UNIT

/** World (x, z) -> GAT cell coordinates (integers). `worldToCell(155.5, -185.5)` is `{ x: 155, y: 185 }`. */
export function worldToCell(worldX, worldZ) {
  return { x: Math.floor(worldX / CELL_SIZE), y: Math.floor(-worldZ / CELL_SIZE) }
}

/** Bilinear altitude (world Y) of a GAT at a fractional cell position, e.g. (155.5, 185.5) is a cell centre. */
export function sampleAltitude(gat, cellX, cellY) {
  const x = clamp(Math.floor(cellX), 0, gat.width - 1)
  const y = clamp(Math.floor(cellY), 0, gat.height - 1)
  const fx = clamp(cellX - x, 0, 1)
  const fy = clamp(cellY - y, 0, 1)
  const h = gat.heights
  const i = (x + y * gat.width) * 4
  const south = h[i] * (1 - fx) + h[i + 1] * fx
  const north = h[i + 2] * (1 - fx) + h[i + 3] * fx
  return south * (1 - fy) + north * fy
}
