// What flies off a character that is struck (client/render/played-effects.mjs).
import { below, turned } from "../brush.mjs"
import { built } from "../pieces.mjs"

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
}
