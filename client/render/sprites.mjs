// Ragnarok sprites: SPR images are packed into one texture per sprite, ACT animations pick frames and
// layers, and a billboard renderer draws every visible actor sorted back to front.
import { parseAct } from "../formats/act.mjs"
import { enlarge } from "../formats/xbrz.mjs"
import { parseSpr } from "../formats/spr.mjs"
import { createProgram, textureFromRgba } from "./gl.mjs"
import { NO_FOG } from "./terrain.mjs"

// A standard Ragnarok actor renders 175 sprite pixels across five GAT cells.
export const spritePixelSize = 1 / 35
const maxAtlas = 4096
// Position, texture coordinate, colour and the world position of the feet the sprite stands on.
const floatsPerVertex = 12
const floatsPerQuad = floatsPerVertex * 6
// How many quads go to the graphics card in one piece.
const quadsPerUpload = 4000

/**
 * Where each picture goes in one texture. Shelf packing, tallest first, with `gutter` empty pixels round
 * every picture so that smoothing cannot drag a neighbour in. `fits` is false when they do not all go
 * into a texture of `maxSide`.
 * @param {{width:number,height:number}[]} sizes
 * @returns {{width:number,height:number,places:{x:number,y:number}[],fits:boolean}}
 */
export function packFrames(sizes, gutter = 1, maxSide = maxAtlas) {
  const order = sizes.map((size, index) => index).sort((a, b) => sizes[b].height - sizes[a].height)
  const area = sizes.reduce((sum, size) => sum + (size.width + 2 * gutter) * (size.height + 2 * gutter), 0)
  const widest = sizes.reduce((most, size) => Math.max(most, size.width + 2 * gutter), 0)
  let width = 256
  while ((width * width < area * 1.25 || width < widest) && width < maxSide) width *= 2
  const places = new Array(sizes.length)
  let x = 0
  let y = 0
  let shelf = 0
  for (const index of order) {
    const size = sizes[index]
    if (x + size.width + 2 * gutter > width) { x = 0; y += shelf + 2 * gutter; shelf = 0 }
    places[index] = { x: x + gutter, y: y + gutter }
    x += size.width + 2 * gutter
    shelf = Math.max(shelf, size.height)
  }
  const needed = y + shelf + 2 * gutter
  const height = Math.min(maxSide, 2 ** Math.ceil(Math.log2(Math.max(16, needed))))
  return { width, height, places, fits: needed <= maxSide && widest <= maxSide }
}

// Colour times opacity, in place. A see-through pixel then carries no colour at all, so smoothing a
// sprite's outline mixes in nothing: no rim in the colour the file happens to keep its background in.
function premultiply(pixels) {
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >> 2)
  for (let i = 0; i < words.length; i++) {
    const alpha = words[i] >>> 24
    if (alpha === 255) continue
    if (alpha === 0) {
      words[i] = 0
      continue
    }
    const at = i * 4
    pixels[at] = (pixels[at] * alpha + 127) / 255
    pixels[at + 1] = (pixels[at + 1] * alpha + 127) / 255
    pixels[at + 2] = (pixels[at + 2] * alpha + 127) / 255
  }
}

export class SpriteSheet {
  // `smooth` is 1 for the pictures as they are, or 2 or 4 to keep them that many times larger with their
  // stair-steps smoothed (client/formats/xbrz.mjs).
  constructor(gl, spr, act, smooth = 1) {
    this.gl = gl
    this.act = act
    // Where it came from, or its own pictures, for whoever has to build it again (loadSheet, costumes.mjs).
    this.source = undefined
    this.spr = undefined
    this.indexedCount = spr.indexedCount
    this.rects = spr.frames.map(() => ({}))
    this.build(spr, smooth)
  }

