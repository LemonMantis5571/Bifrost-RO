// The waterfalls of a map, with their pools and their spray (client/render/map-effects.mjs).
import { below, moved, numbered, sway, turned, wander, wanderer } from "./brush.mjs"

// A point `across` and `out` in front of a place, seen along a line that is turned by `turn` degrees.
const beside = (at, turn, across, up, out = 0) => {
  const c = Math.cos(turned(turn)), s = Math.sin(turned(turn))
  return moved(at, c * across - s * out, up, s * across + c * out)
}

// The films of a waterfall: its edge above, its upper and its lower half, and the foam at its foot.
const edge = numbered("w_a_water_", 30, "tga", 0), upper = numbered("w_b_water_", 30, "tga", 0), lower = numbered("w_c_water_", 30, "tga", 0), foam = numbered("w_bubble", 27, "tga")
const churn = numbered("w_c_", 51, "tga", 0)

// Spray is specks of light that rise slowly out of the ground, wander a little and start again below. One in ten is a drop, which is
// larger than the others.
const frost = "freeze_a_small.bmp", drops = "waterp1.tga"
const clear = [70, 120, 100]

// The colour of six decimal digits, two for each of red, green and blue. The original client keeps each in a byte and reads the green
// before it has taken the red away, so that red is in the green too.
const byte = value => (value << 24) >> 24
function tint(digits) {
  const code = Math.trunc(digits) % 1000000
  const green = byte(Math.trunc(code / 100))
  return [byte(Math.trunc(code / 10000)), green, byte(code - 100 * green)].map(value => Math.trunc(value * 2.57) & 255)
}

const spray = (random, count, { scale = 1, turn = 0, wide = 45, narrow = false } = {}) => Array.from({ length: count }, (_, index) => {
  const one = { turn, scale, wide, again: narrow && index % 4 === 0 ? 25 : wide, drop: index % 40 >= 36, toEast: wanderer(random), toNorth: wanderer(random) }
  return start(one, random, wide)
})

function start(one, random, wide) {
  const across = (below(random, wide) - (wide - 1) / 2) * one.scale, depth = (below(random, 11) - 5) * one.scale
  const c = Math.cos(turned(one.turn)), s = Math.sin(turned(one.turn))
  return Object.assign(one, { east: c * across - s * depth, north: s * across + c * depth, up: -below(random, 30) * one.scale })
}

function drift(specks, random) {
  for (const one of specks) {
    wander(one.toEast, random, 1, 1)
    wander(one.toNorth, random, 1, 1)
    if (one.up > 0) {
      one.east += sway(one.toEast) * 0.01
      one.north += sway(one.toNorth) * 0.01
      if (one.up > 8 * one.scale) start(one, random, one.again)
    }
    one.up += 0.05
  }
}

// It is there once its upper edge is out of the ground, and fades from 4 units up.
function drawSpray(brush, at, specks, color, scale = 1) {
  for (const { east, up, north, drop } of specks) {
    const size = (drop ? 7 : 4.5) * scale
    const top = up + size * Math.SQRT1_2 * brush.camera.view[5]
    if (top <= 0) continue
    const alpha = top < 0.5 ? top * 100 : top > 4 ? 50 - (top - 4) * 15 : 50
    brush.square(drop ? drops : frost, moved(at, east, up, north), size, { color: [...color, Math.max(0, alpha)] })
  }
}

// An older waterfall: four sheets one behind another, each five rows of 40 units high, which run down at their own pace with one of
// three pictures after another (`rises`: up). The pictures hang upside down, as in the original. The setting, if it is over ten, makes it lower: 20 halves it.
const rows = 5, rowHeight = 40
function sheets(brush, at, { pictures, ticks, paces, width, apart, across, squeeze = 1, rises = false, color, over = false }) {
  paces.forEach((pace, sheet) => {
    const cycle = ticks % (pace * 3) / pace
    const shown = rises ? 1 - cycle % 1 : cycle % 1
    const half = width(sheet) / 2
    const point = (along, up) => (across ? moved(at, apart(sheet), up * squeeze, along) : moved(at, along, up * squeeze, apart(sheet)))
    for (let row = 0; row < rows; row++) {
      // The lowest row shows what has not yet run out below, and the highest what has come in above.
      const low = row === 0 ? 0 : (row - shown) * rowHeight, high = row === rows - 1 ? (rows - 1) * rowHeight : (row + 1 - shown) * rowHeight
      if (high <= low) continue
      const top = row === rows - 1 ? shown : 1, bottom = row === 0 ? shown : 0
      const step = Math.floor(cycle)
      const picture = pictures[(row % 3 + (rises ? 3 - step : step)) % 3]
      brush.panel(picture, [...point(-half, high), ...point(half, high), ...point(-half, low), ...point(half, low)], { at, color, over, uvs: [0, top, 1, top, 0, bottom, 1, bottom] })
    }
  })
}
const water = number => [1, 2, 3].map(film => `waterfall${number}${film}.tga`)

