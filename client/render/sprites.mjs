// Ragnarok sprites: SPR images are packed into one texture per sprite, ACT animations pick frames and
// layers, and a billboard renderer draws every visible actor sorted back to front.
import { parseAct } from "../formats/act.mjs"
import { parseSpr } from "../formats/spr.mjs"
import { createProgram, textureFromRgba } from "./gl.mjs"

const pixelSize = 1 / 28 // world units per sprite pixel
const maxAtlas = 4096

export class SpriteSheet {
  constructor(gl, spr, act) {
    this.act = act
    this.indexedCount = spr.indexedCount
    this.rects = new Array(spr.frames.length)
    // Shelf packing: tallest first, one-pixel gutters so bilinear filtering cannot bleed between frames.
    const order = spr.frames.map((frame, index) => index).sort((a, b) => spr.frames[b].height - spr.frames[a].height)
    let width = 256
    const totalArea = spr.frames.reduce((sum, frame) => sum + (frame.width + 2) * (frame.height + 2), 0)
    while (width * width < totalArea * 1.25 && width < maxAtlas) width *= 2
    let x = 0
    let y = 0
    let shelf = 0
    for (const index of order) {
      const frame = spr.frames[index]
      if (x + frame.width + 2 > width) { x = 0; y += shelf + 2; shelf = 0 }
      this.rects[index] = { x: x + 1, y: y + 1, width: frame.width, height: frame.height }
      x += frame.width + 2
      shelf = Math.max(shelf, frame.height)
    }
    const height = Math.min(maxAtlas, 2 ** Math.ceil(Math.log2(Math.max(16, y + shelf + 2))))
    const pixels = new Uint8Array(width * height * 4)
    spr.frames.forEach((frame, index) => {
      const rect = this.rects[index]
      if (rect.y + rect.height > height) return
      for (let row = 0; row < frame.height; row++) {
        pixels.set(frame.rgba.subarray(row * frame.width * 4, (row + 1) * frame.width * 4), ((rect.y + row) * width + rect.x) * 4)
      }
      rect.u0 = rect.x / width
      rect.v0 = rect.y / height
      rect.u1 = (rect.x + rect.width) / width
      rect.v1 = (rect.y + rect.height) / height
    })
    this.texture = textureFromRgba(gl, pixels, width, height, { mipmaps: false, repeat: false })
  }

  frameRect(layer) {
    return this.rects[layer.sprType === 0 ? layer.sprIndex : this.indexedCount + layer.sprIndex]
  }
}