  // Packs the frames into the sheet's texture. Done again when the smoothing is changed: whoever draws
  // with this sheet keeps it, and finds the new pictures in it.
  build(spr, smooth = 1) {
    const gl = this.gl
    // Some phones take no texture as large as ours may be. A sprite too large to fit when smoothed is smoothed less, or
    // not at all.
    const side = Math.min(maxAtlas, gl.getParameter(gl.MAX_TEXTURE_SIZE) || maxAtlas)
    let scale = smooth
    let packed
    for (;;) {
      packed = packFrames(spr.frames.map(frame => ({ width: frame.width * scale, height: frame.height * scale })), scale, side)
      if (packed.fits || scale <= 1) break
      scale /= 2
    }
    const { width, height, places } = packed
    const pixels = new Uint8Array(width * height * 4)
    spr.frames.forEach((frame, index) => {
      const rect = this.rects[index]
      // A layer is laid out in the picture's own size, whatever size the texture holds it in.
      rect.width = frame.width
      rect.height = frame.height
      rect.u0 = undefined
      const picture = scale > 1 ? enlarge(frame, scale) : frame
      const { x, y } = places[index]
      if (y + picture.height > height || x + picture.width > width) return
      for (let row = 0; row < picture.height; row++) {
        pixels.set(picture.rgba.subarray(row * picture.width * 4, (row + 1) * picture.width * 4), ((y + row) * width + x) * 4)
      }
      rect.u0 = x / width
      rect.v0 = y / height
      rect.u1 = (x + picture.width) / width
      rect.v1 = (y + picture.height) / height
    })
    premultiply(pixels)
    if (this.texture) gl.deleteTexture(this.texture)
    // Larger pictures are also seen smaller than they are; smaller copies down to the pictures' own size
    // keep them steady then. The gutters are as wide as the scale, so those copies stay apart as well.
    this.texture = textureFromRgba(gl, pixels, width, height, { mipmaps: scale > 1, maxLevel: Math.log2(scale), repeat: false })
    this.size = [width, height]
    this.smooth = smooth
    this.scale = scale
  }

  /** The memory its texture takes on the graphics card, in bytes. */
  get bytes() { return this.size[0] * this.size[1] * 4 }

  // Lets go of the texture. Nothing is drawn from the sheet until it is built again.
  release() {
    // A texture from before the graphics card was lost is gone already, and deleting it is an error.
    if (this.gl.isTexture(this.texture)) this.gl.deleteTexture(this.texture)
    this.texture = undefined
    for (const rect of this.rects) rect.u0 = undefined
  }

  frameRect(layer) {
    return this.rects[layer.sprType === 0 ? layer.sprIndex : this.indexedCount + layer.sprIndex]
  }
}

const paletteOf = (assets, palettePath) => (palettePath ? assets.bytes(palettePath).catch(() => undefined) : undefined)

// `palettePath` recolours the sprite (dyed hair, dyed clothes); a palette that is missing or cannot be read
// leaves the sprite in its own colours.
// `actPath` names another act file for the same pictures, as a baby merchant's cart has.
export async function loadSheet(gl, assets, path, palettePath, smooth = 1, actPath = path) {
  const [spr, act, palette] = await Promise.all([assets.bytes(`${path}.spr`), assets.bytes(`${actPath}.act`), paletteOf(assets, palettePath)])
  if (!spr || !act) return undefined
  const sheet = new SpriteSheet(gl, parseSpr(spr, palette, { fallbackOnMismatch: true }), parseAct(act), smooth)
  sheet.source = { path, palettePath }
  return sheet
}

