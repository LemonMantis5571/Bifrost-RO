// The lights that float about a character (client/render/played-effects.mjs).
import { below, moved, sway, wander, wanderer } from "../brush.mjs"

const mote = "whitelight.tga"
// One that wanders to the sides as it rises. `pace` is how far it can go aside in a tick.
function drifts(one, random, pace) {
  wander(one.toEast, random, 3, 2)
  wander(one.toNorth, random, 3, 2)
  if (one.up <= 0) return
  one.east += sway(one.toEast) * pace
  one.north += sway(one.toNorth) * pace
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const motes = {
  // EF_LEVEL99_4: sixteen large blue lights that come out of the ground now and then, rise past the character's head and go out, for as
  // long as it is there. The original client draws each twice, which makes it twice as bright.
  362: {
    pictures: [mote],
    light: (spot, random) => Array.from({ length: 16 }, () => ({ east: 0, up: -below(random, 100), north: 0, toEast: wanderer(random), toNorth: wanderer(random) })),
    step(motes, random) {
      for (const one of motes) {
        drifts(one, random, 0.15)
        if (one.up > 30) Object.assign(one, { east: 0, up: -below(random, 100), north: 0 })
        one.up += 0.15
      }
    },
    draw(brush, { at }, motes) {
      for (const { east, up, north } of motes) {
        if (up >= 0) brush.square(mote, moved(at, east, up, north), 2.4, { color: [160, 160, 510, Math.min(250, 250 - 25 * (up - 20))] })
      }
    },
  },
}
