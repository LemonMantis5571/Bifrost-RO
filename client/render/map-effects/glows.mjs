// The glows of a map (client/render/map-effects.mjs).
import { below, turned } from "./brush.mjs"

// A glow is a picture on a square that faces the camera. It begins at any angle, turns by a degree every other tick (`turn` -1:
// backwards, 0: not at all), and its size goes up and down by a twentieth every 180 ticks.
function shine(brush, file, at, size, { start, turn = 1, ticks, alpha, colors = undefined }) {
  const swell = 1 + Math.sin(turned(ticks * 2 % 360)) * 0.05
  brush.glow(file, at, size * swell, { angle: (start + turn * Math.floor(ticks / 2)) % 360, alpha, colors })
}

// One glow. The first setting is its size, from the middle to a corner.
/** @returns {import("../map-effects.mjs").Kind} */
const glow = (file, { alpha = 50, colors = undefined } = {}) => ({
  pictures: [file],
  light: (spot, random) => below(random, 360),
  draw: (brush, { at, params: [size] }, start, ticks) => shine(brush, file, at, size > 0 ? size : 30, { start, ticks, alpha, colors }),
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const glows = {
  // EF_GLOW1, on the yellow crystals of Manuk and in Nidhoggur's nest.
  693: glow("glow01.bmp"),
  // EF_GLOW2, in the houses of Splendide and Manuk.
  694: glow("glow02.bmp"),
  // EF_GLOW12, in the Fire Cave and Nidhoggur's nest. The space in the file's name is the game's.
  702: glow("glow12b .bmp"),
  // EF_GLOW11, on the plants of the Fire Basin, in teal alone.
  701: glow("glow11.bmp", { alpha: 250, colors: [[51, 153, 153]] }),
  // END
}
