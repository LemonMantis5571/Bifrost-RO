// The effects a map places itself: the torches of a dungeon, the smoke of a chimney, a waterfall. The map's .rsw says
// which one stands where, how often a new one is lit and up to four settings (client/formats/rsw.mjs).
//
// The original client builds most of them in its program, not from a file. How each looks and moves, and the numbers of it,
// follow roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0, src/Renderer/Effects/Emitter), which was
// checked frame by frame against the original client. The drawing here is Bifrost's own.
//
// Sizes are in the client's units, five to a cell, and times in its ticks, 60 a second.
import { RO_UNITS_PER_WORLD_UNIT } from "../formats/coords.mjs"
import { Brush } from "./brush.mjs"
import { drawOne, lightOne, tickMs } from "./ticked-effect.mjs"
import { beams } from "./map-effects/beams.mjs"
import { circles } from "./map-effects/circles.mjs"
import { emitters } from "./map-effects/emitters.mjs"
import { films } from "./map-effects/films.mjs"
import { fireflies } from "./map-effects/fireflies.mjs"
import { flames } from "./map-effects/flames.mjs"
import { ghosts } from "./map-effects/ghosts.mjs"
import { glows } from "./map-effects/glows.mjs"
import { pillars } from "./map-effects/pillars.mjs"
import { smoke } from "./map-effects/smoke.mjs"
import { sparks } from "./map-effects/sparks.mjs"
import { waterfalls } from "./map-effects/waterfalls.mjs"

/** The effects by the number a map gives them, which are those of rAthena's e_effect (src/map/script.hpp). @type {Record<number, import("./ticked-effect.mjs").Kind>} */
export const mapEffects = { ...flames, ...smoke, ...fireflies, ...ghosts, ...glows, ...films, ...beams, ...pillars, ...waterfalls, ...circles, ...emitters, ...sparks }

// The original client lights an effect when the player is within 130 units of it. One that stays is put out a little farther
// away, so that walking along the edge does not light it again and again.
const reach = 130 / RO_UNITS_PER_WORLD_UNIT
const farther = 8
// How many of one spot can be there at once, for a map that lights a long one all the time.
const mostAtOnce = 12

export class MapEffects {
  #spots = []
  #brush
  #random

  constructor(effects, { random = Math.random } = {}) {
    this.#brush = new Brush(effects)
    this.#random = random
  }

  // Whether any of these needs the table of the map's script.
  static scripted(placed) {
    return placed.some(({ id }) => mapEffects[id]?.made)
  }

  // The effects of the map just entered, as its .rsw lists them. Those Bifrost has no drawing for are left out. `table` is what
  // the map's script says of them, for the kinds that need it.
  place(placed, table = {}) {
    const counted = {}
    this.#spots = placed.filter(effect => mapEffects[effect.id]).map(({ id, position, params, delay }) => {
      const nth = counted[id] ?? 0
      counted[id] = nth + 1
      const kind = mapEffects[id]
      return { kind, spot: { at: position, params, delay, made: kind.made?.(table, nth) }, lit: [], every: 0, next: undefined }
    }).filter(({ kind, spot }) => !kind.made || spot.made)
  }

  clear() {
    this.#spots = []
  }

  #light(entry, now) {
    const { kind, spot } = entry
    entry.lit.push(lightOne(kind.made ? { ...kind, pictures: [spot.made.picture] } : kind, { brush: this.#brush, spot, now, random: this.#random }))
  }

  // Lights what has become due and puts out what has ended or is far away.
  #tend(entry, camera, now) {
    const { kind, spot } = entry
    const away = Math.hypot(spot.at[0] - camera.target[0], spot.at[2] - camera.target[2])
    if (!kind.lasts) {
      if (!entry.lit.length && away < reach) this.#light(entry, now)
      else if (entry.lit.length && away > reach + farther) entry.lit = []
      return
    }
    entry.lit = entry.lit.filter(one => now - one.since < kind.lasts * tickMs)
    if (away >= reach) return
    // The spots of a map do not all light up in the same moment.
    if (entry.next === undefined) {
      // No more often than lets each one end before there are too many, or they would all come and go together.
      entry.every = Math.max(1, kind.lasts / mostAtOnce, kind.scattered ? spot.delay * (0.95 + this.#random() * 0.1) : spot.delay)
      entry.next = now + Math.floor(this.#random() * (kind.scattered ? entry.every : 24)) * tickMs
    }
    if (now < entry.next || entry.lit.length >= mostAtOnce) return
    this.#light(entry, now)
    entry.next = now + entry.every * tickMs
  }

  // Everything the map's effects draw in this frame, for EffectRenderer.draw.
  quads(camera, now) {
    this.#brush.begin(camera)
    for (const entry of this.#spots) {
      this.#tend(entry, camera, now)
      const { kind, spot } = entry
      for (const one of entry.lit) {
        drawOne(kind, one, { brush: this.#brush, spot, now, random: this.#random })
      }
    }
    return this.#brush.take()
  }
}
