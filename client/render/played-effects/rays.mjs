// The rays of light that burst from a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below, moved, turned } from "../brush.mjs"

// Twenty wedges of light from a character's head that grow longer as they turn, slower and slower. They grow by `least` pixels a
// tick or up to `more`.
const wedge = "alpha_center.tga"
const burst = (random, lasts, [least, more]) => Array.from({ length: 20 }, () => {
  const turn = (below(random, 60) + 10) / 10
  return {
    sort: /** @type {const} */ ("wedge"), picture: wedge, lasts, alpha: 0, gains: 20, most: 200, fades: lasts - Math.floor(lasts / 3), up: 40,
    look: { heading: [below(random, 360), turn, -turn / lasts / 1.5], wide: (below(random, 25) + 5) / 10, long: [below(random, 40) + 20, least + below(random, more * 10) / 10] },
  }
})

// Two times four slashes of light on the ground that run outwards from where a character stood and stand up a little, a quarter of a second
// after the spell. Each is three panels a degree apart, and the one in the middle is higher and brighter.
/** @returns {import("../ticked-effect.mjs").Kind} */
const slashes = ({ picture, begins, high }) => ({
  lasts: begins + 40,
  pictures: [picture],
  stays: true,
  draw(brush, { at }, state, ticks) {
    const age = Math.floor(ticks) + 1 - begins
    if (age <= 0) return
    const from = 1 + age, to = from + 2 + 2 * age, up = Math.min(4, high + 0.4 * age), alpha = 5 * Math.min(7, age) - 2 * Math.max(0, age - 9)
    for (let nth = 0; nth < 8; nth++) {
      for (const aside of [-1, 0, 1]) {
        const turn = turned(nth * 45 + aside), [near, far, light] = aside ? [0.1, 0.4, alpha / 3] : [0.2, 1, alpha]
        const point = (out, height) => moved(at, Math.cos(turn) * out, height, Math.sin(turn) * out)
        brush.panel(picture, [...point(from, up * near), ...point(to, up * far), ...point(from, 0), ...point(to, 0)], { at, color: [255, 255, 255, light] })
      }
    }
  },
})

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const rays = {
  // EF_BASH, with a round light behind them.
  16: built({ lasts: 40, pictures: [wedge, "alpha_down.tga"] }, random => [
    { sort: "disc", picture: "alpha_down.tga", lasts: 40, alpha: 0, gains: 170 / 6, most: 170, fades: 30, up: 40, look: { radius: [100] } },
    ...burst(random, 40, [2, 3]),
  ]),
  // EF_FLASHER: a bright flash that flickers once, with longer rays.
  99: built({ lasts: 70, pictures: [wedge, "thunder_center.bmp"] }, random => [
    { sort: "sheet", picture: "thunder_center.bmp", lasts: 40, alpha: 0, gains: 200 / 6, most: 200, up: 10, look: { wide: [20], added: true } },
    { sort: "sheet", picture: "thunder_center.bmp", begins: 40, lasts: 30, alpha: 120, gains: 200 / 6, most: 200, fades: 20, up: 10, look: { wide: [20], added: true } },
    ...burst(random, 70, [5, 3]),
  ]),
  // EF_BASH3D2: thirty-two beams from above the character, each of which is a thin blue one within a yellow one. They grow longer and fade.
  377: {
    lasts: 46,
    pictures: [wedge],
    light: (spot, random) => Array.from({ length: 32 }, (_, index) => ({ angle: index % 4 * 90 + Math.floor(index / 4) * 22, tip: below(random, 360) })),
    draw(brush, { at }, beams, ticks) {
      const tick = Math.floor(ticks) + 1, long = 2 + 3 * tick, alpha = 10 * Math.min(10, tick) - 3 * Math.max(0, tick - 11), from = moved(at, 0, 12)
      for (const { angle, tip } of beams) {
        const edge = side => {
          const out = Math.cos(turned(angle + side)) * long
          return moved(from, Math.cos(turned(tip)) * out, -Math.sin(turned(tip)) * out, Math.sin(turned(angle + side)) * long)
        }
        for (const { half, color } of [{ half: 1, color: [0, 0, 250] }, { half: 2, color: [250, 250, 0] }]) brush.panel(wedge, [...edge(-half), ...edge(half), ...from, ...from], { at, color: [...color, alpha] })
      }
    },
  },
  // EF_TEIHIT3: eighty long plates of light that fly through the place of the blow, each its own way.
  276: {
    lasts: 80,
    stays: true,
    pictures: ["lens2.tga"],
    light: (spot, random) => Array.from({ length: 80 }, () => ({ begins: 20 + below(random, 10), heading: turned(below(random, 360)), tilt: turned(below(random, 360)) })),
    draw(brush, { at }, plates, ticks) {
      for (const { begins, heading, tilt } of plates) {
        const age = Math.floor(ticks) + 1 - begins, gone = 2 * age - 10
        if (age < 11) continue
        const corner = (along, across) => {
          const out = along * Math.cos(tilt) - across * Math.sin(tilt)
          return moved(at, out * Math.cos(heading), -along * Math.sin(tilt) - across * Math.cos(tilt), out * Math.sin(heading))
        }
        const color = [65, 184, 240, 15 * Math.min(10, age - 10) - 5 * Math.max(0, age - 20)]
        brush.panel("lens2.tga", [...corner(gone + 16, -1), ...corner(gone + 16, 1), ...corner(gone - 16, -1), ...corner(gone - 16, 1)], { at, color, pull: 3 })
      }
    },
  },
  // EF_KAIZEL
  590: slashes({ picture: "magic_blue.tga", begins: 15, high: 1.5 }),
}
