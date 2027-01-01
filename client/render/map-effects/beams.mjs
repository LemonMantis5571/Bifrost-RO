// The shafts of light of a map (client/render/map-effects.mjs).
import { turned } from "./brush.mjs"

const cloud = "cloud11.tga"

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
  // END
}
