// The sparks and glints of a map (client/render/map-effects.mjs).
import { below, moved, spun, turned } from "./brush.mjs"

// The lightning about Izlude's orb: a film of five pictures, and a flash that grows ten ticks and is gone for ten.
const lightning = ["thunder_plazma_blast_a.bmp", "thunder_plazma_blast_b.bmp", "thunder_ball_d.bmp", "thunder_ball_e.bmp", "thunder_ball_f.bmp"]
const flash = "thunder_pang.bmp"
const white = [255, 255, 255, 255]
const glintTicks = 40

// The blue ring of a hit: a band of ten pieces, 3.5 units long and wider in front, thrown to the south for ten ticks.
const ring = "ring_blue.tga"
function thrown(brush, at, ticks) {
  const tick = Math.floor(ticks) + 1
  if (tick > 10) return
  const gone = 0.7 * tick - 0.035 * tick * (tick + 1) / 2
  const point = (piece, size, along) => moved(at, Math.cos(turned(piece * 36)) * size, 10 + Math.sin(turned(piece * 36)) * size, -gone - along)
  for (let piece = 0; piece < 10; piece++) {
    const left = piece % 4 / 4
    brush.panel(ring, [...point(piece, 10, 3.5), ...point(piece + 1, 10, 3.5), ...point(piece, 5, 0), ...point(piece + 1, 5, 0)], {
      at, over: true, color: [255, 255, 255, Math.min(254, 254 * (11 - tick) / 5)], uvs: [left, 0, left + 0.25, 0, left, 1, left + 0.25, 1],
    })
  }
}

// A spark of a hit, which fades as it slows down to half its speed. Two fly on to the south, up or down. The other two are thrown up
// to the north and fall back.
function spark(random, falls) {
  const heading = below(random, 80) + (falls ? 320 : 140), pitch = below(random, 100) - 50, out = below(random, 4) + 4
  const life = below(random, 24) + 6, speed = (below(random, 90) + 60) / 100
  const level = spun([0, 0, 1], [0, heading, 0]), aimed = spun(level, [pitch, 0, 0])
  return {
    life, speed, age: 0, way: falls ? [level[0], 0, level[2]] : aimed, lift: falls ? -(below(random, 90) + 30) / 100 : 0, size: (below(random, 100) + 60) / 100,
    was: [[aimed[0] * out, aimed[1] * out - 10, aimed[2] * out]],
  }
}
function fly(one) {
  one.age++
  const speed = one.speed * (1 - one.age / one.life / 2), fall = one.lift * (1 - 2 * one.age / one.life)
  one.was = [one.was[0].map((value, axis) => value + one.way[axis] * speed + (axis === 1 ? fall : 0)), ...one.was].slice(0, 3)
}

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const sparks = {
  // EF_HIT1, which a spot of Einbroch's steelworks lights all the time. Each spark is drawn where it is and where it was one and
  // two ticks before, fainter and smaller.
  0: {
    lasts: 30,
    pictures: [ring],
    light: (spot, random) => [false, false, true, true].map(falls => spark(random, falls)),
    step(flying) {
      for (const one of flying) fly(one)
    },
    draw(brush, { at }, flying, ticks) {
      thrown(brush, at, ticks)
      for (const { age, life, size, was } of flying) {
        const alpha = 254 * (1 - age / life)
        if (age > 0) was.forEach(([east, down, north], before) => brush.sprite("particle1", moved(at, east, -down, north), { frame: Math.ceil(age / 4), scale: size * (1 - before / 6), alpha: alpha * (1 - before / 3) }))
      }
    },
  },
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
  // END
}
