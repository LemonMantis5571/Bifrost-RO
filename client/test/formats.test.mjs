// Tests for client/formats: synthetic buffers for every parser, plus checks against a real install when
// BIFROST_GAME_ASSETS points at one (skipped otherwise):
//   BIFROST_GAME_ASSETS="/path/to/Ragnarok Online" node --test client/test/formats.test.mjs
import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import {
  ACT_DELAY_UNIT_MS, DEFAULT_INTERVAL_MS, Reader, applyPalette, buildGroundMesh, buildModelMesh, cellHeight, cellToWorld,
  decodeBmp, decodeTga, groundHeight, instanceMatrix, isMirrored, isShootable, isWalkable, isWater, parseAct, parseGat,
  parseGnd, parsePal, parseRsm, parseRsw, parseSpr, sampleAltitude, worldToCell,
} from "../formats/index.mjs"
import { openAssets } from "../../server/assets.mjs"
import { animatedNodeDelta, animatedNodeIndices, isAnimatedRsm } from "../formats/rsm.mjs"

// ---------------------------------------------------------------------------------------------------------
// A tiny little-endian byte writer for building synthetic files.
function writer() {
  const out = []
  const api = {
    u8: v => (out.push(v & 255), api),
    u16: v => (out.push(v & 255, (v >> 8) & 255), api),
    u32: v => { for (let i = 0; i < 4; i++) out.push((v >>> (8 * i)) & 255); return api },
    i32: v => api.u32(v >>> 0),
    f32: v => {
      const b = new Uint8Array(4)
      new DataView(b.buffer).setFloat32(0, v, true)
      out.push(...b)
      return api
    },
    // ASCII text (or raw bytes) padded with NULs to a fixed width.
    str: (text, width) => {
      const raw = typeof text === "string" ? [...text].map(c => c.charCodeAt(0)) : text
      for (let i = 0; i < width; i++) out.push(raw[i] ?? 0)
      return api
    },
    raw: values => (out.push(...values), api),
    pad: count => (out.push(...new Array(count).fill(0)), api),
    get length() { return out.length },
    done: () => Uint8Array.from(out),
  }
  return api
}

const near = (actual, expected, epsilon = 1e-5, message) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, message ?? `${actual} is not within ${epsilon} of ${expected}`)
const nearAll = (actual, expected, epsilon = 1e-5) => {
  assert.equal(actual.length, expected.length)
  expected.forEach((value, i) => near(actual[i], value, epsilon, `index ${i}: ${actual[i]} vs ${value}`))
}
// Geometric (counter-clockwise) normal of the triangle starting at vertex `i` of a position array.
function triangleNormal(p, i) {
  const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2]
  const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2]
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
}

// ---------------------------------------------------------------------------------------------------------
describe("Reader", () => {
  test("reads little-endian numbers and tracks position", () => {
    const bytes = writer().u8(255).u16(0x1234).u32(0xdeadbeef).i32(-2).f32(1.5).done()
    const reader = new Reader(bytes, "T")
    assert.equal(reader.u8(), 255)
    assert.equal(reader.u16(), 0x1234)
    assert.equal(reader.u32(), 0xdeadbeef)
    assert.equal(reader.i32(), -2)
    assert.equal(reader.f32(), 1.5)
    assert.equal(reader.remaining, 0)
    assert.equal(reader.position, bytes.length)
  })

  test("decodes signed values, seek and skip", () => {
    const reader = new Reader(Uint8Array.from([0xff, 0xff, 0xfe, 0x7f, 1, 2, 3]).buffer)
    assert.equal(reader.i8(), -1)
    assert.equal(reader.i16(), -257) // bytes ff fe read little-endian
    reader.seek(0).skip(1)
    assert.equal(reader.position, 1)
    assert.throws(() => reader.seek(99), /cannot seek/)
  })

  test("reads strings as CP949, cut at the first NUL", () => {
    // "한글" in CP949 is C7 D1 B1 DB; bytes after the NUL are garbage that must be ignored.
    const reader = new Reader(writer().raw([0xc7, 0xd1, 0xb1, 0xdb, 0, 0x41, 0x42]).raw([0x61, 0x62, 0, 0xff]).done())
    assert.equal(reader.string(7), "한글")
    assert.equal(reader.string(4), "ab")
  })

  test("works on typed-array views with a byte offset", () => {
    const backing = new Uint8Array([9, 9, 9, 1, 0, 0, 0, 9])
    const reader = new Reader(backing.subarray(3, 7))
    assert.equal(reader.length, 4)
    assert.equal(reader.u32(), 1)
  })

  test("never reads past the end and caps absurd counts", () => {
    const reader = new Reader(Uint8Array.from([1, 2, 3]), "T")
    assert.throws(() => reader.u32(), /T: unexpected end of data/)
    assert.throws(() => reader.skip(10), /unexpected end/)
    assert.throws(() => reader.count(1e9, 1), /implausible/)
    assert.throws(() => reader.count(100, 4, "things"), /100 things of 4 byte/)
    assert.equal(reader.count(3, 1), 3)
    assert.throws(() => new Reader("nope"), /ArrayBuffer/)
  })
})

// ---------------------------------------------------------------------------------------------------------
function gatFile(cells, width, height, minor = 2) {
  const w = writer().str("GRAT", 4).u8(1).u8(minor).u32(width).u32(height)
  for (const cell of cells) {
    for (const h of cell.heights) w.f32(h)
    w.u32(cell.type)
  }
  return w.done()
}

describe("GAT", () => {
  const cells = [
    { heights: [0, 0, 0, 0], type: 0 },
    { heights: [-5, -5, -10, -10], type: 1 },
    { heights: [10, 10, 10, 10], type: 3 },
    { heights: [0, 0, 0, 0], type: 5 },
  ]
  const gat = parseGat(gatFile(cells, 2, 2))

  test("parses size, world altitudes (up positive, /5) and types", () => {
    assert.equal(gat.version, "1.2")
    assert.equal(gat.width, 2)
    assert.equal(gat.height, 2)
    nearAll(gat.heights.slice(4, 8), [1, 1, 2, 2])
    nearAll(gat.heights.slice(8, 12), [-2, -2, -2, -2])
    assert.deepEqual([...gat.types], [0, 1, 3, 5])
  })

  test("walkability follows the athena cell table", () => {
    assert.equal(isWalkable(gat, 0, 0), true)
    assert.equal(isWalkable(gat, 1, 0), false)
    assert.equal(isWalkable(gat, 0, 1), true, "water is walkable")
    assert.equal(isWater(gat, 0, 1), true)
    assert.equal(isWalkable(gat, 1, 1), false, "type 5 is blocked...")
    assert.equal(isShootable(gat, 1, 1), true, "...but shootable")
    assert.equal(isShootable(gat, 1, 0), false)
    assert.equal(isWalkable(gat, -1, 0), false)
    assert.equal(isWalkable(gat, 2, 0), false)
    assert.equal(isWalkable(gat, 0.5, 0), false, "non-integer cells are rejected")
    const odd = parseGat(gatFile([2, 4, 6, 7, 0x80000001, 0x100, 0x80000000, 0x80000005].map(type => ({ heights: [0, 0, 0, 0], type })), 8, 1))
    assert.deepEqual([...odd.types], [2, 4, 6, 7, 1, 255, 0, 5], "bit 31 (GAT 1.3) is dropped, unknown values cap at 255")
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(x => isWalkable(odd, x, 0)), [true, true, true, false, false, false, true, false])
  })

  test("cell heights and world conversion share one frame", () => {
    near(cellHeight(gat, 1, 0), 1.5)
    nearAll(Object.values(cellToWorld(1, 0, gat)), [1.5, 1.5, -0.5])
    assert.deepEqual(worldToCell(1.5, -0.5), { x: 1, y: 0 })
    assert.deepEqual(worldToCell(1.99, -0.01), { x: 1, y: 0 })
    assert.deepEqual(worldToCell(0, -2), { x: 0, y: 2 })
    // Bilinear sampling: south-west corner, centre and north-east corner of cell (1, 0).
    near(sampleAltitude(gat, 1, 0), 1)
    near(sampleAltitude(gat, 1.5, 0.5), 1.5)
    near(sampleAltitude(gat, 1.999, 0.999), 2, 0.01)
  })

  test("rejects malformed files", () => {
    assert.throws(() => parseGat(new Uint8Array(4)), /too small/)
    assert.throws(() => parseGat(writer().str("GRSW", 4).u8(1).u8(2).u32(1).u32(1).pad(20).done()), /bad magic/)
    assert.throws(() => parseGat(gatFile(cells.slice(0, 2), 2, 2)), /need/)
    assert.throws(() => parseGat(writer().str("GRAT", 4).u8(2).u8(0).u32(1).u32(1).pad(20).done()), /unsupported version/)
    assert.throws(() => parseGat(writer().str("GRAT", 4).u8(1).u8(2).u32(0xffffffff).u32(0xffffffff).done()), /implausible/)
  })
})

