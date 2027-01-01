// The sparks and glints of a map (client/render/map-effects.mjs).
import { moved } from "./brush.mjs"

// The lightning about Izlude's orb: a film of five pictures, and a flash that grows ten ticks and is gone for ten.
const lightning = ["thunder_plazma_blast_a.bmp", "thunder_plazma_blast_b.bmp", "thunder_ball_d.bmp", "thunder_ball_e.bmp", "thunder_ball_f.bmp"]
const flash = "thunder_pang.bmp"
const white = [255, 255, 255, 255]

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const sparks = {
  // EF_YUFITELHIT, the hit of Jupitel Thunder, which the map lights again before it has ended.
  94: {
    lasts: 250,
    pictures: [...lightning, flash],
    draw(brush, { at }, state, ticks) {
      const middle = moved(at, 0, 5), tick = Math.floor(ticks)
      const grown = tick % 20
      if (grown > 0 && grown < 10) brush.square(flash, middle, grown * 2.5 * Math.SQRT2, { color: white })
      if (tick >= 10) brush.square(lightning[(tick - 9) % 5], middle, 7.5 * Math.SQRT2, { color: white })
    },
  },
  // END
}
