// The rings and pillars of light about a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const rings = {
  // EF_ENTRY: a crown that opens as it sinks, and a ring that shoots up. They turn against each other.
  6: built({ lasts: 100, pictures: ["ring_blue.tga"] }, () => [
    { sort: "band", picture: "ring_blue.tga", lasts: 55, alpha: 5, gains: 10, most: 245, fades: 44, look: { inner: [5], outer: [6, 0.08], height: [6.5, -0.1], turn: [0, -20] } },
    { sort: "band", picture: "ring_blue.tga", lasts: 55, alpha: 160, fades: 37, look: { panels: 8, inner: [4.5], height: [0, 2.5, -5 / 55], turn: [0, 20] } },
  ]),
}