// ---------------------------------------------------------------------------------------------------------
// A 2x1 cube GND: cube 0 flat at world height 0, cube 1 raised to world height 10, with a wall between them.
const cp949Folder = [0xc7, 0xd1] // "한" in CP949 as the first byte pair of a folder name
function gndFile({ minor = 7, water = false, zones = 0 } = {}) {
  const w = writer().str("GRGN", 4).u8(1).u8(minor).u32(2).u32(1).f32(10)
  w.u32(3).u32(80)
  w.str([...cp949Folder, 0x5c, 0x41, 0x2e, 0x42, 0x4d, 0x50], 80) // "한\A.BMP"
  w.str("b.bmp", 80)
  w.str([...cp949Folder, 0x5c, 0x41, 0x2e, 0x42, 0x4d, 0x50], 80) // duplicate of the first
  // Two 8x8 lightmaps: brightness then RGB per texel.
  w.i32(2).i32(8).i32(8).i32(1)
  for (let t = 0; t < 64; t++) w.u8(t)
  for (let t = 0; t < 64; t++) w.u8(t).u8(t + 1).u8(t + 2)
  for (let t = 0; t < 64; t++) w.u8(99)
  for (let t = 0; t < 64; t++) w.u8(5).u8(6).u8(7)
  // Tiles: u, v, texture, lightmap, BGRA.
  w.u32(3)
  const tile = (u, v, texture, light, bgra) => {
    for (const x of u) w.f32(x)
    for (const x of v) w.f32(x)
    w.u16(texture).u16(light).raw(bgra)
  }
  tile([0, 1, 0, 1], [1, 1, 0, 0], 0, 0, [10, 20, 30, 255])
  tile([0, 0.5, 0, 0.5], [0.5, 0.5, 0, 0], 1, 1, [255, 255, 255, 128])
  tile([0, 1, 0, 1], [1, 1, 0, 0], 2, 1, [255, 255, 255, 255]) // texture 2 duplicates texture 0
  // Surfaces: heights (RO units, negative = up), up, front, right.
  const cube = (h, up, front, right) => {
    for (const x of h) w.f32(x)
    w.i32(up).i32(front).i32(right)
  }
  cube([0, 0, 0, 0], 0, -1, 2)
  cube([-50, -50, -50, -50], 1, -1, -1)
  if (minor >= 8 || water) {
    w.f32(-25).i32(1).f32(10).f32(2).f32(50).i32(3).i32(zones ? 1 : 0).i32(zones ? 1 : 0)
    for (let z = 0; z < zones; z++) w.f32(-5).i32(2).f32(5).f32(1).f32(40).i32(4)
  }
  return w.done()
}

describe("GND", () => {
  const gnd = parseGnd(gndFile())

  test("parses tables, merges duplicate textures and converts heights", () => {
    assert.equal(gnd.version, "1.7")
    assert.equal(gnd.width, 2)
    assert.equal(gnd.height, 1)
    assert.deepEqual(gnd.textures, ["한/a.bmp", "b.bmp"])
    assert.equal(gnd.lightmaps.count, 2)
    assert.equal(gnd.tiles.count, 3)
    assert.deepEqual([...gnd.tiles.texture], [0, 1, 0])
    assert.deepEqual([...gnd.tiles.color.slice(0, 4)], [30, 20, 10, 255], "BGRA becomes RGBA")
    assert.deepEqual([...gnd.surfaces.up], [0, 1])
    assert.deepEqual([...gnd.surfaces.right], [2, -1])
    nearAll(gnd.surfaces.heights, [0, 0, 0, 0, 10, 10, 10, 10])
    assert.equal(gnd.water, null)
  })

  test("accepts versions 1.5 to 1.9 and reads water blocks", () => {
    for (const minor of [5, 6]) assert.equal(parseGnd(gndFile({ minor })).version, `1.${minor}`)
    const v18 = parseGnd(gndFile({ minor: 8 }))
    near(v18.water.level, 5) // raw -25 is 5 world units up
    assert.equal(v18.water.type, 1)
    near(v18.water.waveHeight, 2)
    assert.equal(v18.water.zones.length, 0)
    const v19 = parseGnd(gndFile({ minor: 9, zones: 1 }))
    assert.equal(v19.water.zones.length, 1)
    near(v19.water.zones[0].level, 1)
    assert.throws(() => parseGnd(gndFile({ minor: 4 })), /unsupported version/)
    assert.throws(() => parseGnd(gndFile({ minor: 10 })), /unsupported version/)
  })

  test("rejects malformed files", () => {
    const bytes = gndFile()
    assert.throws(() => parseGnd(bytes.subarray(0, 100)), /GND:/)
    assert.throws(() => parseGnd(bytes.subarray(0, bytes.length - 4)), /GND:/)
    assert.throws(() => parseGnd(Uint8Array.from(bytes, (v, i) => (i === 0 ? 0x58 : v))), /bad magic/)
    const badTile = Uint8Array.from(bytes)
    new DataView(badTile.buffer).setInt32(bytes.length - 12, 99, true) // cube 1's top tile
    assert.throws(() => parseGnd(badTile), /only 3 tiles exist/)
  })

  const mesh = buildGroundMesh(gnd)

  test("emits one counter-clockwise, Y-up group per texture", () => {
    assert.deepEqual(mesh.textures, ["한/a.bmp", "b.bmp"])
    assert.deepEqual(mesh.groups.map(g => [g.textureIndex, g.positions.length / 3]), [[0, 12], [1, 6]])
    const group = mesh.groups[0]
    const p = group.positions
    // Cube 0, top face: south-west, south-east, north-east then south-west, north-east, north-west.
    nearAll(p.slice(0, 18), [0, 0, 0, 2, 0, 0, 2, 0, -2, 0, 0, 0, 2, 0, -2, 0, 0, -2])
    for (const i of [0, 9]) {
      const n = triangleNormal(p, i)
      assert.ok(n[1] > 0 && Math.abs(n[0]) < 1e-9 && Math.abs(n[2]) < 1e-9, "top face winds counter-clockwise from above")
    }
    nearAll(group.normals.slice(0, 6), [0, 1, 0, 0, 1, 0])
    // UVs follow the slot order: slot 1 (south-west) gets (u1, v1).
    nearAll(group.uvs.slice(0, 6), [0, 1, 1, 1, 1, 0])
    nearAll(group.colors.slice(0, 4), [30 / 255, 20 / 255, 10 / 255, 1])
    // The second tile's tint is half transparent.
    near(mesh.groups[1].colors[3], 128 / 255)
    // A top face's tint blends towards the tile east of it at its east corners (vertex 1 is south-east), as the
    // original client's ground does; the alpha stays the tile's own.
    nearAll(group.colors.slice(4, 8), [1, 1, 1, 1])
    // Past the map's east edge a corner keeps the tile's own tint.
    nearAll(mesh.groups[1].colors.slice(4, 7), [1, 1, 1])
    nearAll(mesh.bounds.min, [0, 0, -2])
    nearAll(mesh.bounds.max, [4, 10, 0])
  })

  test("builds walls facing the lower side, with matching winding and normals", () => {
    const group = mesh.groups[0]
    // Vertices 6..11 are cube 0's right wall at x = 2; cube 1 is higher, so it faces west (-X).
    const wall = group.positions.slice(18, 36)
    for (let i = 0; i < 18; i += 3) near(wall[i], 2)
    const n = triangleNormal(group.positions, 18)
    assert.ok(n[0] < 0 && Math.abs(n[1]) < 1e-9 && Math.abs(n[2]) < 1e-9, `wall winds towards -X, got ${n}`)
    nearAll(group.normals.slice(18, 21), [-1, 0, 0])
    const ys = [wall[1], wall[4], wall[7], wall[10], wall[13], wall[16]]
    near(Math.min(...ys), 0)
    near(Math.max(...ys), 10)
    // The wall's tile uses texture 2, merged into group 0.
    assert.equal(group.uvs.length / 2, 12)
  })

  test("packs lightmaps into a power-of-two RGBA atlas (colour in RGB, brightness in A)", () => {
    const { width, height, rgba } = mesh.lightmap
    assert.deepEqual([width, height], [16, 8])
    assert.equal(rgba.length, 16 * 8 * 4)
    // Lightmap 0 texel (x=3, y=2) has index 19.
    assert.deepEqual([...rgba.slice((2 * 16 + 3) * 4, (2 * 16 + 3) * 4 + 4)], [19, 20, 21, 19])
    // Lightmap 1 sits to its right.
    assert.deepEqual([...rgba.slice((0 * 16 + 8) * 4, (0 * 16 + 8) * 4 + 4)], [5, 6, 7, 99])
    // Lightmap UVs sample texels 1..7 of lightmap 0 for the first tile.
    const u = mesh.groups[0].lightUvs
    nearAll(u.slice(0, 2), [1 / 16, 1 / 8])
    nearAll(u.slice(4, 6), [7 / 16, 7 / 8])
  })

  test("groundHeight evaluates the same triangles as the mesh", () => {
    near(groundHeight(gnd, 1, -1), 0)
    near(groundHeight(gnd, 3, -1), 10)
    assert.equal(groundHeight(gnd, -1, -1), null)
    assert.equal(groundHeight(gnd, 1, 1), null)
    assert.equal(groundHeight(gnd, 5, -1), null)
  })

  test("works without lightmaps or tiles", () => {
    const empty = parseGnd(writer().str("GRGN", 4).u8(1).u8(7).u32(1).u32(1).f32(10).u32(0).u32(80).i32(0).i32(8).i32(8).i32(1).u32(0)
      .f32(0).f32(0).f32(0).f32(0).i32(-1).i32(-1).i32(-1).done())
    const built = buildGroundMesh(empty)
    assert.equal(built.groups.length, 0)
    assert.deepEqual(built.bounds, { min: [0, 0, 0], max: [0, 0, 0] })
    assert.deepEqual([built.lightmap.width, built.lightmap.height], [8, 8])
    assert.deepEqual([...built.lightmap.rgba.slice(0, 4)], [255, 255, 255, 255])
  })
})

