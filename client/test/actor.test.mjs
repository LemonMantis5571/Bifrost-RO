import assert from "node:assert/strict"
import { test } from "node:test"
import { findPath } from "../pathfinding.mjs"
import { Actor } from "../render/actor.mjs"
import { Camera } from "../render/camera.mjs"
import { layerQuad } from "../render/sprites.mjs"

const route = (from, to) => findPath(() => true, 32, 32, from, to)
const cell = (x, y = 1) => ({ x, y })
const actorAt = x => new Actor({ id: 1, kind: "player", cell: cell(x), speed: 100 })

test("an actor joins the server's route at its next cell, in the server's time, without jumping", () => {
  const actor = actorAt(1)
  actor.followWalk(cell(1), cell(10), 0, route)
  assert.deepEqual(actor.position(450), cell(5.5))
  // The server, which is at cell 5, turns for cell 12. The actor on screen is half a cell on; it carries on
  // from where it is and reaches cell 6 when the server does, one step later.
  actor.followWalk(cell(5), cell(12), 450, route)
  assert.deepEqual(actor.position(450), cell(5.5))
  assert.deepEqual(actor.position(550), cell(6))
  assert.deepEqual(actor.position(650), cell(7))
  assert.deepEqual(actor.position(1150), cell(12))
  assert.equal(actor.state, "idle")
})

test("an actor that lags behind catches up within a step, and one far off is put where the server has it", () => {
  const behind = actorAt(1)
  behind.followWalk(cell(1), cell(4), 0, route)
  // At 120 ms it is at cell 2.2 when the server says it is leaving cell 4 for cell 9.
  behind.followWalk(cell(4), cell(9), 120, route)
  assert.deepEqual(behind.position(120), cell(2.2))
  assert.deepEqual(behind.position(220), cell(5)) // the server's next cell, at the server's time
  assert.deepEqual(behind.position(320), cell(6))

  const lost = actorAt(1)
  lost.followWalk(cell(20), cell(25), 0, route)
  assert.deepEqual(lost.position(0), cell(20))
  assert.deepEqual(lost.position(100), cell(21))
})

test("a diagonal step takes 1.4 times a straight one, as on the server", () => {
  const actor = new Actor({ id: 2, kind: "player", cell: { x: 5, y: 5 }, speed: 100 })
  actor.followWalk({ x: 5, y: 5 }, { x: 8, y: 7 }, 0, route)
  // The route is two diagonals and one straight: 140 + 140 + 100 ms.
  assert.deepEqual(actor.position(140), { x: 6, y: 6 })
  assert.deepEqual(actor.position(280), { x: 7, y: 7 })
  assert.deepEqual(actor.position(380), { x: 8, y: 7 })
})

test("settles a nearby server correction smoothly and applies a distant reposition immediately", () => {
  const actor = actorAt(1)
  actor.followWalk(cell(1), cell(6), 0, route)
  actor.stopAt(cell(3), 150)
  assert.deepEqual(actor.position(150), cell(2.5))
  assert.deepEqual(actor.position(200), cell(3))
  assert.equal(actor.state, "idle")
  actor.stopAt(cell(15), 250)
  assert.deepEqual(actor.position(250), cell(15))
})

test("a sprite uses the classic scale and keeps its origin when the camera rotates", () => {
  const camera = new Camera()
  const rect = { width: 35, height: 70, u0: 0, v0: 0, u1: 1, v1: 1 }
  const sheet = { frameRect: () => rect }
  const layer = { x: 0, y: -35 }
  const origin = [8, 2, -10]
  for (const yaw of [0, Math.PI / 2]) {
    camera.yaw = yaw
    camera.update()
    const { corners, top } = layerQuad(sheet, layer, origin, camera)
    assert.equal(top, 2)
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs((corners[axis] + corners[axis + 3]) / 2 - origin[axis]) < 1e-6)
    }
    assert.ok(Math.abs(Math.hypot(...corners.slice(0, 3).map((point, axis) => corners[axis + 3] - point)) - 1) < 1e-6)
  }
})
