// GND: the ground mesh of a map, a grid of "cubes" (each 2x2 GAT cells), plus textures and lightmaps.
//
// Layout (little-endian): "GRGN", u8 major, u8 minor (1.7 in Prontera; 1.5-1.9 accepted),
// u32 width, u32 height (cubes), f32 zoom (cube size in RO units, 10).
//   textures : u32 count, u32 pathLength (80), count * pathLength CP949 NUL-padded paths
//              (relative to data/texture/, backslash separated, duplicates occur and are merged here)
//   lightmaps: i32 count, i32 w, i32 h (8x8), i32 cellsPerTile (1), then count * (w*h*4) bytes; one lightmap
//              is w*h brightness bytes followed by w*h RGB triplets
//   tiles    : u32 count, then 40 bytes each: f32 u[4], f32 v[4], u16 texture, u16 lightmap, u8 BGRA colour
//   surfaces : width*height cubes, row-major, row 0 = SOUTH edge: f32 height[4], i32 tileUp, i32 tileFront,
//              i32 tileRight (-1 = no face)
//   water    : v1.8+: f32 level, i32 type, f32 waveHeight, f32 waveSpeed, f32 wavePitch, i32 animSpeed,
//              i32 splitWidth, i32 splitHeight; v1.9+: splitWidth*splitHeight zones of 6 x 4 bytes
//
// Slot convention (heights, tile UVs and lightmap UVs alike): slot 1 = (x, y) south-west,
// 2 = (x+1, y) south-east, 3 = (x, y+1) north-west, 4 = (x+1, y+1) north-east; height[k], u[k] and v[k]
// belong to the same corner. Wall tiles reuse the four slots: for a front wall (tileFront: the wall on
// the north edge, towards cube (x, y+1)) slots 1,2 are the west/east ends of this cube's north edge and
// 3,4 the west/east ends of the neighbour's south edge; for a right wall (tileRight: on the east edge,
// towards cube (x+1, y)) slots 1,2 are the north/south ends of this cube's east edge and 3,4 the
// north/south ends of the neighbour's west edge.
//
// Heights are RO units with "negative = up" and are converted to world altitude (Y up, /5) on load.
// UVs keep the file's Direct3D convention: (0, 0) is the TOP-left of the decoded top-down image, so they
// can be used as-is with images from decodeBmp/decodeTga (or <img>) uploaded without Y flipping.
import { Reader, assetPath } from "./binary.mjs"
import { CUBE_SIZE, RO_UNITS_PER_WORLD_UNIT } from "./coords.mjs"

const maxCubes = 1 << 22
// Two triangles per quad over slots 0..3 (SW, SE, NW, NE): counter-clockwise for top faces. For walls the same
// order is counter-clockwise from the lower neighbour's side automatically, because the quad's first edge belongs
// to this cube and the second to its neighbour, so its winding flips when the neighbour is the higher one.
const quadOrder = [0, 1, 3, 0, 3, 2]
const heightScale = -1 / RO_UNITS_PER_WORLD_UNIT

/**
 * @typedef {object} Gnd
 * @property {string} version
 * @property {number} width cubes (east-west)
 * @property {number} height cubes (south-north)
 * @property {number} zoom
 * @property {string[]} textures de-duplicated, lowercase, forward-slash paths relative to data/texture/
 * @property {{count:number,width:number,height:number,data:Uint8Array}} lightmaps raw lightmap bytes
 * @property {{count:number,u:Float32Array,v:Float32Array,texture:Int32Array,light:Uint16Array,color:Uint8Array}} tiles
 *   u/v hold 4 values per tile, color is RGBA (4 bytes per tile), texture indexes `textures` (-1 = none)
 * @property {{heights:Float32Array,up:Int32Array,front:Int32Array,right:Int32Array}} surfaces
 *   heights: 4 world altitudes per cube (SW, SE, NW, NE)
 * @property {object|null} water
 */