// ---------------------------------------------------------------------------------------------------------
// A synthetic RSW in the given version with one of each object type.
function rswFile({ minor = 1, major = 2, build = 0 } = {}) {
  const version = major + minor / 10
  const w = writer().str("GRSW", 4).u8(major).u8(minor)
  if (version >= 2.5) w.i32(build)
  if (version >= 2.2) w.u8(0)
  w.str("", 40).str("map.gnd", 40).str("MAP.GAT", 40)
  if (version >= 1.4) w.str("", 40)
  if (version < 2.6) {
    if (version >= 1.3) w.f32(-25)
    if (version >= 1.8) w.i32(2).f32(10).f32(3).f32(40)
    if (version >= 1.9) w.i32(5)
  }
  if (version >= 1.5) w.i32(90).i32(0).f32(1).f32(0.5).f32(0.25).f32(0.1).f32(0.2).f32(0.3)
  if (version >= 1.7) w.f32(0.75)
  if (version >= 1.6) w.i32(1).i32(2).i32(3).i32(4)
  if (version >= 2.7 && build >= 221) w.i32(2).u32(0).u32(0)
  w.i32(4)
  // model
  w.i32(1)
  if (version >= 1.3) w.str("Model1", 40).i32(2).f32(1).i32(7)
  if (version >= 2.6 && build >= 186) w.u8(1)
  if (version >= 2.7) w.i32(0)
  w.str("grp\\house.rsm", 80).str("node", 80).f32(10).f32(-20).f32(30).f32(0).f32(90).f32(180).f32(1).f32(-1).f32(2)
  // light
  w.i32(2).str("lamp", 80).f32(50).f32(-5).f32(-5).f32(1).f32(0.5).f32(0.25).f32(100)
  // sound
  w.i32(3).str("snd", 80).str("Bell.wav", 80).f32(0).f32(0).f32(0).f32(0.5).i32(20).i32(10).f32(70)
  if (version >= 2.0) w.f32(4)
  // effect
  w.i32(4).str("fx", 80).f32(-100).f32(-10).f32(100).i32(44).f32(40).f32(1).f32(2).f32(3).f32(4)
  w.pad(100) // quadtree
  return w.done()
}

describe("RSW", () => {
  const gnd = { width: 2, height: 3 }

  test("parses v2.1 and converts positions into the world frame", () => {
    const rsw = parseRsw(rswFile(), gnd)
    assert.equal(rsw.version, "2.1")
    assert.deepEqual(rsw.files, { ini: "", gnd: "map.gnd", gat: "map.gat", src: "" })
    near(rsw.water.level, 5)
    assert.equal(rsw.water.type, 2)
    near(rsw.water.waveHeight, 2)
    assert.equal(rsw.water.animSpeed, 5)
    assert.equal(rsw.light.longitude, 90)
    nearAll(rsw.light.diffuse, [1, 0.5, 0.25])
    nearAll(rsw.light.ambient, [0.1, 0.2, 0.3])
    near(rsw.light.opacity, 0.75)
    assert.deepEqual(rsw.ground, { top: 1, bottom: 2, left: 3, right: 4 })
    // Latitude 0 means straight up regardless of longitude.
    nearAll(rsw.light.direction, [0, 1, 0])
    assert.equal(rsw.models.length, 1)
    const model = rsw.models[0]
    assert.equal(model.name, "Model1")
    assert.equal(model.animType, 2)
    assert.equal(model.filename, "grp/house.rsm")
    assert.equal(model.nodename, "node")
    // (10, -20, 30) RO units: x = 10/5 + 2, y = 20/5, z = -(30/5 + 3).
    nearAll(model.position, [4, 4, -9])
    assert.deepEqual(model.rotation, [0, 90, 180])
    assert.deepEqual(model.scale, [1, -1, 2])
    nearAll(rsw.lights[0].position, [2 + 10, 1, -(-1 + 3)])
    nearAll(rsw.lights[0].color, [1, 0.5, 0.25])
    assert.equal(rsw.lights[0].range, 100)
    assert.equal(rsw.sounds[0].file, "bell.wav")
    near(rsw.sounds[0].cycle, 4)
    assert.equal(rsw.effects[0].id, 44)
    nearAll(rsw.effects[0].params, [1, 2, 3, 4])
    assert.equal(rsw.trailingBytes, 100)
    assert.equal(rsw.recentered, true)
  })

  test("without a GND the positions stay relative to the map centre", () => {
    const rsw = parseRsw(rswFile())
    assert.equal(rsw.recentered, false)
    nearAll(rsw.models[0].position, [2, 4, -6])
  })

  test("handles the common 1.x to 2.7 layouts", () => {
    for (const [major, minor, build] of [[1, 3, 0], [1, 4, 0], [1, 5, 0], [1, 9, 0], [2, 2, 0], [2, 3, 0], [2, 5, 100], [2, 6, 200], [2, 7, 230], [2, 7, 100]]) {
      const rsw = parseRsw(rswFile({ major, minor, build }), gnd)
      assert.equal(rsw.version, `${major}.${minor}`)
      assert.equal(rsw.models.length, 1, `${major}.${minor} models`)
      assert.equal(rsw.lights.length + rsw.sounds.length + rsw.effects.length, 3, `${major}.${minor} others`)
      nearAll(rsw.models[0].position, [4, 4, -9])
      assert.equal(rsw.models[0].filename, "grp/house.rsm")
      assert.equal(rsw.sounds[0].file, "bell.wav")
      assert.equal(rsw.trailingBytes, 100, `${major}.${minor} must end exactly before the quadtree`)
    }
    assert.equal(parseRsw(rswFile({ major: 2, minor: 6, build: 200 })).water, null, "2.6+ keeps water in the GND")
  })

  test("derives the sun direction from longitude and latitude", () => {
    const bytes = rswFile()
    // Overwrite longitude/latitude in the file, right after the 6-byte header, four names and the water block.
    const reader = new Reader(bytes)
    reader.seek(6 + 160 + 24)
    const view = new DataView(bytes.buffer)
    view.setInt32(reader.position, 0, true)
    view.setInt32(reader.position + 4, 90, true)
    nearAll(parseRsw(bytes).light.direction, [0, 0, 1], 1e-6) // longitude 0, latitude 90: horizon towards +Z (south)
    view.setInt32(reader.position, 90, true)
    nearAll(parseRsw(bytes).light.direction, [-1, 0, 0], 1e-6)
  })

  test("sanitises non-finite positions and rejects bad files", () => {
    const bytes = rswFile()
    assert.equal(parseRsw(bytes, gnd).invalidPositions, 0)
    // Real maps contain NaN light/effect positions. The light's name is followed by its x, y, z floats.
    const text = new TextDecoder("latin1").decode(bytes)
    const nanBytes = Uint8Array.from(bytes)
    new DataView(nanBytes.buffer).setFloat32(text.indexOf("lamp") + 80 + 4, NaN, true)
    const rsw = parseRsw(nanBytes, gnd)
    assert.equal(rsw.invalidPositions, 1)
    assert.ok(Number.isFinite(rsw.lights[0].position[1]))
    assert.throws(() => parseRsw(Uint8Array.from(bytes, (v, i) => (i === 0 ? 0x41 : v))), /bad magic/)
    assert.throws(() => parseRsw(bytes.subarray(0, 300)), /RSW:/)
    assert.throws(() => parseRsw(rswFile({ major: 3, minor: 0 })), /unsupported version/)
    const badType = Uint8Array.from(bytes)
    const objects = text.indexOf("Model1") - 4
    new DataView(badType.buffer).setInt32(objects, 9, true)
    assert.throws(() => parseRsw(badType), /unknown object type 9/)
  })
})

// ---------------------------------------------------------------------------------------------------------
function sprPalette(entries) {
  const w = writer()
  for (let i = 0; i < 256; i++) w.raw(entries[i] ?? [0, 0, 0, 0])
  return w.done()
}
const basePalette = { 1: [10, 20, 30, 0], 2: [40, 50, 60, 0], 3: [255, 0, 255, 0], 4: [1, 2, 3, 0] }

function sprFile({ minor = 1, major = 2, rgba = true } = {}) {
  const version = major + minor / 10
  const w = writer().str("SP", 2).u8(minor).u8(major).u16(2)
  if (version >= 2.0) w.u16(rgba ? 1 : 0)
  if (version >= 2.1) {
    w.u16(3).u16(2).u16(5).raw([1, 2, 0, 3, 3]) // 3x2: 1 2 0 / 0 0 3
    w.u16(1).u16(1).u16(1).raw([4])
  } else {
    w.u16(3).u16(2).raw([1, 2, 0, 0, 0, 3])
    w.u16(1).u16(1).raw([4])
  }
  if (version >= 2.0 && rgba) {
    // 2x2 true-colour frame stored bottom-up as A, B, G, R.
    w.u16(2).u16(2)
    w.raw([255, 255, 0, 0, 0, 0, 0, 0]) // bottom row: blue opaque, transparent
    w.raw([255, 0, 0, 255, 128, 0, 255, 0]) // top row: red opaque, green half transparent
  }
  w.raw(sprPalette(basePalette))
  return w.done()
}

