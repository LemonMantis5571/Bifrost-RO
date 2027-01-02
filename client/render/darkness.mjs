// The dark that closes round a character who is blinded, on its own player's screen alone (EF_BLIND of the original client): a
// hole with the install's fullb.tga, which is dark round its edges, and a frame round it in the same near black. It faces the camera,
// goes along with the character and comes in over four seconds, a step a tick.
//
// Its look and its numbers follow roBrowserLegacy (https://github.com/MrAntares/roBrowserLegacy, GPL-3.0,
// src/Renderer/Effects/Rag/Blind.js), which was checked frame by frame against the original client. The drawing here is Bifrost's own.
import { RO_UNITS_PER_WORLD_UNIT } from "../formats/coords.mjs"
import { Brush } from "./brush.mjs"
import { tickMs } from "./ticked-effect.mjs"

const shade = 10
// From the character to the edge of the hole, in the client's units, five to a cell.
const hole = 65
// The original's frame is 100 units wide. This camera goes farther off than the original's, and no light may be left round it.
const frame = 600
// How far the pieces of the frame reach over the edge of the hole, which is as dark there, and over each other. Where two only
// touch, the graphics card leaves single dots between them uncovered, and the light behind shows through as a thin line.
const overlap = 0.5

// The middles of the picture's first and last specks. Right at its border the graphics card would mix in the border across from it,
// which shows as a thin light line round the hole.
const start = 0.5 / 256, end = 1 - start

export class Darkness {
  #brush
  /** @type {number | undefined} */
  #since

  // `effects` has the install's pictures (Effects in effects.mjs).
  constructor(effects) {
    this.#brush = new Brush(effects)
  }

  /**
   * What is drawn over the whole world in this frame, for EffectRenderer.draw.
   * @param {any} camera
   * @param {number[] | undefined} at where the player's character stands
   * @param {number} now
   * @param {boolean} blind
   */
  quads(camera, at, now, blind) {
    if (!blind || !at) {
      this.#since = undefined
      return []
    }
    this.#since ??= now
    const color = [shade, shade, shade, Math.min(255, Math.floor((now - this.#since) / tickMs))]
    const { view } = camera
    const point = (x, y) => [0, 1, 2].map(axis => at[axis] + (view[axis * 4] * x + view[axis * 4 + 1] * y) / RO_UNITS_PER_WORLD_UNIT)
    const panel = (file, left, right, top, bottom, uvs) =>
      this.#brush.panel(file, [...point(left, top), ...point(right, top), ...point(left, bottom), ...point(right, bottom)], { at, color, over: true, uvs })
    this.#brush.begin(camera)
    // The picture is one quarter of the hole, whose middle is the picture's lower left corner.
    for (const x of [-hole, hole]) {
      for (const y of [-hole, hole]) {
        const [left, right, top, bottom] = [Math.min(x, 0), Math.max(x, 0), Math.max(y, 0), Math.min(y, 0)]
        const uv = (across, up) => [up ? end : start, across ? start : end]
        panel("fullb.tga", left, right, top, bottom, [...uv(left, top), ...uv(right, top), ...uv(left, bottom), ...uv(right, bottom)])
      }
    }
    const far = hole + frame, near = hole - overlap
    for (const [left, right, top, bottom] of [[-far, far, far, near], [-far, far, -near, -far], [-far, -near, hole, -hole], [near, far, hole, -hole]]) panel("white02.bmp", left, right, top, bottom)
    return this.#brush.take()
  }
}
