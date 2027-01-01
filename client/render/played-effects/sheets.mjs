// The marks that lie under a character and the walls that stand about it (client/render/played-effects.mjs).
import { moved, turned } from "../brush.mjs"

// A mark that lies two units above the ground, `size` units from its middle to its sides.
const target = "lockon128.tga"
const lying = (brush, at, size, angle, color) => brush.hung(target, moved(at, 0, 1), size, size, { color, blend: [5, 6], turn: [90, angle, 0], upright: true })
// Green and blue light that goes down from 150 by 15 a tick and then begins at 254 again, where it stays for twenty ticks.
const flicker = tick => (tick <= 10 ? 150 - 15 * tick : 254 - 15 * Math.max(0, (tick - 11) % 36 - 19))

// A sphere of fifty panels, which has its picture once around it. It is Korean for a great explosion.
const fire = "\uB300\uD3ED\uBC1C.tga"
function sphere(brush, file, at, radius, color) {
  const point = (up, around) => moved(at, Math.cos(turned(up)) * Math.sin(turned(around)) * radius, Math.sin(turned(up)) * radius, Math.cos(turned(up)) * Math.cos(turned(around)) * radius)
  for (let row = 0; row < 5; row++) {
    for (let side = 0; side < 10; side++) {
      const [low, high, from, to] = [row * 36 - 90, row * 36 - 54, side * 36, side * 36 + 36], [left, right, foot, head] = [side / 10, (side + 1) / 10, row / 5, (row + 1) / 5]
      brush.panel(file, [...point(high, from), ...point(high, to), ...point(low, from), ...point(low, to)], { at, color, over: true, uvs: [left, head, right, head, left, foot, right, foot] })
    }
  }
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const sheets = {
  // EF_LOCKON: two marks across each other that close in on it as they turn, and flicker between red and their own pale green.
  60: {
    lasts: 200,
    pictures: [target],
    draw(brush, { at }, state, ticks) {
      const tick = Math.floor(ticks) + 1, other = flicker(tick)
      for (const from of [0, 45]) lying(brush, at, 30 - Math.min(20, tick), from + 4.5 * tick, [250, other, other, 254])
    },
  },
  // EF_TOPRANK: the same mark, small and in its own colour, that turns, for more than two minutes.
  159: { lasts: 9999, pictures: [target], draw: (brush, { at }, state, ticks) => lying(brush, at, 4, 4.5 * Math.floor(ticks), [250, 250, 250, 254]) },
  // EF_FIREIVY: a ball of fire that rises slowly.
  118: {
    lasts: 250,
    pictures: ["fire_ivy.bmp"],
    draw: (brush, { at }, state, ticks) => brush.hung("fire_ivy.bmp", moved(at, 0, 5 + ticks / 10), 3.5, 3.5, { color: [255, 255, 255, 254], blend: [5, 2], upright: true }),
  },
  // EF_GLASSWALL: its film, and four high walls about the character that grow lower and higher again, for more than two minutes.
  13: {
    lasts: 9999,
    pictures: ["ring_blue.tga"],
    films: ["safetywall"],
    draw(brush, { at, heading = 180 }, state, ticks) {
      const pace = ticks % 100, height = 40 - Math.min(pace, 100 - pace) / 4
      brush.film("safetywall", at, ticks)
      for (const [turn, out, wide] of [[0, 2.6, 3], [90, 3, 2.6], [180, 2.6, 3], [270, 3, 2.6]]) {
        const way = turned(heading + turn), corner = (side, up) => moved(at, Math.sin(way) * out + Math.cos(way) * side, up, Math.cos(way) * out - Math.sin(way) * side)
        const alpha = Math.min(180, 30 * (ticks + 1), 30 * (9999 - ticks))
        brush.panel("ring_blue.tga", [...corner(-wide, height), ...corner(wide, height), ...corner(-wide, 0), ...corner(wide, 0)], { at, color: [255, 255, 255, alpha], over: true })
      }
    },
  },
  // EF_BARRIER
  63: { lasts: 250, pictures: [fire], draw: (brush, { at }) => sphere(brush, fire, moved(at, 0, 10), 13.5, [255, 255, 255, 100]) },
}