describe("SPR", () => {
  test("decodes RLE indexed frames and RGBA frames to top-down RGBA", () => {
    const spr = parseSpr(sprFile())
    assert.equal(spr.version, "2.1")
    assert.equal(spr.indexedCount, 2)
    assert.equal(spr.rgbaCount, 1)
    assert.equal(spr.frames.length, 3)
    const [a, b, c] = spr.frames
    assert.deepEqual([a.width, a.height], [3, 2])
    assert.deepEqual([...a.indices], [1, 2, 0, 0, 0, 3])
    // Row 0: opaque, opaque, transparent; row 1: transparent, transparent, magenta key.
    assert.deepEqual([...a.rgba.slice(0, 12)], [10, 20, 30, 255, 40, 50, 60, 255, 0, 0, 0, 0])
    assert.equal(a.rgba[15], 0)
    assert.equal(a.rgba[19], 0)
    assert.equal(a.rgba[23], 0, "magenta palette entries are transparent")
    assert.deepEqual([...b.rgba], [1, 2, 3, 255])
    assert.deepEqual([...c.rgba.slice(0, 8)], [255, 0, 0, 255, 0, 255, 0, 128], "top row first, channels reordered")
    assert.deepEqual([...c.rgba.slice(8, 16)], [0, 0, 255, 255, 0, 0, 0, 0], "bottom row last; transparent pixels carry no colour")
    assert.equal(c.indices, null)
    assert.equal(spr.palette.length, 1024)
    assert.equal(spr.palette[3], 0, "index 0 is transparent")
    assert.equal(spr.palette[7], 255)
  })

  test("reads the uncompressed 2.0 layout and sprites without an RGBA section", () => {
    const spr = parseSpr(sprFile({ minor: 0, major: 2, rgba: false }))
    assert.equal(spr.version, "2.0")
    assert.equal(spr.frames.length, 2)
    assert.deepEqual([...spr.frames[0].indices], [1, 2, 0, 0, 0, 3])
  })

  test("applies external palettes (RGBA or RGB) to indexed frames only", () => {
    const rgb = new Uint8Array(768)
    rgb.set([200, 201, 202], 3)
    const spr = parseSpr(sprFile(), rgb)
    assert.deepEqual([...spr.frames[0].rgba.slice(0, 4)], [200, 201, 202, 255])
    assert.deepEqual([...spr.frames[2].rgba.slice(0, 4)], [255, 0, 0, 255])
    const rgbaPal = sprPalette({ 1: [9, 8, 7, 0] })
    assert.deepEqual([...parseSpr(sprFile(), rgbaPal).frames[0].rgba.slice(0, 4)], [9, 8, 7, 255])
    // Re-colouring afterwards gives the same result as passing the palette up front.
    const recoloured = applyPalette(parseSpr(sprFile()), rgbaPal)
    assert.deepEqual([...recoloured[0].rgba], [...parseSpr(sprFile(), rgbaPal).frames[0].rgba])
    assert.equal(recoloured[2].indices, null, "true-colour frames are left alone")

    // With fallbackOnMismatch, an external palette that maps opaque used indices to magenta falls back cleanly.
    const mismatched = sprPalette({ 1: [255, 0, 255, 0], 2: [255, 0, 255, 0], 4: [255, 0, 255, 0] })
    const safe = parseSpr(sprFile(), mismatched, { fallbackOnMismatch: true })
    assert.deepEqual([...safe.frames[0].rgba.slice(0, 4)], [10, 20, 30, 255])
    assert.deepEqual([...safe.frames[1].rgba], [1, 2, 3, 255])
  })

  test("tolerates sprites that omit the trailing palette when they have no indexed frames", () => {
    const w = writer().str("SP", 2).u8(1).u8(2).u16(0).u16(1).u16(1).u16(1).raw([255, 1, 2, 3]).pad(30)
    const spr = parseSpr(w.done())
    assert.deepEqual([...spr.frames[0].rgba], [3, 2, 1, 255])
  })

  test("rejects malformed files", () => {
    assert.throws(() => parseSpr(new Uint8Array(3)), /SPR:/)
    assert.throws(() => parseSpr(writer().str("XX", 2).u8(1).u8(2).pad(8).done()), /bad magic/)
    assert.throws(() => parseSpr(writer().str("SP", 2).u8(1).u8(3).pad(8).done()), /unsupported version/)
    const bytes = sprFile()
    assert.throws(() => parseSpr(bytes.subarray(0, 20)), /SPR:/)
    // Indexed frames need a palette at the end.
    assert.throws(() => parseSpr(bytes.subarray(0, bytes.length - 1000)), /SPR:/)
    const big = writer().str("SP", 2).u8(1).u8(2).u16(1).u16(0).u16(60000).u16(60000).done()
    assert.throws(() => parseSpr(big), /is 60000x60000/)
  })
})

describe("PAL", () => {
  test("reads RGBA (1024) and RGB (768) palettes into RGBA with index 0 transparent", () => {
    const rgba = new Uint8Array(1024)
    rgba.set([1, 2, 3, 9, 4, 5, 6, 9])
    const a = parsePal(rgba)
    assert.deepEqual([...a.slice(0, 8)], [1, 2, 3, 0, 4, 5, 6, 255])
    const rgb = new Uint8Array(768)
    rgb.set([1, 2, 3, 4, 5, 6])
    assert.deepEqual([...parsePal(rgb).slice(0, 8)], [1, 2, 3, 0, 4, 5, 6, 255])
    assert.equal(parsePal(rgb.buffer).length, 1024)
    assert.throws(() => parsePal(new Uint8Array(100)), /768 or 1024/)
  })
})

// ---------------------------------------------------------------------------------------------------------
function actFile({ minor = 5 } = {}) {
  const version = 2 + minor / 10
  const w = writer().str("AC", 2).u8(minor).u8(2).u16(2).pad(10)
  const layer = (x, spr, color) => {
    w.i32(x).i32(-3).i32(spr).i32(1)
    if (version >= 2.0) {
      w.raw(color).f32(1.5)
      if (version >= 2.4) w.f32(2.5)
      w.i32(45).i32(1)
      if (version >= 2.5) w.i32(16).i32(24)
    }
  }
  const frame = (layers, eventId, anchors) => {
    w.pad(32).u32(layers.length)
    for (const [x, spr, color] of layers) layer(x, spr, color)
    if (version >= 2.0) w.i32(eventId)
    if (version >= 2.3) {
      w.i32(anchors.length)
      for (const [x, y] of anchors) w.pad(4).i32(x).i32(y).pad(4)
    }
  }
  w.u32(1) // action 0: one frame, two layers
  frame([[10, 0, [255, 128, 0, 255]], [11, -1, [1, 2, 3, 4]]], 1, [[5, -6]])
  w.u32(2) // action 1: two frames
  frame([[0, 2, [255, 255, 255, 255]]], -1, [])
  frame([], -1, [])
  if (version >= 2.1) {
    w.i32(2).str("atk.wav", 40).str("", 40)
    if (version >= 2.2) w.f32(4).f32(6)
  }
  return w.done()
}

describe("ACT", () => {
  test("parses v2.5 actions, frames, layers, anchors, events and delays", () => {
    const act = parseAct(actFile())
    assert.equal(act.version, "2.5")
    assert.equal(act.actions.length, 2)
    assert.equal(act.actions[0].frames.length, 1)
    assert.equal(act.actions[1].frames.length, 2)
    const layer = act.actions[0].frames[0].layers[0]
    assert.deepEqual(layer, {
      x: 10, y: -3, sprIndex: 0, mirrored: true, color: [255, 128, 0, 255], scaleX: 1.5, scaleY: 2.5, rotation: 45, sprType: 1,
      width: 16, height: 24,
    })
    assert.equal(act.actions[0].frames[0].layers[1].sprIndex, -1)
    assert.equal(act.actions[0].frames[0].eventId, 1)
    assert.deepEqual(act.actions[0].frames[0].anchors, [{ x: 5, y: -6 }])
    assert.deepEqual(act.events, ["atk.wav", ""])
    assert.equal(act.actions[0].interval, 4 * ACT_DELAY_UNIT_MS)
    assert.equal(act.actions[1].interval, 144)
    assert.equal(act.trailingBytes, 0)
  })

  test("copes with every version from 2.0 to 2.5", () => {
    for (const minor of [0, 1, 2, 3, 4, 5]) {
      const act = parseAct(actFile({ minor }))
      assert.equal(act.version, `2.${minor}`)
      assert.equal(act.trailingBytes, 0, `2.${minor}`)
      const layer = act.actions[0].frames[0].layers[0]
      assert.equal(layer.x, 10)
      assert.equal(layer.sprIndex, 0)
      assert.deepEqual(layer.color, [255, 128, 0, 255])
      assert.equal(layer.scaleX, 1.5)
      assert.equal(layer.scaleY, minor >= 4 ? 2.5 : 1.5, "scaleY mirrors scaleX before 2.4")
      assert.equal(layer.width, minor >= 5 ? 16 : 0)
      assert.equal(act.actions[0].frames[0].anchors.length, minor >= 3 ? 1 : 0)
      assert.equal(act.events.length, minor >= 1 ? 2 : 0)
      assert.equal(act.actions[0].interval, minor >= 2 ? 96 : DEFAULT_INTERVAL_MS)
    }
  })

  test("rejects malformed files", () => {
    assert.throws(() => parseAct(new Uint8Array(2)), /ACT:/)
    assert.throws(() => parseAct(writer().str("SP", 2).u8(5).u8(2).pad(12).done()), /bad magic/)
    assert.throws(() => parseAct(writer().str("AC", 2).u8(9).u8(2).pad(12).done()), /unsupported version/)
    const bytes = actFile()
    assert.throws(() => parseAct(bytes.subarray(0, bytes.length - 3)), /ACT:/)
    assert.throws(() => parseAct(bytes.subarray(0, 40)), /ACT:/)
    const huge = Uint8Array.from(bytes)
    new DataView(huge.buffer).setUint32(16, 0x7fffffff, true) // action 0 frame count
    assert.throws(() => parseAct(huge), /implausible/)
  })
})

