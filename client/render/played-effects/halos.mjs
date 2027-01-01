// The pictures that stand over a character in many layers, one inside another (client/render/played-effects.mjs).
import { RO_UNITS_PER_WORLD_UNIT } from "../../formats/coords.mjs"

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

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const halos = {
  // EF_BEGINASURA1 to 7: earth, wind, water, fire, ghost, shadow and holy, as the levels of Mild Wind have them.
  ...Object.fromEntries([1, 2, 3, 4, 7, 5, 6].map((picture, index) => [467 + index, sign(picture)])),
}