// Packs a sheet again with other smoothing, or after its texture was lost, from the game file it came from.
export async function resmoothSheet(sheet, assets, smooth) {
  if (!sheet.source || (sheet.texture && sheet.smooth === smooth)) return
  const [spr, palette] = await Promise.all([assets.bytes(`${sheet.source.path}.spr`), paletteOf(assets, sheet.source.palettePath)])
  if (spr) sheet.build(parseSpr(spr, palette, { fallbackOnMismatch: true }), smooth)
}

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUv;
in vec4 aColor;
in vec3 aAnchor;
uniform mat4 uViewProjection;
uniform vec3 uTowardsEye;
out vec2 vUv;
out vec4 vColor;
out float vDistance;
void main() {
  vUv = aUv;
  vColor = aColor;
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
  vDistance = gl_Position.w;
  // A sprite is a flat picture tilted to face the camera, so the part drawn below its feet would lie under
  // the ground and its head would lean into a wall behind it. Give the whole picture the depth of the spot
  // it stands on, pulled a little towards the camera: it is then hidden only by what stands in front of it.
  vec4 anchor = uViewProjection * vec4(aAnchor + uTowardsEye * 1.2, 1.0);
  gl_Position.z = (anchor.z / anchor.w) * gl_Position.w;
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vDistance;
uniform sampler2D uTexture;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform vec2 uSheetSize;
uniform float uSharp;
out vec4 outColor;
void main() {
  vec2 uv = vUv;
  if (uSharp > 0.5) {
    // Pixel art drawn larger than it is: every pixel of the picture stays one flat colour, and two
    // neighbours blend only across the one pixel of the screen where they meet. Plain smoothing would
    // blur the whole sprite; none at all would leave its pixels ragged and crawling as it moves.
    vec2 texel = vUv * uSheetSize;
    vec2 seam = floor(texel + 0.5);
    texel = seam + clamp((texel - seam) / max(fwidth(texel), vec2(0.0001)), -0.5, 0.5);
    uv = texel / uSheetSize;
  }
  // The sheet holds colour already multiplied by opacity; the tint is applied the same way.
  vec4 color = textureGrad(uTexture, uv, dFdx(vUv), dFdy(vUv));
  color *= vec4(vColor.rgb * vColor.a, vColor.a);
  if (color.a < 0.04) discard;
  // The map's fog, as on the ground (terrain.mjs). The colour is premultiplied, so the fog is too.
  color.rgb = mix(color.rgb, uFogColor * color.a, smoothstep(uFogRange.x, uFogRange.y, vDistance));
  outColor = color;
}`

export class SpriteRenderer {
  #gl
  #program
  #vertexArray
  #buffers
  #scratch = new Float32Array(floatsPerQuad * quadsPerUpload)
  // Whether sprites keep their pixels crisp when drawn larger than they are.
  sharp = true

  constructor(gl) {
    this.#gl = gl
    this.#program = createProgram(gl, vertexSource, fragmentSource, "sprites")
    this.#vertexArray = gl.createVertexArray()
    gl.bindVertexArray(this.#vertexArray)
    const handle = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, handle)
    gl.bufferData(gl.ARRAY_BUFFER, this.#scratch.byteLength, gl.DYNAMIC_DRAW)
    const stride = floatsPerVertex * 4
    const { program } = this.#program
    for (const [name, size, offset] of [["aPosition", 3, 0], ["aUv", 2, 12], ["aColor", 4, 20], ["aAnchor", 3, 36]]) {
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset)
    }
    this.#buffers = handle
    gl.bindVertexArray(null)
  }

  // `quads` come from layerQuad(): { sheet, rect, corners:[x,y,z]*4, color, mirrored, anchor:[x,y,z] }.
  // `lighting` is the world's (terrain.mjs), for its fog; without it nothing is fogged.
  draw(camera, quads, lighting) {
    if (!quads.length) return
    const gl = this.#gl
    const { program, uniforms } = this.#program
    gl.useProgram(program)
    gl.uniformMatrix4fv(uniforms.uViewProjection, false, camera.viewProjection)
    gl.uniform1i(uniforms.uTexture, 0)
    gl.uniform3fv(uniforms.uFogColor, lighting?.fogColor ?? [0, 0, 0])
    gl.uniform2fv(uniforms.uFogRange, lighting?.fogRange ?? NO_FOG)
    const tx = camera.eye[0] - camera.target[0]
    const ty = camera.eye[1] - camera.target[1]
    const tz = camera.eye[2] - camera.target[2]
    const length = Math.hypot(tx, ty, tz) || 1
    gl.uniform3f(uniforms.uTowardsEye, tx / length, ty / length, tz / length)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindVertexArray(this.#vertexArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffers)
    gl.uniform1f(uniforms.uSharp, this.sharp ? 1 : 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    // Everyone goes to the graphics card in one piece, and every run of one sheet is drawn from its place in that. A run
    // written over the one before it would make some drivers wait until that one is drawn.
    let lastSheet
    for (let from = 0; from < quads.length; from += quadsPerUpload) {
      const until = Math.min(quads.length, from + quadsPerUpload)
      let floats = 0
      for (let index = from; index < until; index++) floats = write(this.#scratch, floats, quads[index])
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#scratch, 0, floats)
      for (let first = from, end; first < until; first = end) {
        const { sheet } = quads[first]
        end = first + 1
        while (end < until && quads[end].sheet === sheet) end++
        if (sheet !== lastSheet) {
          gl.bindTexture(gl.TEXTURE_2D, sheet.texture)
          gl.uniform2f(uniforms.uSheetSize, sheet.size[0], sheet.size[1])
          lastSheet = sheet
        }
        gl.drawArrays(gl.TRIANGLES, (first - from) * 6, (end - first) * 6)
      }
    }
    gl.depthMask(true)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
  }
}

const quadCorners = [0, 1, 2, 2, 1, 3]

function write(target, offset, { rect, corners, color, mirrored, anchor }) {
  const u0 = mirrored ? rect.u1 : rect.u0
  const u1 = mirrored ? rect.u0 : rect.u1
  const v0 = rect.v0
  const v1 = rect.v1
  const cr = color[0], cg = color[1], cb = color[2], ca = color[3]
  const ax = anchor[0], ay = anchor[1], az = anchor[2]
  for (let i = 0; i < 6; i++) {
    const corner = quadCorners[i]
    const o = corner * 3
    target[offset++] = corners[o]
    target[offset++] = corners[o + 1]
    target[offset++] = corners[o + 2]
    target[offset++] = corner & 1 ? u1 : u0
    target[offset++] = corner < 2 ? v1 : v0
    target[offset++] = cr
    target[offset++] = cg
    target[offset++] = cb
    target[offset++] = ca
    target[offset++] = ax
    target[offset++] = ay
    target[offset++] = az
  }
  return offset
}

// Lays one ACT layer out as a camera-facing quad. `origin` is the actor's feet in world space; `offset`
// shifts attached layers (the head hangs off the body's anchor).
export function layerQuad(sheet, layer, origin, camera, offset = [0, 0]) {
  const rect = sheet.frameRect(layer)
  if (!rect || rect.u0 === undefined) return undefined
  // Use the view basis for every actor so the billboard stays pinned to its tile.
  const view = camera.view
  const scaleX = layer.scaleX ?? 1
  const scaleY = layer.scaleY ?? 1
  const halfWidth = (rect.width * scaleX) / 2
  const halfHeight = (rect.height * scaleY) / 2
  const cx = layer.x + offset[0]
  const cy = -(layer.y + offset[1])
  const rad = layer.rotation ? (layer.rotation * Math.PI) / 180 : 0
  const cos = rad ? Math.cos(rad) : 1
  const sin = rad ? Math.sin(rad) : 0
  const point = (px, py) => {
    const rx = rad ? px * cos + py * sin : px
    const ry = rad ? -px * sin + py * cos : py
    return origin.map((value, axis) => (
      value + (view[axis * 4] * (cx + rx) + view[axis * 4 + 1] * (cy + ry)) * spritePixelSize
    ))
  }
  const color = (layer.color ?? [255, 255, 255, 255]).map(value => value / 255)
  const extentY = rad ? Math.abs(halfWidth * sin) + Math.abs(halfHeight * cos) : halfHeight
  const extentX = rad ? Math.abs(halfWidth * cos) + Math.abs(halfHeight * sin) : halfWidth
  return {
    sheet, rect, color, anchor: origin, mirrored: Boolean(layer.mirrored), top: (cy + extentY) * spritePixelSize,
    reach: (Math.abs(cx) + extentX) * spritePixelSize,
    corners: [...point(-halfWidth, -halfHeight), ...point(halfWidth, -halfHeight), ...point(-halfWidth, halfHeight), ...point(halfWidth, halfHeight)],
  }
}