// ---------------------------------------------------------------------------------------------------------
function bmpFile({ width, height, bpp, rows, palette = [], topDown = false, headerSize = 40 }) {
  // `rows` are given top to bottom as flat arrays of pixel bytes (indexes or B,G,R[,A]).
  const stride = ((width * bpp + 31) >> 5) << 2
  const paletteBytes = bpp <= 8 ? 4 * (palette.length || 0) : 0
  const offset = 14 + headerSize + paletteBytes
  const w = writer().str("BM", 2).u32(offset + stride * height).u32(0).u32(offset)
  w.u32(headerSize).i32(width).i32(topDown ? -height : height).u16(1).u16(bpp).u32(0).u32(stride * height).i32(2835).i32(2835).u32(palette.length).u32(0)
  w.pad(headerSize - 40)
  for (const [r, g, b] of palette) w.raw([b, g, r, 0])
  const order = topDown ? rows : [...rows].reverse()
  for (const row of order) {
    w.raw(row)
    w.pad(stride - row.length)
  }
  return w.done()
}

function tgaFile({ width, height, depth, type = 2, flags = 0, pixels }) {
  const w = writer().u8(0).u8(0).u8(type).u16(0).u16(0).u8(0).u16(0).u16(0).u16(width).u16(height).u8(depth).u8(flags)
  w.raw(pixels)
  return w.done()
}

describe("images", () => {
  test("BMP 8-bit palettized, bottom-up, with the magenta colour key", () => {
    const palette = [[255, 0, 0], [0, 255, 0], [255, 0, 255], [0, 0, 255]]
    const image = decodeBmp(bmpFile({ width: 3, height: 2, bpp: 8, palette, rows: [[0, 1, 2], [3, 3, 0]] }))
    assert.deepEqual([image.width, image.height], [3, 2])
    assert.deepEqual([...image.rgba.slice(0, 12)], [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0])
    assert.deepEqual([...image.rgba.slice(12, 20)], [0, 0, 255, 255, 0, 0, 255, 255])
    const kept = decodeBmp(bmpFile({ width: 3, height: 2, bpp: 8, palette, rows: [[0, 1, 2], [3, 3, 0]] }), { colorKey: false })
    assert.deepEqual([...kept.rgba.slice(8, 12)], [255, 0, 255, 255])
  })

  test("BMP 24-bit handles row padding and both row orders", () => {
    const rows = [[1, 2, 3, 4, 5, 6, 7, 8, 9], [10, 11, 12, 13, 14, 15, 16, 17, 18]] // B, G, R per pixel
    for (const topDown of [false, true]) {
      const image = decodeBmp(bmpFile({ width: 3, height: 2, bpp: 24, rows, topDown }))
      assert.deepEqual([...image.rgba.slice(0, 8)], [3, 2, 1, 255, 6, 5, 4, 255], `row 0, topDown=${topDown}`)
      assert.deepEqual([...image.rgba.slice(12, 16)], [12, 11, 10, 255], `row 1, topDown=${topDown}`)
    }
    const key = decodeBmp(bmpFile({ width: 1, height: 1, bpp: 24, rows: [[255, 0, 255]] }))
    assert.deepEqual([...key.rgba], [0, 0, 0, 0])
    const near = decodeBmp(bmpFile({ width: 1, height: 1, bpp: 24, rows: [[240, 10, 240]] }))
    assert.equal(near.rgba[3], 0, "near-magenta is keyed too")
    const pink = decodeBmp(bmpFile({ width: 1, height: 1, bpp: 24, rows: [[200, 100, 255]] }))
    assert.equal(pink.rgba[3], 255, "ordinary colours stay opaque")
  })

  test("BMP 32-bit uses alpha only when the file has any", () => {
    const withAlpha = decodeBmp(bmpFile({ width: 2, height: 1, bpp: 32, rows: [[1, 2, 3, 255, 4, 5, 6, 0]] }))
    assert.deepEqual([...withAlpha.rgba], [3, 2, 1, 255, 6, 5, 4, 0])
    const noAlpha = decodeBmp(bmpFile({ width: 2, height: 1, bpp: 32, rows: [[1, 2, 3, 0, 4, 5, 6, 0]] }))
    assert.deepEqual([...noAlpha.rgba], [3, 2, 1, 255, 6, 5, 4, 255])
  })

  test("BMP 1-bit and 4-bit palettized images", () => {
    const one = decodeBmp(bmpFile({ width: 3, height: 1, bpp: 1, palette: [[0, 0, 0], [255, 255, 255]], rows: [[0b10100000]] }))
    assert.deepEqual([...one.rgba], [255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255])
    const four = decodeBmp(bmpFile({ width: 3, height: 1, bpp: 4, palette: [[1, 1, 1], [2, 2, 2], [3, 3, 3]], rows: [[0x12, 0x20]] }))
    // Nibbles 1, 2, 2 pick palette entries (2,2,2), (3,3,3), (3,3,3).
    assert.deepEqual([...four.rgba], [2, 2, 2, 255, 3, 3, 3, 255, 3, 3, 3, 255])
  })

  test("BMP rejects bad input", () => {
    assert.throws(() => decodeBmp(new Uint8Array(10)), /BMP:/)
    assert.throws(() => decodeBmp(writer().str("XX", 2).pad(40).done()), /signature/)
    const good = bmpFile({ width: 3, height: 2, bpp: 24, rows: [[0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0]] })
    assert.throws(() => decodeBmp(good.subarray(0, good.length - 4)), /pixel data needs/)
    const badDepth = Uint8Array.from(good)
    badDepth[28] = 7
    assert.throws(() => decodeBmp(badDepth), /bit depth/)
  })

  test("TGA uncompressed 24-bit and 32-bit with every origin", () => {
    // Pixels in file order are B, G, R[, A]; file order is bottom-left origin unless flag bit 5 is set.
    const px = [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]]
    const bottomLeft = decodeTga(tgaFile({ width: 2, height: 2, depth: 24, pixels: px.flat() }))
    assert.deepEqual([...bottomLeft.rgba], [9, 8, 7, 255, 12, 11, 10, 255, 3, 2, 1, 255, 6, 5, 4, 255])
    const topLeft = decodeTga(tgaFile({ width: 2, height: 2, depth: 24, flags: 0x20, pixels: px.flat() }))
    assert.deepEqual([...topLeft.rgba], [3, 2, 1, 255, 6, 5, 4, 255, 9, 8, 7, 255, 12, 11, 10, 255])
    const topRight = decodeTga(tgaFile({ width: 2, height: 2, depth: 24, flags: 0x30, pixels: px.flat() }))
    assert.deepEqual([...topRight.rgba.slice(0, 8)], [6, 5, 4, 255, 3, 2, 1, 255])
    const rgba = decodeTga(tgaFile({ width: 1, height: 1, depth: 32, flags: 0x28, pixels: [1, 2, 3, 77] }))
    assert.deepEqual([...rgba.rgba], [3, 2, 1, 77])
  })

  test("TGA run-length encoding and greyscale", () => {
    // One run of 3 identical pixels, then one raw packet of 1 pixel (3x1 + 1: 2x2 image, top-left origin).
    const rle = decodeTga(tgaFile({ width: 2, height: 2, depth: 24, type: 10, flags: 0x20, pixels: [0x82, 1, 2, 3, 0x00, 4, 5, 6] }))
    assert.deepEqual([...rle.rgba], [3, 2, 1, 255, 3, 2, 1, 255, 3, 2, 1, 255, 6, 5, 4, 255])
    const grey = decodeTga(tgaFile({ width: 2, height: 1, depth: 8, type: 3, flags: 0x20, pixels: [10, 200] }))
    assert.deepEqual([...grey.rgba], [10, 10, 10, 255, 200, 200, 200, 255])
    assert.throws(() => decodeTga(tgaFile({ width: 2, height: 2, depth: 24, type: 10, pixels: [0x84, 1, 2, 3] })), /past the end/)
    assert.throws(() => decodeTga(new Uint8Array(5)), /TGA:/)
    assert.throws(() => decodeTga(tgaFile({ width: 1, height: 1, depth: 24, type: 7, pixels: [0, 0, 0] })), /unsupported image type/)
    assert.throws(() => decodeTga(tgaFile({ width: 2, height: 2, depth: 24, pixels: [1, 2, 3] })), /TGA:/)
  })
})

