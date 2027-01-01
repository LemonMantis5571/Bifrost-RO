// The rings of light about a character that lean outwards: those of a cast, of a teleport and of a portal
// (client/render/played-effects.mjs).
import { below, moved, numbered, turned } from "../brush.mjs"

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

// The pillar of a cast: three bands that turn about it, each faster than the one inside, and a high one in the middle. They fade after half a
// second.
const turning = [{ tall: 25, out: 4.5, lean: 70 }, { tall: 22, out: 5, lean: 57 }, { tall: 19, out: 5.5, lean: 45 }]
/** @returns {import("../ticked-effect.mjs").Kind} */
const pillar = ({ picture, color = [255, 255, 255], added = false, core = 60, coreFades = 2 }) => ({
  lasts: 70,
  pictures: [picture],
  draw(brush, { at }, state, ticks) {
    const tick = Math.floor(ticks) + 1, risen = sine(Math.min(90, tick)), faded = Math.max(0, tick - 29)
    turning.forEach(({ tall, out, lean }, index) => {
      leaning(brush, picture, at, { angle: index * 90 + (index + 3) * tick, arc: 315, out, lean, height: edge => tall * sine(edge * 9) * risen, color: [...color, 180 - 5 * faded], added })
    })
    leaning(brush, picture, at, { angle: 0, out: 4, lean: 89, height: edge => 250 * sine(edge * 9) * risen, color: [...color, Math.min(core, 70 + 8 * tick) - coreFades * faded], added })
  },
})

// Columns of light whose top goes up and down around them, which rise within a second and a half and fade from the tick `fades` says.
// Of four, two wave slowly and the others faster.
const column = (tick, { angle, tall, out, lean = 90, fades }, index) => ({
  angle, out, lean,
  height: edge => tall * (0.75 + 0.25 * sine(index < 2 ? edge * 34 + tick * (4 - index) : (tick + edge * 17) * 2)) * sine(Math.min(90, tick)),
  alpha: 5 * Math.min(15, tick) - 2 * Math.max(0, tick - fades + 1),
})
const pale = [100, 100, 255]

// Where twenty columns stand to outline a heart, to the right of its middle and away from whoever looks, in steps of 0.27 units.
const heart = [[0, 37], [-13, 44], [-29, 48], [-46, 42], [-56, 26], [-57, 6], [-51, -12], [-40, -26], [-25, -38], [-10, -47], [0, -60], [11, -47], [26, -38], [41, -26], [52, -12], [58, 6], [57, 26], [47, 42], [30, 48], [14, 44]]

// Three low bands that spread over the ground from a place, one after another, and begin again as soon as they have faded, for two seconds.
// `tick` counts from 1.
const turnTicks = 29
function ripples(brush, file, at, tick, { color, until = 120, faint = 1 }) {
  for (const nth of [0, 1, 2]) {
    const age = tick - nth * 10, turn = Math.floor((age - 1) / turnTicks), now = age - turn * turnTicks
    if (age <= 0 || (turn > 0 && nth * 10 + turn * turnTicks > until)) continue
    const alpha = (24 * Math.min(9, now) - 15 * Math.max(0, now - 14)) * faint, long = 6 * sine(Math.min(90, now * 9))
    leaning(brush, file, at, { angle: nth * 25, out: now / 2, lean: nth + 2, up: 2, height: () => long, color: [...color, alpha], added: true })
  }
}

// The short arcs of cloud about a large portal: how far out and how high each is.
const clouds = [[9, 1.5], [7.5, 3.5], [6, 5.5], [4.5, 7.5]]