export async function loadSheet(gl, assets, path, palettePath) {
  const [spr, act, palette] = await Promise.all([
    assets.bytes(`${path}.spr`), assets.bytes(`${path}.act`), palettePath ? assets.bytes(palettePath) : undefined,
  ])
  if (!spr || !act) return undefined
  return new SpriteSheet(gl, parseSpr(spr, palette), parseAct(act))
}

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUv;
in vec4 aColor;
uniform mat4 uViewProjection;
out vec2 vUv;
out vec4 vColor;
void main() {
  vUv = aUv;
  vColor = aColor;
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D uTexture;
out vec4 outColor;
void main() {
  vec4 texel = texture(uTexture, vUv) * vColor;
  if (texel.a < 0.04) discard;
  outColor = texel;
}`

export class SpriteRenderer {
  #gl
  #program
  #vertexArray
  #buffers
  #scratch = new Float32Array(9 * 6 * 4000)

  constructor(gl) {
    this.#gl = gl
    this.#program = createProgram(gl, vertexSource, fragmentSource, "sprites")
    this.#vertexArray = gl.createVertexArray()
    gl.bindVertexArray(this.#vertexArray)
    const handle = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, handle)
    gl.bufferData(gl.ARRAY_BUFFER, this.#scratch.byteLength, gl.DYNAMIC_DRAW)
    const stride = 9 * 4
    const { program } = this.#program
    for (const [name, size, offset] of [["aPosition", 3, 0], ["aUv", 2, 12], ["aColor", 4, 20]]) {
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset)
    }
    this.#buffers = handle
    gl.bindVertexArray(null)
  }

  // `quads` come from Actor.quads(): { sheet, rect, corners:[x,y,z]*4, color, mirrored }.
  draw(camera, quads) {
    if (!quads.length) return
    const gl = this.#gl
    const { program, uniforms } = this.#program
    gl.useProgram(program)
    gl.uniformMatrix4fv(uniforms.uViewProjection, false, camera.viewProjection)
    gl.uniform1i(uniforms.uTexture, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindVertexArray(this.#vertexArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffers)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    let batchStart = 0
    while (batchStart < quads.length) {
      const sheet = quads[batchStart].sheet
      let end = batchStart
      let floats = 0
      while (end < quads.length && quads[end].sheet === sheet && floats + 54 <= this.#scratch.length) {
        floats = write(this.#scratch, floats, quads[end])
        end++
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#scratch.subarray(0, floats))
      gl.bindTexture(gl.TEXTURE_2D, sheet.texture)
      gl.drawArrays(gl.TRIANGLES, 0, floats / 9)
      batchStart = end
    }
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
  }
}

function write(target, offset, { rect, corners, color, mirrored }) {
  const [u0, u1] = mirrored ? [rect.u1, rect.u0] : [rect.u0, rect.u1]
  const uvs = [u0, rect.v1, u1, rect.v1, u0, rect.v0, u1, rect.v0] // BL, BR, TL, TR
  for (const corner of [0, 1, 2, 2, 1, 3]) {
    target[offset++] = corners[corner * 3]
    target[offset++] = corners[corner * 3 + 1]
    target[offset++] = corners[corner * 3 + 2]
    target[offset++] = uvs[corner * 2]
    target[offset++] = uvs[corner * 2 + 1]
    target[offset++] = color[0]
    target[offset++] = color[1]
    target[offset++] = color[2]
    target[offset++] = color[3]
  }
  return offset
}

// Lays one ACT layer out as a camera-facing quad. `origin` is the actor's feet in world space; `offset`
// shifts attached layers (the head hangs off the body's anchor).
export function layerQuad(sheet, layer, origin, camera, offset = [0, 0], towardCamera = 1.2) {
  const rect = sheet.frameRect(layer)
  if (!rect || rect.u0 === undefined) return undefined
  const right = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)]
  const eyeDirection = [camera.eye[0] - origin[0], camera.eye[1] - origin[1], camera.eye[2] - origin[2]]
  const length = Math.hypot(...eyeDirection)
  const toward = eyeDirection.map(value => (value / length) * towardCamera)
  // Camera-facing "up": perpendicular to the right vector and the view direction.
  const forward = eyeDirection.map(value => value / length)
  const up = [
    forward[1] * right[2] - forward[2] * right[1], forward[2] * right[0] - forward[0] * right[2], forward[0] * right[1] - forward[1] * right[0],
  ]
  const upLength = Math.hypot(...up) || 1
  const upVector = up.map(value => (value / upLength) * (up[1] < 0 ? -1 : 1))
  const scaleX = layer.scaleX ?? 1
  const scaleY = layer.scaleY ?? 1
  const halfWidth = (rect.width * scaleX) / 2
  const halfHeight = (rect.height * scaleY) / 2
  const cx = layer.x + offset[0]
  const cy = -(layer.y + offset[1])
  const point = (px, py) => [
    origin[0] + toward[0] + right[0] * (cx + px) * pixelSize + upVector[0] * (cy + py) * pixelSize,
    origin[1] + toward[1] + right[1] * (cx + px) * pixelSize + upVector[1] * (cy + py) * pixelSize,
    origin[2] + toward[2] + right[2] * (cx + px) * pixelSize + upVector[2] * (cy + py) * pixelSize,
  ]
  const color = (layer.color ?? [255, 255, 255, 255]).map(value => value / 255)
  return {
    sheet, rect, color, mirrored: Boolean(layer.mirrored),
    corners: [...point(-halfWidth, -halfHeight), ...point(halfWidth, -halfHeight), ...point(-halfWidth, halfHeight), ...point(halfWidth, halfHeight)],
  }
}