// ---------------------------------------------------------------------------------------------------------
// A synthetic single-node RSM 1.4: a 50 x 100 (RO units) wall in the XY plane, one one-sided and one
// two-sided triangle. RO y is down, so y = -100 is the top.
function rsmFile({ minor = 4, shade = 1, nodes = 1 } = {}) {
  const w = writer().str("GRSM", 4).u8(1).u8(minor).i32(100).i32(shade).u8(255).pad(16)
  w.i32(1).str("sub\\wall.bmp", 40).str("main", 40).i32(nodes)
  const node = (name, parent, position) => {
    w.str(name, 40).str(parent, 40).i32(1).i32(0)
    w.f32(1).f32(0).f32(0).f32(0).f32(1).f32(0).f32(0).f32(0).f32(1) // offset matrix
    w.f32(0).f32(0).f32(0) // offset
    for (const v of position) w.f32(v)
    w.f32(0).f32(0).f32(0).f32(0) // rotation angle + axis
    w.f32(1).f32(1).f32(1) // scale
    const vertices = [[0, 0, 0], [50, 0, 0], [50, -100, 0], [0, -100, 0]]
    w.i32(4)
    for (const v of vertices) for (const c of v) w.f32(c)
    w.i32(4)
    for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 0]]) w.u32(0xffffffff).f32(u).f32(v)
    w.i32(2)
    const face = (v, t, twoSided) => {
      for (const i of v) w.u16(i)
      for (const i of t) w.u16(i)
      w.u16(0).u16(0).i32(twoSided).i32(0)
    }
    face([0, 1, 2], [0, 1, 2], 0)
    face([0, 2, 3], [0, 2, 3], 1)
    w.i32(0) // rotation keyframes
  }
  node("main", "", [0, 0, 0])
  for (let i = 1; i < nodes; i++) node(`child${i}`, "main", [0, -50 * i, 0])
  w.i32(0) // position keyframes
  w.i32(0) // volume boxes
  return w.done()
}

describe("RSM", () => {
  test("parses 1.x headers, nodes, faces and texture paths", () => {
    const rsm = parseRsm(rsmFile())
    assert.equal(rsm.version, "1.4")
    assert.equal(rsm.supported, true)
    assert.equal(rsm.shadeType, 1)
    assert.equal(rsm.alpha, 1)
    assert.deepEqual(rsm.textures, ["sub/wall.bmp"])
    assert.equal(rsm.nodes.length, 1)
    const node = rsm.nodes[0]
    assert.equal(node.name, "main")
    assert.equal(node.vertices.length, 12)
    assert.equal(node.faces.count, 2)
    assert.deepEqual([...node.faces.twoSided], [0, 1])
    assert.deepEqual([...node.texCoords.slice(0, 4)], [0, 1, 1, 1])
    assert.equal(rsm.trailingBytes, 0)
  })

  test("bakes a Y-up, world-scaled static pose with counter-clockwise faces", () => {
    const mesh = buildModelMesh(parseRsm(rsmFile()))
    assert.deepEqual(mesh.textures, ["sub/wall.bmp"])
    assert.equal(mesh.groups.length, 1)
    const g = mesh.groups[0]
    assert.equal(g.textureIndex, 0)
    // One one-sided face (3 vertices) plus a two-sided face emitted twice (6 vertices).
    assert.equal(g.positions.length / 3, 9)
    // RO (50, -100, 0) -> world (10, +20, 0): /5 and y flipped.
    nearAll(g.positions.slice(0, 9), [0, 0, 0, 10, 0, 0, 10, 20, 0])
    nearAll(mesh.bounds.min, [0, 0, 0])
    nearAll(mesh.bounds.max, [10, 20, 0])
    // The front face is counter-clockwise looking from +Z, so its normal is +Z; the back copy is -Z.
    const front = triangleNormal(g.positions, 0)
    assert.ok(front[2] > 0)
    nearAll(g.normals.slice(0, 3), [0, 0, 1])
    assert.ok(triangleNormal(g.positions, 9)[2] > 0, "the two-sided face's front copy is counter-clockwise too")
    const backCopy = triangleNormal(g.positions, 18)
    assert.ok(backCopy[2] < 0, "two-sided faces get a reversed copy")
    nearAll(g.normals.slice(18, 21), [0, 0, -1])
    // UVs are copied from the texture coordinate table.
    nearAll(g.uvs.slice(0, 6), [0, 1, 1, 1, 1, 0])
    assert.equal(mesh.alpha, 1)
  })

  test("applies parent transforms and shade types", () => {
    const two = buildModelMesh(parseRsm(rsmFile({ nodes: 2 })))
    // The child node sits 50 RO units up (y = -50) from its parent: world y +10 on top of its own geometry.
    nearAll(two.bounds.max, [10, 30, 0])
    for (const shade of [0, 2]) {
      const mesh = buildModelMesh(parseRsm(rsmFile({ shade })))
      const normals = mesh.groups[0].normals
      if (shade === 0) nearAll(normals.slice(0, 3), [0, 1, 0])
      else near(Math.hypot(normals[0], normals[1], normals[2]), 1)
    }
  })

  test("places an entry with recentring, rotation and scale", () => {
    const mesh = buildModelMesh(parseRsm(rsmFile()))
    const apply = (m, p) => [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ]
    const flat = { position: [100, 5, -50], rotation: [0, 0, 0], scale: [1, 1, 1] }
    const m = instanceMatrix(flat, mesh.bounds)
    assert.ok(m instanceof Float32Array && m.length === 16)
    // Bounds x in [0, 10] centre on 5; the base (y = 0) lands on the entry's y.
    nearAll(apply(m, [5, 0, 0]), [100, 5, -50])
    nearAll(apply(m, [10, 20, 0]), [105, 25, -50])
    assert.equal(isMirrored(m), false)
    // A 90 degree RO yaw (rotation[1]) turns +X into +Z in world axes (Y-up, -Z north): it is the opposite sense.
    const yawed = instanceMatrix({ ...flat, rotation: [0, 90, 0] }, mesh.bounds)
    nearAll(apply(yawed, [10, 0, 0]), [100, 5, -45], 1e-4)
    const scaled = instanceMatrix({ ...flat, scale: [2, 2, 2] }, mesh.bounds)
    nearAll(apply(scaled, [10, 20, 0]), [110, 45, -50])
    assert.equal(isMirrored(instanceMatrix({ ...flat, scale: [-1, 1, 1] }, mesh.bounds)), true)
    assert.equal(isMirrored(instanceMatrix({ ...flat, scale: [-1, 1, -1] }, mesh.bounds)), false)
    // Rotating about the vertical never moves the base off the ground.
    const base = instanceMatrix({ ...flat, rotation: [0, 33, 0] }, mesh.bounds)
    near(apply(base, [2, 0, 0])[1], 5, 1e-4)
  })

  // An RSM 2.2 or 2.3 file with one square node: names are length-prefixed, faces carry their own length,
  // and a 2.3 node names its textures itself.
  function rsm2File({ minor, position = [0, 0, 0], extraSmoothing = 0 }) {
    const name = text => w => w.i32(text.length).str(text, text.length)
    const w = writer().str("GRSM", 4).u8(2).u8(minor).i32(500).i32(1).u8(128).f32(30)
    if (minor < 3) name("wall.bmp")(w.i32(1))
    name("root")(w.i32(1)) // one root node
    w.i32(1) // one node
    name("root")(w)
    name("")(w)
    if (minor < 3) w.i32(1).i32(0)
    else name("wall.bmp")(w.i32(1))
    for (const value of [1, 0, 0, 0, 1, 0, 0, 0, 1]) w.f32(value) // the offset matrix: no turn
    for (const value of position) w.f32(value)
    w.i32(4)
    for (const [x, y, z] of [[0, 0, 0], [10, 0, 0], [10, -10, 0], [0, -10, 0]]) w.f32(x).f32(y).f32(z)
    w.i32(4)
    for (const [u, v] of [[0, 1], [1, 1], [1, 0], [0, 0]]) w.u32(0xffffffff).f32(u).f32(v)
    w.i32(2)
    for (const corners of [[0, 1, 2], [0, 2, 3]]) {
      w.i32(24 + extraSmoothing * 4)
      for (const corner of corners) w.u16(corner)
      for (const corner of corners) w.u16(corner)
      w.u16(0).u16(0).i32(0).i32(1)
      for (let i = 0; i < extraSmoothing; i++) w.i32(7)
    }
    w.i32(0) // scale keyframes
    w.i32(1).i32(0).f32(0).f32(0).f32(0).f32(1) // one rotation keyframe
    w.i32(1).i32(0).f32(1).f32(2).f32(3).f32(0) // one position keyframe
    if (minor >= 3) w.i32(1).i32(0).i32(1).i32(0).i32(2).i32(0).f32(0).i32(100).f32(1) // a moving texture
    return w.done()
  }

  test("reads RSM 2.2 and 2.3 models and builds them in their rest pose", () => {
    for (const minor of [2, 3]) {
      const rsm = parseRsm(rsm2File({ minor, extraSmoothing: minor === 3 ? 2 : 0 }))
      assert.equal(rsm.version, `2.${minor}`)
      assert.equal(rsm.supported, true)
      assert.equal(rsm.layout, 2)
      assert.equal(rsm.animationLength, 500)
      near(rsm.alpha, 128 / 255)
      assert.equal(rsm.frameRate, 30)
      assert.deepEqual(rsm.textures, ["wall.bmp"])
      assert.equal(rsm.trailingBytes, 0)
      assert.equal(rsm.nodes.length, 1)
      assert.equal(rsm.nodes[0].faces.count, 2)
      const mesh = buildModelMesh(rsm)
      assert.equal(mesh.recentre, false)
      assert.equal(mesh.groups.length, 1)
      assert.equal(mesh.groups[0].positions.length, 2 * 3 * 3)
      // Ten RO units wide and tall: two world units, standing up from the ground.
      near(mesh.bounds.max[0] - mesh.bounds.min[0], 2)
      near(mesh.bounds.max[1] - mesh.bounds.min[1], 2)
      near(mesh.bounds.min[1], 0)
    }
  })

  test("an RSM 2 node is placed by its own position, and the model is not recentred on its footprint", () => {
    const apply = (m, p) => [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ]
    const moved = buildModelMesh(parseRsm(rsm2File({ minor: 3, position: [50, -20, 5] })))
    near(moved.bounds.min[0], 10)
    near(moved.bounds.min[1], 4)
    near(moved.bounds.max[2], -1)
    const entry = { position: [100, 3, -40], rotation: [0, 0, 0], scale: [1, 1, 1] }
    const placed = instanceMatrix(entry, moved.bounds, moved.recentre)
    near(apply(placed, [10, 4, -1])[0], 110)
    near(apply(placed, [10, 4, -1])[1], 7)
    // The same bounds recentred, as an RSM 1 model is: its footprint's middle on the spot, its base on the ground.
    const centred = instanceMatrix(entry, moved.bounds)
    near(apply(centred, [11, 4, -1])[0], 100)
    near(apply(centred, [10, 4, -1])[1], 3)
  })

  test("rejects malformed files", () => {
    const bytes = rsmFile()
    assert.throws(() => parseRsm(bytes.subarray(0, bytes.length - 20)), /RSM:/)
    assert.throws(() => parseRsm(bytes.subarray(0, 100)), /RSM:/)
    assert.throws(() => parseRsm(Uint8Array.from(bytes, (v, i) => (i === 0 ? 0x41 : v))), /bad magic/)
    assert.throws(() => parseRsm(writer().str("GRSM", 4).u8(0).u8(9).pad(40).done()), /unsupported version/)
    const noNodes = Uint8Array.from(bytes)
    new DataView(noNodes.buffer).setInt32(4 + 2 + 4 + 4 + 1 + 16 + 4 + 40 + 40, 0, true)
    assert.throws(() => parseRsm(noNodes), /implausible node count/)
  })
})

