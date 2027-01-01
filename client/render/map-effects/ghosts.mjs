// The ghosts and bats of a map (client/render/map-effects.mjs).
import { below, moved, turned } from "./brush.mjs"

// A spot sends out one a tick for its first ten ticks, each fainter than the one before, so that they look like one with a tail.
// They circle 16 units around it, up and down by 4, and are gone some time after the 2600th tick.
const inAll = 10
const fadesFrom = 2600

/** @type {(options: { launch: (nth: number) => any, fly: (one: any, random: () => number) => void, look: (one: any, camera: any) => any, sprite: string }) => import("../map-effects.mjs").Kind} */
const flight = ({ launch, fly, look, sprite }) => ({
  lasts: 4000,
  light: () => [],
  step(flock, random, tick) {
    if (tick < inAll) flock.push({ turn: 0, speed: 1, bob: 0, radius: 16, alpha: 0, age: 0, full: (inAll - tick) * 3, ...launch(tick) })
    for (const one of flock) {
      one.age++
      if (one.age <= 250 && one.alpha < one.full) one.alpha++
      one.bob = (one.bob + 3) % 360
      one.turn = (one.turn + one.speed) % 360
      fly(one, random)
    }
  },
  draw(brush, { at }, flock, ticks) {
    for (const one of flock) {
      const east = one.radius * Math.cos(turned(one.turn)), north = one.radius * Math.sin(turned(one.turn * (one.loops ?? 1)))
      brush.sprite(sprite, moved(at, east, 4 * Math.sin(turned(one.bob)), north), { frame: Math.floor(ticks / 2) + 1, scale: 1.5, alpha: one.alpha, plain: true, ...look(one, brush.camera) })
    }
  },
})

// At the end they circle ever faster and wider while they fade.
function leave(one) {
  if (one.age < fadesFrom) return
  if (one.age % Math.trunc(360 / one.speed) === 0) one.speed++
  one.radius *= 1.002
  if (one.age % 15 === 0) one.alpha = Math.max(0, one.alpha - 1)
}

const bat = "\uBC15\uC950"
// One chance in a thousand each tick that it flaps its wings, and as small a one that it glides again.
function flap(one, random) {
  if (below(random, 999) === 1) one.flaps = true
  if (below(random, 1001) === 0) one.flaps = false
}

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const ghosts = {
  // EF_GHOST. The sprite faces left or right, as the ghost flies past the camera.
  358: flight({
    sprite: "\uC720\uB839",
    launch: () => ({}),
    fly: leave,
    look({ turn }, { view }) {
      const toRight = -Math.sin(turned(turn)) * view[0] - Math.cos(turned(turn)) * view[8]
      return { action: toRight < 0 ? 0 : 6 }
    },
  }),
  // EF_BAT.
  359: flight({
    sprite: bat,
    launch: () => ({}),
    fly(one, random) {
      leave(one)
      flap(one, random)
    },
    look: ({ flaps }) => ({ action: flaps ? 1 : 0 }),
  }),
  // EF_BAT2, twice as fast on a figure of eight. The first of them is almost solid.
  360: flight({
    sprite: bat,
    launch: nth => ({ speed: 2, loops: 2, ...(nth === 0 ? { full: 250 } : {}) }),
    fly(one, random) {
      if (one.age >= fadesFrom && one.age % 15 === 0) one.alpha = Math.max(0, one.alpha - 5)
      flap(one, random)
    },
    look: ({ flaps }) => ({ action: flaps ? 1 : 0 }),
  }),
  // END
}
