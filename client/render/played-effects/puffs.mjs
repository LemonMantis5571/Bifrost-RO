// The puffs of smoke that drift off from a character (client/render/played-effects.mjs).
import { built, drawPieces } from "../pieces.mjs"
import { below, turned } from "../brush.mjs"

// The smoke of a chimney, as on a map (map-effects/smoke.mjs): a puff from above the character that goes up, a little to one side.
const chimney = (random, lasts) => {
  const lean = turned(75 + below(random, 30)), around = turned(below(random, 360))
  return {
    sort: /** @type {const} */ ("drift"), picture: "\uAD74\uB69D\uC5F0\uAE30", lasts, fades: lasts - Math.floor(lasts / 3), up: 9,
    look: { way: [Math.cos(lean) * Math.sin(around), Math.sin(lean), Math.cos(lean) * Math.cos(around)], speed: [(below(random, 3) + 3) / 10], size: 1.5, roll: [0, 0.75] },
  }
}

// A sprite that plays one of its films once, a picture every two ticks.
const shown = (sprite, action, pictures) => ({ lasts: pictures * 2 - 2, draw: (brush, { at }, state, ticks) => brush.sprite(sprite, at, { action, frame: Math.floor(ticks / 2) + 1 }) })

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const puffs = {
  // EF_SMOKE: one to four puffs at once.
  44: built({ lasts: 50 }, random => Array.from({ length: 1 + below(random, 4) }, () => chimney(random, 50))),
  // EF_DRAGONSMOKE
  373: built({ lasts: 50 }, random => [chimney(random, 50)]),
  // EF_PATTACK: every five ticks a purple light beside it that rises and turns, as long as it has time to end.
  20: built({ lasts: 100 }, random => Array.from({ length: 13 }, (_, index) => {
    const around = turned(below(random, 360)), out = below(random, 6) + 2, speed = (below(random, 30) + 30) / 100
    return {
      sort: "drift", picture: "particle3", begins: index * 5, lasts: 40, alpha: 0, gains: 25.4, fades: 32,
      look: { from: [Math.sin(around) * out, 0, Math.cos(around) * out], way: [0, 1, 0], speed: [speed, -speed / 80], size: (below(random, 50) + 40) / 100, roll: [0, 3] },
    }
  })),
  // EF_VENOMDUST2: every five ticks a small purple light at its feet, for more than two minutes.
  171: {
    lasts: 9999,
    light: () => [],
    step(specks, random, tick) {
      if (tick % 5) return
      const speed = (below(random, 20) + 20) / 80
      specks.push({ sort: "drift", picture: "particle3", begins: tick, lasts: 10, alpha: 70, gains: 25.4, fades: 8, look: { way: [0, 1, 0], speed: [speed, -speed / 20], size: 0.8, roll: [0, 3] } })
      if (specks.length > 3) specks.shift()
    },
    draw: (brush, { at }, specks, ticks) => drawPieces(brush, at, specks, ticks),
  },
  // EF_VALLENTINE, with the client's own spelling: a heart with wings above the character.
  363: shown("vallentine", 0, 34),
  // EF_VALLENTINE2: a heart without them, which beats once.
  364: shown("vallentine", 1, 15),
}