// ---------------------------------------------------------------------------------------------------------
// Real-asset checks.
const gameRoot = process.env.BIFROST_GAME_ASSETS
const skip = gameRoot ? false : "BIFROST_GAME_ASSETS is not set"

describe("real Prontera assets", { skip }, () => {
  let assets
  let gat
  let gnd
  let rsw
  let mesh
  const modelCache = new Map()
  before(async () => {
    assets = await openAssets(gameRoot)
    gat = parseGat(await assets.read("data/prontera.gat"))
    gnd = parseGnd(await assets.read("data/prontera.gnd"))
    rsw = parseRsw(await assets.read("data/prontera.rsw"), gnd)
    mesh = buildGroundMesh(gnd)
  })
  after(async () => assets?.close())

  async function model(filename) {
    if (!modelCache.has(filename)) {
      const rsm = parseRsm(await assets.read(`data/model/${filename}`))
      modelCache.set(filename, { rsm, mesh: buildModelMesh(rsm) })
    }
    return modelCache.get(filename)
  }

  test("GAT, GND and RSW have the documented versions and sizes", () => {
    assert.equal(gat.version, "1.2")
    assert.deepEqual([gat.width, gat.height], [312, 392])
    assert.equal(gnd.version, "1.7")
    assert.deepEqual([gnd.width, gnd.height], [156, 196])
    assert.equal(gnd.zoom, 10)
    assert.equal(gat.width, gnd.width * 2, "a GND cube is 2x2 GAT cells")
    assert.equal(rsw.version, "2.1")
    assert.equal(rsw.files.gnd, "prontera.gnd")
    assert.equal(rsw.trailingBytes, 65520, "only the quadtree follows the object list")
    assert.equal(rsw.models.length + rsw.sounds.length + rsw.effects.length + rsw.lights.length, 1484)
    assert.ok(gnd.textures.every(t => !t.includes("\\") && t === t.toLowerCase()))
    assert.ok(gnd.textures.includes("필드바닥/prt_초원01.bmp"), "Korean folder names are decoded")
  })

  test("the ground mesh and the GAT share one frame (heights within 0.5 at cell centres)", () => {
    // Independent of groundHeight(): intersect an upward vertical ray with the emitted triangles.
    const triangles = []
    for (const g of mesh.groups) {
      for (let i = 0; i < g.positions.length; i += 9) {
        const p = g.positions
        triangles.push([...p.slice(i, i + 9)])
      }
    }
    const heightAt = (x, z) => {
      let best = null
      for (const t of triangles) {
        // Barycentric coordinates in the XZ plane.
        const denominator = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8])
        if (Math.abs(denominator) < 1e-12) continue
        const a = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / denominator
        const b = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / denominator
        const c = 1 - a - b
        if (a < -1e-9 || b < -1e-9 || c < -1e-9) continue
        const y = a * t[1] + b * t[4] + c * t[7]
        if (best === null || y > best) best = y
      }
      return best
    }
    for (const [x, y] of [[155, 185], [150, 150], [100, 100], [200, 200], [60, 60], [250, 300]]) {
      const world = cellToWorld(x, y, gat)
      const ground = heightAt(world.x, world.z)
      assert.notEqual(ground, null, `cell ${x},${y} has ground`)
      near(ground, world.y, 0.5, `cell ${x},${y}: mesh ${ground} vs GAT ${world.y}`)
      near(groundHeight(gnd, world.x, world.z), ground, 1e-4)
    }
    // Over the whole map nearly every cell agrees (the exceptions are cliff edges).
    let compared = 0
    let agree = 0
    for (let y = 0; y < gat.height; y++) {
      for (let x = 0; x < gat.width; x++) {
        const world = cellToWorld(x, y, gat)
        const ground = groundHeight(gnd, world.x, world.z)
        if (ground === null) continue
        compared++
        if (Math.abs(ground - world.y) <= 0.5) agree++
      }
    }
    assert.ok(compared > 100000)
    assert.ok(agree / compared > 0.995, `${agree}/${compared} cells agree`)
  })

  test("ground mesh is dense, bounded by the map and faces up", () => {
    const vertices = mesh.groups.reduce((sum, g) => sum + g.positions.length / 3, 0)
    assert.ok(vertices > 100000 && vertices < 1000000, `${vertices} vertices`)
    assert.ok(mesh.bounds.min[0] >= 0 && mesh.bounds.max[0] <= gnd.width * 2)
    assert.ok(mesh.bounds.min[2] >= -gnd.height * 2 && mesh.bounds.max[2] <= 0)
    let up = 0
    let total = 0
    for (const g of mesh.groups) {
      assert.equal(g.normals.length, g.positions.length)
      assert.equal(g.uvs.length / 2, g.positions.length / 3)
      assert.equal(g.lightUvs.length / 2, g.positions.length / 3)
      assert.equal(g.colors.length / 4, g.positions.length / 3)
      for (let i = 0; i < g.normals.length; i += 3) {
        total++
        if (g.normals[i + 1] > 0.5) up++
      }
    }
    assert.ok(up / total > 0.95)
    assert.ok(mesh.lightmap.width * mesh.lightmap.height * 4 === mesh.lightmap.rgba.length)
  })

  test("every model Prontera references is RSM 1.4 and parses to the last byte", async () => {
    const histogram = {}
    for (const filename of new Set(rsw.models.map(m => m.filename))) {
      const bytes = await assets.read(`data/model/${filename}`)
      assert.ok(bytes, `${filename} exists`)
      const { rsm } = await model(filename)
      histogram[`${rsm.version}${rsm.supported ? "" : " (unsupported)"}`] = (histogram[`${rsm.version}${rsm.supported ? "" : " (unsupported)"}`] ?? 0) + 1
      assert.equal(rsm.trailingBytes, 0, filename)
    }
    console.log("Prontera RSM versions:", JSON.stringify(histogram))
    assert.deepEqual(Object.keys(histogram), ["1.4"])
  })

  test("model faces wind counter-clockwise from outside (closed models have positive volume)", async () => {
    let positive = 0
    let checked = 0
    for (const filename of new Set(rsw.models.map(m => m.filename))) {
      const { rsm, mesh: built } = await model(filename)
      if (rsm.nodes.some(node => node.faces.twoSided.some(Boolean))) continue
      let volume = 0
      for (const g of built.groups) {
        const p = g.positions
        for (let i = 0; i < p.length; i += 9) {
          volume += (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) / 6
        }
      }
      if (Math.abs(volume) < 1) continue
      checked++
      if (volume > 0) positive++
    }
    assert.ok(checked >= 15, `${checked} closed models checked`)
    assert.ok(positive / checked >= 0.9, `${positive}/${checked} have outward winding`)
  })

  test("placed models stand on the ground (distribution of base height minus ground height)", async () => {
    const deltas = []
    let mirrored = 0
    for (const entry of rsw.models) {
      const { mesh: built } = await model(entry.filename)
      const matrix = instanceMatrix(entry, built.bounds)
      if (isMirrored(matrix)) mirrored++
      let lowest = Infinity
      for (const g of built.groups) {
        for (let i = 0; i < g.positions.length; i += 3) {
          const y = matrix[1] * g.positions[i] + matrix[5] * g.positions[i + 1] + matrix[9] * g.positions[i + 2] + matrix[13]
          if (y < lowest) lowest = y
        }
      }
      const ground = groundHeight(gnd, entry.position[0], entry.position[2])
      assert.notEqual(ground, null, `${entry.name} is over ground`)
      deltas.push(lowest - ground)
    }
    deltas.sort((a, b) => a - b)
    const q = p => deltas[Math.min(deltas.length - 1, Math.floor(p * deltas.length))].toFixed(2)
    console.log(`Prontera model base - ground (${deltas.length} models, ${mirrored} mirrored): min ${q(0)}, p5 ${q(0.05)}, p25 ${q(0.25)}, median ${q(0.5)}, p75 ${q(0.75)}, p95 ${q(0.95)}, max ${q(0.999)}`)
    assert.ok(deltas.length >= 20)
    const within = deltas.filter(d => Math.abs(d) <= 1.5).length
    assert.ok(within / deltas.length >= 0.95, `${within}/${deltas.length} models within 1.5 units of the ground`)
    assert.ok(mirrored > 0, "Prontera uses mirrored instances")
  })

  test("a hilly map confirms the RSW axes against its ground (and rejects mirrored alternatives)", async () => {
    const map = "cmd_fild01"
    const gb = await assets.read(`data/${map}.gnd`).catch(() => undefined)
    const rb = await assets.read(`data/${map}.rsw`).catch(() => undefined)
    if (!gb || !rb) return // not every install has this map
    const g = parseGnd(gb)
    const r = parseRsw(rb, g)
    const score = transform => {
      let ok = 0
      let total = 0
      for (const m of r.models) {
        const p = transform(m.position)
        const ground = groundHeight(g, p[0], p[2])
        if (ground === null) continue
        total++
        if (Math.abs(p[1] - ground) <= 1.5) ok++
      }
      return ok / total
    }
    const proper = score(p => p)
    const mirroredNorthSouth = score(p => [p[0], p[1], -2 * g.height - p[2]])
    const mirroredEastWest = score(p => [2 * g.width - p[0], p[1], p[2]])
    console.log(`${map}: models on the ground: proper ${(proper * 100).toFixed(1)}%, north-south mirrored ${(mirroredNorthSouth * 100).toFixed(1)}%, east-west mirrored ${(mirroredEastWest * 100).toFixed(1)}%`)
    assert.ok(proper > 0.9)
    assert.ok(mirroredNorthSouth < 0.5 && mirroredEastWest < 0.5)
  })

  test("player sprites: SPR frames, ACT references, palettes", async () => {
    const body = parseSpr(await assets.read("data/sprite/인간족/몸통/남/초보자_남.spr"))
    assert.equal(body.version, "2.1")
    assert.equal(body.frames.length, 110)
    assert.ok(body.frames.every(f => f.rgba.length === f.width * f.height * 4))
    assert.ok(body.frames.some(f => f.rgba.some((v, i) => i % 4 === 3 && v === 0)), "has transparent pixels")
    const act = parseAct(await assets.read("data/sprite/인간족/몸통/남/초보자_남.act"))
    assert.equal(act.actions.length % 8, 0)
    assert.ok(act.events.some(e => e.endsWith(".wav")))
    assert.equal(act.actions[0].interval, 96)
    let highest = -1
    for (const action of act.actions) for (const frame of action.frames) for (const layer of frame.layers) highest = Math.max(highest, layer.sprIndex)
    assert.ok(highest < body.frames.length, "ACT layers only reference existing SPR frames")

    const head = await assets.read("data/sprite/인간족/머리통/남/1_남.spr")
    const plain = parseSpr(head)
    // Hair palettes (data/palette/머리/) are scrambled by this install's patch archive and cannot be read by
    // server/grf.mjs, so any readable body palette stands in: only "an external palette recolours" is checked.
    const palette = await assets.read("data/palette/몸/wolf_windhawk_여_7.pal")
    assert.equal(parsePal(palette).length, 1024)
    const dyed = parseSpr(head, palette)
    assert.equal(dyed.frames.length, plain.frames.length)
    assert.notDeepEqual([...dyed.frames[0].rgba], [...plain.frames[0].rgba], "the external palette changes the colours")
  })

  test("sprites with true-colour frames decode upright", async () => {
    const balloon = parseSpr(await assets.read("data/sprite/악세사리/남/남_남포링풍선.spr"))
    assert.equal(balloon.rgbaCount, 5)
    const frame = balloon.frames[0]
    // The balloon string hangs below the hat-wearing poring: the top rows hold the hat, the bottom rows are
    // mostly empty, so the opaque pixel mass should sit in the upper half.
    let upper = 0
    let lower = 0
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) if (frame.rgba[(y * frame.width + x) * 4 + 3]) (y < frame.height / 2 ? upper++ : lower++)
    }
    assert.ok(upper > lower, `${upper} opaque pixels above vs ${lower} below`)
  })

  test("textures: BMP decodes, TGA decodes", async () => {
    const grass = decodeBmp(await assets.read("data/texture/필드바닥/prt_초원01.bmp"))
    assert.deepEqual([grass.width, grass.height], [256, 256])
    assert.ok(grass.rgba.every((v, i) => i % 4 !== 3 || v === 255))
    const tga = decodeTga(await assets.read("data/texture/effect/windhawk/crescive_bolt/crescivebolt_cast/cre_helix_07.tga"))
    assert.deepEqual([tga.width, tga.height], [72, 64])
  })

  test("RSM 2.2 and 2.3 models of the installation are read and built", async () => {
    const names = [...assets.names()].filter(n => n.endsWith(".rsm2"))
    assert.ok(names.length)
    // A spread of them: every fortieth.
    let built = 0
    const versions = new Set()
    for (const name of names.filter((_, index) => index % 40 === 0)) {
      let bytes
      try {
        bytes = await assets.read(name)
      } catch (error) {
        if (/cannot be unpacked/.test(error.message)) continue // some archive entries are unreadable in this install
        throw error
      }
      const rsm = parseRsm(bytes)
      assert.equal(rsm.supported, true, name)
      assert.equal(rsm.layout, 2, name)
      assert.ok(rsm.trailingBytes === 0 || rsm.trailingBytes === 4, `${name} leaves ${rsm.trailingBytes} bytes`)
      const mesh = buildModelMesh(rsm)
      assert.equal(mesh.recentre, false)
      assert.ok(mesh.groups.every(group => group.positions.every(Number.isFinite)), name)
      versions.add(rsm.version)
      built++
    }
    assert.ok(built > 10, `${built} models built`)
    assert.ok([...versions].every(version => version === "2.2" || version === "2.3"))
  })
})

