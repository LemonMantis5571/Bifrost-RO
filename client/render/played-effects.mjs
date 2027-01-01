// The effects on a character or an NPC that the original client builds in its program, not from a file: the sparks of a hit, a bash,
// the light that goes with a portal. A script of rAthena shows one with `specialeffect`, and the server with some skills.
//
// How each looks and moves, and the numbers of it, follow roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0,
// src/Renderer/Effects/Rag), which was checked frame by frame against the original client. The drawing here is Bifrost's own.
//
// Sizes are in the client's units, five to a cell, and times in its ticks, 60 a second. Some of them stay for as long as their character
// does.
import { Brush } from "./brush.mjs"
import { drawOne, lightOne, tickMs } from "./ticked-effect.mjs"
import { mapEffects } from "./map-effects.mjs"
import { hits } from "./played-effects/hits.mjs"
import { rings } from "./played-effects/rings.mjs"
import { rays } from "./played-effects/rays.mjs"
import { orbits } from "./played-effects/orbits.mjs"
import { crowns } from "./played-effects/crowns.mjs"
import { puffs } from "./played-effects/puffs.mjs"
import { sheets } from "./played-effects/sheets.mjs"
import { motes } from "./played-effects/motes.mjs"
import { spikes } from "./played-effects/spikes.mjs"
import { halos } from "./played-effects/halos.mjs"
import { skies } from "./played-effects/skies.mjs"

// Those that a map places as well, and that look the same on a character.
const alsoOfMaps = [0, 21, 47, 94, 109, 110, 231, 307, 322, 324, 359]
/** The effects by their number in rAthena's e_effect (src/map/script.hpp). Some a map places as well. @type {Record<number, import("./ticked-effect.mjs").Kind>} */
export const playedEffects = { ...Object.fromEntries(alsoOfMaps.map(id => [id, mapEffects[id]])), 561: { ...mapEffects[561], lasts: 2000 }, ...hits, ...rings, ...rays, ...orbits, ...crowns, ...puffs, ...sheets, ...motes, ...spikes, ...halos, ...skies }

export class PlayedEffects {
  #brush
  #present
  #random
  #ground
  #playing = []

  // `present` says whether a character is still there. When one goes, its effects go with it. `ground` tells how high the ground is at a place.
  constructor(effects, { present = /** @type {(actor: any) => boolean} */ (() => true), random = Math.random, ground = /** @type {undefined | ((x: number, z: number) => number)} */ (undefined) } = {}) {
    this.#brush = new Brush(effects)
    this.#present = present
    this.#random = random
    this.#ground = ground
  }

  // Shows the effect `id` where `place` says, which is asked in every frame, so that it goes along with a character. `heading` is
  // the way that one faces, in degrees from the north by the east. One that stays for good is there once for each character `on`
  // which it is shown.
  play(id, place, { start, heading = 180, on = undefined }) {
    const kind = playedEffects[id]
    if (!kind || (!kind.lasts && this.#playing.some(playing => playing.kind === kind && playing.on === on))) return
    // A map gives some of them settings, which a script cannot: they have the size and the pace of a setting that is nought.
    const spot = { at: [...place(start)], heading, params: [0, 0, 0, 0], ground: this.#ground }
    this.#playing.push({ kind, spot, on, place: kind.stays ? undefined : place, one: lightOne(kind, { brush: this.#brush, spot, now: start, random: this.#random }) })
  }

  // Ends an effect that was shown on a character for as long as something lasts.
  end(id, on) {
    this.#playing = this.#playing.filter(playing => playing.kind !== playedEffects[id] || playing.on !== on)
  }

  clear() {
    this.#playing = []
  }

  // Everything they draw in this frame, for EffectRenderer.draw, with or without the weather.
  quads(camera, now, { weather = true } = {}) {
    this.#playing = this.#playing.filter(({ kind, on, one }) => (!kind.lasts || now - one.since < kind.lasts * tickMs) && (!on || this.#present(on)))
    if (!this.#playing.length) return []
    this.#brush.begin(camera)
    for (const { kind, spot, place, one } of this.#playing) {
      if (kind.weather && !weather) continue
      if (place) spot.at = [...place(now)]
      drawOne(kind, one, { brush: this.#brush, spot, now, random: this.#random })
    }
    return this.#brush.take()
  }
}
