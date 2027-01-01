// The pictures that stand over a character in many layers, one inside another (client/render/played-effects.mjs).
import { RO_UNITS_PER_WORLD_UNIT } from "../../formats/coords.mjs"
import { below, moved, sway, wander, wanderer } from "../brush.mjs"

// A place `aside` units to the right of another, as the camera sees it, and `up` units above it.
const beside = (brush, at, aside, up) => [0, 1, 2].map(axis => at[axis] + (brush.camera.view[axis * 4] * aside + (axis === 1 ? up : 0)) / RO_UNITS_PER_WORLD_UNIT)

// Ten layers of a picture, `apart` units from one to the next. They light up within twenty ticks, the smallest brightest, and then fade by `fades` a
// tick, but for the `stay` smallest, which last until the tick `until` and grow as they go out. `tick` counts from 1.
function halo(brush, file, at, tick, { size, apart, least, more, fades, stay = 1, until, grows }) {
  if (tick <= 0) return
  const going = Math.max(0, tick - until)
  for (let layer = 0; layer < 10; layer++) {
    const lit = Math.min(13 * Math.min(19, tick), least + more * layer), stays = layer >= 10 - stay
    const alpha = lit - (stays ? 5 * going : fades * Math.max(0, tick - 19))
    brush.square(file, at, (9 - layer) * apart + size * grows ** going, { color: [255, 255, 255, alpha], over: true })
  }
}

// The sign of an element over a Taekwon.
/** @returns {import("../ticked-effect.mjs").Kind} */
const sign = nth => ({
  lasts: 190,
  pictures: [`hanmoon${nth}.tga`],
  draw(brush, { at }, state, ticks) {
    const tick = Math.floor(ticks) + 1
    halo(brush, `hanmoon${nth}.tga`, beside(brush, at, 0, 30), tick, { size: 18 - 0.1 * Math.min(49, tick), apart: 3, least: 70, more: 20, fades: 5, until: 140, grows: 1.01 })
  },
})

const letters = [..."soullink"].map(letter => `soul_${letter}.tga`)
// How a light of a Soul Link goes its way across the character: by the sine of an angle that grows by more each tick.
const sweep = tick => {
  const angle = Math.min(359, tick * (tick + 1) / 60)
  return { aside: angle / 6 - 30, up: 40 + 20 * Math.sin(angle * Math.PI / 180) }
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const halos = {
  // EF_BEGINASURA1 to 7: earth, wind, water, fire, ghost, shadow and holy, as the levels of Mild Wind have them.
  ...Object.fromEntries([1, 2, 3, 4, 7, 5, 6].map((picture, index) => [467 + index, sign(picture)])),
  // EF_SOULLINK: a light that sweeps from the left over the character to its right and, until the third second, leaves small lights behind, which rise, sink and wander
  // off. Meanwhile the eight letters of SOUL LINK light up one after another, a third of a second apart.
  503: {
    lasts: 300,
    pictures: ["whitelight.tga", ...letters],
    light: () => [],
    step(lights, random, tick) {
      for (const one of lights) {
        one.age++
        wander(one.toEast, random, 3, 2)
        wander(one.toNorth, random, 3, 2)
        one.east += sway(one.toEast) * one.pace
        one.north += sway(one.toNorth) * one.pace
        one.up += one.rise
      }
      while (lights[0]?.age >= 90) lights.shift()
      for (let set = 0; set < 2 && tick < 180; set++) {
        const size = 1 + below(random, 11) / 10
        for (const [rise, pace] of [[0.07, 0.07], [-0.07, -0.07], [0, 0.084]]) {
          lights.push({ age: 0, begins: sweep(tick + 1), size, rise, pace, east: 0, up: 0, north: 0, toEast: wanderer(random), toNorth: wanderer(random) })
        }
      }
    },
    draw(brush, { at }, lights, ticks) {
      const tick = Math.floor(ticks) + 1, { aside, up } = sweep(tick)
      brush.square("whitelight.tga", beside(brush, at, aside, up), 2.5, { color: [125, 125, 255, 20 * Math.min(10, tick) - 5 * Math.max(0, tick - 170)] })
      for (const { age, begins, size, east, up, north } of lights) {
        const place = moved(beside(brush, at, begins.aside, begins.up), east, up, north)
        brush.square("whitelight.tga", place, size, { color: [80, 80, 255, 20 * Math.min(9, age) - 3 * Math.max(0, age - 30)] })
      }
      letters.forEach((letter, nth) => {
        const place = beside(brush, at, 6 * nth - (nth < 4 ? 22 : 20), 40)
        halo(brush, letter, place, tick - 1 - 20 * nth, { size: 5, apart: 1, least: 33, more: 23, fades: 2, stay: 2, until: 100, grows: 1.01 })
      })
    },
  },
}
