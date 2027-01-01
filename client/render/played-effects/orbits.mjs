// The sparkles that circle about a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below } from "../brush.mjs"

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const orbits = {
  // EF_CONE: a sparkle that comes out of the ground and flies up in wider and wider circles, and a second one after it.
  71: built({ lasts: 330 }, random => [0, 130].map(begins => (
    { sort: "circling", begins, lasts: 200, fades: 0, look: { radius: [0.1, 0.2], heading: [below(random, 360), 15, -0.01], rise: [-30, 0.1, 0.005], size: 1.2 } }
  ))),
  // EF_SPHERE: every ten ticks a sparkle below it that rises in circles, which grow wider and then narrower.
  72: built({ lasts: 251 }, random => Array.from({ length: 25 }, (_, index) => (
    { sort: "circling", begins: index * 10, lasts: 300, look: { radius: [0, 0.15], change: { at: 95, gain: [-0.15] }, heading: [below(random, 360), 8, -0.01], rise: [-30, 0.15] } }
  ))),
}
