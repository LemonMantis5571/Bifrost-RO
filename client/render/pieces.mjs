// The pieces that the original client builds its effects from: bands and rings of light, wedges and pictures on the screen, and
// sprites that fly off or circle. A piece says how it looks when it begins and how that changes with each tick, so that it can
// be drawn at any moment from its numbers alone.
//
// How a piece of each sort moves and fades follows roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0,
// src/Renderer/Effects/Rag), which was checked frame by frame against the original client. The drawing here is Bifrost's own.
import { below, moved, spun, turned } from "./brush.mjs"

// The client measures what it lays on the screen in its pixels, seven to a unit of its world.
const pixel = 1 / 7
// A character stands for a hit at ten units above the ground.
export const chest = 10

/**
 * @typedef {number[]} Change  a number, what it gains each tick, and what that gain gains before it does
 * @typedef {object} Piece
 * @property {"band" | "ring" | "wedge" | "disc" | "picture" | "spark" | "circling" | "drift" | "sheet"} sort
 * @property {number} lasts  how many ticks it is there
 * @property {number} [begins]  the tick of its effect it begins on
 * @property {number} [alpha]  how bright it begins, up to 255
 * @property {number} [gains]  how much brighter it gets each tick, up to `most`
 * @property {number} [most]
 * @property {number} [fades]  the tick it starts to fade out on, which it has done when it ends
 * @property {number[]} [color]  red, green and blue, each up to 255
 * @property {number} [up]  how far above its effect's place it is, in units, or in pixels when it lies on the screen
 * @property {number} [east]  how far to the right of it, likewise
 * @property {string} [picture]  the install's effect picture, or for a sprite its name
 * @property {any} look  what only its sort knows, as the functions of `draws` read it
 */

// What a number has become after so many ticks. With `change` it has another gain from a tick of its own.
/** @type {(number: Change, ticks: number, change?: { at: number, gain: number[] }) => number} */
export function grown([value, gain = 0, more = 0], ticks, change = undefined) {
  if (change && ticks > change.at) return grown([grown([value, gain, more], change.at), ...change.gain], ticks - change.at)
  return value + gain * ticks + more * ticks * (ticks + 1) / 2
}

// How bright a piece is `ticks` after it began.
/** @type {(piece: Piece, ticks: number) => number} */
export function brightness({ alpha = 254, gains = 0, most = 254, fades = Infinity, lasts }, ticks) {
  if (ticks >= lasts + 1) return 0
  const shown = Math.max(0, Math.min(most, alpha + gains * Math.min(ticks, fades)))
  return ticks > fades ? shown * Math.max(0, lasts - ticks) / (lasts - fades) : shown
}