test("animated RSM helpers identify animated hierarchies and match identity at frame 0", () => {
  const s = Math.SQRT1_2
  const rsm = {
    layout: 1,
    animationLength: 1000,
    frameRate: 0,
    textures: ["tex.bmp"],
    nodes: [
      {
        name: "rotor",
        parentName: "",
        textureIds: [0],
        offsetMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        offset: [0, 0, 0],
        position: [0, 0, 0],
        rotationAngle: 0,
        rotationAxis: [0, 1, 0],
        scale: [1, 1, 1],
        rotationKeyframes: [
          { frame: 0, q: [0, 0, 0, 1] },
          { frame: 500, q: [0, s, 0, s] },
          { frame: 1000, q: [0, 1, 0, 0] },
        ],
        scaleKeyframes: [],
      },
      {
        name: "blade",
        parentName: "rotor",
        textureIds: [0],
        offsetMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        offset: [0, 0, 0],
        position: [0, 10, 0],
        rotationAngle: 0,
        rotationAxis: [0, 1, 0],
        scale: [1, 1, 1],
        rotationKeyframes: [],
        scaleKeyframes: [],
      },
      {
        name: "base",
        parentName: "",
        textureIds: [0],
        offsetMatrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        offset: [0, 0, 0],
        position: [0, 0, 0],
        rotationAngle: 0,
        rotationAxis: [0, 1, 0],
        scale: [1, 1, 1],
        rotationKeyframes: [],
        scaleKeyframes: [],
      },
    ],
  }
  assert.equal(isAnimatedRsm(rsm), true)
  assert.deepEqual(animatedNodeIndices(rsm), [0, 1])

  const atZero = animatedNodeDelta(rsm, 0, 0)
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (let i = 0; i < 16; i++) {
    assert.ok(Math.abs(atZero[i] - identity[i]) < 1e-5, `delta[0][${i}] = ${atZero[i]}, want ${identity[i]}`)
  }

  const atHalf = animatedNodeDelta(rsm, 0, 500)
  assert.ok(Math.abs(atHalf[0]) < 1e-4, "rotated 90° around Y sets m[0] near 0")
  assert.ok(Math.abs(Math.abs(atHalf[2]) - 1) < 1e-4, "rotated 90° around Y sets |m[2]| near 1")
})
