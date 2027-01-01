// The lights that float about a character (client/render/played-effects.mjs).
import { below, moved, sway, turned, wander, wanderer } from "../brush.mjs"

const mote = "whitelight.tga"
// One that wanders to the sides as it rises. `pace` is how far it can go aside in a tick.
function drifts(one, random, pace) {
  wander(one.toEast, random, 3, 2)
  wander(one.toNorth, random, 3, 2)
  if (one.up <= 0) return
  one.east += sway(one.toEast) * pace
  one.north += sway(one.toNorth) * pace
}

const bubbles = Array.from({ length: 5 }, (_, index) => `super${index + 1}.bmp`)
// Bubbles beside a character, one for each of `alphas`. Each brightens, goes out and is lit again somewhere else.
/** @type {(alphas: number[]) => Pick<import("../ticked-effect.mjs").Kind, "pictures" | "light" | "step">} */
const hovering = alphas => ({
  pictures: bubbles,
  light: (spot, random) => alphas.map(alpha => ({ age: 10, alpha, way: below(random, 360), up: below(random, 10), picture: below(random, 5) })),
  step(all, random) {
    for (const one of all) {
      one.alpha += ++one.age < 10 ? 25 : -12
      if (one.age >= 10 && one.alpha < 12) Object.assign(one, { age: 0, alpha: 0, way: below(random, 360), up: 3 + below(random, 8), picture: below(random, 5) })
    }
  },
})

// How bright a light is that rises until it goes out, by its age in ticks.
const risen = age => Math.max(0, age <= 10 ? 15 * (age - 1) : 165 - 3 * age)

