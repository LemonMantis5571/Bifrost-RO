// The walking route, which has to be the game server's own: see client/pathfinding.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { clearLine, clearLineBeyond, findPath, maxWalkPath, nearestWalkable, nextLeg, planRoute, reachToward, walkLimit } from "../pathfinding.mjs"

const grid = rows => {
  const height = rows.length
  const width = rows[0].length
  // Row 0 of the picture is the northern edge, so flip it into cell coordinates.
  return { width, height, walkable: (x, y) => rows[height - 1 - y]?.[x] === "." }
}
const open = () => true
const cells = path => path?.map(cell => `${cell.x},${cell.y}`).join(" ")
const at = (x, y) => ({ x, y })

test("walks straight across open ground and around a wall", () => {
  const field = grid(["....", "....", "...."])
  assert.deepEqual(findPath(field.walkable, field.width, field.height, { x: 0, y: 0 }, { x: 3, y: 0 }).length, 4)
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
  // Standing still is a path of one cell, and a character inside a wall may walk out of it.
  assert.deepEqual(findPath(open, 50, 50, at(7, 7), at(7, 7)), [at(7, 7)])
  const inWall = grid(["#.."])
  assert.equal(cells(findPath(inWall.walkable, inWall.width, inWall.height, at(0, 0), at(2, 0))), "0,0 1,0 2,0")
})

test("on open ground the diagonal comes first, then the straight, as the server walks it", () => {
  // Not the other way round and not a mix: the search overrates diagonals, and the server has the same search.
  assert.equal(cells(findPath(open, 100, 100, at(20, 20), at(30, 24))), "20,20 21,21 22,22 23,23 24,24 25,24 26,24 27,24 28,24 29,24 30,24")
  assert.equal(cells(findPath(open, 100, 100, at(20, 20), at(16, 11))), "20,20 19,19 18,18 17,17 16,16 16,15 16,14 16,13 16,12 16,11")
})

test("the way round a wall is the server's, not merely a shortest one", () => {
  // A wall from (25,15) to (25,25) between the start and the goal.
  const wall = (x, y) => !(x === 25 && y >= 15 && y <= 25)
  assert.equal(cells(findPath(wall, 100, 100, at(20, 20), at(30, 20))),
    "20,20 21,19 22,18 23,17 24,16 24,15 24,14 25,14 26,14 27,15 28,16 29,17 30,18 30,19 30,20")
})

test("the server walks seventeen steps at a time and no further", () => {
  assert.deepEqual([maxWalkPath, walkLimit, clearLineBeyond], [32, 17, 14])
  assert.equal(findPath(open, 400, 400, at(200, 200), at(217, 200)).length, 18)
  assert.equal(findPath(open, 400, 400, at(200, 200), at(218, 200)), undefined)
  assert.equal(findPath(open, 400, 400, at(200, 200), at(217, 217)).length, 18)
  assert.equal(findPath(open, 400, 400, at(200, 200), at(260, 215)), undefined)
  // A wall too long to get round within that table is no way at all.
  const longWall = (x, y) => !(x === 205 && y >= 170 && y <= 230)
  assert.equal(findPath(longWall, 400, 400, at(200, 200), at(210, 200)), undefined)
  assert.equal(findPath(open, 400, 400, at(-1, 5), at(3, 5)), undefined)
  assert.equal(findPath(open, 400, 400, at(3, 5), at(400, 5)), undefined)
})

test("a walk of more than fourteen steps needs a clear straight line to where it goes", () => {
  // One cell in the way, at the middle of the line.
  const post = (x, y) => !(x === 208 && y === 200)
  assert.equal(clearLine(post, at(200, 200), at(216, 200)), false)
  assert.equal(clearLine(post, at(216, 200), at(200, 200)), false, "whichever way it is walked")
  assert.equal(clearLine(post, at(200, 201), at(216, 201)), true)
  assert.equal(clearLine(post, at(200, 200), at(208, 200)), true, "the end cells are not looked at")
  // Twelve steps round the post is a walk; sixteen is not, though the way round is just as easy.
  assert.equal(findPath(post, 400, 400, at(200, 200), at(212, 200)).length, 13)
  assert.equal(findPath(post, 400, 400, at(200, 200), at(216, 200)), undefined)
  assert.equal(findPath(open, 400, 400, at(200, 200), at(216, 200)).length, 17)
  // A slanted line is checked cell by cell too.
  assert.equal(clearLine((x, y) => !(x === 205 && y === 202), at(200, 200), at(210, 204)), false)
  assert.equal(clearLine((x, y) => !(x === 205 && y === 203), at(200, 200), at(210, 204)), true)
})

