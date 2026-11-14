import assert from "node:assert/strict"
import { test } from "node:test"
import { findPath } from "../pathfinding.mjs"
import { Actor } from "../render/actor.mjs"
import { Camera } from "../render/camera.mjs"
import { layerQuad } from "../render/sprites.mjs"

const route = (from, to) => findPath(() => true, 32, 32, from, to)
const cell = (x, y = 1) => ({ x, y })
const actorAt = x => new Actor({ id: 1, kind: "player", cell: cell(x), speed: 100 })

test("redirects a moving actor from its rendered position and ignores a repeated destination", () => {
  const actor = actorAt(1)
  actor.followWalk(cell(1), cell(10), 0, route)
  assert.deepEqual(actor.position(450), cell(5.5))
  actor.followWalk(cell(1), cell(10), 450, route)
  assert.deepEqual(actor.position(500), cell(6))
  actor.followWalk(cell(5), cell(12), 550, route)
  assert.deepEqual(actor.position(545), cell(6.5))
  assert.deepEqual(actor.position(600), cell(7))
  assert.deepEqual(actor.position(1100), cell(12))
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
