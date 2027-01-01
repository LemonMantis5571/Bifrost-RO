// What fills the sky and the air about a player: clouds, fog and fireworks (client/render/played-effects.mjs). They are where they came up, and do not go along
// with the character.
import { below, moved, sway, turned, wander, wanderer } from "../brush.mjs"

// Sets of four puffs that share one picture of three. Each comes up somewhere about the player (`about`), brightens, drifts off, goes out after five to
// eight seconds and comes up again elsewhere. They breathe: in six seconds each grows and shrinks by a twentieth. `level` is the height, in world units, that
// `up` counts from: that of the map's own zero, so that the clouds of Juno are below the city however high the player stands.
/** @returns {import("../ticked-effect.mjs").Kind} */
const puffs = ({ sets, pictures, color = [255, 255, 255], gains, until, size, about, drifts, level = (..._) => 0 }) => ({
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
  draw(brush, spot, all, ticks) {
    for (const one of all) {
      one.from ??= [spot.at[0], level(spot, one), spot.at[2]]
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
const overGround = ({ at, ground }, { east, north }) => {
  const [x, , z] = moved(at, east, 0, north)
  return ground?.(x, z) ?? at[1]
}
const clouds = ["cloud4.tga", "cloud1.tga", "cloud2.tga"]

const aside = random => (25 + below(random, 200)) * (below(random, 2) ? 1 : -1)

// The sparks of a firework. How a new one will fly off.
const sparks = [[70, 70, 255], [255, 70, 70], [70, 255, 70], [255, 255, 90], [255, 70, 255]]
const thrown = random => ({ heading: turned(below(random, 360)), speed: 0.4 + below(random, 100) * 0.004 })

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const skies = {
  // EF_CLOUD3: clouds on the ground.
  233: puffs({ sets: 40, pictures: clouds, gains: 2, until: 80, size: random => 30 + below(random, 20), about: random => within(random, -below(random, 10)), drifts: drifting(0.05) }),
  // EF_CLOUD4: fog in the colour of dawn, twenty units over the ground where it comes up.
  515: puffs({ sets: 80, pictures: ["fog1.tga", "fog2.tga", "fog3.tga"], color: [252, 171, 143], gains: 1, until: 170, size: random => 35 + below(random, 10), about: random => within(random, 20 + below(random, 5)), drifts: drifting(0.015), level: overGround }),
  // EF_CLOUD5: clouds that the wind carries past, below a map that floats in the air.
  516: puffs({
    sets: 80, pictures: clouds, gains: 3, until: 80, size: random => 30 + below(random, 20), about: random => ({ east: aside(random), up: -40 - below(random, 10), north: aside(random) }),
    drifts(one, east, north) {
      one.east += Math.abs(east) * 0.2
      one.north += north * 0.05
    },
  }),
  // EF_POKJUK: four sparks beside the player. Each rises unseen for two seconds and a half, bursts off its own way, slows down and goes out, and twinkles once as it
  // does. Half a minute later it rises again.
  297: {
    weather: true,
    pictures: ["pok1.tga", "pok2.tga", "pok3.tga"],
    light: (spot, random) => Array.from({ length: 4 }, () => ({
      age: -300 - below(random, 50), alpha: 0, from: spot.at, place: [-15, 0, 0], trail: [-15, 0, 0], color: sparks[below(random, 5)], spin: below(random, 360), twinkles: 160 + 20 * below(random, 4),
      slope: turned(below(random, 360)), ...thrown(random),
    })),
    step(all, random) {
      for (const one of all) {
        if (++one.age <= 0) continue
        if (one.age % 3 === 0) one.trail = [...one.place]
        if (one.age <= 155) {
          one.place[1] += 0.25
          one.alpha = one.age === 155 ? 250 : 0
          continue
        }
        const along = Math.cos(one.slope) * one.speed
        one.place = [one.place[0] + Math.cos(one.heading) * along, one.place[1] - Math.sin(one.slope) * one.speed - 0.02, one.place[2] + Math.sin(one.heading) * along]
        one.speed *= 0.98
        one.alpha = Math.max(0, one.alpha - 1 - below(random, 2))
        if (one.age > 2000) Object.assign(one, { age: 0, from: undefined, place: [-15, 0, 0], ...thrown(random) })
      }
    },
    draw(brush, { at }, all) {
      for (const one of all) {
        one.from ??= at
        if (one.alpha <= 0) continue
        const since = one.age - one.twinkles, beat = since >= 0 && since <= 20 ? one.age % 20 : 0, flash = { 15: "pok3.tga", 17: "pok2.tga", 19: "pok3.tga" }[beat]
        for (const [[east, up, north], size, faint] of /** @type {[number[], number, number][]} */ ([[one.place, 2, 1], [one.trail, 1.5, 2]])) {
          const color = flash ? [255, 255, 255, one.alpha / faint / 4] : [...one.color, one.alpha / faint]
          brush.square(flash ?? "pok1.tga", moved(one.from, east, up, north), size, { angle: 5 * one.age + one.spin, color })
        }
      }
    },
  },
}
