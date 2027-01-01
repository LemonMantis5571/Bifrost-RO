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
  // EF_GUMGANG: four blue bubbles beside the character. Each brightens, goes out and is lit again somewhere else, for as long as it is there.
  203: {
    pictures: bubbles,
    light: (spot, random) => [70, 130, 190, 250].map(alpha => ({ age: 10, alpha, way: below(random, 360), up: below(random, 10), picture: below(random, 5) })),
    step(all, random) {
      for (const one of all) {
        one.alpha += ++one.age < 10 ? 25 : -12
        if (one.age >= 10 && one.alpha < 12) Object.assign(one, { age: 0, alpha: 0, way: below(random, 360), up: 3 + below(random, 8), picture: below(random, 5) })
      }
    },
    draw(brush, { at }, all) {
      for (const { way, up, picture, alpha } of all) brush.square(bubbles[picture], moved(at, Math.cos(turned(way)) * 4, up, Math.sin(turned(way)) * 4), 3.5, { color: [100, 100, 255, alpha] })
    },
  },
}
