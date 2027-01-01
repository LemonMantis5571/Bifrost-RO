// The lights that fly about on a map (client/render/map-effects.mjs).
import { below, moved, turned } from "./brush.mjs"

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
}

function fly(spark, distance) {
  const around = turned(spark.around), lean = turned(spark.lean)
  spark.east += Math.sin(around) * distance
  spark.up += Math.cos(around) * Math.sin(lean) * distance
  spark.north += Math.cos(around) * Math.cos(lean) * distance
}
