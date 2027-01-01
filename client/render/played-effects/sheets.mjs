// The marks that lie under a character and the walls that stand about it (client/render/played-effects.mjs).
import { moved } from "../brush.mjs"

// A mark that lies two units above the ground, `size` units from its middle to its sides.
const target = "lockon128.tga"
const lying = (brush, at, size, angle, color) => brush.hung(target, moved(at, 0, 1), size, size, { color, blend: [5, 6], turn: [90, angle, 0], upright: true })
// Green and blue light that goes down from 150 by 15 a tick and then begins at 254 again, where it stays for twenty ticks.
const flicker = tick => (tick <= 10 ? 150 - 15 * tick : 254 - 15 * Math.max(0, (tick - 11) % 36 - 19))

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const sheets = {
  // EF_LOCKON: two marks across each other that close in on it as they turn, and flicker between red and their own pale green.
  60: {
    lasts: 200,
    pictures: [target],
    draw(brush, { at }, state, ticks) {
      const tick = Math.floor(ticks) + 1, other = flicker(tick)
      for (const from of [0, 45]) lying(brush, at, 30 - Math.min(20, tick), from + 4.5 * tick, [250, other, other, 254])
    },
  },
  // EF_TOPRANK: the same mark, small and in its own colour, that turns, for more than two minutes.
  159: { lasts: 9999, pictures: [target], draw: (brush, { at }, state, ticks) => lying(brush, at, 4, 4.5 * Math.floor(ticks), [250, 250, 250, 254]) },
  // EF_FIREIVY: a ball of fire that rises slowly.
  118: {
    lasts: 250,
    pictures: ["fire_ivy.bmp"],
    draw: (brush, { at }, state, ticks) => brush.hung("fire_ivy.bmp", moved(at, 0, 5 + ticks / 10), 3.5, 3.5, { color: [255, 255, 255, 254], blend: [5, 2], upright: true }),
  },
}