/** @type {Record<Piece["sort"], (brush: import("./brush.mjs").Brush, at: number[], piece: Piece, ticks: number, color: number[], alpha: number) => void>} */
const draws = {
  // A band about its place, of ten `panels` with a quarter of its picture on each. `inner` is how wide it is at its foot and
  // `outer` at its head, which is `height` farther. It turns by `turn`, and goes `rise` along its axis, which stands upright or is
  // turned by the angles of `tilt`.
  band(brush, at, { picture, look }, ticks, color) {
    const { inner, outer = inner, height, turn = [0], rise = [0], tilt, panels = 10 } = look
    brush.band(picture, at, {
      panels, slices: 4, bottom: grown(inner, ticks), top: grown(outer, ticks), height: grown(height, ticks), angle: grown(turn, ticks),
      along: grown(rise, ticks), tilt, color, over: true,
    })
  },
  // A ring that lies on the ground, from its `radius` in by `wide`. While it is not that large it is a disc.
  ring(brush, at, { picture, look }, ticks, color) {
    const radius = grown(look.radius, ticks, look.change)
    if (radius > 0) brush.band(picture, at, { panels: 10, slices: 4, bottom: Math.max(0, radius - look.wide), top: radius, height: 0, color, over: true })
  },
  // A wedge of light on the screen, from its place out to `long`, which opens by `wide` degrees to each side and turns.
  wedge(brush, at, { picture, look }, ticks, color) {
    const heading = grown(look.heading, ticks, look.turns), long = grown(look.long, ticks, look.grows) * pixel
    const edge = side => [Math.cos(turned(heading + side * look.wide)) * long, Math.sin(turned(heading + side * look.wide)) * long]
    brush.onScreen(picture, at, [[0, 0], [0, 0], edge(-1), edge(1)], { color, uvs: [0.5, 0, 0.5, 0, 1, 1, 0, 1] })
  },
  // A round patch of light on the screen, or with `wide` a ring as wide as that, of so many `panels`.
  disc(brush, at, { picture, look }, ticks, color) {
    const { wide = Infinity, panels = 10 } = look, radius = grown(look.radius, ticks), hole = Math.max(0, radius - wide)
    const edge = (piece, size) => [Math.sin(turned(piece * 360 / panels)) * size * pixel, Math.cos(turned(piece * 360 / panels)) * size * pixel]
    for (let piece = 0; piece < panels; piece++) {
      const left = piece % 4 / 4
      brush.onScreen(picture, at, [edge(piece, radius), edge(piece + 1, radius), edge(piece, hole), edge(piece + 1, hole)], { color, uvs: [left, 0, left + 0.25, 0, left, 1, left + 0.25, 1] })
    }
  },
  // A picture on the screen, `wide` and `high` pixels from its middle to its sides. It is turned by `roll`, with the clock, and
  // is `away` from its place the way `heading` says, which begins at the top. One that is `footed` stands on its place. Of several
  // `pictures` it shows each once, for `every` ticks.
  picture(brush, at, { picture, look }, ticks, color) {
    const { wide, high, roll = [0], heading = 0, away = [0], footed = false, pictures, every = 1 } = look
    const file = pictures ? pictures[Math.floor((ticks - 1) / every)] : picture
    const across = grown(wide, ticks), tall = grown(high, ticks), gone = grown(away, ticks)
    if (!file || across <= 0) return
    const angle = turned(grown(roll, ticks)), way = turned(heading)
    const corner = (x, y) => [
      (Math.sin(way) * gone + x * Math.cos(angle) + y * Math.sin(angle)) * pixel,
      (Math.cos(way) * gone + y * Math.cos(angle) - x * Math.sin(angle)) * pixel,
    ]
    const [foot, head] = footed ? [0, tall * 2] : [-tall, tall]
    brush.onScreen(file, at, [corner(-across, head), corner(across, head), corner(-across, foot), corner(across, foot)], { color })
  },
  // A spark that flies off and slows down. It is drawn where it is and where it was one and two ticks before, fainter and smaller.
  // `way` is where it goes, `from` where it begins, and `lift` how fast one that is thrown up rises, until it falls back.
  spark(brush, at, { picture = "particle1", look }, ticks, color, alpha) {
    const { way, from, speed, size, lift = [0] } = look
    for (let before = 0; before < 3; before++) {
      const then = Math.max(0, ticks - before), gone = grown([0, ...speed], then)
      const [east, down, north] = from.map((value, axis) => value + way[axis] * gone - (axis === 1 ? grown([0, ...lift], then) : 0))
      brush.sprite(picture, moved(at, east, -down, north), { frame: Math.ceil(ticks / 4), scale: grown(size, ticks) * (1 - before / 6), alpha: alpha * (1 - before / 3) })
    }
  },
  // A sprite that circles about its place, `radius` out, and rises.
  circling(brush, at, { picture = "particle1", look }, ticks, color, alpha) {
    const { radius, heading, rise = [0], size = 1, change, out = 0 } = look
    const way = turned(grown(heading, ticks)), first = turned(heading[0]), far = grown(radius, ticks, change)
    brush.sprite(picture, moved(at, Math.sin(way) * far + Math.sin(first) * out, grown(rise, ticks), Math.cos(way) * far + Math.cos(first) * out), { frame: Math.ceil(ticks / 4), scale: size, alpha })
  },
  // A sprite that drifts off `from` somewhere (east, up and north) the way `way` goes, and turns.
  drift(brush, at, { picture = "particle1", look }, ticks, color, alpha) {
    const { from = [0, 0, 0], way, speed, size = 1, roll = [0], every = 4 } = look, gone = grown([0, ...speed], ticks)
    const [east, up, north] = from.map((value, axis) => value + way[axis] * gone)
    brush.sprite(picture, moved(at, east, up, north), { frame: Math.ceil(ticks / every), scale: size, alpha, angle: grown(roll, ticks) })
  },
  // A picture that faces the camera, or lies or stands in the world as the three angles of `turn` say, `wide` and `high` units from
  // its middle to its sides.
  sheet(brush, at, { picture, look }, ticks, color) {
    const { wide, high = wide, turn, added = false, pictures, every = 1, until = Infinity } = look
    const grew = Math.min(ticks, until)
    brush.hung(pictures ? pictures[Math.floor(ticks / every) % pictures.length] : picture, at, grown(wide, grew), grown(high, grew), {
      color, blend: [5, added ? 2 : 6], turn: turn?.map(angle => grown(angle, ticks)), upright: true,
    })
  },
}

