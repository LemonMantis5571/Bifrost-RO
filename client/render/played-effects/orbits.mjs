// The sparkles that circle about a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below } from "../brush.mjs"

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const orbits = {
  // EF_CONE: a sparkle that comes out of the ground and flies up in wider and wider circles, and a second one after it.
  71: built({ lasts: 330 }, random => [0, 130].map(begins => (
    { sort: "circling", begins, lasts: 200, fades: 0, look: { radius: [0.1, 0.2], heading: [below(random, 360), 15, -0.01], rise: [-30, 0.1, 0.005], size: 1.2 } }
  ))),
}
