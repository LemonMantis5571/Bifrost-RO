// The pillars of light of a map (client/render/map-effects.mjs).
import { turned } from "./brush.mjs"

// Four rings one inside another, which turn by a degree a tick. The outermost rises first and each of the others 30 ticks after
// it, to 120 units within 90 ticks. 600 ticks later each sinks into the ground again.
const inAll = 4
const highest = 120
const lean = turned(89)

/** @returns {import("../map-effects.mjs").Kind} */
const pillar = ({ picture, color, alpha = 50, inner = 2 }) => ({
  lasts: 920,
  pictures: [picture],
  draw(brush, { at }, state, ticks) {
    for (let ring = 0; ring < inAll; ring++) {
      const age = ticks + ring * 30
      if (age < 200) continue
      const top = highest - Math.max(0, age - 800)
      const height = Math.sin(turned(Math.min(90, age - 200))) * top
      const bottom = inner + ring * 0.5
      if (height > 0) brush.band(picture, at, { panels: 20, bottom, top: bottom + Math.cos(lean) * height, height: Math.sin(lean) * height, angle: ring * 90 + Math.floor(ticks), slices: 21, color: [...color, alpha] })
    }
  },
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const pillars = {
  // EF_MAPPILLAR, in Juno and Rachel's sanctuary.
  231: pillar({ picture: "ring_blue.tga", color: [100, 100, 255] }),
  // EF_MAPPILLAR2, the wide one of Juno and the ruins of Juperos.
  247: pillar({ picture: "ring_blue.tga", color: [100, 100, 255], alpha: 70, inner: 11 }),
  // EF_MAPPILLAR3, in the Sage Castle and Valkyrie's hall.
  259: pillar({ picture: "magic_green.tga", color: [100, 255, 100] }),
  // EF_MAPPILLAR4, on the stage of Comodo's theatre.
  260: pillar({ picture: "ring_red.tga", color: [255, 100, 100] }),
  // END
}
