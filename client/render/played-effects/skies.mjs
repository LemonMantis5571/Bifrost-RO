// What fills the sky and the air about a player: clouds, fog and fireworks (client/render/played-effects.mjs). They are where they came up, and do not go along
// with the character.
import { below, moved, sway, turned, wander, wanderer } from "../brush.mjs"

// Sets of four puffs that share one picture of three. Each comes up somewhere about the player (`about`), brightens, drifts off, goes out after five to
// eight seconds and comes up again elsewhere. They breathe: in six seconds each grows and shrinks by a twentieth.
/** @returns {import("../ticked-effect.mjs").Kind} */
const puffs = ({ sets, pictures, color = [255, 255, 255], gains, until, size, about, drifts }) => ({
  weather: true,
  pictures,
  light: (spot, random) => Array.from({ length: sets }, () => below(random, 3)).flatMap(picture => Array.from({ length: 4 }, () => ({
    age: 0, alpha: 0, from: undefined, ...about(random), picture, life: 300 + below(random, 200), size: size(random), breath: below(random, 360), toEast: wanderer(random), toNorth: wanderer(random),
  }))),
  step(all, random) {
    for (const one of all) {
      if (++one.age < until) one.alpha += gains
      if (one.age > one.life && --one.alpha <= 0) Object.assign(one, { age: 0, alpha: 0, from: undefined, ...about(random) })
      wander(one.toEast, random, 1, 1)
      wander(one.toNorth, random, 1, 1)
      drifts(one, sway(one.toEast), sway(one.toNorth))
    }
  },
  draw(brush, { at }, all, ticks) {
    for (const one of all) {
      one.from ??= at
      const size = one.size * (1 + 0.05 * Math.sin(turned(one.breath + Math.floor(ticks))))
      brush.square(pictures[one.picture], moved(one.from, one.east, one.up, one.north), size, { color: [...color, one.alpha], over: true })
    }
  },
})
const drifting = pace => (one, east, north) => {
  one.east += east * pace
  one.north += north * pace
}
const within = (random, up) => ({ east: below(random, 300) - 150, up, north: below(random, 300) - 150 })
const clouds = ["cloud4.tga", "cloud1.tga", "cloud2.tga"]

const aside = random => (25 + below(random, 200)) * (below(random, 2) ? 1 : -1)

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const skies = {
  // EF_CLOUD3: clouds on the ground.
  233: puffs({ sets: 40, pictures: clouds, gains: 2, until: 80, size: random => 30 + below(random, 20), about: random => within(random, -below(random, 10)), drifts: drifting(0.05) }),
  // EF_CLOUD4: fog in the colour of dawn, twenty units over the ground where the player was.
  515: puffs({ sets: 80, pictures: ["fog1.tga", "fog2.tga", "fog3.tga"], color: [252, 171, 143], gains: 1, until: 170, size: random => 35 + below(random, 10), about: random => within(random, 20 + below(random, 5)), drifts: drifting(0.015) }),
  // EF_CLOUD5: clouds that the wind carries past, below a map that floats in the air.
  516: puffs({
    sets: 80, pictures: clouds, gains: 3, until: 80, size: random => 30 + below(random, 20), about: random => ({ east: aside(random), up: -40 - below(random, 10), north: aside(random) }),
    drifts(one, east, north) {
      one.east += Math.abs(east) * 0.2
      one.north += north * 0.05
    },
  }),
}
