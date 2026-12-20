// Water: which map file says there is some, where the sheet goes, and which picture shows when.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildWaterMesh, buildWaterMeshes, waterFrame, waterFrames, waterOf, waterTexture, waterZonesOf } from "../render/water.mjs"

// A 3 by 2 map: cube heights are given per cube (all four corners alike), south row first.
const ground = (width, height, levels) => ({ width, height, surfaces: { heights: Float32Array.from(levels.flatMap(level => [level, level, level, level])) } })

test("a sheet lies at the water level over every cube that dips under it, and nowhere else", () => {
  const gnd = ground(3, 2, [-3, 0, 2, 1, -1, 5])
  const mesh = buildWaterMesh(gnd, { level: 0.5, waveHeight: 0 })
  assert.equal(mesh.cubes, 3) // the cubes at -3, 0 and -1
  assert.equal(mesh.positions.length, 3 * 6 * 3)
  assert.deepEqual([...mesh.positions.filter((_, index) => index % 3 === 1)].every(y => y === 0.5), true)
  // The first cube is the south-west one: x from 0 to 2, z from 0 to -2 (north is negative z).
  assert.deepEqual([...mesh.positions.slice(0, 9)].map(value => value + 0), [0, 0.5, 0, 2, 0.5, 0, 0, 0.5, -2])
  // One picture stretches over five cubes.
  assert.deepEqual([...mesh.uvs.slice(0, 6)].map(value => Number(value.toFixed(2))), [0, 0, 0.2, 0, 0, 0.2])
})

test("a cube only the top of a wave reaches gets water too, and dry maps get no sheet", () => {
  const gnd = ground(2, 1, [0.6, 3])
  assert.equal(buildWaterMesh(gnd, { level: 0.5, waveHeight: 0 }), undefined)
  assert.equal(buildWaterMesh(gnd, { level: 0.5, waveHeight: 0.2 }).cubes, 1)
})

test("newer maps keep their water in the ground file, older ones in the world file", () => {
  const old = { level: -4.6, type: 0, waveHeight: 0.2, waveSpeed: 2, wavePitch: 50, animSpeed: 3 }
  assert.equal(waterOf({ water: null }, { water: old }), old)
  const newer = { level: 1, type: 3, zones: [] }
  assert.equal(waterOf({ water: newer }, { water: null }), newer)
  const zoned = { level: 1, type: 3, zones: [{ level: 2, type: 4 }] }
  assert.deepEqual(waterOf({ water: zoned }, { water: null }), { level: 2, type: 4 })
  assert.equal(waterOf({ water: null }, { water: null }), undefined)
  assert.equal(waterOf({ water: { level: Number.NaN } }, {}), undefined)
})

test("the water's pictures run through 32 frames at the speed the map gives", () => {
  assert.equal(waterFrames, 32)
  assert.equal(waterFrame(0, 3), 0)
  assert.equal(waterFrame(49, 3), 0) // three ticks of a sixtieth of a second each
  assert.equal(waterFrame(51, 3), 1)
  assert.equal(waterFrame(50 * 32 + 1, 3), 0) // and round again
  assert.equal(waterFrame(100, 0), 6, "a speed of zero is taken as one")
  assert.match(waterTexture(2, 7), /^data[/]texture[/][^/]+[/]water207[.]jpg$/)
  assert.equal(waterTexture(2, 7).codePointAt(13), 0xc6cc)
})

test("waterZonesOf returns all valid zones on multi-zone GND maps", () => {
  const zoned = { water: { zones: [{ level: 1, type: 0 }, { level: Number.NaN, type: 1 }, { level: -2, type: 4 }] } }
  assert.deepEqual(waterZonesOf(zoned, {}), [{ level: 1, type: 0 }, { level: -2, type: 4 }])
  assert.deepEqual(waterZonesOf({ water: null }, { water: { level: -4, type: 0 } }), [{ level: -4, type: 0 }])
  assert.deepEqual(waterZonesOf({}, {}), [])
})

test("buildWaterMeshes clips GND 1.9 zones to their grid cells and merges identical settings", () => {
  // 4x2 ground split into 2x2 zones (each zone covers 2x1 cubes, row-major south-to-north).
  const gnd = ground(4, 2, [
    -2, -2, 0, 0, // south row: zone 0 (left) at -2, zone 1 (right) at 0
    -2, 5, -5, 5, // north row: zone 2 (left) at -2/5, zone 3 (right) at -5/5
  ])
  const sameA = { level: -1, type: 0, waveHeight: 0, waveSpeed: 2, wavePitch: 50, animSpeed: 3 }
  const sameB = { level: -1, type: 0, waveHeight: 0, waveSpeed: 2, wavePitch: 50, animSpeed: 3 }
  const dryZone = { level: -10, type: 0, waveHeight: 0, waveSpeed: 2, wavePitch: 50, animSpeed: 3 }
  const deepZone = { level: 1, type: 4, waveHeight: 0, waveSpeed: 1, wavePitch: 40, animSpeed: 5 }
  gnd.water = { splitWidth: 2, splitHeight: 2, zones: [sameA, dryZone, sameB, deepZone] }

  const batches = buildWaterMeshes(gnd, {})
  // zone 0 (2 cubes) and zone 2 (1 cube) share settings -> merged into 1 batch of 3 cubes (no full-map overlap).
  // zone 1 (dry at level -10) -> skipped.
  // zone 3 (-5 < 1, 5 >= 1) -> 1 batch of 1 cube.
  assert.equal(batches.length, 2)
  assert.equal(batches[0].water.type, 0)
  assert.equal(batches[0].cubes, 3)
  assert.equal(batches[1].water.type, 4)
  assert.equal(batches[1].cubes, 1)
})
