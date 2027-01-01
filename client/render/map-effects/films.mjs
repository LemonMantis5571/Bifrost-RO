// The effect files that a map plays over a spot (client/render/map-effects.mjs).
import { below } from "./brush.mjs"

// A spot plays one of its files by chance, once; the map says when the next one follows.
/** @returns {import("../map-effects.mjs").Kind} */
const played = (films, lasts) => ({
  lasts,
  films,
  light: (spot, random) => films[below(random, films.length)],
  draw: (brush, { at }, name, ticks) => brush.film(name, at, ticks),
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const films = {
  // EF_BUBBLE, on the sea floor of Byalan.
  109: played(["bubble1", "bubble2", "bubble3", "bubble4"], 600),
  // EF_GASPUSH, in the Ant Hell.
  110: played(["gaspush"], 600),
  // EF_PONG, the rings of drops in the pools of Turtle Island's caves, and in houses of Umbala and Niflheim.
  199: played(["pong1", "pong2", "pong3"], 600),
  // END
}