// Everything that is there of an effect `ticks` after it was shown.
/** @type {(brush: import("./brush.mjs").Brush, at: number[], pieces: Piece[], ticks: number) => void} */
export function drawPieces(brush, at, pieces, ticks) {
  for (const piece of pieces) {
    // The client moves a piece on once before it draws it for the first time.
    const age = ticks - (piece.begins ?? 0) + 1, alpha = age < 1 ? 0 : brightness(piece, age)
    if (alpha <= 0) continue
    const scale = piece.sort === "wedge" || piece.sort === "disc" || piece.sort === "picture" ? pixel : 1
    const [red, green, blue] = piece.color ?? [255, 255, 255]
    draws[piece.sort](brush, piece.up || piece.east ? moved(at, (piece.east ?? 0) * scale, (piece.up ?? 0) * scale) : at, piece, age, [red, green, blue, alpha], alpha)
  }
}

// An effect that is made of the pieces `make` gives, from chance and the way its character faces (in degrees from the north by
// the east). A piece that would outlast it fades from its first tick and ends with it.
/** @type {(effect: { lasts: number, pictures?: string[], stays?: boolean }, make: (random: () => number, heading: number) => Piece[]) => import("./ticked-effect.mjs").Kind} */
export const built = ({ lasts, ...more }, make) => ({
  ...more,
  lasts,
  light: ({ heading = 180 }, random) => make(random, heading).map(piece => {
    const left = lasts - (piece.begins ?? 0)
    return piece.lasts > left + 1 ? { ...piece, lasts: left, fades: 0 } : piece
  }),
  draw: (brush, { at }, pieces, ticks) => drawPieces(brush, at, pieces, ticks),
})

// A spark of a hit: it begins before the chest of a character that faces `heading` and flies on the same way, up or down, as it loses
// half of its speed, which is `least` or up to `range` more, in hundredths of a unit a tick. One that `falls` is thrown up the other
// way, and falls back. It fades from the start and, unless it is one that does not, `shrinks`.
/** @type {(random: () => number, heading: number, speeds: [range: number, least: number], more?: { shrinks?: boolean, falls?: boolean }) => Piece} */
export function hitSpark(random, heading, [range, least], { shrinks = true, falls = false } = {}) {
  const level = spun([0, 0, 1], [0, heading + below(random, 80) + (falls ? 140 : -40), 0])
  const aimed = spun(level, [below(random, 100) - 50, 0, 0]), out = below(random, 4) + 4
  const speed = (below(random, range) + least) / 100, lasts = below(random, 24) + 6, size = (below(random, 100) + 60) / 100
  const thrown = falls ? (below(random, 90) + 30) / 100 : 0
  return {
    sort: "spark", lasts, fades: 0,
    look: {
      way: falls ? [level[0], 0, level[2]] : aimed, from: [aimed[0] * out, aimed[1] * out - chest, aimed[2] * out],
      speed: [speed, -speed / lasts / 2], size: [size, shrinks ? -size / lasts : 0], lift: [thrown, -2 * thrown / lasts],
    },
  }
}
