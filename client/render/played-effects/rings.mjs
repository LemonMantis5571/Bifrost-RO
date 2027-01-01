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

const blue = "ring_blue.tga"

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const rings = {
  // EF_ENTRY: a crown that opens as it sinks, and a ring that shoots up. They turn against each other.
  6: built({ lasts: 100, pictures: [blue] }, () => [
    { sort: "band", picture: blue, lasts: 55, alpha: 5, gains: 10, most: 245, fades: 44, look: { inner: [5], outer: [6, 0.08], height: [6.5, -0.1], turn: [0, -20] } },
    { sort: "band", picture: blue, lasts: 55, alpha: 160, fades: 37, look: { panels: 8, inner: [4.5], height: [0, 2.5, -5 / 55], turn: [0, 20] } },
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
  // EF_PORTAL: two high bands that turn, and a ring on the ground that spreads from the middle again and again.
  36: built({ lasts: 100, pictures: [blue] }, () => [
    ...[[3.5, 8, 40], [4, 10, 50]].map(([wide, turns, high]) => (
      { sort: /** @type {const} */ ("band"), picture: blue, lasts: 100, alpha: 0, gains: 128 / 6, most: 128, fades: 94, look: { inner: [wide], height: [high], turn: [0, turns] } }
    )),
    ...each(100, 14).map(begins => (
      { sort: /** @type {const} */ ("ring"), picture: blue, begins, lasts: 30, fades: 15, up: 1, look: { radius: [0, 1, -1 / 60], wide: 8 } }
    )),
  ]),
  // EF_BOWLINGBASH: two crowns that open, one after the other, over a faint ring that spreads.
  73: built({ lasts: 50, pictures: [blue, "ring_yellow.tga"] }, (random, heading) => [
    ...[0, 5].map(begins => (
      {
        sort: /** @type {const} */ ("band"), picture: blue, begins, lasts: 20 - begins, alpha: 240 - 7 * begins, fades: Math.ceil((20 - begins) / 2),
        look: { inner: [3, 0.5, -0.03], outer: [8, 0.5, -0.03], height: [3.5], turn: [heading + begins * 20] },
      }
    )),
    { sort: "ring", picture: "ring_yellow.tga", lasts: 50, alpha: 45, fades: 35, look: { radius: [8, 0.7, -0.7 / 30], change: { at: 20, gain: [0.08] }, wide: 5 } },
  ]),
}
