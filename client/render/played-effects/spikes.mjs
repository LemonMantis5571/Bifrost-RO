// The spikes of ice that shoot out of the ground (client/render/played-effects.mjs).
import { below, moved, turned } from "../brush.mjs"

const ice = "ice.tga"
const lasts = 40
// A spike that comes from 30 units below and slows down until the 20th tick. It leans up to `lean` degrees to any side, and it is `wide`
// units from its middle to a side and `long` ones.
const spike = (random, { begins = 0, from, wide, long, lean }) => {
  const pitch = turned(90 - lean[0] + below(random, lean[1])), around = turned(below(random, 360))
  return { begins, from, wide, long, pitch, around }
}
function raise(brush, at, { begins, from: [east, north], wide, long, pitch, around }, ticks, alpha) {
  const age = ticks - begins + 1
  if (age < 1 || age >= lasts) return
  const slowed = Math.min(20, age), out = 3 * slowed - 0.075 * slowed * (slowed + 1)
  // A point of the spike: to its side, across it, and along it.
  const point = (x, y, z) => {
    const up = y * Math.cos(pitch) + z * Math.sin(pitch), level = z * Math.cos(pitch) - y * Math.sin(pitch)
    return moved(at, east + x * Math.cos(around) + level * Math.sin(around), up - 30, north + level * Math.cos(around) - x * Math.sin(around))
  }
  const tip = point(0, 0, out + long), foot = [[-wide, -wide], [wide, -wide], [wide, wide], [-wide, wide]].map(([x, y]) => point(x, y, out))
  const color = [255, 255, 255, alpha * Math.min(1, (lasts - age) / 10)]
  foot.forEach((corner, side) => {
    const left = side / 5, right = left + 0.2
    brush.panel(ice, [...tip, ...tip, ...corner, ...foot[(side + 1) % 4]], { at, color, over: true, uvs: [left, 0, left, 0, left, 1, right, 1] })
  })
}
/** @returns {import("../ticked-effect.mjs").Kind} */
const ices = (length, alpha, light) => ({ lasts: length, stays: true, pictures: [ice], light, draw: (brush, { at }, all, ticks) => { for (const one of all) raise(brush, at, one, ticks, alpha) } })

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const spikes = {
  // EF_FROSTDIVER2: eight large spikes where a character freezes.
  28: ices(lasts, 200, (spot, random) => Array.from({ length: 8 }, () => {
    const way = turned(below(random, 360)), off = (below(random, 4) + 1) / 10
    return spike(random, { from: [Math.sin(way) * off, Math.cos(way) * off], wide: (below(random, 250) + 100) / 100, long: (below(random, 100) + 200) / 10, lean: [10, 20] })
  })),
  // EF_FROSTDIVER, which has no target when a script shows it: the first three spikes of its trail, from behind the character.
  27: ices(lasts + 2, 254, ({ heading = 180 }, random) => [5, 3, 1].map((behind, begins) => {
    const way = turned(below(random, 360)), off = (below(random, 10) + 5) / 10, forth = turned(heading)
    const from = [Math.sin(way) * off - Math.sin(forth) * behind, Math.cos(way) * off - Math.cos(forth) * behind]
    return spike(random, { begins, from, wide: (below(random, 40) + 60) / 100, long: (below(random, 30) + 150) / 10, lean: [15, 30] })
  })),
}
