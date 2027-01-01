// What flies off a character that is struck (client/render/played-effects.mjs).
import { below, moved, turned } from "../brush.mjs"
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

// A film of eight pictures. Its name is Korean for explosion.
const explosion = Array.from({ length: 8 }, (_, index) => `\uD3ED\uBC1C${index + 1}.tga`)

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
  // EF_NAPALMBEAT: fifteen explosions around it, one a tick.
  32: built({ lasts: 100, pictures: explosion }, random => Array.from({ length: 15 }, (_, begins) => {
    const side = turned(below(random, 360)), out = below(random, 50) + 10, size = [below(random, 40) + 20]
    return { sort: "picture", begins, lasts: 16, alpha: 0, gains: 25.4, east: Math.sin(side) * out, up: 20 + Math.cos(side) * out, look: { pictures: explosion, every: 2, wide: size, high: size } }
  })),
  // EF_SONICBLOWHIT: a red cone, somewhere before it.
  122: built({ lasts: 13, pictures: ["magic_red.tga"] }, (random, heading) => [{
    sort: "band", picture: "magic_red.tga", lasts: 12, fades: 6, east: Math.floor((below(random, 10) + 1) / 4), up: 11 - Math.floor((below(random, 20) + 1) / 2),
    look: { inner: [4], outer: [7], height: [3.5], rise: [2, 0.4, -0.2 / 12], tilt: [-90, heading, 0] },
  }]),
  // EF_INTIMIDATE: a second and more after the blow eighty splinters fly out from where the Rogue was, each its own way, as they spin.
  227: {
    lasts: 146,
    stays: true,
    pictures: ["white01.bmp"],
    light: (spot, random) => Array.from({ length: 80 }, () => ({
      begins: 70 + below(random, 30), heading: turned(below(random, 360)), pitch: turned(below(random, 360)), turn: turned(below(random, 360)), spin: below(random, 360),
    })),
    draw(brush, { at }, splinters, ticks) {
      for (const { begins, heading, pitch, turn, spin } of splinters) {
        const age = Math.floor(ticks) + 1 - begins
        if (age <= 0) continue
        const far = 12 + 1.5 * age, along = Math.cos(pitch) * far, way = turned(spin + 5 * age), alpha = 15 * Math.min(10, age) - 7 * Math.max(0, age - 25)
        const middle = moved(at, Math.cos(heading) * along, Math.sin(pitch) * far, Math.sin(heading) * along)
        const corner = quarter => {
          const wide = 3.5 * Math.cos(turn + quarter * Math.PI / 2)
          return moved(middle, Math.cos(way) * wide, 3.5 * Math.sin(turn + quarter * Math.PI / 2), Math.sin(way) * wide)
        }
        brush.panel("white01.bmp", [...corner(1), ...corner(0), ...corner(2), ...corner(3)], { at: middle, color: [100, 150, 255, alpha] })
      }
    },
  },
}