/** @returns {import("../map-effects.mjs").Kind} */
function old({ small = false, across = false, dark = false } = {}) {
  const pictures = water(dark ? 3 : 1)
  return {
    pictures: [...pictures, frost, drops],
    light: (spot, random) => spray(random, small ? 320 : 640, { turn: across ? 90 : 0, wide: small ? 25 : 45 }),
    step: (specks, random) => drift(specks, random),
    draw(brush, { at, params: [lower] }, specks, ticks) {
      sheets(brush, at, {
        pictures, ticks, across, over: true, color: [255, 255, 255, 80], squeeze: lower > 10 ? 10 / lower : 1,
        paces: [80, 67, 54, 41], width: sheet => (small ? 18 : 36) + sheet, apart: sheet => sheet - 1,
      })
      drawSpray(brush, at, specks, clear)
    },
  }
}

// The light of Juperos: the same sheets, which run up.
/** @returns {import("../map-effects.mjs").Kind} */
const fall = ({ across = false, fast = false } = {}) => ({
  pictures: water(1),
  draw: (brush, { at }, state, ticks) => sheets(brush, at, {
    pictures: water(1), ticks, across, rises: true, color: [55, 55, 255, 120],
    paces: [0, 1, 2, 3].map(sheet => (fast ? 30 - 6 * sheet : 80 - 13 * sheet)), width: sheet => 36 + sheet, apart: sheet => sheet / 4 - 1,
  }),
})

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const waterfalls = {
  // EF_WATERFALL_ANI, in the fields of Brasilis and the forest of Malaya. The settings are its width, 20 units at the least, and
  // its turn. It is twice as high as it is wide.
  821: {
    pictures: [...edge, ...upper, ...lower, ...foam],
    draw(brush, { at, params: [given, turn] }, state, ticks) {
      const width = given < 20 ? 40 : given
      const side = width / 2
      const frame = Math.floor(ticks)
      const sheet = (film, [left, right], [top, topOut], [bottom, bottomOut]) => brush.panel(film[frame % film.length], [
        ...beside(at, turn, left, top, topOut), ...beside(at, turn, right, top, topOut), ...beside(at, turn, left, bottom, bottomOut), ...beside(at, turn, right, bottom, bottomOut),
      ], { at, color: [255, 255, 255, 230], over: true })
      sheet(edge, [side, -side], [width * 2, width], [width * 2, 0])
      sheet(upper, [side, -side], [width * 2, 0], [width, 0])
      sheet(lower, [side, -side], [width, 0], [0, 0])
      sheet(foam, [width * 0.47, width * -0.47], [width * 0.6, -1], [0, -1])
    },
  },
  // EF_WATER_BELOW, the pool at the foot of a fall: a film on the water, 2 units above the spot. The settings are its size from the
  // middle to a corner and its turn; its real size is a little less, by chance.
  838: {
    pictures: churn,
    light: (spot, random) => 0.8 + (1 + Math.sin(turned(below(random, 360)))) * 0.1,
    draw(brush, { at, params: [given, angle] }, share, ticks) {
      const size = (given < 5 ? 20 : given) * share
      const turn = angle < 0 || angle >= 360 ? 45 : Math.trunc(angle)
      const corner = quarter => beside(at, turn + quarter * 90, size, 2)
      brush.panel(churn[Math.floor(ticks / 4) % churn.length], [...corner(3), ...corner(2), ...corner(0), ...corner(1)], { at, color: [255, 255, 255, 200], over: true })
    },
  },
  // EF_WATER_SMOKE, the spray over the falls and pools of Brasilis. The settings are its size in tenths, its turn and its colour,
  // six decimal digits for red, green and blue.
  846: {
    pictures: [frost, drops],
    light: ({ params: [size, turn, digits] }, random) => spray(random, 640, { scale: Math.max(10, size) / 10, turn, narrow: tint(digits)[2] !== 0 }),
    step: (specks, random) => drift(specks, random),
    draw(brush, { at, params: [size,, digits] }, specks) {
      drawSpray(brush, at, specks, tint(digits), Math.max(10, size) / 10)
    },
  },
  // EF_WATERFALL, on the trunk of Yggdrasil and in Nidhoggur's nest.
  349: old(),
  // EF_WATERFALL_90, on Jawaii.
  350: old({ across: true }),
  // EF_WATERFALL_SMALL, half as wide, on the trunk of Yggdrasil.
  351: old({ small: true }),
  // EF_WATERFALL_SMALL_90.
  352: old({ small: true, across: true }),
  // EF_WATERFALL_T2, of darker water, behind the waterfall of Brasilis and in Nidhoggur's nest.
  353: old({ dark: true }),
  // EF_WATERFALL_T2_90.
  354: old({ dark: true, across: true }),
  // EF_WATERFALL_SMALL_T2.
  355: old({ small: true, dark: true }),
  // EF_WATERFALL_SMALL_T2_90.
  356: old({ small: true, dark: true, across: true }),
  // EF_BLUEFALL, the light that streams through Juperos.
  557: fall(),
  // EF_BLUEFALL_90.
  558: fall({ across: true }),
  // EF_FASTBLUEFALL, past its elevator.
  559: fall({ fast: true }),
  // EF_FASTBLUEFALL_90.
  560: fall({ fast: true, across: true }),
  // END
}
