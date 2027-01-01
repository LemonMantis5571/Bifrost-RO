// The rings and pillars of light about a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below } from "../brush.mjs"

// A sparkle six units beside a character, which rises and slows down.
const rising = (random, begins, lasts) => ({
  sort: /** @type {const} */ ("circling"), begins, lasts, fades: lasts - Math.floor(lasts / 3),
  look: { radius: [3], out: 3, heading: [below(random, 360)], rise: [0, 1.2, -1.2 / lasts / 1.5], size: 0.55 },
})
// Every how many ticks something happens, from the first until `lasts`.
const each = (lasts, every) => Array.from({ length: Math.ceil(lasts / every) }, (_, index) => index * every)

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const rings = {
  // EF_ENTRY: a crown that opens as it sinks, and a ring that shoots up. They turn against each other.
  6: built({ lasts: 100, pictures: ["ring_blue.tga"] }, () => [
    { sort: "band", picture: "ring_blue.tga", lasts: 55, alpha: 5, gains: 10, most: 245, fades: 44, look: { inner: [5], outer: [6, 0.08], height: [6.5, -0.1], turn: [0, -20] } },
    { sort: "band", picture: "ring_blue.tga", lasts: 55, alpha: 160, fades: 37, look: { panels: 8, inner: [4.5], height: [0, 2.5, -5 / 55], turn: [0, 20] } },
  ]),
  // EF_EXIT: a pillar of light, and sparkles that rise beside it.
  7: built({ lasts: 100, pictures: ["alpha_down.tga"] }, random => [
    { sort: "band", picture: "alpha_down.tga", lasts: 100, alpha: 0, gains: 3, most: 90, fades: 80, look: { inner: [4.5], height: [35] } },
    ...each(100, 9).map(begins => rising(random, begins, 50)),
  ]),
  // EF_SONICBLOW: a thin ring on the screen that grows and fades.
  121: built({ lasts: 41, pictures: ["alpha_center.tga"] }, () => [
    { sort: "disc", picture: "alpha_center.tga", lasts: 40, fades: 0, up: 20, look: { radius: [0, 7, -14 / 80], wide: 10, panels: 36 } },
  ]),
}
