// The shafts of light of a map (client/render/map-effects.mjs).
import { moved, sway, turned, wander, wanderer } from "./brush.mjs"

const cloud = "cloud11.tga"
const cone = "alpha_upper.tga"
const mote = "whitelight.tga"

// The light that falls through a roof or through leaves: four faint tubes of five sides that lean back, one around another. The
// second and the fourth get a little wider and narrower, once every twelve seconds.
/** @returns {import("../map-effects.mjs").Kind} */
const shaft = ({ widths, alpha, height, back }) => ({
  pictures: [cloud],
  draw(brush, { at }, state, ticks) {
    widths.forEach((width, index) => {
      const breath = index % 2 ? Math.sin(turned((ticks + (index === 3 ? 180 : 0)) % 720 / 2)) * 0.5 : 0
      brush.band(cloud, at, { panels: 5, bottom: width + breath, height, leans: -back, angle: index * 25, color: [230, 255, 230, alpha] })
    })
  },
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const beams = {
  // EF_FORESTLIGHT, in the woods of Umbala, in Geffenia and over the churchyard of Glast Heim.
  307: shaft({ widths: [2, 3, 4, 2], alpha: 40, height: 300, back: 70 }),
  // EF_FORESTLIGHT2, in the same places and twice as wide.
  322: shaft({ widths: [4, 6, 8, 4], alpha: 40, height: 300, back: 70 }),
  // EF_FORESTLIGHT3, in the same places and half as wide.
  323: shaft({ widths: [1, 1.5, 2, 1], alpha: 30, height: 300, back: 70 }),
  // EF_FORESTLIGHT4, short ones, over Glast Heim and in Umbala.
  324: shaft({ widths: [2, 3, 4, 2], alpha: 25, height: 60, back: 15 }),
  // EF_CIRCLELIGHT: three cones of light 40 high, four times as wide on the ground as at their heads, and sixteen motes that
  // sink through them, wander a little and go out on the ground.
  703: {
    pictures: [cone, mote],
    light: (spot, random) => Array.from({ length: 16 }, (_, index) => ({ east: 0, up: 40 + index % 4 * 10, north: 0, toEast: wanderer(random), toNorth: wanderer(random) })),
    step(motes, random) {
      for (const one of motes) {
        wander(one.toEast, random, 3, 2)
        wander(one.toNorth, random, 3, 2)
        if (one.up < 40) {
          one.east += sway(one.toEast) * 0.1
          one.north += sway(one.toNorth) * 0.1
        }
        if (one.up < 0) Object.assign(one, { east: 0, up: 40, north: 0 })
        one.up -= 0.15
      }
    },
    draw(brush, { at }, motes, ticks) {
      for (let index = 0; index < 3; index++) {
        const width = 3 + index * 0.5 + Math.sin(turned(ticks % 360)) * 0.1
        brush.band(cone, at, { panels: 10, bottom: width * 4, top: width, height: 40, angle: index * 25, color: [230, 255, 230, 30] })
      }
      for (const { east, up, north } of motes) {
        if (up < 0 || up > 40) continue
        brush.square(mote, moved(at, east, up, north), 2.4, { color: [255, 255, 255, up < 10 ? Math.min(150, up * 15) : 100] })
      }
    },
  },
  // END
}
