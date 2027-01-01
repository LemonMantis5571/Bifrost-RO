// The rings of light about a character that lean outwards: those of a cast, of a teleport and of a portal
// (client/render/played-effects.mjs).
import { moved, turned } from "../brush.mjs"

const sine = degrees => Math.sin(turned(degrees)), cosine = degrees => Math.cos(turned(degrees))

// One band of such a ring, `arc` degrees long from `angle`, with a foot that stands `out` units away. It leans out as far as `lean`, which
// is 90 degrees when it stands upright, and `height` says how long it is at each of its edges. The light adds to what is behind it
// when it is `added`.
function leaning(brush, file, at, { angle, arc = 360, out, lean, height, up = 0, panels = 20, color, added = false }) {
  if (color[3] <= 0) return
  const wide = Math.floor(arc / panels)
  const edge = index => {
    const turn = angle + index * wide, long = height(Math.min(index, panels)), far = out + cosine(lean) * long
    return [moved(at, cosine(turn) * far, up + sine(lean) * long, sine(turn) * far), moved(at, cosine(turn) * out, up, sine(turn) * out)]
  }
  for (let index = 0, before = edge(0); (index + 1) * wide <= arc; index++) {
    const next = edge(index + 1), left = Math.min(index, panels) / 21, right = left + 1 / 21
    brush.panel(file, [...before[0], ...next[0], ...before[1], ...next[1]], { at, color, over: !added, uvs: [left, 0, right, 0, left, 1, right, 1] })
    before = next
  }
}

// The circle of a cast: two times four bands that creep out as they lean over. Each fades when it is far enough and starts again, while
// there is time. In a short one they begin one after another, and in a long one some are brighter than others.
/** @returns {import("../ticked-effect.mjs").Kind} */
const casting = ({ picture, color = [255, 255, 255], lasts }) => ({
  lasts,
  pictures: [picture],
  light: () => [45, 25].flatMap(least => [180, 270, 0, 90].map((angle, index) => (
    lasts > 60 ? { index, angle, age: 0, out: 4.1, lean: 80, alpha: least + 45 * (3 - index) } : { index, angle, age: index * -5, out: 4.1, lean: 80, alpha: 0 }
  ))),
  step(bands) {
    for (const band of bands) {
      if (++band.age <= 0) continue
      band.out += 0.07
      band.lean = Math.max(10, band.lean - 1)
      band.alpha += band.out < 4 ? 10 : -3
      if (band.alpha < 1) {
        band.alpha = 0
        if (band.age < lasts - 30) Object.assign(band, { out: 3.37, lean: 74 })
      }
    }
  },
  draw(brush, { at }, bands) {
    for (const { index, angle, age, out, lean, alpha } of bands) {
      const tall = 20 - index, wave = 0.3 * sine(index < 2 ? age + index * 90 : (age + index * 45) * 2)
      leaning(brush, picture, at, { angle, out, lean, height: edge => tall * (1 + wave * sine(edge * 9)), color: [...color, Math.min(255, alpha)], added: true })
    }
  },
})

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const crowns = {
  // EF_BEGINSPELL
  12: casting({ picture: "ring_yellow.tga", color: [255, 255, 170], lasts: 56 }),
}
