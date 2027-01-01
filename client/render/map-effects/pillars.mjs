// The pillars of light of a map (client/render/map-effects.mjs).
import { below, moved, turned } from "./brush.mjs"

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

// The portals of Juperos: three rings of light 80 high that turn at their own pace, and four short arcs about them that open.
const ring = "magic_violet.tga"
const arc = "cloud11.tga"
const light = [100, 100, 255]
/** @returns {import("../map-effects.mjs").Kind} */
const portal = fadesFrom => ({
  pictures: [ring, arc],
  light: (spot, random) => [0, 1, 2].map(() => below(random, 360)),
  draw(brush, { at }, starts, ticks) {
    const alpha = Math.max(0, Math.min(30, ticks * 2) - 2 * Math.max(0, ticks - fadesFrom))
    starts.forEach((start, index) => {
      brush.band(ring, at, { panels: 20, bottom: 7 - index * 1.5, height: Math.sin(turned(Math.min(90, ticks))) * 80, angle: start + Math.floor(ticks) * (6 + index), slices: 21, color: [...light, alpha] })
    })
    const age = ticks - 2
    if (age < 0) return
    arcs.forEach((out, index) => {
      const open = Math.min(120, 30 + 3 * age)
      brush.band(arc, moved(at, 0, 2.5 * (index + 1)), { panels: 20, bottom: out, height: 1.5, angle: index * 90 + 5 * Math.floor(age), arc: open, slices: 21, color: [...light, Math.min(110, 10 * age)] })
    })
  },
})
const arcs = [13, 11, 9, 8]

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
  // EF_BIG_PORTAL, whose rings fade after 1400 ticks.
  561: portal(1400),
  // EF_BIG_PORTAL2, whose rings stay.
  562: portal(Infinity),
  // END
}
