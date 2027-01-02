// The dark round a blinded character (client/render/darkness.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { Darkness } from "../render/darkness.mjs"

const tick = 1000 / 60
// A camera that looks straight north, so that right is east and up is up.
const camera = { target: [0, 0, 0], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
const at = [10, 2, 0]
const darkness = () => new Darkness({ picture: file => file })
const alphaOf = quads => Math.round(quads[0].color[3] * 255)

test("the dark comes in a step a tick, stays, and goes at once with the blindness", () => {
  const dark = darkness()
  assert.deepEqual(dark.quads(camera, at, 0, false), [])
  assert.deepEqual(dark.quads(camera, at, 1000, true), [], "at first there is nothing to see of it")
  assert.equal(alphaOf(dark.quads(camera, at, 1000 + 100.5 * tick, true)), 100)
  assert.equal(alphaOf(dark.quads(camera, at, 1000 + 900 * tick, true)), 255)
  assert.deepEqual(dark.quads(camera, at, 30000, false), [])
  assert.equal(alphaOf(dark.quads(camera, at, 31000, true).concat({ color: [0, 0, 0, 0] })), 0, "the next time it begins anew")
  assert.deepEqual(dark.quads(camera, undefined, 32000, true), [], "without a character there is nobody to blind")
})

test("it is clearest at the character, thirteen cells wide to each side, and dark all the way beyond", () => {
  const dark = darkness()
  dark.quads(camera, at, 0, true)
  const quads = dark.quads(camera, at, 10000, true)
  const hole = quads.filter(({ texture }) => texture === "fullb.tga"), frame = quads.filter(({ texture }) => texture === "white02.bmp")
  assert.deepEqual([hole.length, frame.length], [4, 4])
  assert.ok(quads.every(({ blend, color }) => blend[1] === 6 && color[0] < 0.05), "near black, over what is behind")
  for (const { corners, uvs } of hole) {
    const clear = [0, 1, 2, 3].find(corner => uvs[corner * 2] < 0.01 && uvs[corner * 2 + 1] > 0.99)
    assert.deepEqual(corners.slice(clear * 3, clear * 3 + 3), at, "the picture's clear corner is where the character stands")
    assert.ok(uvs.every(value => value > 0 && value < 1), "no speck of the border across from it is mixed in")
  }
  const xs = hole.flatMap(({ corners }) => [0, 3, 6, 9].map(corner => corners[corner]))
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [-3, 23])
  // Every place lies under exactly one piece, except where two meet: there one reaches over the other, and no gap is left.
  const covers = ({ corners }, x, y) => x > corners[0] && x < corners[3] && y < corners[1] && y > corners[7]
  for (const [x, y] of [[10.5, 2.5], [-2, 14], [30, 2], [-40, 50], [10.5, -60], [100, -14]]) assert.equal(quads.filter(quad => covers(quad, x, y)).length, 1, `${x}, ${y}`)
  for (const [x, y] of [[-2.95, 1], [22.95, 1], [11, 14.95], [11, -10.95], [-40, 14.95], [40, -10.95]]) assert.equal(quads.filter(quad => covers(quad, x, y)).length, 2, `${x}, ${y}`)
})
