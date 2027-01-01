// The effects a map places itself: the torches of a dungeon, the smoke of a chimney, a waterfall. The map's .rsw says
// which one stands where, how often a new one is lit and up to four settings (client/formats/rsw.mjs).
//
// The original client builds most of them in its program, not from a file. How each looks and moves, and the numbers of it,
// follow roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0, src/Renderer/Effects/Emitter), which was
// checked frame by frame against the original client. The drawing here is Bifrost's own.
//
// Sizes are in the client's units, five to a cell, and times in its ticks, 60 a second.
import { RO_UNITS_PER_WORLD_UNIT } from "../formats/coords.mjs"
import { Brush } from "./map-effects/brush.mjs"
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

/**
 * @typedef {{ at: number[], params: number[], delay: number, made?: any }} Spot  where one stands, in world units, and its
 *   settings. `made` is what the install's script for the map says of it.
 * @typedef {object} Kind  one kind of map effect
 * @property {(table: any, nth: number) => any} [made]  finds what the map's script says of the `nth` of its kind (Locale.emitters
 *   in i18n.mjs). One the script does not know is not there.
 * @property {number} [lasts]  how many ticks one is there; its spot lights the next one every `delay` ticks. Without it one stays.
 * @property {boolean} [scattered]  each spot keeps its own time, so that they do not all light up together
 * @property {string[]} [pictures]  the install's effect pictures it draws, loaded as soon as one is lit
 * @property {string[]} [films]  the install's effect files it plays, likewise
 * @property {(spot: Spot, random: () => number) => any} [light]  what a new one has to remember
 * @property {(state: any, random: () => number, tick: number) => void} [step]  one tick of what wanders about
 * @property {(brush: Brush, spot: Spot, state: any, ticks: number) => void} draw  `ticks` is how long it has been there
 */

/** The effects by the number a map gives them, which are those of rAthena's e_effect (src/map/script.hpp). @type {Record<number, Kind>} */
export const mapEffects = { ...flames, ...smoke, ...fireflies, ...ghosts, ...glows, ...films, ...beams, ...pillars, ...waterfalls, ...circles, ...emitters, ...sparks }

const tickMs = 1000 / 60
// The original client lights an effect when the player is within 130 units of it. One that stays is put out a little farther
// away, so that walking along the edge does not light it again and again.
const reach = 130 / RO_UNITS_PER_WORLD_UNIT
const farther = 8
// A tab that was hidden goes on from here, not with every tick it missed.
const ticksCaughtUp = 30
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
    this.#brush.ready(kind.made ? { pictures: [spot.made.picture] } : kind)
    entry.lit.push({ since: now, stepped: 0, state: entry.kind.light?.(entry.spot, this.#random) })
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
        const ticks = (now - one.since) / tickMs
        if (kind.step) {
          one.stepped = Math.max(one.stepped, Math.floor(ticks) - ticksCaughtUp)
          while (one.stepped < ticks) kind.step(one.state, this.#random, one.stepped++)
        }
        kind.draw(this.#brush, spot, one.state, ticks)
      }
    }
    return this.#brush.take()
  }
}