/** @returns {Gnd} */
export function parseGnd(bytes) {
  const reader = new Reader(bytes, "GND")
  const tag = reader.tag(4)
  if (tag !== "GRGN") reader.fail(`bad magic "${tag}", expected "GRGN"`)
  const major = reader.u8()
  const minor = reader.u8()
  if (major !== 1 || minor < 5 || minor > 9) reader.fail(`unsupported version ${major}.${minor}`)
  const width = reader.u32()
  const height = reader.u32()
  if (!width || !height || width * height > maxCubes) reader.fail(`implausible size ${width}x${height}`)
  const zoom = reader.f32()

  // Textures
  const textureCount = reader.count(reader.u32(), 1, "texture")
  const pathLength = reader.u32()
  if (pathLength < 1 || pathLength > 1024) reader.fail(`implausible texture path length ${pathLength}`)
  reader.count(textureCount, pathLength, "texture path")
  const textures = []
  const textureRemap = new Int32Array(textureCount)
  const seen = new Map()
  for (let i = 0; i < textureCount; i++) {
    const name = assetPath(reader.string(pathLength))
    let index = seen.get(name)
    if (index === undefined) {
      index = textures.length
      textures.push(name)
      seen.set(name, index)
    }
    textureRemap[i] = index
  }

  // Lightmaps
  const lightCount = reader.i32()
  const lightWidth = reader.i32()
  const lightHeight = reader.i32()
  const lightCells = reader.i32()
  if (lightCount < 0 || lightCount > 1 << 20) reader.fail(`implausible lightmap count ${lightCount}`)
  let lightmaps = { count: 0, width: 8, height: 8, data: new Uint8Array(0) }
  if (lightCount > 0) {
    if (lightWidth !== 8 || lightHeight !== 8 || lightCells !== 1) {
      reader.fail(`unsupported lightmap shape ${lightWidth}x${lightHeight}x${lightCells} (expected 8x8x1)`)
    }
    const perLightmap = lightWidth * lightHeight * 4
    reader.count(lightCount, perLightmap, "lightmap")
    lightmaps = { count: lightCount, width: lightWidth, height: lightHeight, data: reader.bytes(lightCount * perLightmap) }
  }

  // Tiles
  const tileCount = reader.count(reader.u32(), 40, "tile")
  const tiles = {
    count: tileCount,
    u: new Float32Array(tileCount * 4),
    v: new Float32Array(tileCount * 4),
    texture: new Int32Array(tileCount),
    light: new Uint16Array(tileCount),
    color: new Uint8Array(tileCount * 4),
  }
  for (let i = 0; i < tileCount; i++) {
    for (let k = 0; k < 4; k++) tiles.u[i * 4 + k] = reader.f32()
    for (let k = 0; k < 4; k++) tiles.v[i * 4 + k] = reader.f32()
    const texture = reader.u16()
    tiles.texture[i] = texture < textureCount ? textureRemap[texture] : -1
    tiles.light[i] = reader.u16()
    // Stored as B, G, R, A.
    tiles.color[i * 4 + 2] = reader.u8()
    tiles.color[i * 4 + 1] = reader.u8()
    tiles.color[i * 4] = reader.u8()
    tiles.color[i * 4 + 3] = reader.u8()
  }

  // Surfaces
  const cubes = width * height
  reader.count(cubes, 28, "cube")
  const surfaces = {
    heights: new Float32Array(cubes * 4),
    up: new Int32Array(cubes),
    front: new Int32Array(cubes),
    right: new Int32Array(cubes),
  }
  const tileIndex = (value, cube, kind) => {
    if (value >= tileCount) reader.fail(`cube ${cube} references ${kind} tile ${value} but only ${tileCount} tiles exist`)
    return value < 0 ? -1 : value
  }
  for (let i = 0; i < cubes; i++) {
    for (let k = 0; k < 4; k++) surfaces.heights[i * 4 + k] = reader.f32() * heightScale
    surfaces.up[i] = tileIndex(reader.i32(), i, "top")
    surfaces.front[i] = tileIndex(reader.i32(), i, "front")
    surfaces.right[i] = tileIndex(reader.i32(), i, "right")
  }

  // Water (v1.8+). Levels are heights, so they get the same sign flip and /5 as the surfaces.
  let water = null
  if (minor >= 8) {
    water = {
      level: reader.f32() * heightScale,
      type: reader.i32(),
      waveHeight: reader.f32() / RO_UNITS_PER_WORLD_UNIT,
      waveSpeed: reader.f32(),
      wavePitch: reader.f32(),
      animSpeed: reader.i32(),
      splitWidth: reader.i32(),
      splitHeight: reader.i32(),
      zones: [],
    }
    if (minor >= 9) {
      const zones = water.splitWidth * water.splitHeight
      if (zones < 0 || zones > 1 << 16) reader.fail(`implausible water zone count ${zones}`)
      reader.count(zones, 24, "water zone")
      for (let i = 0; i < zones; i++) {
        water.zones.push({
          level: reader.f32() * heightScale,
          type: reader.i32(),
          waveHeight: reader.f32() / RO_UNITS_PER_WORLD_UNIT,
          waveSpeed: reader.f32(),
          wavePitch: reader.f32(),
          animSpeed: reader.i32(),
        })
      }
    }
  }

  return { version: `${major}.${minor}`, width, height, zoom, textures, lightmaps, tiles, surfaces, water }
}

