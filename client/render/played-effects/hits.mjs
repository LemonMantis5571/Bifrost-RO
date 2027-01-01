// What flies off a character that is struck (client/render/played-effects.mjs).
import { below, turned } from "../brush.mjs"
import { built, chest, hitSpark } from "../pieces.mjs"

// A cone of light that is thrown the way the character faces and opens as it goes. `outer` is how wide it is in front and `inner` behind.
const lens = "lens2.tga"
const cone = (heading, outer, inner, long) => ({
  sort: /** @type {const} */ ("band"), lasts: 15, fades: 10, up: chest, picture: lens, look: { inner: [inner], outer: [outer], height: [0, ...long], rise: [0, 0.7, -0.7 / 30], tilt: [-90, heading, 0] },
})
const sparks = (random, heading, many, speeds) => Array.from({ length: many }, () => hitSpark(random, heading, speeds))

// Two streaks of light across each other, which turn back a little as they grow longer and thinner. `wide` and `high` are how many
// pixels they have at least, and up to how many more.
const crossed = (random, [leastWide, moreWide], [leastHigh, moreHigh], growth) => {
  const first = below(random, 360)
  return [first, first + 90].map(angle => {
    const wide = leastWide + below(random, moreWide), high = leastHigh + below(random, moreHigh)
    return { sort: /** @type {const} */ ("picture"), picture: lens, lasts: 17, fades: 9, up: 20, look: { roll: [angle, -5, 5 / 17 / 1.5], wide: [wide, -wide / 17], high: [high, growth, 0.5] } }
  })
}

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const hits = {
  // EF_HIT2: eight streaks that burst from the middle of it, and grow longer and thinner until nothing is left of them.
  1: built({ lasts: 50, pictures: ["lens1.tga", "lens2.tga"] }, random => Array.from({ length: 8 }, (_, index) => {
    const side = index * 45, aim = side - 15 + below(random, 30), off = below(random, 5), lasts = below(random, 20) + 10
    const speed = (below(random, 45) + 5) / 10, wide = below(random, 15) + 5
    return {
      sort: "picture", picture: `lens${index % 2 + 1}.tga`, lasts, alpha: 0, gains: 32, east: Math.sin(turned(side)) * off, up: 20 + Math.cos(turned(side)) * off,
      look: { footed: true, roll: [aim], heading: aim, away: [0, speed, -speed / lasts / 2], wide: [wide, -wide / lasts], high: [below(random, 20) + 20, 1.5, 0.25] },
    }
  })),
  // EF_HIT3: two cones and eight sparks.
  2: built({ lasts: 50, pictures: [lens] }, (random, heading) => [cone(heading, 1.5, 1.5, [0.5, 0.2]), cone(heading, 4, 1.5, [0.25, 0.2]), ...sparks(random, heading, 8, [120, 80])]),
  // EF_HIT4: one sharp cone and five slower sparks.
  3: built({ lasts: 50, pictures: [lens] }, (random, heading) => [cone(heading, 4, 0.5, [0.25, 0.15]), ...sparks(random, heading, 5, [90, 60])]),
  // EF_HIT5
  4: built({ lasts: 50, pictures: [lens] }, random => crossed(random, [20, 5], [30, 10], 2.5)),
  // EF_HIT6, which is smaller.
  5: built({ lasts: 100, pictures: [lens] }, random => crossed(random, [10, 5], [15, 5], 1.7)),
}
