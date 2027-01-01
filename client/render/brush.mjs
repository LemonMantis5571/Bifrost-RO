// What the effects that the original client builds in its program are drawn with: those a map places (map-effects.mjs) and
// those shown on a character (played-effects.mjs). Sizes are in the client's units, five to a cell, and times in its ticks, 60 a
// second.
import { RO_UNITS_PER_WORLD_UNIT } from "../formats/coords.mjs"

// The colours the original client draws a flame or a glow in, one over another, which makes its middle white.
export const layers = [[255, 255, 255], [125, 255, 125], [150, 150, 150], [50, 50, 50], [51, 153, 153]]

// It gathers pictures in the world and hands them over in the order they have to be drawn.
export class Brush {
  #effects
  #over = []
  #added = []
  camera = undefined

  // `effects` has the install's pictures and effect sprites (Effects in effects.mjs).
  constructor(effects) {
    this.#effects = effects
  }

  begin(camera) {
    this.camera = camera
    this.#over = []
    this.#added = []
  }

  // What lies over the ground behind it goes from the farthest to the nearest. Light only adds up, so its order does not
  // matter, and the same pictures go together to be drawn in one call.
  take() {
    const { view } = this.camera
    const depth = new Map(this.#over.map(quad => [quad, quad.anchor[0] * view[2] + quad.anchor[1] * view[6] + quad.anchor[2] * view[10]]))
    this.#over.sort((a, b) => depth.get(a) - depth.get(b))
    const order = new Map()
    for (const quad of this.#added) if (!order.has(quad.texture)) order.set(quad.texture, order.size)
    this.#added.sort((a, b) => order.get(a.texture) - order.get(b.texture))
    return [...this.#over, ...this.#added]
  }

  // A picture on four corners in the world (top left, top right, bottom left, bottom right). `color` is red, green, blue and
  // alpha, each up to 255. It is light that adds to what is behind it, or with `over` it covers that, or it is mixed with that by
  // the `blend` factors of Direct3D. It is as deep in the world as it stands, unless it is to `pull` that many cells nearer.
  panel(file, corners, { at, color, over = false, blend = [5, over ? 6 : 2], uvs = undefined, pull = undefined }) {
    const texture = color[3] > 0 && this.#effects.picture(file)
    if (!texture) return
    const quad = { texture, corners, anchor: at, flat: pull === undefined, blend, color: color.map(value => value / 255) }
    if (uvs) quad.uvs = uvs
    if (pull !== undefined) quad.pull = pull
    ;(blend[1] === 2 ? this.#added : this.#over).push(quad)
  }

  // A square that faces the camera, `size` units from its middle to a corner and turned by `angle` degrees.
  square(file, at, size, { angle = 0, color, over = false }) {
    const { view } = this.camera
    const half = size / Math.SQRT2 / RO_UNITS_PER_WORLD_UNIT
    const c = Math.cos(angle * Math.PI / 180) * half, s = Math.sin(angle * Math.PI / 180) * half
    const corner = (x, y) => [0, 1, 2].map(axis => at[axis] + view[axis * 4] * (x * c - y * s) + view[axis * 4 + 1] * (x * s + y * c))
    this.panel(file, [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)], { at, color, over })
  }

  // A picture that the original client lays on the screen where a place in the world is, before whatever stands there. Its corners are
  // given as units to the right and up, in the order of `panel`.
  onScreen(file, at, corners, { color, uvs = undefined }) {
    const { view } = this.camera
    const points = corners.flatMap(([x, y]) => [0, 1, 2].map(axis => at[axis] + (view[axis * 4] * x + view[axis * 4 + 1] * y) / RO_UNITS_PER_WORLD_UNIT))
    this.panel(file, points, { at, color, uvs, over: true, pull: 3 })
  }

  // A picture `wide` and `high` units from its middle to its sides, which faces the camera or is turned by the three angles of
  // `turn`. The original client hangs what its emitters give off upside down, and the rest `upright`.
  hung(file, at, wide, high, { color, blend, turn = undefined, upright = false }) {
    const { view } = this.camera
    const corner = (x, y) => {
      if (turn) {
        const [east, down, north] = spun([x * wide, -y * high, 1], turn)
        return moved(at, east, -down, north)
      }
      return [0, 1, 2].map(axis => at[axis] + (view[axis * 4] * x * wide + view[axis * 4 + 1] * y * high) / RO_UNITS_PER_WORLD_UNIT)
    }
    this.panel(file, [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)], { at, color, blend, uvs: upright ? undefined : [0, 1, 1, 1, 0, 0, 1, 0] })
  }

  // Has the install's pictures loaded before they are drawn, so that a film does not begin with gaps.
  ready({ pictures = [], films = [] }) {
    for (const file of pictures) this.#effects.picture(file)
    for (const name of films) this.#effects.readyFilm(name)
  }

  // A band of light around a place, `panels` upright pictures wide. A corner is `bottom` units out at its foot and `top` at its
  // head, which is `height` up and, if `leans` is given, that far east and north of the foot. With `slices` a panel has one of so many
  // parts of the picture, or else the whole. An `arc` of less than 360 degrees leaves it open. The three angles of `tilt` turn the
  // whole band, after it went `along` its axis.
  band(file, at, { panels, bottom, top = bottom, height, angle = 0, arc = 360, leans = 0, slices = 0, tilt = undefined, along = 0, color, over = false }) {
    const point = (side, width, up) => {
      const turn = turned(angle + side * arc / panels)
      if (tilt || along) {
        const [east, down, north] = spun([Math.cos(turn) * width, -up - along, Math.sin(turn) * width], tilt ?? [0, 0, 0])
        return moved(at, east, -down, north)
      }
      return moved(at, Math.cos(turn) * width + (up ? leans : 0), up, Math.sin(turn) * width + (up ? leans : 0))
    }
    for (let side = 0; side < panels; side++) {
      const part = slices && side % slices
      const [left, right] = slices ? [part / slices, (part + 1) / slices] : [0, 1]
      const corners = [...point(side, top, height), ...point(side + 1, top, height), ...point(side, bottom, 0), ...point(side + 1, bottom, 0)]
      this.panel(file, corners, { at, color, over, uvs: [left, 0, right, 0, left, 1, right, 1] })
    }
  }

  // A square of light that the original client draws once for each of `colors`. They only add up, so one that is as bright as
  // all of them together looks the same and is drawn once.
  glow(file, at, size, { angle = 0, alpha, colors = layers }) {
    const sum = [0, 1, 2].map(channel => colors.reduce((total, color) => total + color[channel], 0) * alpha / 255)
    if (alpha > 0) this.square(file, at, size, { angle, color: [...sum, 255] })
  }

  // An effect file of the install (.str) `ticks` after it began, standing where `at` is.
  film(name, at, ticks) {
    this.#effects.film(this.#over, name, at, this.camera, ticks * 1000 / 60)
  }

  // One picture of an effect sprite, in its own colours, or with `plain` in none but `alpha`. `frame` goes round when the
  // sprite has fewer.
  sprite(name, at, { frame, action = 0, scale = 1, alpha = 255, angle = 0, plain = false }) {
    if (alpha > 0) this.#effects.sprite(this.#over, name, at, this.camera, { frame, action, scale, alpha: alpha / 255, angle, plain })
  }
}

// A whole number from 0 up to, but without, `range`.
export const below = (random, range) => Math.floor(random() * range)
export const turned = degrees => degrees * Math.PI / 180

// A point (east, down, north) turned about those axes one after another, as the scripts of the original client give the angles.
/** @type {(point: number[], angles: number[]) => number[]} */
export function spun([x, y, z], [aboutEast, aboutDown, aboutNorth]) {
  const turn = (a, b, degrees) => [a * Math.cos(turned(degrees)) - b * Math.sin(turned(degrees)), a * Math.sin(turned(degrees)) + b * Math.cos(turned(degrees))]
  ;[y, z] = turn(y, z, aboutEast)
  ;[z, x] = turn(z, x, aboutDown)
  ;[x, y] = turn(x, y, aboutNorth)
  return [x, y, z]
}

// An angle that wanders: it turns towards a mark by `up` or `down` degrees a tick, and has a new mark by chance once it is there.
// Much of what floats about in the original client goes by the sine of one.
export const wanderer = random => ({ angle: below(random, 360), mark: below(random, 360) })
export function wander(one, random, up, down) {
  if (one.mark > one.angle) {
    one.angle = Math.min(359, one.angle + up)
    if (one.angle > one.mark) one.mark = below(random, one.angle)
  } else {
    one.angle = Math.max(0, one.angle - down)
    if (one.angle <= one.mark) one.mark = 359 - below(random, one.angle)
  }
}
export const sway = one => Math.sin(turned(one.angle))

// The files of a film: a name and a number of two digits.
export const numbered = (name, count, type, first = 1) => Array.from({ length: count }, (_, index) => `${name}${String(index + first).padStart(2, "0")}.${type}`)

// A point `x` units east, `up` units higher and `north` units north of another.
export const moved = (at, x, up, north = 0) => [at[0] + x / RO_UNITS_PER_WORLD_UNIT, at[1] + up / RO_UNITS_PER_WORLD_UNIT, at[2] - north / RO_UNITS_PER_WORLD_UNIT]
