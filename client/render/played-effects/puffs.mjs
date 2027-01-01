// The puffs of smoke that drift off from a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below, turned } from "../brush.mjs"

// The smoke of a chimney, as on a map (map-effects/smoke.mjs): a puff from above the character that goes up, a little to one side.
const chimney = (random, lasts) => {
  const lean = turned(75 + below(random, 30)), around = turned(below(random, 360))
  return {
    sort: /** @type {const} */ ("drift"), picture: "\uAD74\uB69D\uC5F0\uAE30", lasts, fades: lasts - Math.floor(lasts / 3), up: 9,
    look: { way: [Math.cos(lean) * Math.sin(around), Math.sin(lean), Math.cos(lean) * Math.cos(around)], speed: [(below(random, 3) + 3) / 10], size: 1.5, roll: [0, 0.75] },
  }
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const puffs = {
  // EF_SMOKE: one to four puffs at once.
  44: built({ lasts: 50 }, random => Array.from({ length: 1 + below(random, 4) }, () => chimney(random, 50))),
  // EF_DRAGONSMOKE
  373: built({ lasts: 50 }, random => [chimney(random, 50)]),
}
