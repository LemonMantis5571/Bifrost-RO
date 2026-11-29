// How wide a skill used on a spot reaches (client/skill-area.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { areaCells, areaRadius, castTargetSize } from "../skill-area.mjs"

test("a skill's reach is one number for every level, or one for each", () => {
  assert.equal(areaRadius(undefined, 3), 0)
  assert.equal(areaRadius(4, 1), 4)
  assert.equal(areaRadius(4), 4)
  assert.equal(areaRadius([1, 1, 2, 2, 3], 1), 1)
  assert.equal(areaRadius([1, 1, 2, 2, 3], 4), 2)
  // A level past the list is the last one; no level at all is the widest.
  assert.equal(areaRadius([1, 1, 2, 2, 3], 9), 3)
  assert.equal(areaRadius([3, 2, 1]), 3)
  assert.equal(areaRadius([], 2), 0)
})

test("the cells in reach are a square about the spot, cut off at the edge of the map", () => {
  assert.deepEqual(areaCells({ x: 5, y: 5 }, 0), [{ x: 5, y: 5 }])
  const five = areaCells({ x: 5, y: 5 }, 2)
  assert.equal(five.length, 25)
  assert.deepEqual(five[0], { x: 3, y: 3 })
  assert.deepEqual(five.at(-1), { x: 7, y: 7 })
  // In a corner of a map ten cells square.
  const corner = areaCells({ x: 0, y: 9 }, 2, 10, 10)
  assert.equal(corner.length, 9)
  assert.ok(corner.every(cell => cell.x >= 0 && cell.x <= 2 && cell.y >= 7 && cell.y <= 9))
})

test("the cast circle on a spot has the game's fixed size for the skill", () => {
  assert.equal(castTargetSize(89), 11) // Storm Gust
  assert.equal(castTargetSize(83), 11) // Meteor Storm
  assert.equal(castTargetSize(85), 13) // Lord of Vermilion
  assert.equal(castTargetSize(18), 2) // Fire Wall: not listed, a 2 x 2 square
  assert.equal(castTargetSize(2447), 0) // Diamond Dust: none
})
