import assert from "node:assert/strict"
import { test } from "node:test"
import { findPath } from "../pathfinding.mjs"

const grid = rows => {
  const height = rows.length
  const width = rows[0].length
  // Row 0 of the picture is the northern edge, so flip it into cell coordinates.
  return { width, height, walkable: (x, y) => rows[height - 1 - y]?.[x] === "." }
}

test("walks straight across open ground and around a wall", () => {
  const open = grid(["....", "....", "...."])
  assert.deepEqual(findPath(open.walkable, open.width, open.height, { x: 0, y: 0 }, { x: 3, y: 0 }).length, 4)
  const wall = grid(["..#..", "..#..", "..#.."])
  assert.equal(findPath(wall.walkable, wall.width, wall.height, { x: 0, y: 1 }, { x: 4, y: 1 }), undefined)
  const gap = grid(["..#..", ".....", "..#.."])
  const path = findPath(gap.walkable, gap.width, gap.height, { x: 0, y: 2 }, { x: 4, y: 2 })
  assert.ok(path.some(step => step.x === 2 && step.y === 1))
})

test("does not cut corners and refuses blocked destinations", () => {
  const diagonal = grid([".#", "#."])
  assert.equal(findPath(diagonal.walkable, diagonal.width, diagonal.height, { x: 0, y: 0 }, { x: 1, y: 1 }), undefined)
  const blocked = grid(["#."])
  assert.equal(findPath(blocked.walkable, blocked.width, blocked.height, { x: 1, y: 0 }, { x: 0, y: 0 }), undefined)
})
