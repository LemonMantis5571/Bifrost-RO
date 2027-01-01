// The magic circles on a map's ground (client/render/map-effects.mjs).
import { below, moved, sway, turned, wander, wanderer } from "./brush.mjs"

// A picture that lies on the ground, `up` units above it. `size` is how far its corners are from the middle.
function lying(brush, file, at, { size, angle, up, color, over = false }) {
  const corner = quarter => moved(at, Math.cos(turned(angle + quarter * 90)) * size, up, Math.sin(turned(angle + quarter * 90)) * size)
  brush.panel(file, [...corner(3), ...corner(2), ...corner(0), ...corner(1)], { at, color, over })
}

// The circle of the Ice Cave: one clear picture and a faint one just below it, which turn by a degree a tick.
const clear = "mjin2.tga", faint = "mjin.tga"
function frozen(brush, at, size, ticks) {
  const angle = Math.floor(ticks)
  lying(brush, faint, at, { size: size * 0.9, angle: angle - 2, up: 0.4, color: [255, 255, 255, 50], over: true })
  lying(brush, clear, at, { size: size * 0.9, angle, up: 0.5, color: [255, 255, 255, 200], over: true })
}

// Three rings about the circle, an eighth of each left out. They lean outwards, are highest in the middle and turn.
const ring = "ring_blue.tga"
const rings = [{ out: 12.9, rise: 15, lean: 55, spin: 3 }, { out: 13.1, rise: 13, lean: 50, spin: 4 }, { out: 13.3, rise: 11, lean: 45, spin: 5 }]
function risingRings(brush, at, ticks) {
  const risen = Math.sin(turned(Math.min(90, ticks)))
  rings.forEach(({ out, rise, lean, spin }, index) => {
    const point = (edge, share) => {
      const turn = turned(index * 90 + spin * Math.floor(ticks) + edge * 15), height = rise * Math.sin(turned(edge * 9)) * risen * share
      const width = out + Math.cos(turned(lean)) * height
      return moved(at, Math.cos(turn) * width, Math.sin(turned(lean)) * height, Math.sin(turn) * width)
    }
    for (let edge = 0; edge < 20; edge++) {
      const left = edge / 21, right = (edge + 1) / 21
      brush.panel(ring, [...point(edge, 1), ...point(edge + 1, 1), ...point(edge, 0), ...point(edge + 1, 0)], {
        at, color: [255, 255, 255, 50], over: true, uvs: [left, 0, right, 0, left, 1, right, 1],
      })
    }
  })
}

const sparkle = "pikapika2.bmp"

// Dust that goes round a circle 20 units out, at eight heights up to 32 units, and fainter the higher it is. The original client
// has two more above, where nothing is left of it.
const dust = "mpa3.tga"
const signs = [[1, 1], [-1, -1], [1, -1], [-1, 1]]
const dustAbout = (spot, random) => Array.from({ length: 32 }, (_, index) => (
  { up: 4 * (1 + index % 8), toEast: wanderer(random), toNorth: wanderer(random), starts: signs.map(() => below(random, 360)) }
))
function stir(groups, random) {
  for (const { toEast, toNorth } of groups) {
    wander(toEast, random, 1, 1)
    wander(toNorth, random, 1, 1)
  }
}
function drawDust(brush, at, groups, ticks, color, alpha) {
  for (const { up, toEast, toNorth, starts } of groups) {
    starts.forEach((start, index) => {
      const turn = turned(start - ticks), [east, north] = signs[index]
      const place = moved(at, Math.sin(turn) * 20 + east * sway(toEast) * 2.5, up, Math.cos(turn) * 20 + north * sway(toNorth) * 2.5)
      brush.square(dust, place, 1, { color: [...color, Math.max(0, Math.min(alpha, 130 - (up - 1) * 4))] })
    })
  }
}

// Three blue circles one on another, of which the middle one turns backwards. The setting is their size. Their pictures have a Korean
// name, magic circle.
/** @returns {import("../map-effects.mjs").Kind} */
function glowing(set) {
  const pictures = [1, 2, 3].map(layer => `\uB9C8\uBC95\uC9C4${set}-${layer}.bmp`)
  return {
    pictures,
    draw: (brush, { at, params: [size] }, state, ticks) => pictures.forEach((file, index) => {
      lying(brush, file, at, { size: (size > 0 ? size : 40) * 0.9, angle: Math.floor(ticks) * (index === 1 ? -1 : 1), up: 0.5, color: [55, 55, 255, 250] })
    }),
  }
}

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const circles = {
  // EF_MAP_MAGICZONE, the seal in the middle of the Ice Cave's third and fourth floor, with two pictures of sparks that breathe.
  650: {
    pictures: [clear, faint, ring, sparkle],
    draw(brush, { at }, state, ticks) {
      frozen(brush, at, 30, ticks)
      for (const turn of [0, 1]) {
        const breath = 0.8 + 0.1 * (1 + Math.sin(turned(turn * 180 + ticks * 3)))
        lying(brush, sparkle, at, { size: 46 * breath, angle: turn * 23, up: 1, color: [255, 255, 255, 25] })
      }
      risingRings(brush, at, ticks)
    },
  },
  // EF_MAP_MAGICZONE2, larger and with dust instead, around that seal and in Okolnir.
  651: {
    pictures: [clear, faint, dust],
    light: dustAbout,
    step: stir,
    draw(brush, { at }, groups, ticks) {
      frozen(brush, at, 40, ticks)
      drawDust(brush, at, groups, ticks, [255, 255, 255], 130)
    },
  },
  // EF_MAP_MAGICZONE3, in Okolnir and the Sealed Shrine.
  687: glowing(1),
  // EF_MAP_MAGICZONE4, in the Sealed Shrine and the monastery's basement.
  688: glowing(2),
  // EF_GLOW4, on some floors of the Endless Tower.
  695: {
    pictures: ["glow04.bmp", dust],
    light: dustAbout,
    step: stir,
    draw(brush, { at }, groups, ticks) {
      lying(brush, "glow04.bmp", at, { size: 27, angle: Math.floor(ticks), up: 0.5, color: [105, 225, 105, 250] })
      drawDust(brush, at, groups, ticks, [155, 255, 155], 150)
    },
  },
  // END
}