const nextPowerOfTwo = value => {
  let size = 1
  while (size < value) size *= 2
  return size
}

/**
 * Packs the 8x8 lightmaps into one power-of-two RGBA atlas, `cols` lightmaps per row, row 0 first.
 * RGB = baked colour light, A = baked brightness/shadow (255 = fully lit). Without lightmaps a single
 * opaque white 8x8 block is produced. Returns the atlas plus the per-lightmap placement for UV math.
 */
function buildLightmapAtlas(lightmaps) {
  const size = lightmaps.width
  const count = Math.max(lightmaps.count, 1)
  const cols = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / cols)
  const width = nextPowerOfTwo(cols * size)
  const height = nextPowerOfTwo(rows * size)
  const rgba = new Uint8Array(width * height * 4)
  if (lightmaps.count === 0) {
    rgba.fill(255)
  } else {
    const texels = size * size
    const data = lightmaps.data
    for (let i = 0; i < lightmaps.count; i++) {
      const source = i * texels * 4
      const originX = (i % cols) * size
      const originY = Math.floor(i / cols) * size
      for (let y = 0; y < size; y++) {
        let target = ((originY + y) * width + originX) * 4
        for (let x = 0; x < size; x++, target += 4) {
          const texel = x + y * size
          rgba[target] = data[source + texels + texel * 3]
          rgba[target + 1] = data[source + texels + texel * 3 + 1]
          rgba[target + 2] = data[source + texels + texel * 3 + 2]
          rgba[target + 3] = data[source + texel]
        }
      }
    }
  }
  return { width, height, rgba, cols, rows, size }
}

/**
 * Builds renderable triangles (no index buffer) grouped by texture.
 *
 * Every group has per-vertex `positions` (xyz, world units), `normals` (xyz), `uvs` (uv into the texture),
 * `lightUvs` (uv into `lightmap`) and `colors` (RGBA 0..1, the tile tint). Top faces get smooth normals
 * (averaged over the up to four cubes sharing a corner); walls get flat normals pointing towards the
 * lower neighbour. Front faces are counter-clockwise seen from +Y / from the outside.
 *
 * Lightmap UVs deliberately sample from texel 1 to texel 7 of each 8x8 lightmap (the outer ring is
 * overlap padding), which also keeps bilinear filtering from bleeding between atlas neighbours.
 *
 * @param {Gnd} gnd
 */
