// The connected areas of a bot's map grid (bots/navigation.mjs areasOf, reachableGoal), Bifrost's own: a walk
// to a place no path reaches gives up at once instead of searching the whole map at every step.
import assert from "node:assert/strict"
import test from "node:test"
import { areasOf, canReach, planPortalWalk, planWalk, reachableGoal, stepToward, withoutDoors } from "../bots/navigation.mjs"

// Two rooms of 20 by 10 cells side by side, split by a wall at x = 10 with no gap, so nothing in one reaches the
// other. `door` opens one cell of the wall.
const rooms = ({ door = false } = {}) => {
  const width = 21
  const height = 10
  const cells = new Uint8Array(width * height).fill(1)
  for (let y = 0; y < height; y++) cells[y * width + 10] = 0
  if (door) cells[5 * width + 10] = 1
  return { width, height, cells }
}

test("bots share portal routes only for identical endpoints and door masks", () => {
  const grid = rooms({ door: true })
  const from = { x: 2, y: 2 }
  const to = { x: 18, y: 2 }
  const route = planPortalWalk(grid, from, to)
  assert.deepEqual(route, planWalk(grid, from, to))
  assert.equal(planPortalWalk(grid, { ...from }, { ...to }), route)
  assert.throws(() => { route[0].x++ }, TypeError)
  assert.equal(planPortalWalk(grid, to, from)[0].x, to.x)
  assert.equal(planPortalWalk(grid, { x: 3, y: 2 }, to)[0].x, 3)
  assert.equal(planPortalWalk(withoutDoors(grid, [[10, 5, 0, 0]]), from, to), undefined)
  assert.notEqual(planPortalWalk(rooms({ door: true }), from, to), route)
})

test("the portal cache evicts cold routes before a recently followed one", () => {
  const grid = { width: 1000, height: 6, cells: new Uint8Array(6000).fill(1) }
  const cross = y => planPortalWalk(grid, { x: 0, y }, { x: 999, y })
  const warm = cross(0)
  const cold = cross(1)
  cross(2)
  cross(3)
  assert.equal(cross(0), warm)
  cross(4)
  assert.equal(cross(0), warm)
  assert.notEqual(cross(1), cold)
})

test("cells in rooms a wall splits are in different areas, and a door joins them", () => {
  const split = rooms()
  const areas = areasOf(split)
  assert.notEqual(areas[2 * 21 + 2], areas[2 * 21 + 18])
  assert.equal(areas[2 * 21 + 10], 0, "a wall cell is in no area")
  assert.equal(areasOf(split), areas, "built once per grid")
  const joined = rooms({ door: true })
  assert.equal(areasOf(joined)[2 * 21 + 2], areasOf(joined)[2 * 21 + 18])
})

test("a walk to the other side of a wall gives up at once, and a reachable one still finds its way", () => {
  const split = rooms()
  assert.equal(reachableGoal(split, { x: 2, y: 2 }, { x: 18, y: 2 }), null)
  assert.equal(stepToward(split, { x: 2, y: 2 }, { x: 18, y: 2 }), undefined)
  assert.equal(planWalk(split, { x: 2, y: 2 }, { x: 18, y: 2 }), undefined)
  assert.equal(canReach(split, { x: 2, y: 2 }, { x: 18, y: 2 }), false)
  // A goal in the wall itself: the nearest cell on this side of it.
  const beside = reachableGoal(split, { x: 2, y: 2 }, { x: 10, y: 2 })
  assert.ok(beside && beside.x < 10, `aims beside the wall on the near side, not ${JSON.stringify(beside)}`)
  const joined = rooms({ door: true })
  const step = stepToward(joined, { x: 2, y: 2 }, { x: 18, y: 2 })
  assert.ok(step && (step.x !== 2 || step.y !== 2), "a step toward the door")
  assert.ok(planWalk(joined, { x: 2, y: 2 }, { x: 18, y: 2 })?.some(cell => cell.x === 10 && cell.y === 5), "the route goes through the door")
})

test("a bot standing off the walkable cells (on a door the bots' grid leaves out) walks as before", () => {
  const split = rooms()
  // (10, 2) is wall on this grid, as a door cell is on the bots' grid: the areas cannot tell, so no shortcut.
  assert.deepEqual(reachableGoal(split, { x: 10, y: 2 }, { x: 18, y: 2 }), { x: 18, y: 2 })
})
