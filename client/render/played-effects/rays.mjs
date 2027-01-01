// The rays of light that burst from a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below } from "../brush.mjs"

// Twenty wedges of light from a character's head that grow longer as they turn, slower and slower. They grow by `least` pixels a
// tick or up to `more`.
const wedge = "alpha_center.tga"
const burst = (random, lasts, [least, more]) => Array.from({ length: 20 }, () => {
  const turn = (below(random, 60) + 10) / 10
  return {
    sort: /** @type {const} */ ("wedge"), picture: wedge, lasts, alpha: 0, gains: 20, most: 200, fades: lasts - Math.floor(lasts / 3), up: 40,
    look: { heading: [below(random, 360), turn, -turn / lasts / 1.5], wide: (below(random, 25) + 5) / 10, long: [below(random, 40) + 20, least + below(random, more * 10) / 10] },
  }
})

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const rays = {
  // EF_BASH, with a round light behind them.
  16: built({ lasts: 40, pictures: [wedge, "alpha_down.tga"] }, random => [
    { sort: "disc", picture: "alpha_down.tga", lasts: 40, alpha: 0, gains: 170 / 6, most: 170, fades: 30, up: 40, look: { radius: [100] } },
    ...burst(random, 40, [2, 3]),
  ]),
}