// A ring of cloud on a sphere beside a character, 8 units across, as a shell that opens: `down` is how far from the sphere's pole its
// nearer edge is. It is drawn twice, as in the original client.
function shell(brush, at, heading, down, spin, alpha) {
  const behind = [-Math.sin(turned(heading)), -Math.cos(turned(heading))], side = [-behind[1], behind[0]]
  const point = (round, from) => {
    const out = 8 * sine(from), back = sine(round) * out, away = 3 + cosine(from) * 8
    return moved(at, behind[0] * back + side[0] * away, 8 - cosine(round) * out, behind[1] * back + side[1] * away)
  }
  for (let index = 0; index < 20; index++) {
    const [from, to] = [spin + index * 18, spin + index * 18 + 18], far = Math.min(90, down + 10), left = index / 21, right = left + 1 / 21
    brush.panel("cloud11.tga", [...point(from, down), ...point(to, down), ...point(from, far), ...point(to, far)], { at, color: [200, 200, 510, alpha], uvs: [left, 0, right, 0, left, 1, right, 1] })
  }
}

// Four rings that turn, spread and lean over, until they fade: they brighten for ten ticks and then lose `fades` of it a tick.
/** @returns {import("../ticked-effect.mjs").Kind} */
const bursting = ({ picture, tall, lean, fades }) => ({
  lasts: 11 + 200 / fades,
  pictures: [picture],
  draw(brush, { at }, state, ticks) {
    const tick = Math.floor(ticks) + 1
    for (const nth of [0, 1, 2, 3]) {
      const high = tall * (1 + 0.15 * sine(nth * 90 + tick)), alpha = 20 * Math.min(10, tick) - fades * Math.max(0, tick - 10)
      leaning(brush, picture, at, { angle: nth * 90 + 5 * tick, out: nth + 1 + 0.3 * tick, lean: Math.max(40, lean - tick), height: edge => high * sine(edge * 9), color: [255, 255, 255, alpha] })
    }
  },
})

// The swirl of a song: four bands of a film of bubbles that turn about the character, each leaning farther out than the one before. They rise
// and sink a little, two of them faster, and fade after two seconds. The original client draws each in its own colours and then once more as
// light in `color`, which is `times` as bright.
const bubbles = numbered("W_bubble", 27, "tga")
const swirling = [{ from: 180, lean: 75 }, { from: 270, lean: 63 }, { from: 0, lean: 52 }, { from: 90, lean: 40 }]
/** @returns {import("../ticked-effect.mjs").Kind} */
const swirl = ({ color = [255, 255, 255], times = 2 } = {}) => ({
  lasts: 120,
  pictures: bubbles,
  draw(brush, { at }, state, ticks) {
    const tick = Math.floor(ticks) + 1, alpha = 3 * Math.min(30, tick) - 2 * Math.max(0, tick - 74)
    swirling.forEach(({ from, lean }, index) => {
      const angle = from + 3 * tick, wave = 0.3 * sine((index < 2 ? tick : 2 * tick) + index * 90)
      const shape = { angle, out: 4.3 + sine(angle), lean, height: edge => 23 * (1 + wave * sine(edge * 9)) }
      leaning(brush, bubbles[tick % 27], at, { ...shape, color: [255, 255, 255, alpha] })
      leaning(brush, bubbles[tick % 27], at, { ...shape, color: [...color, Math.min(255, alpha * times)], added: true })
    })
  },
})

