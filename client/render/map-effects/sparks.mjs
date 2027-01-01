// The sparks and glints of a map (client/render/map-effects.mjs).
import { below, moved, turned } from "../brush.mjs"
import { built, chest, hitSpark } from "../pieces.mjs"

// The lightning about Izlude's orb: a film of five pictures, and a flash that grows ten ticks and is gone for ten.
const lightning = ["thunder_plazma_blast_a.bmp", "thunder_plazma_blast_b.bmp", "thunder_ball_d.bmp", "thunder_ball_e.bmp", "thunder_ball_f.bmp"]
const flash = "thunder_pang.bmp"
const white = [255, 255, 255, 255]
const glintTicks = 40

// The blue ring of a hit: a band 3.5 units long and wider in front, thrown away from it for ten ticks.
const ring = "ring_blue.tga"
/** @type {import("../pieces.mjs").Piece} */
const thrown = { sort: "band", lasts: 10, fades: 5, up: chest, picture: ring, look: { inner: [5], outer: [10], height: [3.5], rise: [0, 0.7, -0.035] } }
const thrownTo = heading => ({ ...thrown, look: { ...thrown.look, tilt: [-90, heading, 0] } })

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const sparks = {
  // EF_HIT1, which a spot of Einbroch's steelworks lights all the time. Two of its sparks are thrown back.
  0: built({ lasts: 30, pictures: [ring] }, (random, heading) => [thrownTo(heading), ...[false, false, true, true].map(falls => hitSpark(random, heading, [90, 60], { shrinks: false, falls }))]),
  // EF_YUFITELHIT, the hit of Jupitel Thunder, which the map lights again before it has ended.
  94: {
    lasts: 250,
    pictures: [...lightning, flash],
    draw(brush, { at }, state, ticks) {
      const middle = moved(at, 0, 5), tick = Math.floor(ticks)
      const grown = tick % 20
      if (grown > 0 && grown < 10) brush.square(flash, middle, grown * 2.5 * Math.SQRT2, { color: white })
      if (tick >= 10) brush.square(lightning[(tick - 9) % 5], middle, 7.5 * Math.SQRT2, { color: white })
    },
  },
  // EF_DETOXICATION, now and then at the trees of Splendide: every five ticks a puff of light that rises and turns, as long as it
  // has time to end.
  21: {
    lasts: 100,
    light: () => [],
    step(puffs, random, tick) {
      for (const puff of puffs) {
        puff.age++
        puff.up += puff.speed * (1 - puff.age / glintTicks / 2)
      }
      if (tick % 5 !== 0 || tick > 60) return
      const around = turned(below(random, 360)), out = below(random, 6) + 2
      puffs.push({ age: 0, up: 0, east: Math.sin(around) * out, north: Math.cos(around) * out, speed: (below(random, 30) + 30) / 100, size: (below(random, 50) + 40) / 100 })
    },
    draw(brush, { at }, puffs) {
      for (const { age, up, east, north, size } of puffs) {
        const alpha = 254 * Math.min(1, age / 10, (glintTicks - age) / 8)
        brush.sprite("particle2", moved(at, east, up, north), { frame: Math.ceil(age / 4), scale: size, alpha, angle: age * 3 })
      }
    },
  },
}
