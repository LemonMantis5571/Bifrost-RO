// The waterfalls of a map, with their pools and their spray (client/render/map-effects.mjs).
import { below, moved, numbered, turned } from "./brush.mjs"

// A point `across` and `out` in front of a place, seen along a line that is turned by `turn` degrees.
const beside = (at, turn, across, up, out = 0) => {
  const c = Math.cos(turned(turn)), s = Math.sin(turned(turn))
  return moved(at, c * across - s * out, up, s * across + c * out)
}

// The films of a waterfall: its edge above, its upper and its lower half, and the foam at its foot.
const edge = numbered("w_a_water_", 30, "tga", 0), upper = numbered("w_b_water_", 30, "tga", 0), lower = numbered("w_c_water_", 30, "tga", 0), foam = numbered("w_bubble", 27, "tga")
const churn = numbered("w_c_", 51, "tga", 0)

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const waterfalls = {
  // EF_WATERFALL_ANI, in the fields of Brasilis and the forest of Malaya. The settings are its width, 20 units at the least, and
  // its turn. It is twice as high as it is wide.
  821: {
    pictures: [...edge, ...upper, ...lower, ...foam],
    draw(brush, { at, params: [given, turn] }, state, ticks) {
      const width = given < 20 ? 40 : given
      const side = width / 2
      const frame = Math.floor(ticks)
      const sheet = (film, [left, right], [top, topOut], [bottom, bottomOut]) => brush.panel(film[frame % film.length], [
        ...beside(at, turn, left, top, topOut), ...beside(at, turn, right, top, topOut), ...beside(at, turn, left, bottom, bottomOut), ...beside(at, turn, right, bottom, bottomOut),
      ], { at, color: [255, 255, 255, 230], over: true })
      sheet(edge, [side, -side], [width * 2, width], [width * 2, 0])
      sheet(upper, [side, -side], [width * 2, 0], [width, 0])
      sheet(lower, [side, -side], [width, 0], [0, 0])
      sheet(foam, [width * 0.47, width * -0.47], [width * 0.6, -1], [0, -1])
    },
  },
  // EF_WATER_BELOW, the pool at the foot of a fall: a film on the water, 2 units above the spot. The settings are its size from the
  // middle to a corner and its turn; its real size is a little less, by chance.
  838: {
    pictures: churn,
    light: (spot, random) => 0.8 + (1 + Math.sin(turned(below(random, 360)))) * 0.1,
    draw(brush, { at, params: [given, angle] }, share, ticks) {
      const size = (given < 5 ? 20 : given) * share
      const turn = angle < 0 || angle >= 360 ? 45 : Math.trunc(angle)
      const corner = quarter => beside(at, turn + quarter * 90, size, 2)
      brush.panel(churn[Math.floor(ticks / 4) % churn.length], [...corner(3), ...corner(2), ...corner(0), ...corner(1)], { at, color: [255, 255, 255, 200], over: true })
    },
  },
  // END
}
