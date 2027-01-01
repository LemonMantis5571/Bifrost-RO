// The lights that fly about on a map (client/render/map-effects.mjs).
import { below, moved, sway, turned, wander, wanderer } from "./brush.mjs"

// The lights of the three effects below: a soft white picture, brightest at twice this.
const light = "whitelight.tga"
const full = 120

// Now and then one blinks: out within 90 ticks, and back in 30.
function blink(one, now) {
  if (now && one.brightness > 100 && !one.blinks) one.blinks = 1
  if (!one.blinks) return
  one.blinks++
  if (one.blinks <= 90) one.brightness = Math.max(0, one.brightness - 6)
  else if (one.blinks < 120) one.brightness = Math.min(full, one.brightness + 4)
  else one.blinks = 0
}

// Sixteen lights that drift about a spot, each its own way. One that is 30 units away goes out and comes back near the spot.
/** @returns {import("../map-effects.mjs").Kind} */
const swarm = color => ({
  pictures: [light],
  light: (spot, random) => Array.from({ length: 16 }, () => (
    { east: below(random, 41) - 20, north: below(random, 41) - 20, toEast: wanderer(random), toNorth: wanderer(random), brightness: 0, blinks: 0 }
  )),
  step(lights, random) {
    for (const one of lights) {
      if (one.brightness < full) one.brightness++
      wander(one.toEast, random, 3, 2)
      wander(one.toNorth, random, 3, 2)
      one.east += sway(one.toEast) * 0.05
      one.north += sway(one.toNorth) * 0.05
      if (Math.max(Math.abs(one.east), Math.abs(one.north)) < 30) blink(one, below(random, 125) === 0)
      else if ((one.brightness -= 2) <= 1) Object.assign(one, { east: below(random, 31) - 15, north: below(random, 31) - 15 })
    }
  },
  draw(brush, { at }, lights) {
    for (const { east, north, brightness } of lights) brush.square(light, moved(at, east, 0, north), 2.4, { color: [...color, brightness * 2] })
  },
})

// How long the light that bobs is there before it starts again at its spot.
const bobs = 3000

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const fireflies = {
  // EF_FIREFLY, the sparks of Byalan's second floor, the sewers and many caves. One flies off from near its spot, turns this way
  // and that, and glimmers: faint for its first 40 ticks, bright until the 100th, then faint again.
  45: {
    lasts: 140,
    scattered: true,
    light(spot, random) {
      const spark = { east: 0, up: 10, north: 0, speed: 0, around: below(random, 360), lean: below(random, 360), turns: below(random, 25) + 5, size: (below(random, 70) + 30) / 100, alpha: 0, brightens: true }
      fly(spark, below(random, 13) + 2)
      spark.speed = (below(random, 35) + 15) / 100
      return spark
    },
    step(spark, random, tick) {
      fly(spark, spark.speed)
      if (tick % spark.turns === 0) {
        spark.speed = (below(random, 35) + 15) / 100
        spark.around += below(random, 80) - 40
        spark.lean += below(random, 80) - 40
        spark.turns = below(random, 10) + 5
      }
      const brightest = tick >= 40 && tick < 100 ? 200 : 80
      if (tick === 40) spark.alpha = 120
      if (tick === 100) spark.alpha = 0
      if (spark.alpha >= brightest) spark.brightens = false
      else if (spark.alpha <= 0) spark.brightens = true
      spark.alpha = Math.min(brightest, Math.max(0, spark.alpha + (spark.brightens ? 1 : -1) * 80 / 1.5))
    },
    draw(brush, { at }, { east, up, north, size, alpha }, ticks) {
      brush.sprite("particle1", moved(at, east, up, north), { frame: Math.floor(ticks / 4) + 1, scale: size, alpha, plain: true })
    },
  },
  // EF_YELLOWFLY1, over the Nidhoggur's nest, Moscovia's caves and many fields.
  713: swarm([250, 250, 10]),
  // EF_YELLOWFLY3, which is white, over Eclage and the fields of the Laphine.
  946: swarm([250, 250, 250]),
  // EF_YELLOWFLY2, one light that only goes up and down and blinks often.
  714: {
    pictures: [light],
    light: (spot, random) => ({ up: 0, toUp: wanderer(random), brightness: 0, blinks: 0, age: 0 }),
    step(one, random) {
      if (one.brightness < full) one.brightness++
      wander(one.toUp, random, 3, 2)
      one.up -= sway(one.toUp) * 0.03
      if (++one.age <= bobs) blink(one, below(random, 20) === 0)
      else if ((one.brightness -= 2) <= 1) Object.assign(one, { up: 0, age: 0 })
    },
    draw(brush, { at }, { up, brightness }) {
      brush.square(light, moved(at, 0, up), 2.4, { color: [250, 250, 10, brightness * 2] })
    },
  },
  // EF_BANJJAKII, the lights on Lutie's trees: one of five pictures by chance, and three times in ten none. The second setting is
  // how many ticks each of its pictures shows.
  165: {
    lasts: 125,
    light: (spot, random) => below(random, 10),
    draw(brush, { at, params: [, ticksEach] }, chance, ticks) {
      if (chance % 3 === 1) return
      brush.sprite("\uD06C\uB9AC\uC2A4\uB9C8\uC2A4", moved(at, 0, 10), { action: Math.floor(chance / 2), frame: Math.floor(ticks / Math.max(1, Math.trunc(ticksEach))) + 1 })
    },
  },
  // END
}

function fly(spark, distance) {
  const around = turned(spark.around), lean = turned(spark.lean)
  spark.east += Math.sin(around) * distance
  spark.up += Math.cos(around) * Math.sin(lean) * distance
  spark.north += Math.cos(around) * Math.cos(lean) * distance
}
