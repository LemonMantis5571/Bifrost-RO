// How an effect that the original client builds in its program runs: it is lit, moves on once a tick, 60 a second, and is drawn in
// every frame. The effects of a map (map-effects.mjs) and those shown on a character (played-effects.mjs) both do.
/**
 * @typedef {{ at: number[], params?: number[], delay?: number, made?: any, heading?: number, ground?: (x: number, z: number) => number }} Spot  where one stands, in world
 *   units, and the settings a map gives it. `made` is what the install's script for the map says of it. `heading` is the way the
 *   character it is shown on faces, in degrees from the north by the east. `ground` tells how high the ground is at a place.
 * @typedef {object} Kind  one kind of effect
 * @property {(table: any, nth: number) => any} [made]  finds what the map's script says of the `nth` of its kind (Locale.emitters
 *   in i18n.mjs). One the script does not know is not there.
 * @property {number} [lasts]  how many ticks one is there; its spot lights the next one every `delay` ticks. Without it one stays.
 * @property {boolean} [stays]  shown on a character, it remains where that one was
 * @property {boolean} [weather]  it is not drawn for a player who wants no weather
 * @property {boolean} [scattered]  each spot keeps its own time, so that they do not all light up together
 * @property {string[]} [pictures]  the install's effect pictures it draws, loaded as soon as one is lit
 * @property {string[]} [films]  the install's effect files it plays, likewise
 * @property {(spot: Spot, random: () => number) => any} [light]  what a new one has to remember
 * @property {(state: any, random: () => number, tick: number) => void} [step]  one tick of what wanders about
 * @property {(brush: import("./brush.mjs").Brush, spot: Spot, state: any, ticks: number) => void} draw  `ticks` is how long it has been there
 */

export const tickMs = 1000 / 60
// A tab that was hidden goes on from here, not with every tick it missed.
const ticksCaughtUp = 30

/** @param {Kind} kind @param {{ brush: import("./brush.mjs").Brush, spot: Spot, now: number, random: () => number }} options */
export function lightOne(kind, { brush, spot, now, random }) {
  brush.ready(kind)
  return { since: now, stepped: 0, state: kind.light?.(spot, random) }
}

/** @param {Kind} kind @param {any} one what lightOne gave @param {{ brush: import("./brush.mjs").Brush, spot: Spot, now: number, random: () => number }} options */
export function drawOne(kind, one, { brush, spot, now, random }) {
  const ticks = (now - one.since) / tickMs
  if (kind.step) {
    one.stepped = Math.max(one.stepped, Math.floor(ticks) - ticksCaughtUp)
    while (one.stepped < ticks) kind.step(one.state, random, one.stepped++)
  }
  kind.draw(brush, spot, one.state, ticks)
}
