// The effects a map places itself (client/render/map-effects.mjs): which pictures each draws, where and for how long, and
// (with BIFROST_GAME_ASSETS set to a Ragnarok installation) that the files are really there.
import assert from "node:assert/strict"
import test from "node:test"
import { MapEffects, mapEffects } from "../render/map-effects.mjs"

const tick = 1000 / 60
// A moment past a tick, so that rounding does not put it before.
const justAfter = 0.01
// A camera that looks straight north, so that right is east and up is up: a square's corners are easy to read.
const camera = (x = 0, z = 0) => ({ target: [x, 0, z], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] })

// One effect at the middle of the world, unless `more` says otherwise. `at(ticks)` gives what is drawn so many ticks after
// the map was entered, and `random` always gives the same number.
function placed(id, more = {}, random = () => 0) {
  const effects = {
    picture: file => file,
    sprite: (quads, name, at, view, look) => quads.push({ texture: name, anchor: at, ...look }),
  }
  const map = new MapEffects(effects, { random })
  map.place([{ id, position: [0, 0, 0], delay: 9999999, params: [0, 0, 0, 0], ...more }])
  return { map, at: (ticks, view = camera()) => map.quads(view, 1000 + (ticks && ticks * tick + justAfter)) }
}

test("an effect is lit when the player comes near, and put out when they are well away", () => {
  const { at } = placed(47, { delay: 100 })
  assert.equal(at(0, camera(27)).length, 0)
  assert.equal(at(1, camera(25)).length, 1)
  const { map } = placed(1)
  assert.equal(map.quads(camera(), 1000).length, 0, "an effect there is no drawing for")
})

test("a torch burns for 250 ticks, and its spot lights the next one when the map says", () => {
  const { at } = placed(47, { delay: 125, params: [0.6, 2, 0, 0] })
  const [flame, ...more] = at(0)
  assert.equal(more.length, 0)
  assert.equal(flame.texture, "torch_01")
  assert.deepEqual(flame.anchor, [0, 2, 0]) // ten units above its place
  assert.equal(flame.scale, 0.6)
  assert.deepEqual([at(1)[0].frame, at(2)[0].frame, at(4)[0].frame], [1, 2, 3])
  assert.deepEqual([at(124).length, at(125).length, at(249).length, at(251).length], [1, 2, 2, 2])
})

test("a map that is left takes its effects along", () => {
  const { map, at } = placed(47)
  assert.equal(at(0).length, 1)
  map.clear()
  assert.equal(at(1).length, 0)
})
