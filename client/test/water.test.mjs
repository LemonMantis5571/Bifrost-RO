// Water: which map file says there is some, where the sheet goes, and which picture shows when.
import assert from "node:assert/strict"
import { test } from "node:test"
import { buildWaterMesh, waterFrame, waterFrames, waterOf, waterTexture, waterZonesOf } from "../render/water.mjs"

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
