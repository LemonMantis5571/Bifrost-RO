// The fires of a map (client/render/map-effects.mjs).
import { moved, numbered } from "./brush.mjs"

// A flame stands this many units above the place of its torch.
const aboveTorch = 10

// A flame that is a film of pictures on one square facing the camera. The first setting is how far it reaches from its middle to
// a corner.
/** @returns {import("../map-effects.mjs").Kind} */
const filmed = (pictures, { ticksEach, alpha }) => ({
  pictures,
  draw(brush, { at, params: [size] }, state, ticks) {
    brush.glow(pictures[Math.floor(ticks / ticksEach) % pictures.length], moved(at, 0, aboveTorch), size > 0 ? size : 20, { alpha })
  },
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const flames = {
  // EF_TORCH, the flame on the walls of the Pyramids, Payon Cave and Glast Heim. The first setting is its size and the
  // second how many ticks each of its pictures shows.
  47: {
    lasts: 250,
    draw(brush, { at, params: [size, ticksEach] }, state, ticks) {
      brush.sprite("torch_01", moved(at, 0, aboveTorch), { frame: Math.floor(ticks / Math.max(1, Math.trunc(ticksEach))) + 1, scale: size > 0 ? size : 1 })
    },
  },
  // EF_TORCH_RED, in the prison of Glast Heim and the Endless Tower.
  690: filmed(numbered("torch_red", 13, "bmp"), { ticksEach: 6, alpha: 130 }),
  // EF_TORCH_GREEN, in the Nidhoggur's nest and the sunken ships of Dicastes.
  691: filmed(numbered("torch_green", 13, "bmp"), { ticksEach: 6, alpha: 130 }),
  // EF_TORCH_PURPLE, in the halls of Splendide.
  696: filmed(numbered("torch_violet", 13, "bmp"), { ticksEach: 6, alpha: 130 }),
  // EF_DUST, the burning stones over the altars of the Endless Tower.
  689: filmed(numbered("dust", 9, "bmp"), { ticksEach: 8, alpha: 100 }),
  // END
}
