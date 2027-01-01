// The fires of a map (client/render/map-effects.mjs).
import { moved } from "./brush.mjs"

// A flame stands this many units above the place of its torch.
const aboveTorch = 10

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
}