export function buildGroundMesh(gnd) {
  const { width: W, height: H, surfaces, tiles, textures } = gnd
  const atlas = buildLightmapAtlas(gnd.lightmaps)
  const lightmapCount = gnd.lightmaps.count
  const lightU = new Float32Array(2)
  const lightV = new Float32Array(2)
  const setLightUvs = tile => {
    let index = gnd.tiles.light[tile]
    if (index >= lightmapCount) index = 0
    const column = index % atlas.cols
    const row = Math.floor(index / atlas.cols)
    lightU[0] = (column * atlas.size + 1) / atlas.width
    lightU[1] = (column * atlas.size + atlas.size - 1) / atlas.width
    lightV[0] = (row * atlas.size + 1) / atlas.height
    lightV[1] = (row * atlas.size + atlas.size - 1) / atlas.height
  }

  const faceTexture = tile => (tile >= 0 ? tiles.texture[tile] : -1)

  // Pass 1: how many vertices does each texture need?
  const vertexCounts = new Int32Array(Math.max(textures.length, 1))
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cube = x + y * W
      const up = faceTexture(surfaces.up[cube])
      if (up >= 0) vertexCounts[up] += 6
      const front = faceTexture(surfaces.front[cube])
      if (front >= 0 && y + 1 < H) vertexCounts[front] += 6
      const right = faceTexture(surfaces.right[cube])
      if (right >= 0 && x + 1 < W) vertexCounts[right] += 6
    }
  }
  const groups = []
  const groupOf = new Int32Array(vertexCounts.length).fill(-1)
  const fill = new Int32Array(vertexCounts.length)
  for (let t = 0; t < vertexCounts.length; t++) {
    if (!vertexCounts[t]) continue
    const n = vertexCounts[t]
    groupOf[t] = groups.length
    groups.push({
      textureIndex: t,
      positions: new Float32Array(n * 3),
      normals: new Float32Array(n * 3),
      uvs: new Float32Array(n * 2),
      lightUvs: new Float32Array(n * 2),
      colors: new Float32Array(n * 4),
    })
  }

  // Smooth normals: one unit normal per top face, summed onto its four grid corners.
  const stride = W + 1
  const cornerNormals = new Float32Array((W + 1) * (H + 1) * 3)
  const heights = surfaces.heights
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cube = x + y * W
      if (surfaces.up[cube] < 0) continue
      const h = cube * 4
      // Diagonals SW->NE and SE->NW in world space (x east, z = -north).
      const d1x = CUBE_SIZE, d1y = heights[h + 3] - heights[h], d1z = -CUBE_SIZE
      const d2x = -CUBE_SIZE, d2y = heights[h + 2] - heights[h + 1], d2z = -CUBE_SIZE
      let nx = d1y * d2z - d1z * d2y
      let ny = d1z * d2x - d1x * d2z
      let nz = d1x * d2y - d1y * d2x
      const length = Math.hypot(nx, ny, nz) || 1
      nx /= length; ny /= length; nz /= length
      for (let corner = 0; corner < 4; corner++) {
        const at = ((x + (corner & 1)) + (y + (corner >> 1)) * stride) * 3
        cornerNormals[at] += nx
        cornerNormals[at + 1] += ny
        cornerNormals[at + 2] += nz
      }
    }
  }
  for (let i = 0; i < cornerNormals.length; i += 3) {
    const length = Math.hypot(cornerNormals[i], cornerNormals[i + 1], cornerNormals[i + 2])
    if (length > 0) {
      cornerNormals[i] /= length
      cornerNormals[i + 1] /= length
      cornerNormals[i + 2] /= length
    }
  }

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  // Scratch for one quad in slot order 1..4.
  const qp = new Float32Array(12)
  const qn = new Float32Array(12)

  // A top face's tint at each corner is the colour of the tile that starts at that grid point, so a tint blends
  // into its neighbours' across the tile instead of stopping at its edge, as the original client shows it. Flat
  // tints drew gef_fild10's meadow as
  // a patchwork of light and dark squares. Walls keep their own flat tint. `cornerTiles` holds a tile per slot.
  const cornerTiles = new Int32Array(4)
  const upTileAt = (x, y, fallback) => {
    const tile = surfaces.up[Math.min(x, W - 1) + Math.min(y, H - 1) * W]
    return tile >= 0 ? tile : fallback
  }
  const emit = (tile, blended = false) => {
    const group = groups[groupOf[tiles.texture[tile]]]
    const base = fill[tiles.texture[tile]]
    fill[tiles.texture[tile]] = base + 6
    setLightUvs(tile)
    const order = quadOrder
    for (let i = 0; i < 6; i++) {
      const slot = order[i]
      const vertex = base + i
      for (let axis = 0; axis < 3; axis++) {
        const value = qp[slot * 3 + axis]
        group.positions[vertex * 3 + axis] = value
        group.normals[vertex * 3 + axis] = qn[slot * 3 + axis]
        if (value < min[axis]) min[axis] = value
        if (value > max[axis]) max[axis] = value
      }
      group.uvs[vertex * 2] = tiles.u[tile * 4 + slot]
      group.uvs[vertex * 2 + 1] = tiles.v[tile * 4 + slot]
      group.lightUvs[vertex * 2] = lightU[slot & 1]
      group.lightUvs[vertex * 2 + 1] = lightV[slot >> 1]
      const tint = (blended ? cornerTiles[slot] : tile) * 4
      group.colors[vertex * 4] = tiles.color[tint] / 255
      group.colors[vertex * 4 + 1] = tiles.color[tint + 1] / 255
      group.colors[vertex * 4 + 2] = tiles.color[tint + 2] / 255
      // The alpha stays the tile's own: it is its transparency, not a tint to blend.
      group.colors[vertex * 4 + 3] = tiles.color[tile * 4 + 3] / 255
    }
  }
  const setPoint = (slot, x, y, z) => {
    qp[slot * 3] = x
    qp[slot * 3 + 1] = y
    qp[slot * 3 + 2] = z
  }
  const setFlat = (nx, ny, nz) => {
    for (let slot = 0; slot < 4; slot++) {
      qn[slot * 3] = nx
      qn[slot * 3 + 1] = ny
      qn[slot * 3 + 2] = nz
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cube = x + y * W
      const h = cube * 4
      const x0 = x * CUBE_SIZE
      const x1 = x0 + CUBE_SIZE
      const zSouth = -y * CUBE_SIZE
      const zNorth = zSouth - CUBE_SIZE

      const up = surfaces.up[cube]
      if (up >= 0 && faceTexture(up) >= 0) {
        setPoint(0, x0, heights[h], zSouth)
        setPoint(1, x1, heights[h + 1], zSouth)
        setPoint(2, x0, heights[h + 2], zNorth)
        setPoint(3, x1, heights[h + 3], zNorth)
        for (let slot = 0; slot < 4; slot++) {
          const at = ((x + (slot & 1)) + (y + (slot >> 1)) * stride) * 3
          qn[slot * 3] = cornerNormals[at]
          qn[slot * 3 + 1] = cornerNormals[at + 1]
          qn[slot * 3 + 2] = cornerNormals[at + 2]
          cornerTiles[slot] = upTileAt(x + (slot & 1), y + (slot >> 1), up)
        }
        emit(up, true)
      }

      // Front wall on the north edge, between this cube (south) and cube (x, y+1) (north).
      const front = surfaces.front[cube]
      if (front >= 0 && faceTexture(front) >= 0 && y + 1 < H) {
        const n = (x + (y + 1) * W) * 4
        setPoint(0, x0, heights[h + 2], zNorth)
        setPoint(1, x1, heights[h + 3], zNorth)
        setPoint(2, x0, heights[n], zNorth)
        setPoint(3, x1, heights[n + 1], zNorth)
        const thisHigher = heights[h + 2] + heights[h + 3] >= heights[n] + heights[n + 1]
        setFlat(0, 0, thisHigher ? -1 : 1)
        emit(front)
      }

      // Right wall on the east edge, between this cube (west) and cube (x+1, y) (east).
      const right = surfaces.right[cube]
      if (right >= 0 && faceTexture(right) >= 0 && x + 1 < W) {
        const n = (x + 1 + y * W) * 4
        setPoint(0, x1, heights[h + 3], zNorth)
        setPoint(1, x1, heights[h + 1], zSouth)
        setPoint(2, x1, heights[n + 2], zNorth)
        setPoint(3, x1, heights[n], zSouth)
        const thisHigher = heights[h + 1] + heights[h + 3] >= heights[n] + heights[n + 2]
        setFlat(thisHigher ? 1 : -1, 0, 0)
        emit(right)
      }
    }
  }

  if (!groups.length) {
    min.fill(0)
    max.fill(0)
  }
  return {
    groups,
    textures: textures.slice(),
    lightmap: { width: atlas.width, height: atlas.height, rgba: atlas.rgba },
    bounds: { min, max },
  }
}

/**
 * World altitude (Y up) of the ground surface at a world (x, z), evaluated on the same two triangles per
 * cube that buildGroundMesh emits (split along the south-west to north-east diagonal). Returns `null`
 * where the cube has no top tile or the point is outside the map.
 */
export function groundHeight(gnd, worldX, worldZ) {
  const cx = worldX / CUBE_SIZE
  const cy = -worldZ / CUBE_SIZE
  const x = Math.floor(cx)
  const y = Math.floor(cy)
  if (!(x >= 0 && y >= 0 && x < gnd.width && y < gnd.height)) return null
  const cube = x + y * gnd.width
  if (gnd.surfaces.up[cube] < 0) return null
  const fx = cx - x
  const fy = cy - y
  const h = gnd.surfaces.heights
  const i = cube * 4
  if (fx >= fy) return h[i] + fx * (h[i + 1] - h[i]) + fy * (h[i + 3] - h[i + 1])
  return h[i] + fy * (h[i + 2] - h[i]) + fx * (h[i + 3] - h[i + 2])
}
