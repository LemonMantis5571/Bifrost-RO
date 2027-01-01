// What the particle emitters of a map give off: the dust of Morocc, the glow on Prontera's fountain
// (client/render/map-effects.mjs). The map only says where they stand. What comes out of each is in the map's script in the
// install, which the host makes a table of (server/locale/emitters.mjs).
import { below, moved, spun, turned } from "./brush.mjs"

// A number between two, in steps of a tenth, as the original client picks them.
const between = (random, [from, to]) => from + below(random, Math.round(Math.abs(to - from) * 10) + 1) / 10
const point = (random, from, to) => from.map((value, axis) => between(random, [value, to[axis]]))

// A speck comes out 10 units above the emitter or near that, and has its own life, size and speed.
function start(made, random) {
  return {
    age: 0, alpha: 0, life: between(random, made.life) * 60, size: between(random, made.size), speed: point(random, made.from, made.to),
    off: made.spread.map((spread, axis) => between(random, [-spread, spread]) - (axis === 1 ? 10 : 0)),
  }
}

/** @type {Record<number, import("../map-effects.mjs").Kind>} */
export const emitters = {
  // EF_EMITTER. It has room for so many specks. A speck shows more and more in its first second, fades in its last, and is pulled
  // along its way. The script's points are east, down and north.
  974: {
    made: (table, nth) => table.styles?.[table.emitters[nth]],
    light: ({ made }) => ({ made, due: 0, specks: [] }),
    step(state, random) {
      const { made, specks } = state
      state.due += Math.trunc(between(random, made.rate)) / 60
      for (; state.due >= 1; state.due--) if (specks.length < made.most) specks.push(start(made, random))
      state.specks = specks.filter(one => one.age < one.life)
      for (const one of state.specks) {
        one.alpha = one.life - one.age < 60 ? Math.max(0, one.alpha - 5) : Math.min(255, one.alpha + 4)
        for (let axis = 0; axis < 3; axis++) {
          one.off[axis] += one.speed[axis] * made.speed / 60
          one.speed[axis] += made.pull[axis] / 60
        }
        one.age++
      }
    },
    draw(brush, { at, made }, { specks }) {
      const [wide, high] = made.shape ?? [1, 1]
      for (const { off: [east, down, north], size, alpha } of specks) {
        brush.hung(made.picture, moved(at, east, -down, north), size * wide, size * high, { color: [...made.color, alpha], blend: made.blend, turn: made.turn })
      }
    },
  },
  // EF_WIND_EFFECT, rings one over another, each of 20 pieces that go round. They slope down and out, and each goes from nothing to
  // its brightest and back at its own time.
  2343: {
    made: (table, nth) => table.winds?.[nth],
    light: ({ made }, random) => Array.from({ length: made.rings }, () => ({ angle: below(random, 360), since: below(random, made.most) })),
    draw(brush, { at, made }, rings, ticks) {
      const { picture, blend, color, most, radius, height, thick, speed, arc, turn } = made
      rings.forEach(({ angle, since }, ring) => {
        const up = rings.length > 1 ? height / (rings.length - 1) * ring : 0
        const phase = (since + ticks) % (2 * most)
        const point = (edge, out) => {
          const around = turned(angle + edge * arc / 20 + ticks * speed)
          const [east, down, north] = spun([Math.cos(around) * (radius + out), out - up, Math.sin(around) * (radius + out)], turn)
          return moved(at, east, -down, north)
        }
        for (let edge = 0; edge < 20; edge++) {
          brush.panel(picture, [...point(edge, thick), ...point(edge + 1, thick), ...point(edge, 0), ...point(edge + 1, 0)], {
            at, blend, color: [...color, phase < most ? phase : 2 * most - phase], uvs: [edge / 21, 0, (edge + 1) / 21, 0, edge / 21, 1, (edge + 1) / 21, 1],
          })
        }
      })
    },
  },
  // END
}
