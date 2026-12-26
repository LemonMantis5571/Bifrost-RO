// GAT: the "ground altitude" file that drives walking, shooting and water cells.
//
// Layout (little-endian): "GRAT", u8 major, u8 minor (1.2 in practice; 1.x is accepted),
// u32 width, u32 height, then width*height cells in row-major order, row 0 = SOUTH edge of the map.
// A cell is 20 bytes: four f32 corner heights followed by a u32 cell type.
//
// Corner order: [0] = (x, y), [1] = (x+1, y), [2] = (x, y+1), [3] = (x+1, y+1), i.e. south-west,
// south-east, north-west, north-east (verified: neighbouring cells agree on shared corners only with
// this order). Raw heights are RO units with "negative = up"; they use the same units as GND heights
// (GAT cell corners at even coordinates equal the GND cube corners), so `heights` here is converted to
// world altitude (up positive, divided by 5) like everything else in this library.
//
// Cell types, following rAthena's map_gat2cell:
//   0 walkable ground         1 blocked              2 walkable (unknown "???" type)
//   3 walkable water          4 walkable (unknown)   5 blocked but shootable (snipable)
//   6 walkable (unknown)      7+ (never seen) are stored capped to 255 and treated as blocked.
// Types 2, 4 and 6 are rare/unused in practice; rAthena treats them as walkable ground. GAT 1.3 maps (57 of the
// 390 sampled in one English install) set bit 31 on many cells (0x80000001 on ~690k cells, 0x80000000,
// 0x80000005); like rAthena's map cache, which keeps only the low byte, that flag is dropped and the low
// bits are the type.
import { Reader } from "./binary.mjs"
import { CELL_SIZE, RO_UNITS_PER_WORLD_UNIT, sampleAltitude } from "./coords.mjs"

export const GAT_WALKABLE = 0
export const GAT_BLOCKED = 1
export const GAT_WATER = 3
export const GAT_SNIPABLE = 5

const maxCells = 1 << 24

/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 * @returns {{version: string, width: number, height: number, heights: Float32Array, types: Uint8Array}}
 *   `heights` holds 4 world altitudes (Y up) per cell: [SW, SE, NW, NE]; `types` the raw cell type.
 */
export function parseGat(bytes) {
  const reader = new Reader(bytes, "GAT")
  if (reader.length < 14) reader.fail("file is too small to be a GAT")
  const tag = reader.tag(4)
  if (tag !== "GRAT") reader.fail(`bad magic "${tag}", expected "GRAT"`)
  const major = reader.u8()
  const minor = reader.u8()
  if (major !== 1) reader.fail(`unsupported version ${major}.${minor}`)
  const width = reader.u32()
  const height = reader.u32()
  if (!width || !height || width * height > maxCells) reader.fail(`implausible size ${width}x${height}`)
  const cells = width * height
  if (reader.remaining < cells * 20) reader.fail(`${cells} cells need ${cells * 20} bytes but only ${reader.remaining} remain`)

  const heights = new Float32Array(cells * 4)
  const types = new Uint8Array(cells)
  const scale = -1 / RO_UNITS_PER_WORLD_UNIT
  const body = reader.bytes(cells * 20)
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
  for (let cell = 0, offset = 0; cell < cells; cell++, offset += 20) {
    const out = cell * 4
    heights[out] = view.getFloat32(offset, true) * scale
    heights[out + 1] = view.getFloat32(offset + 4, true) * scale
    heights[out + 2] = view.getFloat32(offset + 8, true) * scale
    heights[out + 3] = view.getFloat32(offset + 12, true) * scale
    const type = view.getUint32(offset + 16, true) & 0x7fffffff
    types[cell] = type > 255 ? 255 : type
  }
  return { version: `${major}.${minor}`, width, height, heights, types }
}

/** True for a cell type that a character can stand on. */
export function isWalkableType(type) {
  switch (type) {
    case 0: case 2: case 3: case 4: case 6: return true
    default: return false
  }
}

/** True for a cell type that projectiles and spells pass over (everything except type 1 and unknown types). */
export function isShootableType(type) {
  return type >= 0 && type <= 6 && type !== 1
}

/** True when a character can stand on the cell. Cells outside the map are not walkable. */
export function isWalkable(gat, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= gat.width || y >= gat.height) return false
  return isWalkableType(gat.types[x + y * gat.width])
}

/** True when the cell is water (type 3). */
export function isWater(gat, x, y) {
  return x >= 0 && y >= 0 && x < gat.width && y < gat.height && gat.types[x + y * gat.width] === GAT_WATER
}

/** True when projectiles pass over the cell. */
export function isShootable(gat, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= gat.width || y >= gat.height) return false
  return isShootableType(gat.types[x + y * gat.width])
}

/** Average world altitude (Y up) of a cell's four corners; outside the map it clamps to the nearest cell. */
export function cellHeight(gat, x, y) {
  const cx = Math.min(Math.max(Math.floor(x), 0), gat.width - 1)
  const cy = Math.min(Math.max(Math.floor(y), 0), gat.height - 1)
  const i = (cx + cy * gat.width) * 4
  return (gat.heights[i] + gat.heights[i + 1] + gat.heights[i + 2] + gat.heights[i + 3]) / 4
}

/** World position of the centre of a GAT cell; `y` is the averaged altitude. */
export function cellToWorld(x, y, gat) {
  return { x: (x + 0.5) * CELL_SIZE, y: gat ? cellHeight(gat, x, y) : 0, z: -(y + 0.5) * CELL_SIZE }
}

export { sampleAltitude, worldToCell } from "./coords.mjs"