// The flower of light about a Star Gladiator: for each of its eight petals how far out it stands, how far it leans, how tall it is and where it begins.
const petals = [[4.5, 85, 27, 0], [5, 80, 28, 90], [5.5, 70, 29, 180], [5, 75, 30, 270], [5.5, 50, 30, 90], [6, 55, 29, 180], [6.5, 65, 28, 270], [6, 60, 27, 0]]

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const crowns = {
  // EF_BEGINSPELL
  12: casting({ picture: "ring_yellow.tga", color: [255, 255, 170], lasts: 56 }),
  // EF_BEGINSPELL2, for water.
  54: pillar({ picture: "ring_blue.tga", color: [195, 195, 255] }),
  // EF_BEGINSPELL3, for fire.
  55: pillar({ picture: "ring_yellow.tga", color: [255, 175, 175], added: true }),
  // EF_BEGINSPELL4, for wind, with a brighter middle.
  56: pillar({ picture: "magic_green.tga", core: 100, coreFades: 3 }),
  // EF_BEGINSPELL5, for earth.
  57: pillar({ picture: "ring_yellow.tga" }),
  // EF_BEGINSPELL6, for holy spells.
  58: casting({ picture: "ring_white.tga", lasts: 56 }),
  // EF_BEGINSPELL7, for poison.
  59: pillar({ picture: "magic_violet.tga", core: 100, coreFades: 3 }),
  // EF_COUPLECASTING, which goes on for 1000 ticks.
  342: casting({ picture: "ring_red.tga", color: [255, 89, 182], lasts: 1000 }),
  // EF_EXIT2: four columns one in another, the thinnest as high as the sky.
  314: {
    lasts: 100,
    pictures: ["ring_purple.tga"],
    draw(brush, { at }, state, ticks) {
      const tick = Math.floor(ticks) + 1
      const columns = [{ angle: 270, tall: 180, out: 1.8, fades: 58 }, { angle: 180, tall: 70, out: 2, lean: 88, fades: 60 }, { angle: 90, tall: 45, out: 2.2, lean: 86, fades: 60 }, { angle: 0, tall: 20, out: 2.4, lean: 84, fades: 60 }]
      columns.forEach((one, index) => {
        const { alpha, ...shape } = column(tick, one, index)
        leaning(brush, "ring_purple.tga", at, { ...shape, color: [...pale, alpha], added: true })
      })
    },
  },
  // EF_HEARTCASTING: a heart of pink light that turns with the camera and stays where its caster began.
  343: {
    lasts: 1000,
    stays: true,
    pictures: ["ring_red.tga"],
    light: (spot, random) => heart.map(() => [below(random, 360), below(random, 360)]),
    draw(brush, { at }, angles, ticks) {
      const tick = Math.floor(ticks) + 1, { view } = brush.camera
      const level = Math.hypot(view[0], view[8]) || 1, east = view[0] / level, south = view[8] / level
      heart.forEach(([right, away], index) => {
        const place = moved(at, (right * east + away * south) * 0.27, 0, (away * east - right * south) * 0.27)
        const pair = [{ tall: 12, out: 2.3, lean: 86 }, { tall: 25, out: 2 }]
        pair.forEach((one, nth) => {
          const { alpha, ...shape } = column(tick, { ...one, angle: angles[index][nth], fades: 975 }, nth)
          leaning(brush, "ring_red.tga", place, { ...shape, panels: 10, color: [255, 89, 182, alpha], added: true })
        })
      })
    },
  },
  // EF_READYPORTAL2
  316: { lasts: 200, pictures: ["ring_blue.tga"], draw: (brush, { at }, state, ticks) => ripples(brush, "ring_blue.tga", at, Math.floor(ticks) + 1, { color: [255, 255, 255] }) },
  // EF_PORTAL2: three columns of light, ripples under them, and four arcs of cloud that open as they turn.
  317: {
    lasts: 9999,
    pictures: ["magic_violet.tga", "ring_blue.tga", "cloud11.tga"],
    light: (spot, random) => [0, 1, 2].map(() => below(random, 360)),
    draw(brush, { at }, angles, ticks) {
      const tick = Math.floor(ticks) + 1
      angles.forEach((angle, index) => {
        const { alpha, ...shape } = column(tick, { angle, tall: 50, out: 4 - index, fades: 9962 }, index)
        leaning(brush, "magic_violet.tga", at, { ...shape, color: [...pale, alpha], added: true })
      })
      ripples(brush, "ring_blue.tga", at, tick - 1, { color: pale, until: 9960 })
      clouds.forEach(([out, up], index) => {
        const color = [...pale, Math.min(110, 10 * (tick - 2))]
        if (tick > 2) brush.band("cloud11.tga", moved(at, 0, up), { panels: 20, bottom: out, height: 1.5, angle: index * 90 + 5 * tick, arc: Math.min(120, 30 + 3 * tick), slices: 21, color })
      })
    },
  },
  // EF_VOLCANO: rings of fire.
  225: bursting({ picture: "ring_red.tga", tall: 25, lean: 80, fades: 2 }),
  // EF_GANBANTEIN, where Ganbantein clears the ground of spells.
  223: bursting({ picture: "ring_white.tga", tall: 15, lean: 70, fades: 8 }),
  // EF_LEVEL99: three bands that turn, each faster than the one inside, for as long as the character is there.
  200: {
    pictures: ["ring_blue.tga"],
    draw(brush, { at }, state, ticks) {
      const tick = Math.floor(ticks) + 1, risen = sine(Math.min(90, tick))
      const bands = [{ tall: 15, out: 3.9, lean: 55 }, { tall: 13, out: 4.1, lean: 50 }, { tall: 11, out: 4.3, lean: 45 }]
      bands.forEach(({ tall, out, lean }, index) => {
        leaning(brush, "ring_blue.tga", at, { angle: index * 90 + (index + 3) * tick, arc: 315, out, lean, height: edge => tall * sine(edge * 9) * risen, color: [...pale, 120], added: true })
      })
    },
  },
  // EF_ATTACKENERGY2, which the server shows for a spell that Kaite throws back: two times four shells of light that open beside the
  // character, one after another.
  438: {
    lasts: 50,
    pictures: ["cloud11.tga"],
    draw(brush, { at, heading = 180 }, state, ticks) {
      for (const begins of [0, 4]) {
        const tick = Math.floor(ticks) - begins + 1
        if (tick <= 0) continue
        for (const from of [0, 22, 44, 66]) {
          // One that has opened all the way begins again.
          const down = (from + tick) % 91, alpha = Math.min(60, 10 * (from + tick > 90 ? down + 1 : tick), Math.max(0, tick > 30 ? (45 - tick) * 4 : 60))
          shell(brush, at, heading, down, tick, alpha)
        }
      }
    },
  },
  // EF_ABSORBSPIRITS: two columns of light within two short bands that lean out.
  253: {
    lasts: 80,
    pictures: ["ring_blue.tga"],
    light: (spot, random) => [0, 180, below(random, 360), below(random, 360)],
    draw(brush, { at }, angles, ticks) {
      const bands = [{ tall: 60, out: 4.6 }, { tall: 60, out: 5 }, { tall: 18, out: 5, lean: 50 }, { tall: 18, out: 5.2, lean: 48 }]
      bands.forEach((one, index) => {
        const { alpha, ...shape } = column(Math.floor(ticks) + 1, { ...one, angle: angles[index], fades: 40 }, index)
        leaning(brush, "ring_blue.tga", at, { ...shape, color: [...pale, alpha], added: true })
      })
    },
  },
  // EF_BEGINSPELL_N6
  843: swirl(),
  // EF_BEGINSPELL_N3
  840: swirl({ color: [255, 0, 0], times: 3 }),
  // EF_BEGINSPELL_N4
  841: swirl({ color: [0, 255, 0] }),
  // EF_BEGINSPELL_N5
  842: swirl({ color: [255, 255, 0] }),
  // EF_BEGINSPELL_N7
  844: swirl({ color: [255, 0, 255] }),
  // EF_BEGINSPELL_N8
  845: swirl({ color: [0, 255, 255] }),
  // EF_FLOWERCAST: petals of blue light that open within a second and a half, sway and fade after two.
  488: {
    lasts: 205,
    pictures: ["ring_blue.tga"],
    draw(brush, { at }, state, ticks) {
      const tick = Math.floor(ticks) + 1, sways = 2.5 * sine((tick % 90) * 4), alpha = 5 * Math.min(19, tick) - Math.max(0, tick - 110)
      for (const [out, lean, tall, angle] of petals) {
        leaning(brush, "ring_blue.tga", at, { angle, arc: 315, out, lean, height: edge => (tall + sways) * sine(edge * 9) * sine(Math.min(90, tick)), color: [...pale, alpha], added: true })
      }
    },
  },
}
