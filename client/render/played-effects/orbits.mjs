// The sparkles that circle about a character (client/render/played-effects.mjs).
import { built } from "../pieces.mjs"
import { below, moved, turned } from "../brush.mjs"

// A ribbon of light `arc` degrees long that lies on a tilted ring about a place: `tilt` turns the ring about the axis from the south to the north, and the ribbon
// is twice `half` wide, square to the ring.
function ribbon(brush, file, at, { angle, arc, tilt, out, up, half, color }) {
  const wide = Math.floor(arc / 20), cos = Math.cos(turned(tilt)), sin = Math.sin(turned(tilt))
  const point = (index, side) => {
    const turn = turned(angle + index * wide), along = Math.cos(turn) * out
    return moved(at, along * cos + side * half * sin, up - along * sin + side * half * cos, Math.sin(turn) * out)
  }
  for (let index = 0; index < 20; index++) {
    const left = index / 21, right = left + 1 / 21
    brush.panel(file, [...point(index, 1), ...point(index + 1, 1), ...point(index, -1), ...point(index + 1, -1)], { at, color, uvs: [left, 0, right, 0, left, 1, right, 1] })
  }
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const orbits = {
  // EF_CONE: a sparkle that comes out of the ground and flies up in wider and wider circles, and a second one after it.
  71: built({ lasts: 330 }, random => [0, 130].map(begins => (
    { sort: "circling", begins, lasts: 200, fades: 0, look: { radius: [0.1, 0.2], heading: [below(random, 360), 15, -0.01], rise: [-30, 0.1, 0.005], size: 1.2 } }
  ))),
  // EF_SPHERE: every ten ticks a sparkle below it that rises in circles, which grow wider and then narrower.
  72: built({ lasts: 251 }, random => Array.from({ length: 25 }, (_, index) => (
    { sort: "circling", begins: index * 10, lasts: 300, look: { radius: [0, 0.15], change: { at: 95, gain: [-0.15] }, heading: [below(random, 360), 8, -0.01], rise: [-30, 0.15] } }
  ))),
  // EF_BABY: twenty ribbons that wind about the character on rings tilted each its own way. They begin within twenty ticks, spread and tilt
  // farther, and fade after a second.
  408: {
    lasts: 115,
    pictures: ["fire_ivy.bmp"],
    light: (spot, random) => [0, 9, 18, 27, 36].flatMap(tilt => [0, 45, 90, 135].map(more => ({
      begins: below(random, 20), half: 2 + below(random, 11) / 5, from: below(random, 360), arc: 180 + below(random, 91), pace: 3 + below(random, 4), tilt: tilt + more, tilts: 1 + below(random, 2),
    }))),
    draw(brush, { at }, ribbons, ticks) {
      for (const { begins, half, from, arc, pace, tilt, tilts } of ribbons) {
        const age = Math.floor(ticks) + 1 - begins
        if (age <= 0) continue
        const alpha = 2 * Math.min(25, age) - 2 * Math.max(0, age - 69)
        ribbon(brush, "fire_ivy.bmp", at, { angle: from + pace * age, arc, tilt: tilt + tilts * age, out: 5 * 1.01 ** age, up: 10, half, color: [255, 89, 182, alpha] })
      }
    },
  },
}