// Bubbles that rise about a character: for a second and a third four of them begin every four ticks near its feet, and they turn as they go up,
// each at its own pace. Every one flashes once on its way, the fourth of each four first.
/** @returns {import("../ticked-effect.mjs").Kind} */
const bubbling = color => ({
  lasts: 135,
  pictures: ["pok1.tga", "pok3.tga"],
  light: (spot, random) => Array.from({ length: 84 }, (_, index) => ({
    begins: Math.floor(index / 4) * 4, flash: 35 - 7 * (index % 4), size: 2 + below(random, 10) / 10, east: below(random, 11) - 5, north: below(random, 11) - 5, rise: 0.1 + below(random, 20) / 100,
  })),
  draw(brush, { at }, bubbles, ticks) {
    for (const { begins, flash, size, east, north, rise } of bubbles) {
      const age = Math.floor(ticks) + 1 - begins
      if (age <= 0) continue
      const file = age === flash || age === flash + 1 ? "pok3.tga" : "pok1.tga"
      brush.square(file, moved(at, east, 6 + rise * age, north), size, { angle: -5 * age, color: [...color, risen(age)] })
    }
  },
})

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const motes = {
  // EF_LEVEL99_4: sixteen large blue lights that come out of the ground now and then, rise past the character's head and go out, for as
  // long as it is there. The original client draws each twice, which makes it twice as bright.
  362: {
    pictures: [mote],
    light: (spot, random) => Array.from({ length: 16 }, () => ({ east: 0, up: -below(random, 100), north: 0, toEast: wanderer(random), toNorth: wanderer(random) })),
    step(motes, random) {
      for (const one of motes) {
        drifts(one, random, 0.15)
        if (one.up > 30) Object.assign(one, { east: 0, up: -below(random, 100), north: 0 })
        one.up += 0.15
      }
    },
    draw(brush, { at }, motes) {
      for (const { east, up, north } of motes) {
        if (up >= 0) brush.square(mote, moved(at, east, up, north), 2.4, { color: [160, 160, 510, Math.min(250, 250 - 25 * (up - 20))] })
      }
    },
  },
  // EF_STORMKICK4, which rAthena shows for a blow that Kaupe or Cicada Skin Shed wards off: a cloud of a hundred and twenty pale lights
  // about the character, each of which brightens for half a second, rises and goes out.
  462: {
    lasts: 130,
    pictures: [mote],
    light: (spot, random) => Array.from({ length: 120 }, () => {
      const way = turned(below(random, 360))
      return {
        age: -below(random, 26), east: Math.cos(way) * 3.5, up: below(random, 8), north: Math.sin(way) * 3.5, size: 2 + below(random, 11) / 20, rise: 0.08 + below(random, 11) / 200, alpha: 0,
        toEast: wanderer(random), toNorth: wanderer(random),
      }
    }),
    step(motes, random) {
      for (const one of motes) {
        if (++one.age <= 0) continue
        one.alpha = Math.max(0, one.alpha + (one.age >= 30 ? -2 : 5))
        drifts(one, random, 0.03)
        one.up += one.rise
      }
    },
    draw(brush, { at }, motes) {
      for (const { east, up, north, size, alpha } of motes) brush.square(mote, moved(at, east, up, north), size, { color: [105, 105, 225, alpha] })
    },
  },
  // EF_GUMGANG: four blue bubbles beside the character, for as long as it is there.
  203: {
    ...hovering([70, 130, 190, 250]),
    draw(brush, { at }, all) {
      for (const { way, up, picture, alpha } of all) brush.square(bubbles[picture], moved(at, Math.cos(turned(way)) * 4, up, Math.sin(turned(way)) * 4), 3.5, { color: [100, 100, 255, alpha] })
    },
  },
  // EF_SPRINKLESAND: eighty pale grains of sand that fly up from about the character's feet, each at its own pace and its own way.
  310: {
    lasts: 64,
    pictures: ["thunder_center.bmp"],
    light: (spot, random) => Array.from({ length: 80 }, () => ({
      begins: below(random, 10), size: 0.1 + below(random, 16) * 0.03, east: below(random, 9) - 4, north: below(random, 9) - 4,
      rise: 0.2 + below(random, 40) / 100, drift: below(random, 10) / 100, way: turned(below(random, 360)),
    })),
    draw(brush, { at }, grains, ticks) {
      for (const { begins, size, east, north, rise, drift, way } of grains) {
        const age = Math.floor(ticks) + 1 - begins
        if (age <= 0) continue
        const place = moved(at, east + Math.cos(way) * drift * age, rise * age, north + Math.sin(way) * drift * age)
        brush.square("thunder_center.bmp", place, size, { angle: -5 * age, color: [250, 250, 150, risen(age)] })
      }
    },
  },
  // EF_CARTTER: half a second after the blow, sixteen times three pink or red sparks burst from the character's feet, each its own way up. They fly for
  // less than half a second, slow down and go out.
  518: {
    lasts: 94,
    pictures: [mote],
    light: (spot, random) => Array.from({ length: 16 }, () => {
      const size = 2.5 + below(random, 6) / 10, ways = [0, 1, 2].map(() => ({ heading: turned(below(random, 360)), pitch: turned(below(random, 180)) }))
      return { size, ways, color: [255, ...Array(2).fill(200 - 40 * below(random, 3))] }
    }),
    draw(brush, { at }, groups, ticks) {
      const age = Math.floor(ticks) + 1 - 30
      if (age <= 0) return
      const far = Math.min(26, age) + 9 * (1 - 0.9 ** Math.max(0, age - 26)), alpha = 230 - 6 * Math.max(0, age - 25)
      for (const { size, ways, color } of groups) {
        for (const { heading, pitch } of ways) {
          const along = Math.cos(pitch) * far
          brush.square(mote, moved(at, Math.sin(heading) * along, Math.sin(pitch) * far, Math.cos(heading) * along), size, { color: [...color, alpha] })
        }
      }
    },
  },
  // EF_HATED
  543: bubbling([150, 150, 250]),
  // EF_DANCE2: for a second and two thirds a violet sparkle begins about the character every other tick, which rises ever faster. Each is two thin upright
  // pictures across each other.
  848: {
    lasts: 150,
    pictures: ["ac_center2.tga"],
    light: (spot, random) => Array.from({ length: 50 }, (_, index) => {
      const way = turned(below(random, 360)), out = 3 + below(random, 7), red = below(random, 256)
      return { begins: index * 2, east: Math.cos(way) * out, north: Math.sin(way) * out, long: 3 + below(random, 60) / 10, color: [red, red, 255] }
    }),
    draw(brush, { at }, sparkles, ticks) {
      for (const { begins, east, north, long, color } of sparkles) {
        const age = Math.floor(ticks) + 1 - begins
        if (age <= 0 || age > 50) continue
        const up = 5 + 0.0075 * age * (age + 1), alpha = 10 * Math.min(20, age) - 10 * Math.max(0, age - 30)
        for (const [x, z] of [[0.18, 0], [0, 0.18]]) {
          const corner = (side, high) => moved(at, east + side * x, up + high, north + side * z)
          brush.panel("ac_center2.tga", [...corner(-1, long), ...corner(1, long), ...corner(-1, -long), ...corner(1, -long)], { at, color: [...color, alpha], uvs: [1, 1, 1, 0, 0, 1, 0, 0] })
        }
      }
    },
  },
  // EF_DOUBLEGUMGANG: eight small red bubbles, each with a darker light about it, which are no brighter than the ticks they have been there.
  418: {
    ...hovering([40, 80, 120, 160, 40, 80, 120, 160]),
    draw(brush, { at }, all, ticks) {
      for (const { way, up, picture, alpha } of all) {
        const place = moved(at, Math.cos(turned(way)) * 4, up, Math.sin(turned(way)) * 4), light = Math.min(alpha, Math.floor(ticks))
        for (const [size, color] of [[2, [255, 100, 100]], [2.4, [120, 0, 0]], [4, [120, 0, 0]]]) brush.square(bubbles[picture], place, Number(size), { color: [...[color].flat(), light] })
      }
    },
  },
  // EF_HATED2
  572: bubbling([250, 100, 100]),
}