test("a click too far off leads to the nearest cell on the way that can be walked to", () => {
  const leg = reachToward(open, 400, 400, at(200, 200), at(260, 215))
  assert.deepEqual(leg.cell, at(217, 204))
  assert.equal(leg.path.length - 1 <= walkLimit, true)
  assert.deepEqual(leg.path.at(-1), leg.cell)
  // Walled in on every side: nowhere to go.
  const cage = (x, y) => Math.abs(x - 200) <= 1 && Math.abs(y - 200) <= 1 ? x === 200 && y === 200 : true
  assert.equal(reachToward(cage, 400, 400, at(200, 200), at(260, 215)), undefined)
})

test("long walks keep their own costs and parents across limits, nested searches and map changes", () => {
  const from = at(0, 0)
  const to = at(4, 0)
  const gap = (x, y) => x !== 2 || y === 2
  const detour = [from, at(1, 1), at(1, 2), at(2, 2), at(3, 2), at(3, 1), to]
  assert.equal(planRoute(gap, 5, 3, from, to, 2), undefined)
  let nested = false
  const walk = (x, y) => {
    if (!nested && x === 1) {
      nested = true
      assert.equal(planRoute(open, 90, 90, from, at(89, 89)).length, 90)
    }
    return gap(x, y)
  }
  assert.deepEqual(planRoute(walk, 5, 3, from, to), detour)
  assert.ok(nested)
  assert.equal(planRoute(gap, 5, 2, from, to), undefined)
  assert.deepEqual(planRoute(open, 5, 1, to, from), [to, at(3, 0), at(2, 0), at(1, 0), from])
  assert.deepEqual(planRoute(gap, 5, 3, from, to), detour)
})

test("a long walk is planned round what is in the way and taken in legs the server will walk", () => {
  // A wall 80 cells long stands between the start and the goal; the only way is round its southern end.
  const wall = (x, y) => !(x === 220 && y >= 160 && y <= 240)
  const from = at(200, 200)
  const goal = at(240, 200)
  assert.equal(findPath(wall, 400, 400, from, goal), undefined, "too far and too roundabout for one go")
  const route = planRoute(wall, 400, 400, from, goal)
  assert.deepEqual([route[0], route.at(-1)], [from, goal])
  assert.ok(route.every(cell => wall(cell.x, cell.y)), "the plan goes round the wall, not through it")
  assert.ok(route.some(cell => cell.y < 160), "by its southern end")

  // Leg by leg, each one a way the server takes, until the goal.
  let here = from
  const legs = []
  for (let guard = 0; guard < 20 && (here.x !== goal.x || here.y !== goal.y); guard++) {
    const leg = nextLeg(wall, 400, 400, here, goal)
    assert.ok(leg, `there is a way on from (${here.x}, ${here.y})`)
    assert.ok(findPath(wall, 400, 400, here, leg), "which the server will walk")
    legs.push(leg)
    here = leg
  }
  assert.deepEqual(here, goal)
  assert.ok(legs.length >= 5 && legs.length <= 14, `${legs.length} legs`)
  // A goal within reach is its own leg. One that cannot be stood on (a click on the wall itself) has no
  // route, and the walk goes as near to it as the straight line allows.
  assert.deepEqual(nextLeg(open, 400, 400, from, at(205, 203)), at(205, 203))
  assert.equal(planRoute(wall, 400, 400, from, at(220, 200)), undefined)
  // A click on the wall itself means the nearest spot beside it: the near side here, seventeen steps off at most.
  assert.deepEqual(nearestWalkable(wall, 400, 400, at(220, 200)), at(219, 200))
  assert.deepEqual(nextLeg(wall, 400, 400, from, at(220, 200)), at(217, 200))
  assert.deepEqual(nextLeg(wall, 400, 400, at(210, 200), at(220, 200)), at(219, 200))
  assert.equal(nearestWalkable(() => false, 400, 400, at(220, 200)), undefined)
})

test("planRoute with a raw Uint8Array matches the callback route exactly", () => {
  const width = 40
  const height = 30
  const cells = new Uint8Array(width * height).fill(1)
  for (let y = 5; y < 25; y++) cells[y * width + 20] = 0
  cells[26 * width + 20] = 1
  const callback = (x, y) => cells[y * width + x] !== 0
  const from = at(4, 15)
  const to = at(35, 15)
  assert.deepEqual(planRoute(cells, width, height, from, to), planRoute(callback, width, height, from, to))
  assert.equal(planRoute(cells, width, height, from, at(20, 15)), undefined)
  assert.deepEqual(planRoute(cells, width, height, from, from), [from])
})
