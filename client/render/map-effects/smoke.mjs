// The smoke of a map's chimneys (client/render/map-effects.mjs).
import { below, moved, turned } from "../brush.mjs"

// The chimney smoke sprite, whose name is Korean.
const sprite = "\uAD74\uB69D\uC5F0\uAE30"
const puffs = 4
const puffTicks = 50
// A puff fades over its last ticks, and hangs this far above where it has drifted to.
const fadesFrom = 34
const above = 9

/** @type {Record<number, import("../ticked-effect.mjs").Kind>} */
export const smoke = {
  // EF_SMOKE, 152 times in Prontera alone. All puffs start again together every 50 ticks, each its own way and as fast as
  // chance has it, and one to three of them show. The first 50 ticks show none.
  44: {
    light: () => ({ age: 0, puffs: [] }),
    step(state, random) {
      if (++state.age <= puffTicks) return
      state.age = 1
      state.puffs = Array.from({ length: puffs }, () => {
        const speed = (below(random, 3) + 3) / 10
        const lean = turned(below(random, 30) + 75), around = turned(below(random, 360))
        return { east: speed * Math.cos(lean) * Math.sin(around), up: speed * Math.sin(lean), north: speed * Math.cos(lean) * Math.cos(around) }
      })
      state.puffs.length = 1 + below(random, puffs - 1)
    },
    draw(brush, { at }, { age, puffs }, ticks) {
      const alpha = 255 - 15 * Math.max(0, age - 1 - fadesFrom)
      for (const { east, up, north } of puffs) {
        brush.sprite(sprite, moved(at, east * age, up * age + above, north * age), { frame: Math.floor(ticks), scale: 1.5, angle: 0.75 * age, alpha })
      }
    },
  },
}
