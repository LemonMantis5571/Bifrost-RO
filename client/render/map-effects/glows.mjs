// The glows of a map (client/render/map-effects.mjs).
import { below, layers, moved, sway, turned, wander, wanderer } from "./brush.mjs"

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

// A light with motes about it: one still glow, two rings that turn backwards, and motes that wander off, fade once they are ten
// units out and begin again in the middle. The setting is its size.
const mote = "whitelight.tga"
/** @returns {import("../map-effects.mjs").Kind} */
const wisps = ({ ring, motes, size, color }) => ({
  pictures: ["b.bmp", ring, mote],
  light: (spot, random) => ({
    starts: [0, 1, 2].map(() => below(random, 360)),
    motes: Array.from({ length: motes }, () => ({ east: 0, north: 0, toEast: wanderer(random), toNorth: wanderer(random), fades: 0 })),
  }),
  step(state, random) {
    for (const one of state.motes) {
      wander(one.toEast, random, 3, 2)
      wander(one.toNorth, random, 3, 2)
      one.east += sway(one.toEast) * 0.1
      one.north += sway(one.toNorth) * 0.1
      if (Math.max(Math.abs(one.east), Math.abs(one.north)) < 11) continue
      one.fades += 5
      if (one.fades >= 120) Object.assign(one, { east: 0, north: 0, fades: 0 })
    }
  },
  draw(brush, { at, params: [given] }, { starts, motes: lights }, ticks) {
    const colors = layers.slice(1), alpha = 100
    const outer = given > 0 ? given * 0.9 : 9.5
    shine(brush, "b.bmp", at, given > 0 ? outer : 9, { start: starts[0], turn: 0, ticks, alpha, colors })
    shine(brush, ring, at, outer, { start: starts[1], turn: -1, ticks, alpha, colors })
    shine(brush, ring, at, outer * 0.85, { start: starts[2], turn: -1, ticks, alpha, colors })
    for (const { east, north, fades } of lights) brush.square(mote, moved(at, east, 0, north), size, { color: [...color, 255 - 2 * fades] })
  },
})

// A sphere of light is four glows, each so large a share of the setting, in the darker of the five colours. The name of their
// pictures is Korean for sphere.
const sphere = "\uAD6C\uCCB4"
const shares = [
  { share: 1.2, size: 120, alpha: 150, colors: layers.slice(3), turn: -1 },
  { share: 3, size: 300, alpha: 250, colors: layers.slice(3), turn: 1 },
  { share: 0.7, size: 70, alpha: 150, colors: layers.slice(2), turn: -1 },
  { share: 0.7, size: 70, alpha: 150, colors: layers.slice(2), turn: 1 },
]
/** @returns {import("../map-effects.mjs").Kind} */
function spheres(numbers) {
  const pictures = numbers.map(number => `${sphere}${number}.bmp`)
  return {
    pictures,
    light: (spot, random) => shares.map(() => below(random, 360)),
    draw(brush, { at, params: [given] }, starts, ticks) {
      shares.forEach(({ share, size, alpha, colors, turn }, index) => {
        shine(brush, pictures[index], at, given > 0 ? given * share : size, { start: starts[index], turn, ticks, alpha, colors })
      })
    },
  }
}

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
  // EF_MAPSPHERE, in the Dimensional Gorge.
  681: spheres([2, 3, 4, 5]),
  // EF_MAPSPHERE2, in the Dimensional Rift and the Midgard camp.
  700: spheres([12, 3, 14, 15]),
  // EF_MAP_GREENLIGHT, in Nidhoggur's nest and Splendide.
  710: wisps({ ring: "glow02.bmp", motes: 16, size: 2.4, color: [70, 120, 100] }),
  // EF_MAP_GREENLIGHT2, the rosy one of Splendide.
  712: wisps({ ring: "glow03.bmp", motes: 8, size: 0.8, color: [250, 70, 100] }),
  // END
}
