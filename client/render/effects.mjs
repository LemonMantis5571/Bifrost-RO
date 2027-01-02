// Skill and event effects drawn over the world: the game's own STR animations (Fire Wall, Storm Gust, hit
// sparks, ...) and a few effects drawn by Bifrost itself where the game's file is unreadable or the
// original is built into the game program (the casting circle under a caster).
//
// STR effects are flat pictures facing the camera, laid out in the effect's own pixels with the anchor
// (usually the target's feet) at (320, 320) and y growing downwards. A pixel is the same size as a sprite
// pixel. Ground effects lie flat on the floor.
import { layerState, parseStr } from "../formats/str.mjs"
import { createProgram, retryLater, textureFromRgba } from "./gl.mjs"
import { layerQuad, loadSheet, spritePixelSize } from "./sprites.mjs"

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUv;
in vec4 aColor;
uniform mat4 uViewProjection;
uniform vec3 uAnchor;
uniform vec3 uTowardsEye;
uniform float uPull;
out vec2 vUv;
out vec4 vColor;
void main() {
  vUv = aUv;
  vColor = aColor;
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
  // Like sprites, an upright effect takes the depth of the spot it is anchored to, pulled towards the camera
  // by at least its own size, so neither the ground nor its target cuts it. A flat one keeps its own depth.
  if (uPull >= 0.0) {
    vec4 anchor = uViewProjection * vec4(uAnchor + uTowardsEye * uPull, 1.0);
    gl_Position.z = (anchor.z / anchor.w) * gl_Position.w;
  }
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D uTexture;
uniform float uDiscardBlack;
uniform float uSharp;
out vec4 outColor;
void main() {
  // A picture turned inside its square (the ground cast circle) reaches past its edges at the corners.
  if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) discard;
  vec4 tex;
  if (uSharp > 0.5) {
    // A sprite keeps crisp pixels when drawn larger, as characters do (sprites.mjs).
    vec2 size = vec2(textureSize(uTexture, 0));
    vec2 texel = vUv * size;
    vec2 seam = floor(texel + 0.5);
    vec2 uv = (seam + clamp((texel - seam) / max(fwidth(texel), vec2(0.0001)), -0.5, 0.5)) / size;
    tex = textureGrad(uTexture, uv, dFdx(vUv), dFdy(vUv));
  } else tex = texture(uTexture, vUv);
  outColor = tex * vColor;
  if (outColor.a < 0.004) discard;
  if (uDiscardBlack > 0.5 && tex.r < 0.008 && tex.g < 0.008 && tex.b < 0.008) discard;
}`

// Direct3D blend factors as STR files name them.
const blendFactor = (gl, value) => ({
  1: gl.ZERO, 2: gl.ONE, 3: gl.SRC_COLOR, 4: gl.ONE_MINUS_SRC_COLOR, 5: gl.SRC_ALPHA, 6: gl.ONE_MINUS_SRC_ALPHA,
  7: gl.DST_ALPHA, 8: gl.ONE_MINUS_DST_ALPHA, 9: gl.DST_COLOR, 10: gl.ONE_MINUS_DST_COLOR, 11: gl.SRC_ALPHA_SATURATE,
  12: gl.SRC_ALPHA, 13: gl.ONE_MINUS_SRC_ALPHA,
}[value] ?? gl.ONE)

const turn = Math.PI * 2 / 1024
const arrowSprite = "data/sprite/npc/skel_archer_arrow"
const falconSprite = "data/sprite/\uC774\uD329\uD2B8/\uB9E4"
// How many quads go to the graphics card in one piece.
const quadsPerUpload = 1024
// A corner: its position, its place on the picture and its colour.
const floatsPerCorner = 9

const quadCorners = [0, 1, 2, 2, 1, 3]

export class EffectRenderer {
  #gl
  #program
  #vertexArray
  #buffer
  #scratch = new Float32Array(quadsPerUpload * 6 * floatsPerCorner)
  // The Options window's "Crisp sprites" (display.mjs). Only quads marked `sharp` follow it.
  sharp = true

  constructor(gl) {
    this.#gl = gl
    this.#program = createProgram(gl, vertexSource, fragmentSource, "effects")
    this.#vertexArray = gl.createVertexArray()
    gl.bindVertexArray(this.#vertexArray)
    this.#buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer)
    gl.bufferData(gl.ARRAY_BUFFER, this.#scratch.byteLength, gl.DYNAMIC_DRAW)
    const { program } = this.#program
    for (const [name, size, offset] of [["aPosition", 3, 0], ["aUv", 2, 12], ["aColor", 4, 20]]) {
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, floatsPerCorner * 4, offset)
    }
    gl.bindVertexArray(null)
  }

  // `quads`: { texture, corners: [x,y,z]*4 (top left, top right, bottom left, bottom right), color: rgba 0..1,
  // blend: [src, dst] as Direct3D factors, anchor: [x,y,z], flat: lies in the world as it is (no pull
  // towards the camera), uv: [left, right] the part of the texture's width it shows (all of it unless given),
  // uvs: [u, v] for each corner in the same order as `corners`, in place of `uv`, sharp: a sprite's pixels, kept crisp,
  // pull: how many cells nearer to the camera than its anchor it counts as, by its size unless given }.
  // Flat quads that follow each other with the same texture and blending are drawn together, whatever their colours: a ring
  // of forty pieces is one call, not forty, and so are forty specks that fade at their own pace. All of them go to the
  // graphics card in one piece, as sprites do (sprites.mjs).
  draw(camera, quads) {
    if (!quads.length) return
    const gl = this.#gl
    const { program, uniforms } = this.#program
    gl.useProgram(program)
    gl.uniformMatrix4fv(uniforms.uViewProjection, false, camera.viewProjection)
    gl.uniform1i(uniforms.uTexture, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindVertexArray(this.#vertexArray)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer)
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    const tx = camera.eye[0] - camera.target[0]
    const ty = camera.eye[1] - camera.target[1]
    const tz = camera.eye[2] - camera.target[2]
    const length = Math.hypot(tx, ty, tz) || 1
    gl.uniform3f(uniforms.uTowardsEye, tx / length, ty / length, tz / length)
    const scratch = this.#scratch
    const alike = (a, b) => a.flat && b.flat && Boolean(a.discardBlack) === Boolean(b.discardBlack)
      && Boolean(a.sharp) === Boolean(b.sharp) && a.texture === b.texture && a.blend[0] === b.blend[0] && a.blend[1] === b.blend[1]
    for (let first = 0, sent = 0, sentTo = 0; first < quads.length;) {
      if (first === sentTo) {
        sent = first
        sentTo = Math.min(quads.length, first + quadsPerUpload)
        let at = 0
        for (let index = first; index < sentTo; index++) {
          const { corners, uv, uvs, color } = quads[index]
          const left = uv ? uv[0] : 0
          const right = uv ? uv[1] : 1
          // Two triangles a quad: top left, top right, bottom left; bottom left, top right, bottom right.
          for (let i = 0; i < 6; i++) {
            const corner = quadCorners[i]
            scratch[at++] = corners[corner * 3]
            scratch[at++] = corners[corner * 3 + 1]
            scratch[at++] = corners[corner * 3 + 2]
            scratch[at++] = uvs ? uvs[corner * 2] : corner % 2 ? right : left
            scratch[at++] = uvs ? uvs[corner * 2 + 1] : corner < 2 ? 0 : 1
            scratch[at++] = color[0]
            scratch[at++] = color[1]
            scratch[at++] = color[2]
            scratch[at++] = color[3]
          }
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, scratch, 0, at)
      }
      const quad = quads[first]
      let count = 1
      while (first + count < sentTo && alike(quad, quads[first + count])) count++
      gl.blendFunc(blendFactor(gl, quad.blend[0]), blendFactor(gl, quad.blend[1]))
      gl.uniform1f(uniforms.uDiscardBlack, quad.discardBlack ? 1 : 0)
      gl.uniform1f(uniforms.uSharp, this.sharp && quad.sharp ? 1 : 0)
      gl.uniform3fv(uniforms.uAnchor, quad.anchor)
      let extent = 0
      if (!quad.flat && quad.pull === undefined) {
        const ax = quad.anchor[0]
        const ay = quad.anchor[1]
        const az = quad.anchor[2]
        const c = quad.corners
        for (let corner = 0; corner < 4; corner++) {
          const o = corner * 3
          const dist = Math.hypot(c[o] - ax, c[o + 1] - ay, c[o + 2] - az)
          if (dist > extent) extent = dist
        }
      }
      gl.uniform1f(uniforms.uPull, quad.flat ? -1 : quad.pull ?? 1.5 + extent)
      gl.bindTexture(gl.TEXTURE_2D, quad.texture)
      gl.drawArrays(gl.TRIANGLES, (first - sent) * 6, count * 6)
      first += count
    }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
  }
}

// Corners for an STR layer, in world space: facing the camera, or (`flat`) lying on the ground with the
// picture's top to the north.
function strCorners(state, origin, camera, scale, flat = false, drop = 0.5) {
  const view = camera.view
  const right = flat ? [1, 0, 0] : [view[0], view[4], view[8]]
  const up = flat ? [0, 0, -1] : [view[1], view[5], view[9]]
  const angle = state.angle * turn
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const px = state.position[0] - 320
  const py = state.position[1] - 320
  // STR files are drawn 0.5 cells lower along camera-up, unless `drop` says otherwise.
  const verticalBase = flat ? 0 : drop
  const corner = index => {
    const x = state.xy[index]
    const y = state.xy[index + 4]
    const sx = (px + x * cos - y * sin) * scale
    const sy = (py + x * sin + y * cos) * scale
    // A flat one is lifted a hair off the ground, so the ground does not show through it in stripes.
    return origin.map((value, axis) => value + right[axis] * sx - up[axis] * (sy + verticalBase) + (flat && axis === 1 ? 0.04 : 0))
  }
  // The file goes clockwise from the top left; the strip wants top left, top right, bottom left, bottom right.
  return [...corner(0), ...corner(1), ...corner(3), ...corner(2)]
}

// A point beside another as the camera sees it: `x` to the right and `y` up, in world units.
const beside = (point, { view }, x, y) => [0, 1, 2].map(axis => point[axis] + view[axis * 4] * x + view[axis * 4 + 1] * y)
const lifted = (point, camera, y) => beside(point, camera, 0, y)

// The outline of a ground cell: a soft square frame with stronger corners.
function paintCell(context, size) {
  context.clearRect(0, 0, size, size)
  context.strokeStyle = "rgba(255, 255, 255, 0.55)"
  context.lineWidth = size / 16
  context.strokeRect(size / 12, size / 12, size - size / 6, size - size / 6)
  context.fillStyle = "rgba(255, 255, 255, 0.16)"
  context.fillRect(size / 12, size / 12, size - size / 6, size - size / 6)
  context.strokeStyle = "white"
  context.lineWidth = size / 10
  const arm = size / 4
  const inset = size / 12
  for (const [x, y, dx, dy] of [[inset, inset, 1, 1], [size - inset, inset, -1, 1], [inset, size - inset, 1, -1], [size - inset, size - inset, -1, -1]]) {
    context.beginPath()
    context.moveTo(x + dx * arm, y)
    context.lineTo(x, y)
    context.lineTo(x, y + dy * arm)
    context.stroke()
  }
}

// A clean 1x1 ground-field tile (Volcano, Deluge, Violent Gale, Land Protector, Gravitation Field, Evil Land):
// soft translucent fill with a crisp beveled cell frame and subtle inner diamond so multi-cell fields tile
// seamlessly underfoot without overlapping or blowing out into a bright blob.
function paintFieldTile(context, size) {
  context.clearRect(0, 0, size, size)
  const inset = size * 0.055
  const span = size - inset * 2
  const c = size / 2
  const fill = context.createRadialGradient(c, c, size * 0.08, c, c, size * 0.62)
  fill.addColorStop(0, "rgba(255, 255, 255, 0.24)")
  fill.addColorStop(0.72, "rgba(255, 255, 255, 0.34)")
  fill.addColorStop(1, "rgba(255, 255, 255, 0.52)")
  context.fillStyle = fill
  context.fillRect(inset, inset, span, span)
  context.strokeStyle = "rgba(255, 255, 255, 0.85)"
  context.lineWidth = Math.max(2, size * 0.032)
  context.strokeRect(inset, inset, span, span)
  context.strokeStyle = "rgba(255, 255, 255, 0.42)"
  context.lineWidth = Math.max(1.5, size * 0.018)
  const r = size * 0.33
  context.beginPath()
  context.moveTo(c, c - r)
  context.lineTo(c + r, c)
  context.lineTo(c, c + r)
  context.lineTo(c - r, c)
  context.closePath()
  context.stroke()
}

// Textures Bifrost draws itself, white so that a colour tints them.
function makeTexture(gl, size, paint) {
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext("2d")
  paint(context, size)
  const { data } = context.getImageData(0, 0, size, size)
  return textureFromRgba(gl, new Uint8Array(data.buffer), size, size, { repeat: false })
}

// Words in white with a dark edge, as large as they need: { texture, aspect }, where `aspect` is the width over the height.
function wordsTexture(gl, words) {
  const high = 64
  const canvas = new OffscreenCanvas(1, high)
  const context = canvas.getContext("2d")
  const font = `italic 700 42px "Comic Sans MS", "Segoe Print", cursive`
  context.font = font
  // Setting the width empties the canvas and forgets the font.
  const wide = canvas.width = Math.min(2048, Math.ceil(context.measureText(words).width) + 24)
  Object.assign(context, { font, textAlign: "center", textBaseline: "middle", lineJoin: "round", lineWidth: 7, strokeStyle: "rgba(20, 16, 24, 0.85)", fillStyle: "white" })
  context.strokeText(words, wide / 2, high / 2)
  context.fillText(words, wide / 2, high / 2)
  const { data } = context.getImageData(0, 0, wide, high)
  return { texture: textureFromRgba(gl, new Uint8Array(data.buffer), wide, high, { repeat: false }), aspect: wide / high }
}

function paintCircle(context, size) {
  const c = size / 2
  context.translate(c, c)
  context.strokeStyle = "white"
  context.shadowColor = "white"
  context.shadowBlur = size * 0.02
  const ring = (radius, width) => {
    context.lineWidth = width
    context.beginPath()
    context.arc(0, 0, radius, 0, Math.PI * 2)
    context.stroke()
  }
  ring(c * 0.92, size * 0.018)
  ring(c * 0.8, size * 0.008)
  ring(c * 0.46, size * 0.012)
  // Rune-like marks between the outer rings, and a six-pointed star inside.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2
    context.save()
    context.rotate(a)
    context.lineWidth = size * 0.008
    context.beginPath()
    if (i % 2) {
      context.moveTo(c * 0.83, -size * 0.012)
      context.lineTo(c * 0.89, size * 0.012)
    } else {
      context.arc(c * 0.86, 0, size * 0.012, 0, Math.PI * 2)
    }
    context.stroke()
    context.restore()
  }
  context.lineWidth = size * 0.01
  for (const offset of [0, Math.PI / 3]) {
    context.beginPath()
    for (let i = 0; i <= 3; i++) {
      const a = offset + (i / 3) * Math.PI * 2 - Math.PI / 2
      const x = Math.cos(a) * c * 0.78
      const y = Math.sin(a) * c * 0.78
      if (i) context.lineTo(x, y)
      else context.moveTo(x, y)
    }
    context.stroke()
  }
}

function paintGlow(context, size) {
  const c = size / 2
  const gradient = context.createRadialGradient(c, c, 0, c, c, c)
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.25, "rgba(255,255,255,0.55)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
}

// A Monk/Champion Spirit Sphere: crisp 3D-shaded azure crystal orb with deep cobalt rim and white specular
// highlight, rendered with standard alpha blending so it stays vivid blue even on bright Prontera stone.
function paintSpiritSphere(context, size) {
  const c = size / 2
  // Subtle blue aura outside the orb.
  const halo = context.createRadialGradient(c, c, c * 0.45, c, c, c * 0.96)
  halo.addColorStop(0, "rgba(45, 135, 255, 0.55)")
  halo.addColorStop(0.6, "rgba(65, 165, 255, 0.22)")
  halo.addColorStop(1, "rgba(65, 165, 255, 0)")
  context.fillStyle = halo
  context.beginPath()
  context.arc(c, c, c * 0.96, 0, Math.PI * 2)
  context.fill()
  // Shaded 3D glass sphere body (off-center highlight for spherical depth).
  const r = c * 0.62
  const body = context.createRadialGradient(c - r * 0.28, c - r * 0.28, r * 0.08, c, c, r)
  body.addColorStop(0, "rgba(255, 255, 255, 0.98)")
  body.addColorStop(0.28, "rgba(155, 232, 255, 0.95)")
  body.addColorStop(0.68, "rgba(42, 134, 245, 0.94)")
  body.addColorStop(1, "rgba(18, 66, 175, 0.96)")
  context.fillStyle = body
  context.beginPath()
  context.arc(c, c, r, 0, Math.PI * 2)
  context.fill()
  // Crisp rim & bright specular glint.
  context.strokeStyle = "rgba(180, 235, 255, 0.85)"
  context.lineWidth = Math.max(1.5, size * 0.03)
  context.stroke()
  context.fillStyle = "rgba(255, 255, 255, 0.95)"
  context.beginPath()
  context.arc(c - r * 0.3, c - r * 0.32, r * 0.2, 0, Math.PI * 2)
  context.fill()
}

// A Gunslinger golden coin: shaded metallic gold disc with specular shine.
function paintCoinSphere(context, size) {
  const c = size / 2
  const r = c * 0.62
  const body = context.createRadialGradient(c - r * 0.28, c - r * 0.28, r * 0.08, c, c, r)
  body.addColorStop(0, "rgba(255, 252, 215, 0.98)")
  body.addColorStop(0.35, "rgba(255, 212, 72, 0.96)")
  body.addColorStop(0.75, "rgba(210, 138, 18, 0.96)")
  body.addColorStop(1, "rgba(130, 74, 6, 0.98)")
  context.fillStyle = body
  context.beginPath()
  context.arc(c, c, r, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = "rgba(255, 240, 160, 0.9)"
  context.lineWidth = Math.max(1.5, size * 0.035)
  context.stroke()
}

// Neutral grayscale 3D orb tinted per Ninja charm element.
function paintCharmSphere(context, size) {
  const c = size / 2
  const r = c * 0.62
  const body = context.createRadialGradient(c - r * 0.25, c - r * 0.25, r * 0.08, c, c, r)
  body.addColorStop(0, "rgba(255, 255, 255, 0.98)")
  body.addColorStop(0.4, "rgba(220, 220, 220, 0.94)")
  body.addColorStop(1, "rgba(90, 90, 90, 0.96)")
  context.fillStyle = body
  context.beginPath()
  context.arc(c, c, r, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = "rgba(255, 255, 255, 0.8)"
  context.lineWidth = Math.max(1.5, size * 0.03)
  context.stroke()
}

// The ring under what can be acted on: four arcs with gaps between them, like the marks of a target.
function paintRing(context, size) {
  const c = size / 2
  context.strokeStyle = "white"
  context.lineCap = "round"
  context.shadowColor = "white"
  context.shadowBlur = size * 0.04
  context.lineWidth = size * 0.075
  for (let quarter = 0; quarter < 4; quarter++) {
    const from = quarter * (Math.PI / 2) + 0.3
    context.beginPath()
    context.arc(c, c, c * 0.8, from, from + Math.PI / 2 - 0.6)
    context.stroke()
  }
  context.shadowBlur = 0
  context.globalAlpha = 0.35
  context.lineWidth = size * 0.02
  context.beginPath()
  context.arc(c, c, c * 0.62, 0, Math.PI * 2)
  context.stroke()
}

// The shadow under a character: dark in the middle, fading out to nothing at its rim.
function paintShadow(context, size) {
  const c = size / 2
  const gradient = context.createRadialGradient(c, c, 0, c, c, c)
  gradient.addColorStop(0, "rgba(255,255,255,1)")
  gradient.addColorStop(0.55, "rgba(255,255,255,0.9)")
  gradient.addColorStop(0.8, "rgba(255,255,255,0.4)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
}

// The light of a warp portal: slanting streaks that fade towards the top. Its left side continues its
// right, so that copies of it side by side make one band that winds upwards.
function paintSwirl(context, size) {
  context.clearRect(0, 0, size, size)
  context.lineCap = "round"
  context.shadowColor = "white"
  context.shadowBlur = size * 0.07
  for (const [offset, width, strength] of [[0.05, 0.13, 0.9], [0.4, 0.07, 0.6], [0.7, 0.1, 0.75]]) {
    context.strokeStyle = `rgba(255, 255, 255, ${strength})`
    context.lineWidth = size * width
    // The same streak one picture to the left and to the right, for the parts that cross the sides.
    for (const shift of [-1, 0, 1]) {
      context.beginPath()
      context.moveTo((offset + shift) * size, size)
      context.lineTo((offset + shift + 0.5) * size, 0)
      context.stroke()
    }
  }
  context.shadowBlur = 0
  const fade = context.createLinearGradient(0, 0, 0, size)
  fade.addColorStop(0, "rgba(0,0,0,1)")
  fade.addColorStop(0.75, "rgba(0,0,0,0.15)")
  fade.addColorStop(1, "rgba(0,0,0,0)")
  context.globalCompositeOperation = "destination-out"
  context.fillStyle = fade
  context.fillRect(0, 0, size, size)
}

// A warp portal, as the game builds it: cones of light from its ring picture (effect/ring_blue.tga), wider
// at the top than at the ground. A cone starts wide and draws in to nothing over four seconds, rising to
// its full height half way and sinking again, and comes and goes softly. Four follow each other a second
// apart, in two sizes, so the portal is rings of blue light for ever running in to its middle. Small
// lights (effect/pok1.tga) rise round it. The sizes are in cells. The game adds the light to the picture;
// here it is laid over it, see-through, so that the rings are blue on pale paving too, where light added
// to what is nearly white already cannot be seen.
const portalCones = [{ foot: 2, top: 3.3 }, { foot: 1.9, top: 3.2 }]
const portalCone = { height: 1.1, lasts: 4000, apart: 1000, waves: 4, strength: 0.4, color: [0.5, 0.5, 1], sides: 20 }
const portalSparks = { count: 5, lasts: 1000, apart: 300, reach: 1.5, rise: 2, size: 0.42, color: [0.78, 0.9, 1] }
// A portal further from the middle of the picture than this, in cells, is not drawn.
const portalSight = 45

// A number between 0 and 1 that is always the same for the same two whole numbers.
const scatter = (a, b) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return value - Math.floor(value)
}

function paintBeam(context, size) {
  const gradient = context.createLinearGradient(0, 0, size, 0)
  gradient.addColorStop(0, "rgba(255,255,255,0)")
  gradient.addColorStop(0.5, "rgba(255,255,255,1)")
  gradient.addColorStop(1, "rgba(255,255,255,0)")
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const fade = context.createLinearGradient(0, 0, 0, size)
  fade.addColorStop(0, "rgba(0,0,0,1)")
  fade.addColorStop(0.2, "rgba(0,0,0,0)")
  context.globalCompositeOperation = "destination-out"
  context.fillStyle = fade
  context.fillRect(0, 0, size, size)
}

// Colours of the casting circle by the skill's element.
export const elementColors = {
  neutral: [0.75, 0.85, 1], fire: [1, 0.45, 0.2], water: [0.35, 0.65, 1], wind: [1, 0.95, 0.4], earth: [0.85, 0.65, 0.35],
  holy: [1, 1, 0.85], shadow: [0.7, 0.4, 1], ghost: [0.75, 0.55, 1], poison: [0.55, 1, 0.45], undead: [0.6, 0.45, 0.7],
}

// The elements in the order the game numbers them (a cast packet's `property`).
export const elementNames = ["neutral", "water", "earth", "fire", "wind", "poison", "holy", "shadow", "ghost", "undead"]

// The light that rises round a caster for as long as a cast lasts, by the spell's element: the game's
// EF_BEGINSPELL, EF_BEGINSPELL2 to 7 and EF_DARKCASTING. Each layer is an open cylinder from one of the
// game's ring pictures. Sizes are in cells (a radius at the foot and at the top, and a height); `grow` is
// what opens up during the first second: the height ("height") or the top ("top"). `add` blends by adding
// light. Every layer fades in over the first quarter of the cast and out over the last.
const auraLayer = (texture, color, alpha, grow, height, bottom, top, { spin = true, add = true } = {}) => ({ texture, color, alpha, grow, height, bottom, top, spin, add })
const flaring = (texture, color) => [{ texture, color, flares: true }]
const columned = (texture, color, alphas, heights, bottoms = [1, 1, 1], tops = [1, 1.3, 4], options) => [
  auraLayer(texture, color, alphas[0], "height", heights[0], bottoms[0], tops[0], options),
  auraLayer(texture, color, alphas[1], "height", heights[1], bottoms[1], tops[1], options),
  auraLayer(texture, color, alphas[2], "top", heights[2], bottoms[2], tops[2], options),
]
export const castAuras = {
  // The original client takes a third of the blue out of this light: on dark ground it adds about a third as much blue as red.
  neutral: flaring("ring_yellow.tga", [1, 1, 2 / 3]),
  water: columned("ring_blue.tga", [0.5, 0.5, 1], [0.2, 0.2, 0.6], [30, 1, 3]),
  // The game lays the earth aura over the scene rather than adding light, but at full strength under
  // Bifrost's glow that turns into a white blob, so it adds light like the others.
  earth: columned("ring_yellow.tga", [1, 1, 1], [0.5, 1, 1], [30, 3, 3], [1, 1.1, 1], [1, 1.2, 4]),
  fire: columned("ring_red.tga", [1, 0.4, 0.4], [0.3, 0.7, 0.7], [30, 2, 3]),
  wind: columned("ring_white.tga", [0.6, 1, 0.6], [0.3, 0.6, 0.6], [30, 2, 3]),
  poison: columned("ring_purple.tga", [0.8, 0.8, 0.8], [0.3, 0.7, 0.7], [30, 3, 3]),
  holy: flaring("ring_white.tga", [1, 1, 1]),
  shadow: flaring("ring_black.tga", [1, 1, 1]),
  ghost: flaring("ring_white.tga", [1, 1, 1]),
  undead: flaring("ring_black.tga", [1, 1, 1]),
}

// The light of a spell without an element or with holy: eight cones of light that start almost upright and lean outwards by a degree
// a tick (60 a second), as in the original client. Each brightens for 8 ticks, fades for 27 and starts again. They come in two
// sets of four, and a short cast starts the four of a set 5 ticks apart. `ticks` is how long the cast has shown and `total` how long
// it shows in all: none starts again in the last 30. Gives each cone's foot, lean (degrees), height along its side and strength.
export const flareTicks = 1000 / 60
export function flareCones(ticks, total) {
  const cones = []
  for (const extra of [45, 25]) {
    for (let index = 0; index < 4; index++) {
      const short = total <= 60
      const lived = ticks - (short ? index * 5 : 0)
      if (lived < 0) continue
      // The first run of a long cast is already bright and only fades.
      const first = short ? 1 : Math.ceil((extra + 135 - index * 45) / 3)
      const turn = (index + 2) * 90 % 360, height = 4 - index * 0.2
      if (lived < first) {
        cones.push({ foot: 0.82 + 0.014 * lived, lean: 10 + lived, height, turn, seen: short ? 0 : (extra + 135 - index * 45 - 3 * lived) / 255 })
        continue
      }
      const run = (lived - first) % 35
      if (lived - run > total - 30) continue
      cones.push({ foot: 0.674 + 0.014 * run, lean: 16 + run, height, turn, seen: (run < 8 ? run * 10 : Math.max(0, 80 - (run - 8) * 3)) / 255 })
    }
  }
  return cones
}

// The effect files that the install has a simpler one for, as the original client pairs them (the `min` of
// roBrowserLegacy's EffectTable.js). Those of later jobs are left out.
export const simpleFilms = {
  maemor: "memor_min", angelus: "jong_mini", cure: "cure_min", gloria: "gloria_min", magnificat: "magnificat_min", resurrection: "resurrection_min",
  lexaeterna: "lexaeterna_min", suffragium: "suffragium_min", stormgust: "storm_min", weaponperfection: "weaponperfection_min", maximizepower: "maximize_min", kyrie: "kyrie_min",
}

export class Effects {
  // The effect files of a map that have arrived, by their download.
  #films = new WeakMap()
  constructor(gl, assets) {
    this.gl = gl
    this.assets = assets
    this.files = new Map()
    this.textures = new Map()
    this.playing = []
    this.pings = []
    // The Options window's "Effects clarity" (display.mjs), set by the scene.
    this.clarity = undefined
    // The original client's /mineffect (client/toggles.mjs): the install's simpler films, where it has one.
    this.simple = false
    this.cursor = undefined
    // The cells a skill aimed at the ground would reach (their corners), and the cells that skills being
    // cast on a spot will reach.
    this.area = undefined
    this.effectSprites = new Map()
    this.portals = []
    this.#paint()
  }

  // The shader and the pictures the effects paint themselves.
  #paint() {
    const { gl } = this
    this.renderer = new EffectRenderer(gl)
    this.cell = makeTexture(gl, 64, paintCell)
    this.fieldTile = makeTexture(gl, 128, paintFieldTile)
    this.circle = makeTexture(gl, 256, paintCircle)
    this.glow = makeTexture(gl, 64, paintGlow)
    this.spiritSphere = makeTexture(gl, 64, paintSpiritSphere)
    this.coinSphere = makeTexture(gl, 64, paintCoinSphere)
    this.charmSphere = makeTexture(gl, 64, paintCharmSphere)
    this.beam = makeTexture(gl, 64, paintBeam)
    this.shadow = makeTexture(gl, 64, paintShadow)
    this.swirl = makeTexture(gl, 128, paintSwirl)
    this.ring = makeTexture(gl, 128, paintRing)
    this.solid = textureFromRgba(gl, new Uint8Array([255, 255, 255, 255]), 1, 1, { repeat: false })
  }

  // Makes everything on the graphics card again after the browser lost and restored it. What is playing goes on.
  restore() {
    const { sharp } = this.renderer
    this.#paint()
    this.renderer.sharp = sharp
    this.files.clear()
    this.textures.clear()
    this.effectSprites.clear()
    for (const effect of this.playing) {
      if (effect.kind === "str") this.#ready(effect)
      else if (effect.kind === "writing") effect.paint()
    }
  }

  #ready(effect) {
    effect.loaded = undefined
    this.#load(effect.name).then(loaded => {
      if (loaded) effect.loaded = loaded
      else effect.done = true
    })
  }

  // An STR file and its textures, loaded once. Resolves to undefined when the game files lack it or it cannot be read.
  // Whatever failed to arrive, the file or one of its textures, is asked for again when the effect plays later.
  #load(name) {
    if (!this.files.has(name)) {
      const path = `data/texture/effect/${name}.str`
      const folder = path.slice(0, path.lastIndexOf("/") + 1)
      const again = () => { retryLater(this.files, name) }
      this.files.set(name, this.assets.bytes(path).then(async bytes => {
        if (!bytes) return undefined
        let str
        try {
          str = parseStr(bytes)
        } catch (error) {
          console.warn(`Skipped effect ${name}: ${error.message}`)
          return undefined
        }
        const textures = await Promise.all(str.layers.map(layer => Promise.all(layer.textures.map(file => this.#texture(folder + file).pending.catch(again)))))
        return { str, textures }
      }).catch(error => {
        console.warn(`Could not load effect ${name}: ${error.message}`)
        again()
        return undefined
      }))
    }
    return this.files.get(name)
  }

  // A texture of the game, loaded once: { pending, texture: undefined until it is there, and for good when the game files
  // lack it }. `pending` fails when it could not be loaded.
  #texture(path) {
    const key = path.toLowerCase()
    let kept = this.textures.get(key)
    if (!kept) {
      this.textures.set(key, kept = { pending: undefined, texture: undefined })
      kept.pending = this.assets.image(key).then(image => (kept.texture = image && textureFromRgba(this.gl, image.rgba, image.width, image.height, { repeat: false })))
      kept.pending.catch(() => retryLater(this.textures, key))
    }
    return kept
  }

  // Plays the game effect `name` at `at()` (a function giving the world anchor each frame, so it follows a
  // moving target). `loop` keeps it going until `stop()` is called on the returned handle.
  // `flat` lays it on the ground instead of standing it up to face the camera. `drop` is how many cells lower than its
  // file says it is drawn.
  /**
   * @param {string} name
   * @param {any} at
   * @param {{ start?: number, loop?: boolean, scale?: number, delay?: number, flat?: boolean, drop?: number }} [options]
   */
  play(name, at, { start = performance.now(), loop = false, scale = 1, delay = 0, flat = false, drop } = {}) {
    const effect = { kind: "str", name: (this.simple && simpleFilms[name]) || name, at, start: start + delay, loop, scale, flat, drop, loaded: undefined, done: false }
    this.#ready(effect)
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // A built-in authentic RO 3D skill effect (Asura Strike horizontal kanji, EF_BEGINSPELL cast aura,
  // Fury 4-wave golden cylinders, Steel Body, Blessing, Increase/Decrease AGI, Heal, Magnum Break, Bolts, Projectiles).
  /**
   * @param {string} name
   * @param {any} at
   * @param {{ start?: number, delay?: number, to?: any, count?: number, duration?: number, element?: string, ground?: any,
   *   appearance?: any, seen?: any, frameMs?: number, onLand?: (now: number) => void, facing?: number }} [options]
   */
  playBuiltin(name, at, { start = performance.now(), delay = 0, to, count = 1, duration = 0, element = "neutral", ground, appearance, seen, frameMs, onLand, facing = 0 } = {}) {
    const effect = { kind: "builtin", name, at, to, start: start + delay, count: Math.max(1, count), duration, element, ground, appearance, seen, frameMs, onLand, facing, landed: [], done: false }
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // Loads an effect texture from data/texture/effect/<file> and returns it once ready (undefined while loading).
  #effectTex(file) {
    return this.#texture(`data/texture/effect/${file}`).texture
  }

  // The same for the effects of a map (map-effects.mjs). A name that begins with / is one of data/texture/ itself.
  picture(file) {
    return file.startsWith("/") ? this.#texture(`data/texture${file}`).texture : this.#effectTex(file)
  }

  // One picture of an effect sprite for the effects of a map, added to `quads`. It stands in the world at its own depth, so
  // a wall in front of it hides it.
  sprite(quads, name, at, camera, { frame, action = 0, scale = 1, alpha = 1, angle = 0, plain = false }) {
    this.#emitEffectSprite(quads, name, at, camera, 0, scale, [1, 1, 1, alpha], { action, frame, rotation: angle, normal: true, flat: true, evenly: plain })
  }

  // An effect file `age` milliseconds after it began, for the effects of a map. It stands at the depth of its place and goes no
  // lower than its file says; once it is over, or while it loads, it draws nothing.
  film(quads, name, at, camera, age) {
    const loaded = this.readyFilm(name)
    if (loaded) this.#strQuads({ loaded, start: 0, loop: false, scale: 1, flat: false, drop: 0, pull: 0, done: false }, at, camera, age, quads)
  }

  readyFilm(name) {
    const pending = this.#load(name)
    if (!this.#films.has(pending)) {
      this.#films.set(pending, undefined)
      pending.then(loaded => this.#films.set(pending, loaded))
    }
    return this.#films.get(pending)
  }

  // One run through an action of an effect sprite ("sprite:<name>", or "sprite:<name>:<action>" for another action
  // than the first), standing where `origin` is (a character's feet: the sprite's own offsets lift it onto the
  // body). A sprite the game lacks ends the effect after a while.
  #spriteOnce(effect, origin, camera, age, quads) {
    const [name, action = 0] = effect.name.slice("sprite:".length).split(":")
    const act = this.effectSprites.get(`data/sprite/\uC774\uD329\uD2B8/${name}`)?.act.actions[action]
    const interval = act?.interval || 100
    const frameMs = effect.frameMs ?? interval
    // The original client goes on to the next picture before it draws the first time, so an item's sprite starts with its
    // second one.
    const shown = effect.frameMs ? age + frameMs : age
    if (shown >= (act ? act.frames.length * frameMs : 3000) || effect.frameMs && effect.duration && age >= effect.duration) {
      effect.done = true
      return
    }
    // One with its own speed is drawn in plain colours, as the original client shows the hearts and wings of items.
    const plain = effect.frameMs ? { normal: true, glow: false } : {}
    this.#emitEffectSprite(quads, name, origin, camera, shown / frameMs * interval, 1, [1, 1, 1, 1], { action: Number(action), ...plain })
  }

  // An emotion over a head (client/emotions.mjs): one run through action N of the game's emotion sprite, drawn
  // as the original client attaches it, at the top of the character with the sprite's own offsets, in plain
  // (not glowing) colours. `origin` is the head point the scene gives, so it follows a character that walks.
  #emotionOnce(effect, origin, camera, age, quads) {
    const action = Number(effect.name.slice("emotion:".length))
    const act = this.effectSprites.get(`data/sprite/\uC774\uD329\uD2B8/emotion`)?.act.actions[action]
    if (act ? age >= act.frames.length * (act.interval || 100) : age > 3000) {
      effect.done = true
      return
    }
    this.#emitEffectSprite(quads, "emotion", origin, camera, age, 1, [1, 1, 1, 1], { action, normal: true, glow: false })
  }

  // A picture that stays over someone's head for as long as an ailment lasts, as the original client draws it:
  // "status:<sprite>" loops the first action of one of the game's effect sprites (status-stun, status-sleep,
  // status-curse), and "status:emotion:<action>" plays an emotion once and holds its fullest frame, before it would
  // fade (the "..." fills in three dots, then fades out over its last frames). Plain colours, like
  // an emotion, as see-through as `appearance.alpha` says. It ends when the scene stops it, and is not drawn while
  // `seen` says its wearer can't be seen.
  #statusLoop(effect, origin, camera, age, quads) {
    if (effect.seen && !effect.seen()) return
    const [name, action = 0] = effect.name.slice("status:".length).split(":")
    const act = name === "emotion" && this.effectSprites.get(`data/sprite/\uC774\uD329\uD2B8/emotion`)?.act.actions[action]
    act && (act.held ??= act.frames.reduce((best, frame, index, frames) => {
      const ink = f => f.layers.reduce((sum, layer) => sum + (layer.sprIndex < 0 ? 0 : layer.color[3]), 0)
      return ink(frame) >= ink(frames[best]) ? index : best
    }, 0))
    const shown = act ? Math.min(age, (act.held + 0.5) * (act.interval || 100)) : age
    const alpha = effect.appearance?.alpha ?? 1
    this.#emitEffectSprite(quads, name, origin, camera, shown, 1, [1, 1, 1, alpha], { action: Number(action), normal: true, glow: false })
  }

  // An item's picture (item/<picture>.bmp in the game's interface folder) flying from the thrower to the target, turning.
  #thrownItem(effect, origin, camera, age, quads) {
    const target = effect.to?.()
    const duration = effect.duration || 200
    if (!target || age >= duration) {
      effect.done = true
      return
    }
    const { texture } = this.#texture(`data/texture/\uC720\uC800\uC778\uD130\uD398\uC774\uC2A4/item/${effect.name.slice("thrown:".length)}.bmp`)
    if (!texture) return
    const t = age / duration
    const from = [origin[0], origin[1] + 1.05, origin[2]]
    const to = [target[0], target[1] + 1.05, target[2]]
    const at = from.map((value, axis) => value + (to[axis] - value) * t)
    this.#emitBillboard(quads, at, camera, texture, { hw: 0.3, angle: t * Math.PI * 4, blend: [5, 6], color: [1, 1, 1, 1] })
  }

  /**
   * @param {any[]} quads
   * @param {string} name
   * @param {any} at
   * @param {any} camera
   * @param {number} age
   * @param {number} scale
   * @param {number[]} color
   * @param {{ action?: number, frame?: number, rotation?: number, normal?: boolean, flat?: boolean, glow?: boolean, underfoot?: boolean, evenly?: boolean }} [options]
   */
  #emitEffectSprite(quads, name, at, camera, age, scale, color, { action = 0, frame: shown, rotation = 0, normal = false, flat = false, glow, underfoot, evenly } = {}) {
    const path = name.startsWith("data/") ? name : `data/sprite/\uC774\uD329\uD2B8/${name}`
    if (!this.effectSprites.has(path)) {
      this.effectSprites.set(path, undefined)
      loadSheet(this.gl, this.assets, path).then(sheet => this.effectSprites.set(path, sheet)).catch(() => retryLater(this.effectSprites, path))
    }
    const sheet = this.effectSprites.get(path)
    const act = sheet?.act.actions[action] ?? sheet?.act.actions[0]
    if (!act?.frames.length) return false
    const frame = act.frames[(shown ?? Math.floor(age / (act.interval || 100))) % act.frames.length]
    for (const layer of frame.layers) {
      if (layer.sprIndex < 0) continue
      const quad = layerQuad(sheet, {
        ...layer, x: layer.x * scale, y: layer.y * scale, rotation: (layer.rotation ?? 0) + rotation,
        scaleX: (layer.scaleX ?? 1) * scale, scaleY: (layer.scaleY ?? 1) * scale, ...(evenly ? { color: undefined } : {}),
      }, at, camera)
      if (!quad) continue
      const { u0, v0, u1, v1 } = quad.rect
      const [left, right] = quad.mirrored ? [u1, u0] : [u0, u1]
      // Sprite atlas pixels are premultiplied; attenuate RGB as well for additive effects.
      const fade = color[3] * quad.color[3]
      const out = {
        texture: sheet.texture, sharp: true, corners: quad.corners, anchor: at, flat, blend: [2, normal ? 6 : 2],
        color: [quad.color[0] * color[0] * fade, quad.color[1] * color[1] * fade, quad.color[2] * color[2] * fade, fade],
        uvs: [left, v1, right, v1, left, v0, right, v0],
      }
      if (glow !== undefined) out.glow = glow
      if (underfoot) out.underfoot = true
      quads.push(out)
    }
    return true
  }

  #drawArrow(quads, from, to, camera, t) {
    const center = from.map((value, axis) => value + (to[axis] - value) * t)
    const view = camera.view
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
    const angle = Math.atan2(dx * view[1] + dy * view[5] + dz * view[9], dx * view[0] + dy * view[4] + dz * view[8])
    const color = [1, 1, 1, 1]
    // The arrow art points down in its sprite, so align its long axis to the shot.
    if (!this.#emitEffectSprite(quads, arrowSprite, center, camera, 0, 1, color, { rotation: -90 - angle * 180 / Math.PI, normal: true })) {
      this.#emitBillboard(quads, center, camera, this.beam, { hw: 0.1, hh: 0.34, angle: angle + Math.PI / 2, color })
    }
  }

  falconQuads(actors, heightAt, camera, now) {
    const quads = []
    for (const actor of actors) {
      const flight = actor.falconFlight
      const active = flight && now < flight.start + 2 * flight.travel
      if ((!(actor.option & 0x0010) && !active) || actor.dead || actor.opacity(now) <= 0) continue
      const feet = actor.anchorPoint(heightAt, now)
      const home = [feet[0] - 0.42, feet[1] + 1.7, feet[2] + 0.42]
      let position = home, direction = actor.direction
      if (active) {
        const elapsed = Math.max(0, now - flight.start)
        const outward = elapsed < flight.travel
        const from = outward ? flight.from : flight.target
        const to = outward ? flight.target : home
        const t = elapsed / flight.travel - (outward ? 0 : 1)
        const fromHeight = outward ? from[1] + 1.7 : from[1] + 0.8
        const toHeight = outward ? to[1] + 0.8 : to[1]
        position = [from[0] + (to[0] - from[0]) * t, fromHeight + (toHeight - fromHeight) * t + Math.sin(t * Math.PI) * 0.9,
          from[2] + (to[2] - from[2]) * t]
        direction = (6 - Math.round(Math.atan2(from[2] - to[2], to[0] - from[0]) / (Math.PI / 4)) + 8) % 8
      }
      const action = (direction + Math.round(camera.yaw * 4 / Math.PI) + 16) % 8
      const shade = actor.concealed && actor.intravision ? 0 : 1
      const options = { action, normal: true }
      const color = [shade, shade, shade, actor.opacity(now)]
      const rebirth = actor.look?.job === 4012
      if (!rebirth || !this.#emitEffectSprite(quads, falconSprite + "2", position, camera, now, 1, color, options)) {
        this.#emitEffectSprite(quads, falconSprite, position, camera, now, 1, color, options)
      }
    }
    return quads
  }

  // The blue light of a character at the highest level (EF_LEVEL99, EF_LEVEL99_2 and EF_LEVEL99_3): a star that turns on the
  // ground, flames of light round the legs and small lights that rise past the body. The original client builds it in its
  // program from these pictures, and so does Bifrost. `feet` are the places of those who have it. The simple aura
  // (/aura, for a computer that has enough to do in a crowd) is the star alone.
  levelAuraQuads(feet, camera, now, { simple = false } = {}) {
    const quads = []
    const star = this.#effectTex("pikapika2.bmp"), flames = this.#effectTex("ring_blue.tga"), light = this.#effectTex("freezing_circle.bmp")
    for (const [index, origin] of feet.entries()) {
      if (Math.hypot(origin[0] - camera.target[0], origin[2] - camera.target[2]) > portalSight) continue
      if (star) {
        const spin = now * 0.0007, half = 1.35 + 0.08 * Math.sin(now * 0.004)
        const corner = (dx, dz) => [origin[0] + (dx * Math.cos(spin) - dz * Math.sin(spin)) * half, origin[1] + 0.06, origin[2] + (dx * Math.sin(spin) + dz * Math.cos(spin)) * half]
        quads.push({
          texture: star, anchor: origin, flat: true, blend: [5, 2], color: [0.75, 0.85, 1, 0.6],
          corners: [...corner(-1, -1), ...corner(1, -1), ...corner(-1, 1), ...corner(1, 1)],
        })
      }
      if (simple) continue
      for (const [turn, high, wide] of [[0.0011, 1.15, 0.95], [-0.0016, 0.8, 1.2]]) {
        this.#emitCylinder(quads, origin, flames, {
          bottomRadius: 0.55, topRadius: wide, height: high * (1 + 0.12 * Math.sin(now * 0.006 + high)), spin: now * turn, sides: 12, color: [0.6, 0.75, 1, 0.26],
        })
      }
      if (!light) continue
      for (let i = 0; i < 5; i++) {
        const age = now / 1900 + i / 5 + index * 0.37, life = age % 1, round = Math.floor(age)
        const angle = scatter(round, i * 7 + 1) * Math.PI * 2, away = 0.35 + scatter(round, i * 7 + 2) * 0.55
        const centre = [origin[0] + Math.cos(angle) * away, origin[1] + 0.2 + life * 2.3, origin[2] + Math.sin(angle) * away]
        this.#emitBillboard(quads, centre, camera, light, { hw: 0.2, color: [0.8, 0.9, 1, 0.8 * Math.min(1, life * 5, (1 - life) * 3)] })
      }
    }
    return quads
  }

  devotionQuads(links, actors, heightAt, camera, now) {
    const quads = []
    const view = camera.view
    for (const [id, targets] of links) {
      const caster = actors.get(id)
      if (!caster || caster.dead || caster.opacity(now) <= 0) continue
      const from = caster.anchorPoint(heightAt, now)
      from[1] += 1.3
      for (const target of targets) {
        const actor = actors.get(target)
        if (!actor || actor.dead || actor.opacity(now) <= 0) continue
        const to = actor.anchorPoint(heightAt, now)
        to[1] += 1.3
        const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
        const screenX = dx * view[0] + dy * view[4] + dz * view[8]
        const screenY = dx * view[1] + dy * view[5] + dz * view[9]
        const length = Math.hypot(screenX, screenY)
        if (length < 0.04) continue
        const offset = [0, 4, 8].map(i => (view[i + 1] * screenX - view[i] * screenY) / length * 0.065)
        quads.push({
          texture: this.#effectTex("alpha_center.tga") ?? this.solid, anchor: from, flat: true, blend: [5, 2],
          color: [0.31, 0.42, 1, 0.45],
          corners: [...from.map((n, i) => n + offset[i]), ...to.map((n, i) => n + offset[i]),
            ...from.map((n, i) => n - offset[i]), ...to.map((n, i) => n - offset[i])],
        })
      }
    }
    return quads
  }

  // The glowing circle under a caster, in the colour of the spell's element, for `duration` milliseconds.
  castCircle(at, duration, element = "neutral", { start = performance.now(), size = 2.6 } = {}) {
    const effect = { kind: "circle", at, start, duration, color: elementColors[element] ?? elementColors.neutral, size, done: false }
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // The light round a caster while a cast lasts, in the spell's element (`castAuras`).
  castAura(at, duration, element = "neutral", { start = performance.now() } = {}) {
    const layers = castAuras[element] ?? castAuras.neutral
    // Cones of light show for 56 ticks at least, however short the cast is.
    const flares = layers.some(layer => layer.flares)
    const effect = { kind: "aura", at, start, duration: Math.max(1, duration, flares ? 56 * flareTicks : 0), layers, done: false }
    this.playing.push(effect)
    const stop = () => { effect.done = true }
    return { stop, finish: flares ? () => {} : stop }
  }

  // The game's ground cast circle (magic_target.tga) on the spot a skill is being cast at: a square
  // `size` cells across that lies on the ground's slope, centred on `cell` when `size` is odd and on the
  // cell's south-west corner when it is even. The picture turns inside the square, slower the bigger it is,
  // and its strength pulses with the turn. `ground(x, y)` gives the world point of a cell corner.
  /**
   * @param {any} ground
   * @param {any} cell
   * @param {number} size
   * @param {number} duration
   * @param {{ start?: number, side?: string }} [options]
   */
  castTarget(ground, cell, size, duration, { start = performance.now(), side } = {}) {
    if (!(size > 0)) return { stop() {} }
    const first = { x: cell.x - Math.floor(size / 2), y: cell.y - Math.floor(size / 2) }
    // The scene lays it again on a new map's ground: a cast can begin before that is read.
    const lay = () => {
      effect.points = []
      for (let y = 0; y <= size; y++) for (let x = 0; x <= size; x++) effect.points.push(ground(first.x + x, first.y + y))
    }
    const effect = { kind: "target", at: () => effect.points[0], points: undefined, lay, size, start, duration, side, done: false }
    lay()
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // Words written on the ground (a Rogue's Graffiti), from west to east with their middle on `cell`, until stop() is
  // called. The game writes them in its program and no picture of it is in the install, so the hand is Bifrost's.
  // `ground(x, y)` gives the world point of a place on the map, in cells.
  writing(ground, cell, words, { start = performance.now() } = {}) {
    const effect = { kind: "writing", at: () => effect.points[0], points: undefined, picture: undefined, lay: undefined, paint: undefined, start, done: false }
    effect.lay = () => {
      // Long words are written smaller, so that they never run over more than six cells.
      const wide = Math.min(6, 0.95 * effect.picture.aspect), high = wide / effect.picture.aspect
      const parts = Math.ceil(wide)
      effect.points = []
      for (let i = 0; i <= parts; i++) for (const y of [high / 2, -high / 2]) effect.points.push(ground(cell.x + 0.5 + wide * (i / parts - 0.5), cell.y + 0.5 + y))
    }
    effect.paint = () => { effect.picture = wordsTexture(this.gl, words) }
    effect.paint()
    effect.lay()
    this.playing.push(effect)
    return {
      stop: () => {
        if (!effect.done) this.gl.deleteTexture(effect.picture.texture)
        effect.done = true
      },
    }
  }

  // The game's lock-on mark (lockon128.tga) at the feet of whoever a skill is being cast at: it closes in
  // from fifteen cells across to three, turns, and flashes red. `ground(x, z)` gives the height of the
  // ground at a world point.
  /**
   * @param {any} at
   * @param {number} duration
   * @param {{ start?: number, ground?: any }} [options]
   */
  lockOn(at, duration, { start = performance.now(), ground } = {}) {
    const effect = { kind: "lockon", at, start, duration, ground, done: false }
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // A flash on a ground cell that was clicked: `corners` are its four corners in the world.
  ping(corners, { start = performance.now(), duration = 520 } = {}) {
    this.pings.push({ corners, start, duration })
  }

  // A warp portal at `at()`, for as long as that gives a place (or until stop() is called). The game
  // builds its portal in its program, from two of its pictures; Bifrost builds the same from the same.
  portal(at, { start = performance.now() } = {}) {
    const portal = { at, start, done: false, seed: this.portals.length + 1 }
    this.portals.push(portal)
    return { stop: () => { portal.done = true } }
  }

  // The portals' light this frame. They are part of the place, like a lamp, not something that happens,
  // so they are drawn apart from the effects (and do not start the glow).
  portalQuads(camera, now) {
    const quads = []
    this.portals = this.portals.filter(portal => !portal.done)
    if (!this.portals.length) return quads
    // Until the game's pictures are there (or where an installation lacks them) Bifrost's own stand in.
    const ringTexture = this.#effectTex("ring_blue.tga") ?? this.swirl
    const sparkTexture = this.#effectTex("pok1.tga") ?? this.glow
    const view = camera.view
    const right = [view[0], view[4], view[8]]
    const up = [view[1], view[5], view[9]]
    for (const portal of this.portals) {
      const origin = portal.at()
      if (!origin) {
        portal.done = true
        continue
      }
      if (Math.hypot(origin[0] - camera.target[0], origin[2] - camera.target[2]) > portalSight) continue
      const age = now - portal.start
      for (const cone of portalCones) {
        for (let wave = 0; wave < portalCone.waves; wave++) {
          const life = ((age + wave * portalCone.apart) % portalCone.lasts) / portalCone.lasts
          const size = 1 - life
          const height = portalCone.height * (life < 0.5 ? life * 2 : (1 - life) * 2)
          const strength = portalCone.strength * Math.min(1, life * 4, (1 - life) * 4)
          if (strength <= 0.004 || size <= 0.01) continue
          const color = [...portalCone.color, strength]
          const point = (share, radius, lift) => {
            const angle = share * Math.PI * 2
            return [origin[0] + Math.sin(angle) * radius, origin[1] + 0.05 + lift, origin[2] + Math.cos(angle) * radius]
          }
          for (let side = 0; side < portalCone.sides; side++) {
            const from = side / portalCone.sides
            const to = (side + 1) / portalCone.sides
            quads.push({
              texture: ringTexture, anchor: origin, flat: true, blend: [5, 6], color, uv: [from, to],
              corners: [...point(from, cone.top * size, height), ...point(to, cone.top * size, height), ...point(from, cone.foot * size, 0), ...point(to, cone.foot * size, 0)],
            })
          }
        }
      }
      // The small lights: each rises from a spot of its own round the portal and is gone in a second.
      for (let spark = 0; spark < portalSparks.count; spark++) {
        const since = age + spark * portalSparks.apart
        const turn = Math.floor(since / portalSparks.lasts)
        const life = (since % portalSparks.lasts) / portalSparks.lasts
        const strength = Math.min(1, life * 3, (1 - life) * 3)
        const centre = [
          origin[0] + (scatter(portal.seed * 7 + spark, turn) - 0.5) * 2 * portalSparks.reach,
          origin[1] + 0.2 + life * portalSparks.rise * (0.5 + scatter(turn, portal.seed + spark)),
          origin[2] + (scatter(turn, portal.seed * 13 + spark) - 0.5) * 2 * portalSparks.reach,
        ]
        const half = portalSparks.size / 2
        const corner = (dx, dy) => centre.map((value, axis) => value + right[axis] * dx * half + up[axis] * dy * half)
        quads.push({
          texture: sparkTexture, anchor: centre, flat: true, blend: [5, 6], color: [...portalSparks.color, strength],
          corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)],
        })
      }
    }
    return quads
  }

  clear() {
    this.portals = []
    this.playing = []
    this.pings = []
    this.cursor = undefined
    this.area = undefined
  }

  // The outline of the cell under the pointer and the flashes of clicked cells, flat on the ground. They
  // are signs for the player, not light in the world, so they are drawn apart from the effects.
  marks(now) {
    const quads = []
    const centre = corners => [0, 1, 2].map(axis => (corners[axis] + corners[3 + axis] + corners[6 + axis] + corners[9 + axis]) / 4)
    // A cell drawn larger or smaller about its middle.
    const sized = (corners, scale) => {
      const middle = centre(corners)
      return corners.map((value, index) => middle[index % 3] + (value - middle[index % 3]) * scale)
    }
    if (this.cursor) {
      const pulse = 0.55 + 0.15 * Math.sin(now / 260)
      quads.push({
        texture: this.cell, anchor: centre(this.cursor.corners), flat: true, blend: [5, 6], corners: this.cursor.corners,
        color: this.cursor.walkable ? [0.55, 1, 0.7, pulse] : [1, 0.45, 0.4, pulse * 0.8],
      })
    }
    // Where an aimed skill would land, about the pointer's cell (red when out of range or line of sight is blocked).
    if (this.area) {
      const cells = Array.isArray(this.area) ? this.area : this.area.corners
      const blocked = !Array.isArray(this.area) && Boolean(this.area.blocked)
      const glow = 0.52 + 0.1 * Math.sin(now / 260)
      const color = blocked ? [1, 0.36, 0.32, glow * 0.9] : [1, 0.86, 0.32, glow]
      for (const corners of cells) {
        quads.push({ texture: this.cell, anchor: centre(corners), flat: true, blend: [5, 6], corners, color })
      }
    }
    this.pings = this.pings.filter(ping => now - ping.start < ping.duration)
    for (const ping of this.pings) {
      const age = Math.max(0, now - ping.start) / ping.duration
      quads.push({
        texture: this.cell, anchor: centre(ping.corners), flat: true, blend: [5, 2], corners: sized(ping.corners, 1 + age * 0.9),
        color: [1, 0.92, 0.55, 1 - age],
      })
    }
    return quads
  }

  // The shadow on the ground under whoever stands at `anchor`, `radius` cells out from their feet.
  // It is laid in pieces that each follow the ground: one square as wide as a big monster bends across
  // uneven ground and half of it sinks below, leaving a dark wedge. `ground(x, z)` gives the height of the
  // ground at a world point. The pieces share one colour, so that a shadow that fades is not laid out again.
  shadowQuads(anchor, radius, strength, ground) {
    const pieces = Math.max(2, Math.ceil(radius * 2))
    const points = []
    for (let j = 0; j <= pieces; j++) {
      for (let i = 0; i <= pieces; i++) {
        const x = anchor[0] + (i / pieces - 0.5) * 2 * radius
        const z = anchor[2] + (j / pieces - 0.5) * 2 * radius
        points.push([x, ground(x, z), z])
      }
    }
    const color = [0, 0, 0, strength]
    const blend = [5, 6]
    const quads = []
    for (let j = 0; j < pieces; j++) {
      for (let i = 0; i < pieces; i++) {
        const first = j * (pieces + 1) + i
        const left = i / pieces, right = (i + 1) / pieces, top = j / pieces, bottom = (j + 1) / pieces
        quads.push({
          texture: this.shadow, anchor, flat: true, blend, color,
          corners: [...points[first], ...points[first + 1], ...points[first + pieces + 1], ...points[first + pieces + 2]],
          uvs: [left, top, right, top, left, bottom, right, bottom],
        })
      }
    }
    return quads
  }

  // Everything the playing effects draw this frame. Quads with `glow: false` are signs (a cast, its
  // target) rather than light, and are kept out of the glow.
  quads(camera, now) {
    const quads = []
    this.playing = this.playing.filter(effect => !effect.done)
    // Every cast lights its caster; a party and a crowd of monsters casting at once would add up to a white
    // wall, so each aura gives way a little as more of them share the screen.
    const auras = this.playing.reduce((count, effect) => count + (effect.kind === "aura" ? 1 : 0), 0)
    this.auraShare = Math.min(1, 1.7 / Math.sqrt(Math.max(1, auras)))
    const clarity = this.clarity ?? "full"
    for (const effect of this.playing) {
      const origin = effect.at?.()
      if (!origin) {
        effect.done = true
        continue
      }
      if (now < effect.start) continue
      if (clarity === "minimal" && (effect.kind === "aura" || (effect.kind === "str" && !effect.loop))) {
        if (effect.kind === "str" && effect.loaded) {
          const frame = ((now - effect.start) * effect.loaded.str.fps) / 1000
          if (frame > effect.loaded.str.maxKey) effect.done = true
        }
        continue
      }
      if (effect.kind === "str") this.#strQuads(effect, origin, camera, now, quads)
      else if (effect.kind === "builtin") this.#builtinQuads(effect, origin, camera, now, quads)
      else if (effect.kind === "circle") this.#circleQuads(effect, origin, now, quads)
      else if (effect.kind === "aura") this.#auraQuads(effect, origin, camera, now, quads)
      else if (effect.kind === "target") this.#targetQuads(effect, now, quads)
      else if (effect.kind === "writing") this.#writingQuads(effect, quads)
      else if (effect.kind === "lockon") this.#lockOnQuads(effect, origin, now, quads)
    }
    if (clarity === "clean" && quads.length > 0) {
      // Cap additive over-exposure during dense 10v10 BG/WoE fights so spells stay readable.
      const dense = quads.length > 36
      for (const quad of quads) {
        if (quad.blend?.[1] === 2 && quad.color) {
          quad.color = [quad.color[0], quad.color[1], quad.color[2], quad.color[3] * (dense ? 0.58 : 0.78)]
          if (dense && quad.glow === undefined) quad.glow = false
        }
      }
    }
    return quads
  }

  #strQuads(effect, origin, camera, now, quads) {
    if (!effect.loaded) return
    const { str, textures } = effect.loaded
    // Continuous floating-point frame index for silky 60-144Hz interpolation instead of choppy integer steps.
    let frame = ((now - effect.start) * str.fps) / 1000
    if (frame > str.maxKey) {
      if (!effect.loop) {
        effect.done = true
        return
      }
      frame %= Math.max(1, str.maxKey)
    }
    const scale = spritePixelSize * effect.scale
    str.layers.forEach((layer, index) => {
      const state = layerState(layer, frame)
      const texture = state && textures[index][state.aniframe]
      if (!texture || state.color[3] <= 0) return
      quads.push({
        texture, corners: strCorners(state, origin, camera, scale, effect.flat, effect.drop), anchor: origin, flat: effect.flat, pull: effect.pull,
        discardBlack: true,
        color: state.color.map(value => Math.max(0, Math.min(255, value)) / 255), blend: [state.srcBlend, state.dstBlend],
      })
    })
  }

  /**
   * Helper: emits a 3D open cylinder / truncated cone (RO's classic Cylinder effect primitive).
   * @param {any[]} quads
   * @param {number[]} origin
   * @param {any} texture
   * @param {{ bottomRadius: number, topRadius: number, height: number, yOffset?: number, spin?: number, sides?: number,
   *   color?: number[], blend?: number[], discardBlack?: boolean, glow?: boolean, underfoot?: boolean,
   *   around?: any }} shape  `around` is the camera, for light that stands around a character
   */
  #emitCylinder(quads, origin, texture, { bottomRadius, topRadius, height, yOffset = 0.04, spin = 0, sides = 16, color = [1, 1, 1, 0.85], blend = [5, 2], discardBlack = true, glow, underfoot, around }) {
    if (!texture || color[3] <= 0.004) return
    const point = (share, radius, y) => {
      const angle = share * Math.PI * 2 + spin
      return [origin[0] + Math.sin(angle) * radius, origin[1] + yOffset + y, origin[2] + Math.cos(angle) * radius]
    }
    for (let s = 0; s < sides; s++) {
      const u0 = s / sides
      const u1 = (s + 1) / sides
      const part = (from, to, behind) => {
        const [low, high] = [from, to].map(share => bottomRadius + (topRadius - bottomRadius) * share)
        const out = {
          texture, anchor: origin, flat: true, blend, color, discardBlack, uvs: [u0, 1 - to, u1, 1 - to, u0, 1 - from, u1, 1 - from],
          corners: [...point(u0, high, height * to), ...point(u1, high, height * to), ...point(u0, low, height * from), ...point(u1, low, height * from)],
        }
        if (glow !== undefined) out.glow = glow
        if (behind) out.underfoot = true
        quads.push(out)
      }
      if (!around) {
        part(0, 1, underfoot)
        continue
      }
      // As in the original client, the character hides the far half and the upper part of the near one.
      const middle = (s + 0.5) / sides * Math.PI * 2 + spin
      const front = Math.sin(middle) * around.view[2] + Math.cos(middle) * around.view[10] < 0 ? 0 : Math.min(1, 2.6 / Math.max(0.01, height))
      if (front > 0) part(0, front, false)
      if (front < 1) part(front, 1, true)
    }
  }

  // The cones of light of a cast (`flareCones`), `size` times as tall.
  #emitFlares(quads, origin, camera, texture, cones, { color, share = 1, size = 1 }) {
    for (const { foot, lean, height, turn, seen } of cones) {
      const side = lean * Math.PI / 180
      this.#emitCylinder(quads, origin, texture, {
        bottomRadius: foot, topRadius: foot + height * size * Math.sin(side), height: height * size * Math.cos(side), spin: turn * Math.PI / 180,
        sides: 20, around: camera, color: [...color, seen * share], blend: [5, 2], glow: false,
      })
    }
  }

  // Thin streaks that fly outwards in all directions, 1.8 cells above the feet. Each waits 10 to 35 ticks (60 a second), shows
  // from its tenth tick on and is gone 30 ticks later.
  #emitBurst(quads, origin, streak, ticks, { count, color }) {
    if (!streak) return
    for (let index = 0; index < count; index++) {
      const lived = ticks - 10 - scatter(index, 1) * 25
      const seen = lived <= 20 ? (lived - 10) * 15 : 150 - (lived - 20) * 5
      if (lived <= 10 || seen <= 0) continue
      const heading = scatter(index, 2) * 2 * Math.PI, rise = scatter(index, 3) * 2 * Math.PI
      const point = (along, aside) => {
        const out = Math.cos(rise) * along - Math.sin(rise) * aside
        return [origin[0] + Math.cos(heading) * out, origin[1] + 1.8 + Math.sin(rise) * along + Math.cos(rise) * aside, origin[2] + Math.sin(heading) * out]
      }
      const middle = -2 + 0.6 * lived
      quads.push({
        texture: streak, anchor: origin, blend: [5, 2], discardBlack: true, glow: false, color: [...color, seen / 255],
        corners: [...point(middle + 3.36, -0.14), ...point(middle + 3.36, 0.14), ...point(middle - 3.36, -0.14), ...point(middle - 3.36, 0.14)],
      })
    }
  }

  // Four golden walls round the character, each high on one side and flat on the other. They turn, run outwards and sink. Slow ones
  // are twice as bright and last twice as long.
  #emitGoldenWaves(quads, origin, camera, ticks, slow) {
    const ring = this.#effectTex("ring_yellow.tga")
    const top = slow ? 200 : 100
    const color = [1, 1, 1, (ticks < 10 ? ticks * top / 10 : top - 2 * (ticks - 10)) / 255]
    for (let index = 0; index < 4; index++) {
      const swell = 1 + 0.15 * Math.sin((index * 90 + ticks) * Math.PI / 180)
      this.#emitWall(quads, origin, camera, ring, {
        radius: (index + 1 + (slow ? 0.1 : 0.3) * ticks) / 5, lean: Math.min(slow ? 60 : 50, 10 + ticks), turn: index / 4 + (slow ? 3 : 5) * ticks / 360,
        height: i => 5 * Math.sin(i * Math.PI / 20) * swell, color, blend: [5, 6],
      })
    }
  }

  // Sixteen sparks that leap away over the ground, each leap 0.7 times as far and high as the one before, with a thin tail.
  // `tint` gives the colour for a place on the tail (1 at the front, 0 at its end).
  #emitLeaps(quads, origin, camera, ticks, tint) {
    const texture = this.#effectTex("white02.bmp")
    if (!texture) return
    for (let index = 0; index < 16; index++) {
      const lived = ticks - Math.floor(index / 4) - scatter(index, 1) * 26
      if (lived <= 0) continue
      const strength = 125 + scatter(index, 2) * 51 - Math.max(0, lived - 35) * 5
      const heading = scatter(index, 3) * 2 * Math.PI, far = 1.2 + scatter(index, 4) * 1.6
      const at = when => {
        const leap = Math.floor(when * 8 / 180), turned = when * 8 % 180, share = 0.7 ** leap
        const out = far * (2 * (1 - share) / 0.3 + turned / 90 * share)
        return [origin[0] + Math.cos(heading) * out, origin[1] + 0.05 + far * 1.5 * share * Math.sin(turned * Math.PI / 180), origin[2] + Math.sin(heading) * out]
      }
      for (let back = 0; back < 20 && back < lived; back++) {
        const seen = strength - back * 5
        if (seen <= 0) break
        this.#emitLine(quads, at(lived - back), at(Math.max(0, lived - back - 1)), camera, texture, { half: 0.02, color: [...tint(back / 20), seen / 255] })
      }
    }
  }

  #emitLine(quads, from, to, camera, texture, { half, color, blend = [5, 2] }) {
    const { view } = camera
    const along = axis => [0, 1, 2].reduce((sum, i) => sum + (to[i] - from[i]) * view[i * 4 + axis], 0)
    const angle = Math.atan2(along(1), along(0))
    const edge = (point, side) => beside(point, camera, -Math.sin(angle) * half * side, Math.cos(angle) * half * side)
    quads.push({
      texture, anchor: from, blend, discardBlack: false, glow: false, color, uv: [0.45, 0.55],
      corners: [...edge(from, 1), ...edge(to, 1), ...edge(from, -1), ...edge(to, -1)],
    })
  }

  // Thirty-two narrow rays of light from the chest in all directions: a blue core and a yellow edge. They grow 0.6 cells a tick.
  #emitRays(quads, origin, ticks, seed) {
    const texture = this.#effectTex("alpha_center.tga")
    const seen = ticks <= 10 ? ticks * 10 : 100 - (ticks - 10) * 3
    if (!texture || seen <= 0) return
    const centre = [origin[0], origin[1] + 2.4, origin[2]], length = 0.4 + 0.6 * ticks
    for (let index = 0; index < 32; index++) {
      const around = ((index % 4) * 90 + Math.floor(index / 4) * 22) * Math.PI / 180, rolled = scatter(index, seed) * 2 * Math.PI
      const end = aside => {
        const flat = Math.cos(around + aside) * length
        return [centre[0] + Math.cos(rolled) * flat, centre[1] + Math.sin(rolled) * flat, centre[2] + Math.sin(around + aside) * length]
      }
      for (const { degrees, color } of [{ degrees: 1, color: [0, 0, 0.98] }, { degrees: 2, color: [0.98, 0.98, 0] }]) {
        const aside = degrees * Math.PI / 180
        quads.push({
          texture, anchor: origin, blend: [5, 2], discardBlack: false, glow: false, color: [...color, seen / 255],
          corners: [...end(-aside), ...end(aside), ...centre, ...centre],
        })
      }
    }
  }

  // Golden lines that run past the character, towards the target, 3 to 5 cells to either side.
  #emitSpeedLines(quads, origin, ticks, target, seed) {
    const texture = this.#effectTex("line3y.tga")
    const seen = Math.min(200, ticks * 20) - Math.max(0, ticks - 20) * 2
    if (!texture || !target || seen <= 0) return
    const length = Math.hypot(target[0] - origin[0], target[2] - origin[2]) || 1
    const [x, z] = [(target[0] - origin[0]) / length, (target[2] - origin[2]) / length]
    for (let index = 0; index < 32; index++) {
      const chance = n => scatter(index * 7 + n, seed)
      const aside = (index % 8 < 4 ? -1 : 1) * (3 + chance(1) * 2), half = 0.1 + chance(2) * 0.1
      const begin = (chance(3) * 200 + ticks * (1 + chance(4)) + 0.025 * ticks * ticks) % 200 / 5 - 20, end = begin + 8 + chance(5) * 6
      const point = (along, across) => [origin[0] + x * along - z * across, origin[1] + 1.2, origin[2] + z * along + x * across]
      quads.push({
        texture, anchor: origin, flat: true, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 0.73 + 0.08 * (index % 3), seen / 255],
        corners: [...point(end, aside - half), ...point(end, aside + half), ...point(begin, aside - half), ...point(begin, aside + half)],
      })
    }
  }

  // How long an effect sprite shows each picture of an action, in milliseconds.
  #pace(name, action) {
    return this.effectSprites.get(`data/sprite/\uC774\uD329\uD2B8/${name}`)?.act.actions[action]?.interval || 100
  }

  // The flashes of lightning round a character: four at a time for Fury and sixteen for Steel Body, each half a second at a
  // place of its own. Their thin lines lose
  // light when the picture is drawn smaller, so they are drawn brighter than in the original client.
  #lightning(actor, feet, camera, now) {
    const quads = []
    for (let index = actor.buffs.has(86) ? 0 : 4; index < (actor.buffs.has(87) ? 20 : 4); index++) {
      const ticks = now / flareTicks + actor.id % 29 + index * 5
      const turn = Math.floor(ticks / 29), lived = ticks % 29, chance = n => scatter(turn * 23 + index + n * 31, actor.id % 997)
      const texture = this.#effectTex(`super${1 + Math.floor(chance(1) * 5)}.bmp`)
      if (!texture) continue
      const heading = chance(2) * 2 * Math.PI
      const at = [feet[0] + Math.cos(heading) * 0.8, feet[1] + 0.6 + chance(3) * 1.4, feet[2] + Math.sin(heading) * 0.8]
      const drawn = []
      this.#emitBillboard(drawn, at, camera, texture, {
        hw: 0.7 * Math.SQRT1_2, color: [0.8, 0.8, 1.8, (lived < 10 ? lived * 25 : 250 - (lived - 10) * 12) / 255], blend: [5, 2], glow: false,
      })
      const inFront = Math.cos(heading) * camera.view[2] + Math.sin(heading) * camera.view[10] > 0
      for (const quad of drawn) quads.push({ ...quad, inFront })
    }
    return quads
  }

  // The pale pillar of light that shoots up behind someone who drinks a strong potion. It stays `lasts` milliseconds and
  // grows by `rise` cells a second.
  #emitPillar(quads, origin, age, { lasts, rise }) {
    if (age <= 0 || age >= lasts) return
    const seconds = age / 1000
    this.#emitCylinder(quads, origin, this.#effectTex("alpha_down.tga"), {
      bottomRadius: 0.94, topRadius: 0.94, height: 2 + rise * seconds + 3.6 * seconds * seconds,
      color: [1, 1, 1, 0.35 * Math.min(1, age / 330, (lasts - age) / 167)], blend: [5, 6], discardBlack: false, glow: false, underfoot: true,
    })
  }

  // Streaks of light around a character: one starts `every` milliseconds between `from` and `until`, and `lasts` is how
  // long each stays. `height` gives a streak's middle after so many seconds, for its own number from 0 to 1. As in the
  // original client they are exactly upright on the screen, equally wide all the way, fainter towards both ends, and
  // behind the character.
  #emitStreaks(quads, origin, camera, age, { from, until, every, lasts, strength, color, height }) {
    const texture = this.#effectTex("ac_center2.tga")
    if (!texture) return
    // How much of an upright length this camera shows, so that a streak along the screen is as long as an upright one.
    const seen = camera.view[5]
    for (let i = 0; from + i * every < Math.min(age, until); i++) {
      const lived = age - from - i * every
      if (lived >= lasts) continue
      const angle = scatter(i, 1) * Math.PI * 2
      const radius = 0.4 + scatter(i, 2) * 1.4
      const half = 0.6 + scatter(i, 3) * 1.2
      const foot = [origin[0] + Math.cos(angle) * radius, origin[1], origin[2] + Math.sin(angle) * radius]
      const y = height(lived / 1000, scatter(i, 4))
      const corner = (x, end) => beside(foot, camera, x * 0.04, (y + end * half) * seen)
      quads.push({
        texture, anchor: lifted(foot, camera, y * seen), flat: false, underfoot: true, blend: [5, 6], discardBlack: false, glow: false,
        color: [...color, strength * Math.min(1, lived / 330, (lasts - lived) / 330)],
        // The picture is brightest across its middle, so its width runs along the streak.
        corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)], uvs: [0, 0, 0, 1, 1, 0, 1, 1],
      })
    }
  }

  // A round wall of light in 20 parts that stands around a point. `height(i)` is how tall it is at its edge `i`, `turn` is where its
  // picture starts, from 0 to 1, and `lean` is how many degrees it leans outwards: 90 lies flat. The character hides its
  // far half, and of the near half all but the lowest part, as in the original client. With `under` they hide the whole wall.
  #emitWall(quads, origin, camera, texture, { radius, height, turn = 0, lean = 0, color, blend = [5, 2], under = false }) {
    if (!texture || color[3] <= 0) return
    const [out, up] = [Math.sin(lean * Math.PI / 180), Math.cos(lean * Math.PI / 180)]
    // Each edge from the foot to the top, and the share of it that stays in front of the character.
    const edge = i => {
      const angle = (turn + i / 20) * Math.PI * 2
      const tall = height(i)
      const at = share => [
        origin[0] + Math.cos(angle) * (radius + tall * out * share), origin[1] + 0.04 + tall * up * share, origin[2] - Math.sin(angle) * (radius + tall * out * share),
      ]
      return { at, front: Math.min(1, 2.6 / Math.max(0.01, tall)) }
    }
    const { view } = camera
    const part = (i, left, right, from, to, underfoot) => quads.push({
      texture, underfoot, anchor: origin, flat: true, blend, discardBlack: false, glow: false, color,
      uvs: [i / 20, 1 - to[0], (i + 1) / 20, 1 - to[1], i / 20, 1 - from[0], (i + 1) / 20, 1 - from[1]],
      corners: [...left.at(to[0]), ...right.at(to[1]), ...left.at(from[0]), ...right.at(from[1])],
    })
    for (let i = 0; i < 20; i++) {
      const [left, right] = [edge(i), edge(i + 1)]
      const middle = (turn + (i + 0.5) / 20) * Math.PI * 2
      const front = [left.front, right.front]
      if (under || Math.cos(middle) * view[2] - Math.sin(middle) * view[10] < 0) part(i, left, right, [0, 0], [1, 1], true)
      else {
        part(i, left, right, [0, 0], front, false)
        if (front[0] < 1 || front[1] < 1) part(i, left, right, front, [1, 1], true)
      }
    }
  }

  // A pillar whose upper edge moves in waves: it grows for 1.5 seconds, brightens at once and fades after `holds` ticks (60 a
  // second). `wave` is how fast the edge moves.
  #emitWaves(quads, origin, camera, texture, { radius, height, holds, turn, wave, lean = 0, ticks, color }) {
    const grown = Math.sin(Math.min(90, ticks) * Math.PI / 180)
    this.#emitWall(quads, origin, camera, texture, {
      radius, turn, lean, color: [...color, (Math.min(15, ticks) * 5 - Math.max(0, ticks - holds) * 2) / 255],
      height: i => height * (0.75 + 0.25 * Math.sin((i * 34 + ticks * wave) * Math.PI / 180)) * grown,
    })
  }

  // The rings of a Warp Portal: three run outwards over the ground, a sixth of a second apart, and each starts again from the
  // middle when it has faded. After `until` ticks no new one starts.
  #emitRipples(quads, origin, camera, ticks, { color, until = Infinity }) {
    for (let ring = 0; ring < 3; ring++) {
      const lived = ticks - ring * 10
      if (lived <= 0 || Math.floor(lived / 29) * 29 + ring * 10 > until) continue
      const run = lived % 29
      const width = 1.2 * Math.sin(Math.min(10, run) * 9 * Math.PI / 180)
      this.#emitWall(quads, origin, camera, this.#effectTex("ring_blue.tga"), {
        radius: run / 10, height: () => width, lean: 88 - ring, under: true, color: [...color, Math.max(0, Math.min(9, run) * 24 - Math.max(0, run - 14) * 15) / 255],
      })
    }
  }

  // A thin shape that is widest at `waist` (0 to 1 of the way) and runs to a point at both ends. `angle` is its direction
  // as the camera sees it, and `half` is half its greatest width.
  #emitSpindle(quads, from, to, camera, texture, { half, waist, angle, color, blend }) {
    const middle = from.map((value, axis) => value + (to[axis] - value) * waist)
    const side = (point, width) => beside(point, camera, -Math.sin(angle) * width, Math.cos(angle) * width)
    for (const [near, far, nearHalf, farHalf] of [[from, middle, 0.005, half], [middle, to, half, 0.005]]) quads.push({
      texture, anchor: middle, flat: false, blend, discardBlack: false, glow: false, color,
      corners: [...side(far, farHalf), ...side(far, -farHalf), ...side(near, nearHalf), ...side(near, -nearHalf)],
    })
  }

  /**
   * Helper: emits a camera-facing billboard quad at `center` with half-size `(hw, hh)` and optional roll `angle`.
   * @param {any[]} quads
   * @param {number[]} center
   * @param {any} camera
   * @param {any} texture
   * @param {{ hw: number, hh?: number, angle?: number, flat?: boolean,
   *   color?: number[], blend?: number[], discardBlack?: boolean, glow?: boolean, underfoot?: boolean }} shape
   */
  #emitBillboard(quads, center, camera, texture, { hw, hh = hw, angle = 0, color = [1, 1, 1, 1], blend = [5, 2], discardBlack = true, flat = false, glow, underfoot }) {
    if (!texture || color[3] <= 0.004) return
    const view = camera.view
    const right = [view[0], view[4], view[8]]
    const up = [view[1], view[5], view[9]]
    const c = angle ? Math.cos(angle) : 1
    const s = angle ? Math.sin(angle) : 0
    const corner = (dx, dy) => {
      const rx = dx * hw * c - dy * hh * s
      const ry = dx * hw * s + dy * hh * c
      return [center[0] + right[0] * rx + up[0] * ry, center[1] + right[1] * rx + up[1] * ry, center[2] + right[2] * rx + up[2] * ry]
    }
    const out = {
      texture, anchor: center, flat, blend, color, discardBlack,
      corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)],
    }
    if (glow !== undefined) out.glow = glow
    if (underfoot) out.underfoot = true
    quads.push(out)
  }

  /**
   * Helper: emits a flat ground ring quad at `origin`.
   * @param {any[]} quads
   * @param {number[]} origin
   * @param {any} texture
   * @param {{ radius: number, yOffset?: number, spin?: number,
   *   color?: number[], blend?: number[], discardBlack?: boolean, glow?: boolean, underfoot?: boolean }} shape
   */
  #emitRing(quads, origin, texture, { radius, yOffset = 0.06, spin = 0, color = [1, 1, 1, 0.85], blend = [5, 2], discardBlack = true, glow, underfoot }) {
    if (!texture || color[3] <= 0.004) return
    const c = Math.cos(spin)
    const s = Math.sin(spin)
    const pt = (dx, dz) => [origin[0] + dx * c - dz * s, origin[1] + yOffset, origin[2] + dx * s + dz * c]
    const out = {
      texture, anchor: origin, flat: true, blend, color, discardBlack,
      corners: [...pt(-radius, -radius), ...pt(radius, -radius), ...pt(-radius, radius), ...pt(radius, radius)],
    }
    if (glow !== undefined) out.glow = glow
    if (underfoot) out.underfoot = true
    quads.push(out)
  }

  #builtinQuads(effect, origin, camera, now, quads) {
    const age = now - effect.start
    // Two families named with their file. "sprite:<name>" plays one of the game's effect sprites once (Close
    // Confine's aura, Pang Voice's sound rings, Final Strike's slash); "thrown:<picture>" flies an item's own picture
    // at the target, turning, as the original client throws a stone, a Venom Knife or a Kunai (a 3D effect of 200 ms
    // on the item's picture: EF_THROWITEM and its kin in the client's effect table).
    if (effect.name.startsWith("sprite:")) return this.#spriteOnce(effect, origin, camera, age, quads)
    if (effect.name.startsWith("emotion:")) return this.#emotionOnce(effect, origin, camera, age, quads)
    if (effect.name.startsWith("status:")) return this.#statusLoop(effect, origin, camera, age, quads)
    if (effect.name.startsWith("thrown:")) return this.#thrownItem(effect, origin, camera, age, quads)
    switch (effect.name) {
      case "arrow_shower": {
        const target = effect.to?.()
        if (!target || age >= 624) { effect.done = true; return }
        if (age < 432) return
        const from = [origin[0], origin[1] + 2, origin[2]]
        for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
          const tx = target[0] + x, tz = target[2] + z
          const height = effect.ground?.(tx, tz) ?? target[1]
          this.#drawArrow(quads, from, [tx, height + 0.2, tz], camera, (age - 432) / 192)
        }
        return
      }
      case "projectile_arrow":
      case "projectile_spear":
      case "projectile_shield":
      case "projectile_tomahawk":
      case "projectile_shield_chain": {
        const target = effect.to?.()
        const chain = effect.name === "projectile_shield_chain"
        const duration = effect.duration || (chain ? 290 : 192)
        // A shield comes back to whoever threw it and fades on its way, as in the original client (ShieldBoomerang.js in roBrowserLegacy's
        // src/Renderer/Effects/Rag).
        const comesBack = { projectile_shield: "shield_boomerang.bmp", projectile_tomahawk: "\uD1A0\uB9C8.bmp" }[effect.name]
        if (!target || age >= duration * (comesBack ? 2 : 1)) { effect.done = true; return }
        const from = [origin[0], origin[1] + 1.05, origin[2]], to = [target[0], target[1] + 1.05, target[2]]
        if (chain) {
          const shieldTex = this.#effectTex("shield_boomerang.bmp") ?? this.ring
          for (let i = 0; i < 3; i++) {
            const lt = (age - i * 48) / 170
            if (lt < 0 || lt >= 1) continue
            const arc = Math.sin(lt * Math.PI) * 0.25
            const at = [from[0] + (to[0] - from[0]) * lt, from[1] + (to[1] - from[1]) * lt + arc, from[2] + (to[2] - from[2]) * lt]
            this.#emitBillboard(quads, at, camera, shieldTex, {
              hw: 0.44, angle: lt * Math.PI * 3 + i * 0.9, blend: [5, 6], color: [1, 1, 1, 1],
            })
          }
          return
        }
        const t = age / duration
        if (effect.name === "projectile_arrow") this.#drawArrow(quads, from, to, camera, t)
        else {
          const at = from.map((value, axis) => value + (to[axis] - value) * (t > 1 ? 2 - t : t))
          if (comesBack) {
            this.#emitBillboard(quads, at, camera, this.#effectTex(comesBack) ?? this.ring, {
              hw: 0.45, angle: t * Math.PI * 2, blend: [5, 6], color: [1, 1, 1, 1 - 0.0028 * Math.max(0, age - duration)],
            })
          } else {
            const dx = to[0] - from[0], dz = to[2] - from[2]
            const angle = Math.atan2(dx * camera.view[1] + dz * camera.view[9], dx * camera.view[0] + dz * camera.view[8])
            // The spear ACT already turns its down-facing sprite through 180 degrees.
            this.#emitEffectSprite(quads, "\uCC3D", at, camera, age, 1, [1, 1, 1, 1], { rotation: 90 - angle * 180 / Math.PI, normal: true })
          }
        }
        return
      }
      case "shockwave_trap": {
        if (age >= 500) { effect.done = true; return }
        this.#emitEffectSprite(quads, "data/sprite/\uC544\uC774\uD15C/shockwave", [origin[0], origin[1] + 0.9, origin[2]],
          camera, age, 1, [1, 1, 1, 1 - age / 500])
        return
      }
      case "aiming_ring":
      case "white_pulse": {
        const duration = effect.duration || 850
        if (age >= duration) { effect.done = true; return }
        const aiming = effect.name === "aiming_ring"
        const t = age / duration
        const ringTex = this.#effectTex(aiming ? "ring_star.tga" : "ring_liner.tga") ?? this.ring
        this.#emitRing(quads, origin, ringTex, {
          radius: (aiming ? 1.55 : 1.15) + 0.45 * t, yOffset: 0.14 + 0.25 * t,
          spin: age / 180, color: aiming ? [0.92, 0.78, 1, 0.8 * (1 - t * 0.35)] : [1, 1, 1, 0.72 * (1 - t)],
          glow: false,
        })
        const cylTex = this.#effectTex(aiming ? "ring_jadu.tga" : "ring_white.tga")
        if (cylTex) {
          this.#emitCylinder(quads, origin, cylTex, {
            bottomRadius: aiming ? 1.05 : 0.85, topRadius: (aiming ? 1.35 : 1.15) + 0.3 * t,
            height: aiming ? 1.15 : 1.3, yOffset: 0.08, spin: -age / 200,
            color: [1, 1, 1, (aiming ? 0.62 : 0.52) * (1 - t * 0.65)], glow: false,
          })
        }
        return
      }
      case "guard_shield":
      case "reflect_shield":
      case "defender_shield":
      case "martyr_wave": {
        const martyr = effect.name === "martyr_wave"
        const guard = effect.name === "guard_shield"
        const defender = effect.name === "defender_shield"
        const duration = martyr ? 350 : 900
        if (age >= duration) { effect.done = true; return }
        const t = age / duration
        if (martyr) {
          const ringTex = this.#effectTex("ring_liner.tga") ?? this.#effectTex("ring2.bmp") ?? this.ring
          for (let i = 0; i < 2; i++) this.#emitRing(quads, origin, ringTex, {
            radius: 0.5 + t * (2.5 + i * 0.55), yOffset: 0.1 + i * 0.25, spin: t * (i ? -2 : 2),
            color: [1, 0.94, 0.82, (1 - t) * 0.8],
          })
        } else if (guard) {
          // Guard emblem (`guardk.tga`) is a flat octagonal crest, not a wrap-around curtain.
          const crest = this.#effectTex("guardk.tga") ?? this.ring
          const alpha = Math.sin(t * Math.PI) * 0.92
          this.#emitBillboard(quads, [origin[0], origin[1] + 1.2 + t * 0.35, origin[2]], camera, crest, {
            hw: 0.58 + t * 0.14, blend: [5, 6], discardBlack: false, color: [1, 1, 1, alpha], glow: false,
          })
          const cylTex = this.#effectTex("ring_white.tga")
          if (cylTex) this.#emitCylinder(quads, origin, cylTex, {
            bottomRadius: 0.82 + t * 0.2, topRadius: 0.88 + t * 0.25, height: 1.4,
            yOffset: 0.08, spin: t * 3, color: [0.85, 0.94, 1, 0.5 * (1 - t)], glow: false,
          })
        } else {
          const texture = this.#effectTex(defender ? "ring_black.tga" : "ring_yellow.tga") ?? this.ring
          this.#emitCylinder(quads, origin, texture, {
            bottomRadius: 0.8 + t * 0.2, topRadius: 0.8 + t * 0.3, height: 2.2,
            yOffset: 0.1, spin: t * 3, color: [1, 1, 1, 0.85 * (1 - t)],
            blend: defender ? [5, 6] : [5, 2], discardBlack: !defender,
          })
        }
        return
      }
      case "pressure_cross": {
        if (age >= 500) { effect.done = true; return }
        const t = age / 500
        const at = [origin[0], origin[1] + 0.7 + 4.1 * (1 - t * t), origin[2]]
        this.#emitBillboard(quads, at, camera, this.#effectTex("cross_old.bmp"), {
          hw: 0.85, hh: 1.05, color: [1, 0.94, 0.74, Math.min(1, 0.35 + 6 * t)],
        })
        return
      }
      case "aqua_benedicta": {
        // Lights gather behind the character and burst, and the Holy Water is left for a moment. A picture stays for two ticks.
        if (age >= 1400) { effect.done = true; return }
        this.#emitEffectSprite(quads, "\uC131\uC218\uB728\uAE30", [origin[0], origin[1] + 3.8, origin[2]],
          camera, age * 0.72, 1, [1, 1, 1, 1], { normal: true, glow: false, underfoot: true })
        return
      }
      case "bash_column": {
        if (age >= 1000) { effect.done = true; return }
        const t = age / 1000
        const tint = [1, 1, 0.85, 0.7 * (1 - t)]
        this.#emitCylinder(quads, origin, this.#effectTex("alpha_down.tga") ?? this.glow, {
          bottomRadius: 0.65 + t, topRadius: 0.9 + t, height: 2.35, color: tint,
        })
        const ringTex = this.#effectTex("ring2.bmp") ?? this.#effectTex("ring_liner.tga") ?? this.ring
        for (const yOffset of [0.2, 0.85]) this.#emitRing(quads, origin, ringTex, {
          radius: 0.6 + t * 1.15, yOffset: yOffset + t * 0.85, spin: t * 2, color: tint,
        })
        return
      }
      // A wedding's celebration (ZC_CONGRATULATION): Bifrost's own drawing, from the install's heart and petal
      // pictures, as hearts rise around the couple and petals fall over them for three seconds.
      case "wedding": {
        if (age >= 3000) { effect.done = true; return }
        const t = age / 3000
        const fade = Math.min(1, (1 - t) * 3)
        const hearts = [this.#effectTex("heart_1.bmp"), this.#effectTex("heart_2.bmp")]
        for (let i = 0; i < 10; i++) {
          const rise = ((age / 1600) + i / 10) % 1
          const a = i * 2.4 + rise * 2.2
          const r = 0.55 + 0.25 * Math.sin(i * 1.7)
          this.#emitBillboard(quads, [origin[0] + Math.cos(a) * r, origin[1] + 0.3 + rise * 2.4, origin[2] + Math.sin(a) * r],
            camera, hearts[i % 2] ?? this.glow, { hw: 0.16, color: [1, 0.55, 0.7, 0.9 * fade * (1 - rise * 0.6)], glow: false })
        }
        const petals = [this.#effectTex("flower_y_01.bmp"), this.#effectTex("flower_y_02.bmp"), this.#effectTex("flower_y_03.bmp")]
        for (let i = 0; i < 14; i++) {
          const fall = ((age / 2200) + i / 14) % 1
          const a = i * 1.9
          const r = 0.3 + (i % 5) * 0.28
          this.#emitBillboard(quads, [origin[0] + Math.cos(a) * r + 0.2 * Math.sin(age / 300 + i), origin[1] + 3.2 - fall * 3, origin[2] + Math.sin(a) * r],
            camera, petals[i % 3] ?? this.glow, { hw: 0.11, color: [1, 1, 1, 0.85 * fade], glow: false })
        }
        return
      }
      case "endure": {
        if (age >= 720) { effect.done = true; return }
        const t = age / 720
        this.#emitRing(quads, origin, this.#effectTex("endure.tga") ?? this.ring, {
          radius: 2.35 - t * 1.85, yOffset: 0.62, color: [1, 1, 1, 0.85 * (1 - t)],
        })
        const streak = this.#effectTex("alpha_down.tga") ?? this.beam
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4, r = 2.1 * (1 - t)
          this.#emitBillboard(quads, [origin[0] + Math.cos(a) * r, origin[1] + 0.85 + 0.4 * t, origin[2] + Math.sin(a) * r],
            camera, streak, { hw: 0.09, hh: 0.64, color: [1, 0.9, 0.73, 0.55 * (1 - t)] })
        }
        return
      }
      case "performance_cell": {
        const { texture, tint } = effect.appearance
        if (tint) {
          this.#emitRing(quads, origin, this.solid, { radius: 0.49, color: tint, blend: [5, 6], discardBlack: false, underfoot: true, glow: false })
        }
        const phase = origin[0] * 2.3 + origin[2] * 4.1
        const y = 0.42 + 0.18 * Math.sin(now / 540 + phase)
        const center = [origin[0], origin[1] + y, origin[2]]
        const name = Array.isArray(texture) ? texture[Math.abs(Math.floor(phase * 97)) % texture.length] : texture
        const picture = this.#effectTex(name)
        this.#emitBillboard(quads, center, camera, picture, { hw: 0.27, color: [1, 1, 1, 0.62], glow: false })
        return
      }
      case "sanctuary_cell":
      case "magnus_cell":
      case "basilica_cell": {
        const magnus = effect.name === "magnus_cell"
        const basilica = effect.name === "basilica_cell"
        const texture = this.#effectTex(magnus ? "ring_red.tga" : basilica ? "alpha_down.tga" : "magic_green.tga")
        if (!texture) return
        const pulse = 0.5 + 0.5 * Math.sin(age / 2000 * Math.PI * 2)
        this.#emitCylinder(quads, origin, texture, {
          bottomRadius: 0.7, topRadius: 0.7, height: magnus ? 4.3 : 2, sides: 4, spin: Math.PI / 4, glow: false,
          color: magnus ? [1, 0.72, 0.53, 0.21 + 0.1 * pulse]
            : basilica ? [1, 0.93, 0.71, 0.19 + 0.09 * pulse] : [0.5, 0.9, 0.5, 0.24 + 0.09 * pulse],
        })
        return
      }
      case "ground_field": {
        // Authentic 1x1 underfoot ground tiles for multi-cell Sage/Professor/MVP fields (Volcano, Deluge,
        // Violent Gale, Land Protector, Evil Land, Death Wave): never overlap adjacent cells or bloom out.
        const cfg = effect.appearance ?? {}
        const cellHash = scatter(Math.round(origin[0]), Math.round(origin[2]))
        const pulse = 0.88 + 0.12 * Math.sin(now * 0.0026 + cellHash * Math.PI * 2)
        const tint = cfg.tint ?? [0.55, 0.85, 1, 0.3]
        const tileTex = (cfg.tile ? this.#effectTex(cfg.tile) : undefined) ?? this.fieldTile
        this.#emitRing(quads, origin, tileTex, {
          radius: 0.49, yOffset: 0.05, blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: [tint[0], tint[1], tint[2], tint[3] * pulse],
        })
        if (cfg.tile && tileTex !== this.fieldTile) {
          this.#emitRing(quads, origin, this.fieldTile, {
            radius: 0.49, yOffset: 0.055, blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
            color: [tint[0], tint[1], tint[2], tint[3] * 0.55],
          })
        }
        // Subtle ambient motes on ~40% of cells so a 7x7 or 11x11 field feels alive without obscuring sprites.
        if (cfg.mote && cellHash < 0.42) {
          const cycle = cfg.moteMs ?? 2100
          const life = ((now + cellHash * cycle * 7) % cycle) / cycle
          const alpha = Math.sin(life * Math.PI) * (cfg.moteAlpha ?? 0.38)
          const moteTex = this.#effectTex(cfg.mote) ?? this.glow
          const mc = cfg.moteColor ?? tint
          const rise = (cfg.moteRise ?? 1.15) * life
          const sway = Math.sin(life * Math.PI * 2 + cellHash * 6) * (cfg.moteSway ?? 0.14)
          const hw = cfg.moteW ?? 0.22
          const hh = cfg.moteH ?? hw
          this.#emitBillboard(quads, [origin[0] + sway, origin[1] + 0.18 + rise, origin[2] + sway * 0.5], camera, moteTex, {
            hw, hh, angle: cfg.moteAngle ?? 0, color: [mc[0], mc[1], mc[2], alpha], glow: false,
          })
        }
        return
      }
      case "gravitation_cell": {
        // High Wizard Gravitation Field (5x5): deep violet underfoot arcane cell tile + compact inner rune
        // strictly inside the 1x1 cell + subtle downward-pulling gravity streaks (never blooms into white-out).
        const cellHash = scatter(Math.round(origin[0]), Math.round(origin[2]))
        const pulse = 0.85 + 0.15 * Math.sin(now * 0.0034 + cellHash * Math.PI * 2)
        this.#emitRing(quads, origin, this.fieldTile, {
          radius: 0.49, yOffset: 0.05, blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: [0.44, 0.2, 0.86, 0.36 * pulse],
        })
        const runeTex = this.#effectTex("ring_b.bmp") ?? this.ring
        this.#emitRing(quads, origin, runeTex, {
          radius: 0.36, yOffset: 0.06, spin: (now * 0.001 + cellHash * 6) * (cellHash > 0.5 ? 1 : -1),
          blend: [5, 2], underfoot: true, glow: false, color: [0.68, 0.42, 1, 0.28 * pulse],
        })
        if (cellHash < 0.65) {
          const cycle = 1150
          const life = ((now + cellHash * cycle * 5) % cycle) / cycle
          const alpha = Math.sin(life * Math.PI) * 0.34
          const streak = this.#effectTex("ac_center2.tga") ?? this.beam
          const ox = (cellHash - 0.32) * 0.55
          const oz = (scatter(Math.round(origin[2]), Math.round(origin[0])) - 0.5) * 0.55
          const y = 2.05 * (1 - life) + 0.12
          this.#emitBillboard(quads, [origin[0] + ox, origin[1] + y, origin[2] + oz], camera, streak, {
            hw: 0.055, hh: 0.38, color: [0.66, 0.46, 1, alpha], glow: false,
          })
        }
        return
      }
      case "fog_wall": {
        // Wall of Fog (PF_FOGWALL) / Venom Fog: soft normal-alpha rolling GRF mist clouds (fog1..3.tga). Those
        // pictures carry their own faint alpha (at most 80 of 255), made to be layered, so they are drawn at full
        // strength and the overlapping puffs of the fifteen cells add up to a mist the fighters show through.
        // Until a picture is read nothing is drawn: Bifrost's round glow in its place turned the whole wall into
        // an opaque white block on the pale KVM floors.
        const cfg = effect.appearance ?? {}
        const cellHash = scatter(Math.round(origin[0]), Math.round(origin[2]))
        const tint = cfg.tint ?? [0.93, 0.95, 0.98]
        const floorAlpha = cfg.floorAlpha ?? 0.8
        const puffAlpha = cfg.puffAlpha ?? 1
        const fogName = ["fog1.tga", "fog2.tga", "fog3.tga"][Math.floor(cellHash * 3) % 3]
        const fogTex = this.#effectTex(fogName)
        if (!fogTex) return
        this.#emitRing(quads, origin, fogTex, {
          radius: 0.56, yOffset: 0.06, spin: cellHash * 6 + now * 0.00025,
          blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: [tint[0], tint[1], tint[2], floorAlpha],
        })
        for (let i = 0; i < 2; i++) {
          const phase = now * 0.0012 + cellHash * 6.28 + i * 3.14
          const ox = Math.sin(phase) * 0.22
          const oz = Math.cos(phase * 0.85) * 0.22
          const y = 0.42 + i * 0.36 + Math.sin(phase * 1.3) * 0.1
          this.#emitBillboard(quads, [origin[0] + ox, origin[1] + y, origin[2] + oz], camera, fogTex, {
            hw: 0.72, hh: 0.56, angle: Math.sin(phase * 0.5) * 0.25,
            blend: [5, 6], discardBlack: false, glow: false,
            color: [tint[0], tint[1], tint[2], puffAlpha],
          })
        }
        return
      }
      case "spider_web": {
        // Professor Fiber Lock / Spider Web: crisp GRF cobweb flat underfoot + subtle upright wrap.
        const webTex = this.#effectTex("spiderweb.tga") ?? this.ring
        this.#emitRing(quads, origin, webTex, {
          radius: 0.62, yOffset: 0.06, blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: [0.96, 0.96, 1, 0.88],
        })
        this.#emitEffectSprite(quads, "wideweb", [origin[0], origin[1] + 0.55, origin[2]], camera, age, 0.95,
          [0.95, 0.95, 1, 0.65], { normal: true, glow: false })
        return
      }
      case "quagmire_cell": {
        // Wizard Quagmire / Ninja Watery Evasion: GRF swamp mud puddle underfoot + gentle rising bubbles.
        const water = Boolean(effect.appearance?.water)
        const cellHash = scatter(Math.round(origin[0]), Math.round(origin[2]))
        const mudTex = this.#effectTex("quagmire_v.bmp") ?? this.fieldTile
        this.#emitRing(quads, origin, mudTex, {
          radius: 0.54, yOffset: 0.05, spin: cellHash * Math.PI * 2,
          blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: water ? [0.34, 0.68, 0.98, 0.72] : [0.95, 0.92, 0.86, 0.8],
        })
        if (cellHash < 0.55) {
          const cycle = 1800
          const life = ((now + cellHash * cycle * 7) % cycle) / cycle
          const bubbleTex = this.#effectTex("bubble_b.bmp") ?? this.glow
          const ox = (cellHash - 0.27) * 0.5
          const oz = (scatter(Math.round(origin[2]), Math.round(origin[0])) - 0.5) * 0.45
          this.#emitBillboard(quads, [origin[0] + ox, origin[1] + 0.16 + life * 0.72, origin[2] + oz], camera, bubbleTex, {
            hw: 0.14 + life * 0.08, blend: [5, 2], glow: false,
            color: water ? [0.65, 0.9, 1, Math.sin(life * Math.PI) * 0.55] : [0.72, 0.68, 0.52, Math.sin(life * Math.PI) * 0.48],
          })
        }
        return
      }
      case "ice_wall": {
        // Wizard Ice Wall: translucent crystal ice pillar (`ice_block1.bmp`) with frost base per cell.
        const frostTex = this.#effectTex("freezing_circle.bmp") ?? this.fieldTile
        this.#emitRing(quads, origin, frostTex, {
          radius: 0.52, yOffset: 0.05, blend: [5, 2], underfoot: true, glow: false,
          color: [0.55, 0.88, 1, 0.45],
        })
        const blockTex = this.#effectTex("ice_block1.bmp") ?? this.solid
        const bob = 0.02 * Math.sin(now * 0.002 + origin[0])
        this.#emitBillboard(quads, [origin[0], origin[1] + 0.86 + bob, origin[2]], camera, blockTex, {
          hw: 0.58, hh: 0.88, blend: [5, 6], discardBlack: false, glow: false,
          color: [0.92, 0.97, 1, 0.92],
        })
        return
      }
      case "demonstration_cell": {
        // Alchemist Demonstration / Ninja Crimson Fire Formation: compact animated GRF flame sprite per cell.
        const scorchTex = this.#effectTex("firering.tga") ?? this.fieldTile
        this.#emitRing(quads, origin, scorchTex, {
          radius: 0.48, yOffset: 0.05, spin: now * 0.0008, underfoot: true, glow: false,
          color: [1, 0.46, 0.14, 0.52],
        })
        if (!this.#emitEffectSprite(quads, "\uB370\uBAAC\uC2A4\uD2B8\uB808\uC774\uC158", [origin[0], origin[1] + 0.2, origin[2]], camera, age, 1,
          [1, 1, 1, 0.92], { normal: true, glow: false })) {
          const pulse = 0.88 + 0.14 * Math.sin(now * 0.012 + origin[0] * 3)
          this.#emitBillboard(quads, [origin[0], origin[1] + 0.52, origin[2]], camera, this.#effectTex("fire_a.bmp") ?? this.glow, {
            hw: 0.42 * pulse, hh: 0.56 * pulse, color: [1, 0.55, 0.18, 0.85], glow: false,
          })
        }
        return
      }
      case "fire_pillar_cell": {
        // Wizard Fire Pillar (armed on floor): compact 1x1 fiery rune strictly inside the cell.
        const pulse = 0.84 + 0.16 * Math.sin(now * 0.006)
        const ringTex = this.#effectTex("firering.tga") ?? this.ring
        this.#emitRing(quads, origin, ringTex, {
          radius: 0.48, yOffset: 0.06, spin: age * 0.0014, underfoot: true, glow: false,
          color: [1, 0.54, 0.18, 0.8 * pulse],
        })
        this.#emitRing(quads, origin, this.#effectTex("pok3.tga") ?? this.glow, {
          radius: 0.28, yOffset: 0.07, spin: -age * 0.002, underfoot: true, glow: false,
          color: [1, 0.86, 0.42, 0.55 * pulse],
        })
        return
      }
      case "warp_waiting": {
        // Warp Portal, opening: white rings for two seconds.
        this.#emitRipples(quads, origin, camera, age * 0.06, { color: [1, 1, 1], until: 120 })
        return
      }
      case "warp_portal": {
        // Warp Portal, open: blue rings, and three violet pillars inside one another.
        const ticks = age * 0.06
        const blue = [0.39, 0.39, 1]
        this.#emitRipples(quads, origin, camera, ticks, { color: blue })
        for (const [radius, wave] of [[0.8, 4], [0.6, 3], [0.4, 2]]) {
          this.#emitWaves(quads, origin, camera, this.#effectTex("magic_violet.tga"), { radius, height: 10, holds: 1400, turn: scatter(wave, effect.start), wave, ticks, color: blue })
        }
        return
      }
      case "earthquake_cell": {
        // Ground Earthquake fissure unit: official GRF cracked-earth sprite + subtle scorch.
        this.#emitRing(quads, origin, this.fieldTile, {
          radius: 0.48, yOffset: 0.05, blend: [5, 6], discardBlack: false, underfoot: true, glow: false,
          color: [0.82, 0.46, 0.18, 0.3],
        })
        if (!this.#emitEffectSprite(quads, "\uC5B4\uC2A4\uD018\uC774\uD06C", [origin[0], origin[1] + 0.15, origin[2]], camera, age, 0.7,
          [1, 1, 1, 0.85], { normal: true, glow: false })) {
          this.#emitRing(quads, origin, this.#effectTex("firering.tga") ?? this.ring, {
            radius: 0.45, yOffset: 0.06, underfoot: true, glow: false, color: [0.95, 0.5, 0.2, 0.55],
          })
        }
        return
      }
      case "ruwach_orbit": {
        // Ruwach: a blue light circles three cells away, once in 1.56 seconds, clockwise from below. Every 50 milliseconds it
        // leaves a copy behind that shrinks and fades, with its shadow on the ground.
        if (age >= (effect.duration || 12200)) { effect.done = true; return }
        const ticks = age * 0.06
        for (let i = Math.max(0, Math.ceil((ticks - 25) / 3)); i * 3 <= ticks; i++) {
          const lived = ticks - i * 3
          const angle = i * 3 / 1.3 * 5 * Math.PI / 180
          const [x, z] = [origin[0] - Math.sin(angle) * 3, origin[2] + Math.cos(angle) * 3]
          const base = effect.ground?.(x, z) ?? origin[1]
          const fade = Math.min(1, (25 - lived) / 6)
          this.#emitRing(quads, [x, base, z], this.shadow, { radius: 0.45 - lived * 0.018, color: [0, 0, 0, (0.59 - lived * 0.01) * fade], blend: [5, 6], discardBlack: false, glow: false, underfoot: true })
          this.#emitEffectSprite(quads, "particle2", [x, origin[1] + 2, z], camera, age, 2.5 - lived * 0.083, [1, 1, 1, (0.98 - lived * 0.012) * fade], { normal: true, glow: false })
        }
        return
      }
      case "sight_orbit": {
        const duration = effect.duration || 12200
        if (age >= duration) { effect.done = true; return }
        const phase = age / 1220 * Math.PI * 2
        for (let i = 0; i < 8; i++) {
          const angle = phase - i * 0.18
          const x = origin[0] + Math.sin(angle) * 2.55
          const z = origin[2] + Math.cos(angle) * 2.55
          const base = effect.ground?.(x, z) ?? origin[1]
          const at = [x, origin[1] + 1.7, z]
          const opacity = 0.92 * (1 - i / 8)
          const tint = [1, 0.95, 0.85, opacity]
          if (!this.#emitEffectSprite(quads, "sight", at, camera, age, 1 - i * 0.085, tint)) {
            this.#emitBillboard(quads, at, camera, this.glow, { hw: 0.45 - i * 0.035, color: tint })
          }
          if (i < 3) this.#emitRing(quads, [x, base, z], this.shadow, { radius: 0.38, color: [0, 0, 0, 0.4 * opacity], blend: [5, 6], discardBlack: false })
        }
        return
      }
      case "blow_hit":
      case "spell_hit": {
        // A spell hits somebody: a ring of light opens behind the head, and eight coloured rays shoot outwards and grow thin. A plain
        // blow has the ring alone.
        const ticks = age * 0.06
        if (ticks >= 30) { effect.done = true; return }
        const ring = this.#effectTex("ring_blue.tga")
        if (ring && ticks < 10) {
          // It stands upright, seen from the side the target looks to, and drifts away from there.
          const turn = effect.facing * Math.PI / 4
          const [bx, bz] = [Math.sin(turn), -Math.cos(turn)]
          const drift = 0.14 * (ticks - ticks * ticks / 40)
          const point = (i, radius, back) => {
            const angle = i * Math.PI / 10
            const [across, up] = [Math.cos(angle) * radius, Math.sin(angle) * radius]
            return [origin[0] + bx * back + bz * across, origin[1] + 2 + up, origin[2] + bz * back - bx * across]
          }
          const underfoot = bx * camera.view[2] + bz * camera.view[10] < 0
          for (let i = 0; i < 20; i++) quads.push({
            texture: ring, anchor: origin, flat: true, underfoot, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 1, Math.min(1, (10 - ticks) / 5)],
            uv: [i / 20, (i + 1) / 20], corners: [...point(i, 2, drift + 0.7), ...point(i + 1, 2, drift + 0.7), ...point(i, 1, drift), ...point(i + 1, 1, drift)],
          })
        }
        const middle = lifted(origin, camera, 20 * spritePixelSize)
        for (let i = 0; effect.name === "spell_hit" && i < 8; i++) {
          const chance = n => scatter(i * 7 + n, effect.start)
          const lasts = 10 + chance(1) * 20
          if (ticks >= lasts) continue
          const heading = (i * 45 - 15 + chance(2) * 30) * Math.PI / 180
          const speed = 0.5 + chance(3) * 4.5
          const half = 20 + chance(4) * 20 + 1.5 * ticks + 0.125 * ticks * ticks
          const away = chance(5) * 5 + speed * (ticks - ticks * ticks / (4 * lasts)) + half
          this.#emitBillboard(quads, beside(middle, camera, Math.sin(heading) * away * spritePixelSize, Math.cos(heading) * away * spritePixelSize), camera,
            this.#effectTex(i % 2 ? "lens2.tga" : "lens1.tga"), {
              hw: (5 + chance(6) * 15) * (1 - ticks / lasts) * spritePixelSize, hh: half * spritePixelSize, angle: -heading,
              color: [1, 1, 1, Math.min(1, ticks / 8)], blend: [5, 6], discardBlack: false, glow: false,
            })
        }
        return
      }
      case "ruwach_hit": {
        if (age >= 280) { effect.done = true; return }
        const t = age / 280
        const at = [origin[0], origin[1] + 0.85, origin[2]]
        this.#emitBillboard(quads, at, camera, this.#effectTex("pok3.tga") ?? this.glow, {
          hw: 0.42 + t * 0.35, angle: 0.35 + t * 0.6, color: [1, 0.96, 0.88, 1 - t],
        })
        return
      }
      case "venom_dust": {
        const phase = (age / 100) % 1
        const at = [origin[0], origin[1] + 0.2 + phase * 0.4, origin[2]]
        const color = [1, 1, 1, 0.7]
        if (!this.#emitEffectSprite(quads, "particle3", at, camera, age % 100, 1, color, { glow: false })) {
          this.#emitBillboard(quads, at, camera, this.glow, { hw: 0.4, color: [0.7, 0.25, 0.95, 0.6], glow: false })
        }
        return
      }
      case "enchant_poison": {
        if (age >= 1000) { effect.done = true; return }
        const texture = this.#effectTex("pok1.tga") ?? this.glow
        const t = age / 1000
        for (let i = 0; i < 10; i++) {
          const angle = i * Math.PI * 2 / 10 + t
          const radius = 0.16 + t * (0.35 + (i % 3) * 0.15)
          const at = [origin[0] + Math.cos(angle) * radius, origin[1] + 0.35 + t * 1.3, origin[2] + Math.sin(angle) * radius]
          this.#emitBillboard(quads, at, camera, texture, { hw: 0.22, angle, color: [1, 0.7, 1, Math.sin(t * Math.PI) * 0.65] })
        }
        return
      }
      case "sonicblow_ring": {
        if (age >= 400) { effect.done = true; return }
        const t = age / 400
        this.#emitBillboard(quads, [origin[0], origin[1] + 1.1, origin[2]], camera, this.#effectTex("ring2.bmp") ?? this.ring, {
          hw: 0.55 + 1.55 * t, color: [1, 1, 1, 1 - t],
        })
        return
      }
      case "grimtooth_trail":
      case "grimtooth_spikes": {
        const trail = effect.name === "grimtooth_trail"
        const target = effect.to?.()
        const dx = (target?.[0] ?? origin[0]) - origin[0]
        const dz = (target?.[2] ?? origin[2]) - origin[2]
        const length = Math.hypot(dx, dz)
        const count = trail ? Math.ceil((length + 3) / 1.2) : 3
        if (age >= (trail ? count * 50 + 670 : 700)) { effect.done = true; return }
        const texture = this.#effectTex("stone.bmp") ?? this.solid
        for (let i = 0; i < count; i++) {
          const localAge = age - (trail ? i * 50 : i * 35)
          if (localAge < 0 || localAge >= 670) continue
          const angle = i * 2.4
          const x = origin[0] + (trail ? (dx / (length || 1)) * i * 1.2 : Math.cos(angle) * 0.25)
          const z = origin[2] + (trail ? (dz / (length || 1)) * i * 1.2 : Math.sin(angle) * 0.25)
          const base = effect.ground?.(x, z) ?? origin[1]
          const rise = Math.min(1, localAge / 110) * Math.min(1, (670 - localAge) / 260)
          const height = (trail ? 0.65 + (i % 3) * 0.12 : 1.75) * rise
          this.#emitCylinder(quads, [x, base, z], texture, {
            bottomRadius: trail ? 0.11 : 0.16, topRadius: 0, height, sides: 4, spin: angle,
            color: [0.9, 0.87, 0.85, Math.min(1, (670 - localAge) / 160)], blend: [5, 6], discardBlack: false,
          })
        }
        return
      }
      case "soul_destroyer":
      case "meteor_assault": {
        if (age >= 500) { effect.done = true; return }
        const t = age / 500
        const texture = this.#effectTex("purpleslash.tga") ?? this.glow
        const target = effect.to?.()
        if (effect.name === "soul_destroyer") {
          if (!target) return
          const at = origin.map((v, i) => v + (target[i] - v) * t)
          at[1] += 1.1
          const dx = target[0] - origin[0]
          const dz = target[2] - origin[2]
          const angle = Math.atan2(dx * camera.view[1] + dz * camera.view[9], dx * camera.view[0] + dz * camera.view[8])
          this.#emitBillboard(quads, at, camera, texture, { hw: 0.65 + t * 0.7, angle, color: [1, 1, 1, Math.sin(t * Math.PI) * 0.72] })
        } else {
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4
            const distance = 0.75 + t * 4.25
            const at = [origin[0] + Math.cos(angle) * distance, origin[1] + 0.9, origin[2] + Math.sin(angle) * distance]
            this.#emitBillboard(quads, at, camera, texture, { hw: 0.65 + t * 0.7, angle: angle + camera.yaw, color: [1, 1, 1, 0.8 * (1 - t)] })
          }
        }
        return
      }
      case "beginspell": {
        // Official RO EF_BEGINSPELL (ID 12): tall golden-yellow ring_yellow flaring cylinder
        // (bottomSize 1, topSize 0 -> 5 over min(duration, 1000)ms, height 4, alphaMax 0.8, fade in/out 25%).
        const dur = Math.max(300, effect.duration || 1000)
        if (age >= dur) { effect.done = true; return }
        const grow = Math.min(1, age / Math.min(dur, 1000))
        let alpha = 0.8
        if (age < dur * 0.25) alpha = (age / (dur * 0.25)) * 0.8
        else if (age > dur * 0.75) alpha = ((dur - age) / (dur * 0.25)) * 0.8
        const ringYellow = this.#effectTex("ring_yellow.tga") ?? this.swirl
        this.#emitCylinder(quads, origin, ringYellow, {
          bottomRadius: 0.75, topRadius: 0.4 + grow * 3.1, height: 3.4, sides: 20,
          color: [1, 0.94, 0.45, Math.max(0, alpha)], blend: [5, 2],
        })
        return
      }
      case "asura_champ":
      case "asura_monk": {
        // Asura Strike, from the moment its cast begins: six characters come up one after the other, 20 ticks apart (60 a second), and
        // move along with the caster. Each is ten pictures on top of each other that darken within 20 ticks. The nine larger ones
        // then fade, which looks like a black burst that shrinks to the character. The last one stays until tick 140, and then
        // grows a little and fades. The Champion's pictures are clouds with the character cut out, so the ground shows through it.
        // The white light goes on long after the strike.
        const champ = effect.name === "asura_champ"
        const ticks = age / flareTicks
        if (ticks >= 350) { effect.done = true; return }
        this.#emitFlares(quads, origin, camera, this.#effectTex("ring_white.tga"), flareCones(ticks, 350), { color: [1, 1, 1] })
        const right = [camera.view[0], camera.view[4], camera.view[8]]
        for (let index = 0; index < 6; index++) {
          const lived = ticks - 1 - index * 20
          const picture = this.#effectTex(`asura${(champ ? 11 : 1) + index}.tga`)
          if (lived <= 0 || lived >= 190 || !picture) continue
          const across = (index - 2.5) * (champ ? 3.2 : 2.4)
          const center = origin.map((value, axis) => value + right[axis] * across + (axis === 1 ? 6 : 0))
          const reach = (champ ? 4.8 : 3.6) - 0.02 * Math.min(49, lived)
          const grown = lived > 140 ? 1.01 ** (lived - 140) : 1
          for (let layer = 1; layer <= 10; layer++) {
            const full = Math.min(13 * Math.min(19, lived), 50 + 20 * layer)
            const seen = layer < 10 ? full - 5 * Math.max(0, lived - 19) : full - 5 * Math.max(0, lived - 140)
            if (seen <= 0) continue
            const half = (reach * grown + (10 - layer) * 0.6) * Math.SQRT1_2
            const shade = champ ? 10 / 255 : 0
            for (const strength of champ && layer === 10 ? [0.5, 1] : [1]) {
              this.#emitBillboard(quads, center, camera, picture, {
                hw: half, color: [shade, shade, shade, Math.min(1, seen / 255) * strength], blend: [5, 6], discardBlack: false, glow: false,
              })
            }
          }
        }
        return
      }
      case "asura_hit": {
        // Asura Strike on its target: streaks of light.
        if (age >= 90 * flareTicks) { effect.done = true; return }
        this.#emitBurst(quads, origin, this.#effectTex("lens1.tga"), age / flareTicks, { count: 96, color: [1, 1, 1] })
        return
      }
      case "chain_hit": {
        // Raging Quadruple Blow on its target: yellow streaks.
        if (age >= 90 * flareTicks) { effect.done = true; return }
        this.#emitBurst(quads, origin, this.#effectTex("alpha_center.tga"), age / flareTicks, { count: 80, color: [0.88, 0.88, 0.31] })
        return
      }
      case "golden_waves":
      case "golden_waves_slow":
      case "thrust_waves":
      case "tiger_waves":
      case "crush_waves": {
        // The golden waves that run outwards round a Monk, slowly for Fury and Steel Body and faster for a combo. Raging Thrust adds
        // leaping sparks, Tiger Knuckle Fist rays, and Chain Crush Combo lines of light past the character.
        const ticks = age / flareTicks
        const extra = { thrust_waves: 70, tiger_waves: 45, crush_waves: 120, golden_waves_slow: 110 }[effect.name] ?? 60
        if (ticks >= Math.max(60, extra)) { effect.done = true; return }
        this.#emitGoldenWaves(quads, origin, camera, ticks, effect.name === "golden_waves_slow")
        if (effect.name === "thrust_waves") this.#emitLeaps(quads, origin, camera, ticks, fade => [1, 0.78, 0.04 + 0.55 * fade])
        if (effect.name === "tiger_waves") this.#emitRays(quads, origin, ticks, effect.start)
        if (effect.name === "crush_waves") this.#emitSpeedLines(quads, origin, ticks, effect.to?.(), effect.start)
        return
      }
      case "trifecta_lines": {
        // Raging Trifecta Blow: eight thin yellow lines shoot past the character towards the target, 1.6 to 2.4 cells up.
        const ticks = age / flareTicks
        const target = effect.to?.()
        if (ticks >= 36 || !target) { effect.done = true; return }
        const light = this.#effectTex("cloud11.tga")
        const length = Math.hypot(target[0] - origin[0], target[2] - origin[2]) || 1
        const way = [(target[0] - origin[0]) / length, (target[2] - origin[2]) / length]
        for (let index = 0; light && index < 8; index++) {
          const chance = n => scatter(index * 7 + n, effect.start)
          const lived = ticks - Math.floor(index / 4) - chance(1) * 20
          const seen = lived <= 5 ? lived * 8 : 40 - (lived - 5) * 4
          if (lived <= 0 || seen <= 0) continue
          const back = chance(2) * 3, reach = 4 + chance(3) * 4, height = origin[1] + 1.6 + chance(4) * 0.8
          const from = [origin[0] + (chance(5) - 0.5) * 1.2 - way[0] * back, height, origin[2] + (chance(6) - 0.5) * 1.2 - way[1] * back]
          const to = [from[0] + way[0] * reach, height, from[2] + way[1] * reach]
          // The sides of a thin tube lie over each other, so the line is about three times as strong as one of them.
          this.#emitLine(quads, from, to, camera, light, { half: 0.05, color: [1, 1, 0.22, seen * 3 / 255], blend: [5, 6] })
          this.#emitLine(quads, from, to, camera, light, { half: 0.1, color: [1, 1, 0.78, seen * 3 / 255] })
        }
        return
      }
      case "palm_hit": {
        // Palm Push Strike on its target: red sparks leap away.
        const ticks = age / flareTicks
        if (ticks >= 100) { effect.done = true; return }
        this.#emitLeaps(quads, origin, camera, ticks, fade => [1, 0.24 + 0.55 * fade, 0.24 + 0.55 * fade])
        return
      }
      case "occult_hit": {
        // Occult Impaction on its target: a golden claw, and half a second later small blue lights fly out at its back.
        const ticks = age / flareTicks
        const caster = effect.to?.()
        if (ticks >= 90 || !caster) { effect.done = true; return }
        const away = [origin[0] - caster[0], origin[2] - caster[2]]
        const { view } = camera
        // One of four pictures, by where the caster stands on the screen.
        const right = -(away[0] * view[0] + away[1] * view[8]), behind = away[0] * view[2] + away[1] * view[10]
        const claw = behind >= 0 ? (right > 0 ? 2 : 1) : right <= 0 ? 0 : 3
        if (ticks < 16) this.#emitEffectSprite(quads, "\uCE68\uD22C\uACBD_", origin, camera, Math.min(ticks / 2, 7.9) * this.#pace("\uCE68\uD22C\uACBD_", claw), 2.5, [1, 1, 1, 0.78], { action: claw, normal: true, glow: false, evenly: true })
        const light = this.#effectTex("thunder_center.bmp")
        const heading = Math.atan2(away[1], away[0])
        for (let index = 0; light && index < 20; index++) {
          const lived = ticks - 30 - scatter(index, effect.start) * 10
          const seen = lived <= 10 ? lived * 15 : 135 - (lived - 10) * 3
          if (lived <= 0 || seen <= 0) continue
          const turn = heading + (scatter(index, effect.start + 1) - 0.5) * Math.PI / 3
          const gone = lived * (0.15 + scatter(index, effect.start + 2) * 0.1)
          const at = [origin[0] + Math.cos(turn) * gone, origin[1] + 1.6 + lived * (scatter(index, effect.start + 3) - 0.5) * 0.4, origin[2] + Math.sin(turn) * gone]
          this.#emitBillboard(quads, at, camera, light, {
            hw: (0.1 + scatter(index, effect.start + 4) * 0.8) * 0.2 * Math.SQRT1_2, color: [0.39, 0.39, 1, seen / 255], blend: [5, 2], glow: false,
          })
        }
        return
      }
      case "fury": {
        // Official RO EF_GUMGANG2 (ID 261): 4 staggered rotating golden-yellow ring_yellow cylinders
        // (100ms apart, duration 1500ms, bottom 0 -> 2, top 0 -> 5, height 2, alphaMax 0.5, fade in/out 25%).
        const totalDur = 1800
        if (age >= totalDur) { effect.done = true; return }
        const ringYellow = this.#effectTex("ring_yellow.tga") ?? this.swirl
        for (let i = 0; i < 4; i++) {
          const lt = age - i * 100
          if (lt < 0 || lt >= 1500) continue
          const t = lt / 1500
          let alpha = 0.52
          if (lt < 375) alpha = (lt / 375) * 0.52
          else if (lt > 1125) alpha = ((1500 - lt) / 375) * 0.52
          this.#emitCylinder(quads, origin, ringYellow, {
            bottomRadius: t * 1.45, topRadius: t * 3.5, height: 1.9, sides: 20,
            spin: (now / 4) * (Math.PI / 180) + i * 0.4,
            color: [1, 0.88, 0.38, Math.max(0, alpha)], blend: [5, 2],
          })
        }
        return
      }
      case "steelbody": {
        const dur = 950
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.78
        const ringWhite = this.#effectTex("ring_white.tga") ?? this.swirl
        const ringYellow = this.#effectTex("ring_yellow.tga") ?? this.swirl
        this.#emitCylinder(quads, origin, ringWhite, {
          bottomRadius: 0.4 + t * 2.2, topRadius: 0.6 + t * 2.8, height: 2.5 * (1 - t * 0.3),
          spin: t * 2.5, color: [0.9, 0.95, 1, alpha],
        })
        this.#emitCylinder(quads, origin, ringYellow, {
          bottomRadius: 0.5 + t * 1.6, topRadius: 1.1 + t * 2.2, height: 1.4,
          spin: -t * 3.5, color: [1, 0.88, 0.5, alpha * 0.72],
        })
        return
      }
      case "absorb": {
        // Absorb Spirit Sphere: two tall blue pillars with a moving edge, and two low rings that lean outwards.
        const ticks = age / flareTicks
        if (ticks >= 100) { effect.done = true; return }
        const ring = this.#effectTex("ring_blue.tga")
        for (const [radius, height, turn, wave, lean] of [[0.92, 12, 0, 4, 0], [1, 12, 0.5, 3, 0], [1, 3.6, scatter(1, effect.start), 2, 40], [1.04, 3.6, scatter(2, effect.start), 2, 42]]) {
          this.#emitWaves(quads, origin, camera, ring, { radius, height, holds: 40, turn, wave, lean, ticks, color: [0.39, 0.39, 1] })
        }
        return
      }
      case "blessing": {
        // Two angels turn behind the head and leave fading copies, blue light lies at the feet, and small blue stars sink.
        const dur = 2500
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        const light = this.#effectTex("alpha_down.tga")
        const seen = 0.39 * Math.min(1, ticks / 30, (150 - ticks) / 30)
        if (light) for (let i = 0; i < 20; i++) {
          const middle = [origin[0], origin[1] + 0.05, origin[2]]
          const edge = at => [origin[0] + Math.cos(at * Math.PI / 10) * 2, origin[1] + 0.05, origin[2] + Math.sin(at * Math.PI / 10) * 2]
          quads.push({
            texture: light, anchor: origin, flat: true, underfoot: true, blend: [5, 6], discardBlack: false, glow: false, color: [0.13, 0.69, 0.91, seen],
            corners: [...edge(i), ...edge(i + 1), ...middle, ...middle], uvs: [i / 20, 0, (i + 1) / 20, 0, i / 20, 1, (i + 1) / 20, 1],
          })
        }
        for (let copy = 0; copy < 4; copy++) {
          const lived = age - copy * 50
          if (lived > 0) this.#emitEffectSprite(quads, "\uCD95\uBCF5", [origin[0], origin[1] + 5, origin[2]], camera, lived * 3, 1, [1, 1, 1, 0.78 - copy * 0.07], { normal: true, glow: false, underfoot: true })
        }
        for (let i = 0; i * 8 < ticks; i++) {
          const lived = ticks - i * 8
          if (lived >= 80) continue
          const angle = i * 2.4 + scatter(i, 1)
          const reach = 0.5 + scatter(i, 2) * 1.6
          const speed = 0.04 + scatter(i, 3) * 0.04
          this.#emitEffectSprite(quads, "particle6", [origin[0] + Math.cos(angle) * reach, origin[1] + 5 - speed * (lived - lived * lived / 320), origin[2] + Math.sin(angle) * reach],
            camera, age, 0.5, [1, 1, 1, Math.min(1, lived / 10, (80 - lived) / 16, (dur - age) / 160)], { normal: true, glow: false })
        }
        return
      }
      case "incagi": {
        // Increase AGI: the word AGI UP! rises up the body, among white streaks.
        const dur = 1670
        if (age >= dur) { effect.done = true; return }
        this.#emitStreaks(quads, origin, camera, age, {
          from: 0, until: dur, every: 33, lasts: 830, strength: 0.78 * Math.min(1, (dur - age) / 330), color: [1, 1, 1],
          height: (seconds, chance) => (2.4 + chance * 6) * seconds,
        })
        const ticks = age * 0.06
        const word = this.#effectTex("agi_up.bmp")
        if (word) this.#emitBillboard(quads, lifted(origin, camera, (1.5 * ticks - 0.009 * ticks * ticks) * spritePixelSize), camera, word, {
          hw: 1.09, hh: 0.545, color: [1, 1, 1, 0.78 * Math.min(1, age / 250, (dur - age) / 250)], blend: [5, 6], glow: false,
        })
        return
      }
      // Heal, by how much it heals (skill-effects.mjs): a soft green pillar, then with a ring around the feet, and then also taller
      // and brighter. On the undead it is white.
      case "heal":
      case "heal_ring":
      case "heal_tall":
      case "offensive_heal": {
        const dur = 1670
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        const green = effect.name === "offensive_heal" ? [1, 1, 1] : [0.55, 0.82, 0.55]
        const soft = this.#effectTex("alpha_down.tga")
        const ring = this.#effectTex("ring_white.tga")
        const tall = effect.name === "heal_tall"
        const shaped = (texture, radius, height, holds, turn, wave, lean = 0) => this.#emitWaves(quads, origin, camera, texture, { radius, height, holds, turn, wave, lean, ticks, color: green })
        if (effect.name === "heal" || effect.name === "offensive_heal") {
          const holds = effect.name === "heal" ? 60 : 30
          shaped(soft, 0.92, 8, holds, scatter(1, effect.start), 4)
          shaped(soft, 0.96, 8, holds, scatter(2, effect.start), 3)
        } else {
          const holds = tall ? 40 : 60
          shaped(ring, 0.92, 12, holds, 0, 4)
          shaped(ring, 1, 12, holds, 0.5, 3)
          shaped(ring, 1, tall ? 3.6 : 2.4, holds, scatter(1, effect.start), 2, 40)
          shaped(ring, 1.04, tall ? 3.6 : 2.4, holds, scatter(2, effect.start), 2, 42)
          if (tall) {
            shaped(soft, 0.84, 18, holds, 0, 4)
            shaped(soft, 0.86, 18, holds, 0.25, 3)
          }
        }
        const spark = this.#effectTex("pok1.tga")
        const quick = tall ? 0.12 : effect.name === "heal_ring" ? 0.08 : 0.06
        for (let i = 0; i < 32; i++) {
          const lived = ticks - 6 - Math.floor(i / 4) * 6
          if (lived <= 0 || lived >= 55) continue
          const at = [origin[0] + (scatter(i, 1) - 0.5) * 2.6, origin[1] + lived * (quick + scatter(i, 3) * 0.08), origin[2] + (scatter(i, 2) - 0.5) * 2.6]
          this.#emitBillboard(quads, at, camera, spark, {
            hw: 0.28 + scatter(i, 4) * 0.13, color: [0.8, 1, 0.8, lived <= 10 ? lived * 0.053 : 0.53 - (lived - 10) * 0.012], blend: [5, 2], discardBlack: false, glow: false,
          })
        }
        return
      }
      case "signum_rays": {
        // Signum Crucis: half a second after its cross, a white disc and twenty turning rays burst out above the caster.
        if (age >= 667) { effect.done = true; return }
        const ticks = age * 0.06
        const middle = lifted(origin, camera, 40 * spritePixelSize)
        const ray = this.#effectTex("alpha_center.tga")
        const disc = this.#effectTex("alpha_down.tga")
        const towards = (degrees, reach) => beside(middle, camera, Math.cos(degrees * Math.PI / 180) * reach, Math.sin(degrees * Math.PI / 180) * reach)
        if (disc) for (let i = 0; i < 20; i++) quads.push({
          texture: disc, anchor: middle, flat: false, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 1, 0.67 * Math.min(1, ticks / 6, (40 - ticks) / 13)],
          corners: [...towards(i * 18, 100 * spritePixelSize), ...towards(i * 18 + 18, 100 * spritePixelSize), ...middle, ...middle], uvs: [i / 20, 0, (i + 1) / 20, 0, i / 20, 1, (i + 1) / 20, 1],
        })
        if (ray && ticks < 35) for (let i = 0; i < 20; i++) {
          const speed = 1 + scatter(i, 2) * 6
          const angle = scatter(i, 1 + effect.start) * 360 + speed * (ticks - ticks * ticks / 105)
          const half = 0.75 + scatter(i, 3) * 1.25
          const long = (30 + scatter(i, 4) * 60 + ticks * (9.5 + scatter(i, 5) * 3.5)) * spritePixelSize
          quads.push({
            texture: ray, anchor: middle, flat: false, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 1, 0.78 * Math.min(1, ticks / 10)],
            corners: [...middle, ...middle, ...towards(angle + half, long), ...towards(angle - half, long)], uvs: [0.5, 0, 0.5, 0, 0, 1, 1, 1],
          })
        }
        return
      }
      case "magnum": {
        const dur = 540
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = (1 - t) * 0.92
        const fireRing = this.#effectTex("firering.tga") ?? this.ring
        const ringR = this.#effectTex("ring_red.tga") ?? this.swirl
        this.#emitRing(quads, origin, fireRing, { radius: 0.6 + t * 3.1, yOffset: 0.12, spin: t * 3, color: [1, 0.86, 0.42, alpha] })
        this.#emitCylinder(quads, origin, ringR, {
          bottomRadius: 0.5 + t * 2.8, topRadius: 1.0 + t * 3.4, height: 1.3 * (1 - t * 0.5),
          spin: -t * 4, color: [1, 0.42, 0.15, alpha * 0.85],
        })
        return
      }
      case "bolt_fire":
      case "bolt_cold":
      case "bolt_soul": {
        const bolts = Math.min(10, Math.max(1, effect.count))
        const spacing = 115
        const fallMs = 260
        const totalMs = (bolts - 1) * spacing + fallMs + 180
        if (age >= totalMs) { effect.done = true; return }
        const isFire = effect.name === "bolt_fire"
        const isCold = effect.name === "bolt_cold"
        const boltTex = this.#effectTex(isCold ? "icearrow.tga" : isFire ? "\uBD88\uD654\uC0B41.tga" : "pok2.tga") ?? this.glow
        const ringTex = this.#effectTex(isFire ? "firering.tga" : isCold ? "freezing_circle.bmp" : "ring_b.bmp") ?? this.ring
        const color = isFire ? [1, 0.78, 0.45] : isCold ? [0.75, 0.94, 1] : [0.85, 0.72, 1]
        for (let i = 0; i < bolts; i++) {
          const lt = age - i * spacing
          if (lt < 0 || lt > fallMs + 180) continue
          const ox = (scatter(i + 1, 7) - 0.5) * 0.9
          const oz = (scatter(i + 1, 19) - 0.5) * 0.9
          if (lt <= fallMs) {
            const p = lt / fallMs
            const startY = 7.5
            const cur = [origin[0] + ox + (1 - p) * 1.4, origin[1] + 0.5 + startY * (1 - p), origin[2] + oz]
            if (isFire || isCold) {
              // Both icearrow.tga and fire-arrow point along +X; rotate -100 deg so tip points down-left along descent.
              this.#emitBillboard(quads, cur, camera, boltTex, {
                hw: isCold ? 0.78 : 0.74, hh: isCold ? 0.54 : 0.37, angle: -1.75,
                blend: isCold ? [5, 6] : [5, 2], discardBlack: !isCold, color: [...color, 0.98],
              })
            } else {
              this.#emitBillboard(quads, cur, camera, boltTex, { hw: 0.36, color: [...color, 0.96] })
              const trail = [origin[0] + ox + (1 - Math.max(0, p - 0.1)) * 1.4, origin[1] + 0.5 + startY * (1 - Math.max(0, p - 0.1)), origin[2] + oz]
              this.#emitBillboard(quads, trail, camera, this.#effectTex("pok1.tga") ?? this.glow, { hw: 0.28, color: [0.78, 0.62, 1, 0.68] })
            }
          } else {
            const rt = (lt - fallMs) / 180
            this.#emitRing(quads, [origin[0] + ox, origin[1], origin[2] + oz], ringTex, {
              radius: 0.35 + rt * 1.05, yOffset: 0.08, spin: rt * 2, color: [...color, (1 - rt) * 0.85],
            })
          }
        }
        return
      }
      case "projectile_spirit": {
        // The thrown sphere flies at 0.4 cells a tick with three fainter pictures behind it. Past the target it turns off to one side,
        // three times as fast, and fades.
        const ticks = age / flareTicks
        const ball = this.#effectTex("blue_ivy.bmp")
        const target = (effect.aim ??= effect.to?.())
        if (!target) { effect.done = true; return }
        const from = (effect.from ??= origin)
        const way = [target[0] - from[0], target[1] - from[1], target[2] - from[2]]
        const length = Math.max(0.01, Math.hypot(way[0], way[2])), arrives = length / 0.4
        if (ticks >= arrives + 22) { effect.done = true; return }
        const turn = (scatter(1, effect.start) - 0.5) * Math.PI / 2
        const [x, z] = [way[0] / length, way[2] / length]
        const at = when => {
          const past = Math.max(0, when - arrives) * 1.2, share = Math.min(1, when / arrives)
          return [
            from[0] + way[0] * share + (x * Math.cos(turn) - z * Math.sin(turn)) * past, from[1] + 1.6 + way[1] * share,
            from[2] + way[2] * share + (x * Math.sin(turn) + z * Math.cos(turn)) * past,
          ]
        }
        for (let back = 0; back < 4; back++) {
          const when = ticks - back
          const seen = Math.min(255, 5 + when * 25) - Math.max(0, when - arrives) * 12 - (back ? 125 + back * 25 : 0)
          if (when <= 0 || seen <= 0) continue
          this.#emitBillboard(quads, at(when), camera, ball, {
            hw: (0.4 + effect.count * 0.08) * Math.SQRT1_2, color: [1, 1, 1, seen / 255], blend: [5, 2], glow: false,
          })
        }
        return
      }
      case "projectile_fireball":
      case "projectile_jupitel": {
        const dur = effect.name === "projectile_jupitel" ? 320 : 240
        const target = effect.to?.()
        if (age >= dur || !target) { effect.done = true; return }
        const t = age / dur
        const x = origin[0] + (target[0] - origin[0]) * t
        const y = origin[1] + 1.15 + (target[1] - origin[1]) * t + Math.sin(t * Math.PI) * 0.15
        const z = origin[2] + (target[2] - origin[2]) * t
        if (effect.name === "projectile_fireball") {
          const tex = this.#effectTex("pok3.tga") ?? this.glow
          this.#emitBillboard(quads, [x, y, z], camera, tex, { hw: 0.62, angle: t * 8, color: [1, 0.55, 0.18, 0.98] })
        } else {
          const core = this.#effectTex("pok2.tga") ?? this.glow
          const arc = this.#effectTex("shockwave_a.bmp") ?? this.ring
          this.#emitBillboard(quads, [x, y, z], camera, core, { hw: 0.42, color: [0.72, 0.94, 1, 0.96] })
          this.#emitBillboard(quads, [x, y, z], camera, arc, { hw: 0.62, angle: t * 12, color: [0.52, 0.86, 1, 0.92] })
        }
        return
      }
      case "hit_cold":
      case "hit_asura":
      case "hit_normal":
      case "napalm_hit": {
        const dur = effect.name === "hit_asura" ? 380 : effect.name === "napalm_hit" ? 340 : 260
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const center = [origin[0], origin[1] + 1.05, origin[2]]
        if (effect.name === "hit_cold") {
          const flash = this.#effectTex("freezing_circle.bmp") ?? this.glow
          this.#emitBillboard(quads, center, camera, flash, {
            hw: 0.42 + t * 0.62, angle: t * 1.4, color: [0.65, 0.92, 1, (1 - t) * 0.92],
          })
          const shard = this.#effectTex("ice_block2.bmp")
          if (shard) {
            for (const side of [-1, 1]) {
              this.#emitBillboard(quads, [center[0] + side * (0.15 + t * 0.48), center[1] + 0.1 + t * 0.22, center[2]], camera, shard, {
                hw: 0.24 * (1 - t * 0.3), angle: side * (0.4 + t * 1.5),
                blend: [5, 6], discardBlack: false, color: [0.82, 0.95, 1, (1 - t) * 0.9],
              })
            }
          }
        } else if (effect.name === "hit_asura") {
          const burst = this.#effectTex("ring_liner.tga") ?? this.ring
          const core = this.#effectTex("pok3.tga") ?? this.glow
          this.#emitBillboard(quads, center, camera, burst, {
            hw: 1.55 * (0.45 + t * 0.85), angle: t * 1.2, color: [1, 0.92, 0.65, (1 - t) * 0.95],
          })
          this.#emitBillboard(quads, center, camera, core, {
            hw: 0.95 * (1 - t * 0.35), angle: -t * 2, color: [1, 0.98, 0.85, (1 - t) * 0.9],
          })
        } else if (effect.name === "napalm_hit") {
          const ring = this.#effectTex("invenom_ring.bmp") ?? this.ring
          const core = this.#effectTex("pok2.tga") ?? this.glow
          this.#emitBillboard(quads, center, camera, ring, {
            hw: 0.48 + t * 0.92, angle: t * 2.2, color: [0.74, 0.45, 1, (1 - t) * 0.94],
          })
          this.#emitBillboard(quads, center, camera, core, {
            hw: 0.56 * (1 - t * 0.3), color: [0.88, 0.7, 1, (1 - t) * 0.88],
          })
        } else {
          this.#emitBillboard(quads, center, camera, this.#effectTex("pok3.tga") ?? this.glow, {
            hw: 0.72 * (0.45 + t * 0.85), angle: t * 1.4, color: [1, 0.95, 0.82, (1 - t) * 0.95],
          })
        }
        return
      }
      case "earthquake": {
        // Massive MVP Earthquake shockwaves: 3 staggered crimson-amber expanding ground rings + erupting fissures.
        const dur = 1450
        if (age >= dur) { effect.done = true; return }
        const flatRing = this.#effectTex("firering.tga") ?? this.#effectTex("ring_liner.tga") ?? this.ring
        const ringYel = this.#effectTex("ring_yellow.tga") ?? this.swirl
        const spark = this.#effectTex("fire_blast.bmp") ?? this.#effectTex("pok3.tga") ?? this.glow
        for (let wave = 0; wave < 3; wave++) {
          const lt = (age - wave * 240) / 900
          if (lt <= 0 || lt >= 1) continue
          const alpha = Math.sin(lt * Math.PI) * 0.92
          this.#emitRing(quads, origin, flatRing, {
            radius: 1.0 + lt * 10.5, yOffset: 0.14 + wave * 0.04, spin: lt * (wave % 2 ? -2.2 : 2.2),
            color: [1, 0.38, 0.14, alpha],
          })
          this.#emitCylinder(quads, origin, ringYel, {
            bottomRadius: 0.9 + lt * 8.5, topRadius: 1.8 + lt * 10.2, height: 2.4 * (1 - lt * 0.45),
            spin: -lt * 2.5, color: [1, 0.62, 0.2, alpha * 0.68],
          })
        }
        const t = age / dur
        const pillarAlpha = Math.sin(t * Math.PI) * 0.9
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + 0.3
          const r = 1.6 + t * 6.8 + (i % 2) * 1.1
          const p = [origin[0] + Math.cos(ang) * r, origin[1] + 0.8 + Math.sin(t * Math.PI) * 1.4, origin[2] + Math.sin(ang) * r]
          this.#emitBillboard(quads, p, camera, spark, { hw: 0.95, hh: 1.45, color: [1, 0.48, 0.18, pillarAlpha] })
        }
        return
      }
      case "pulsestrike": {
        // Official RO Pulse Strike (EF_SOULBREAKER2): radial purple-crimson slash shockwave exploding outward.
        const dur = 760
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = (1 - t) * 0.95
        const flatRing = this.#effectTex("ring_liner.tga") ?? this.#effectTex("ring2.bmp") ?? this.ring
        const ringRed = this.#effectTex("ring_red.tga") ?? this.swirl
        const slash = this.#effectTex("e9_sonic_wave.tga") ?? this.#effectTex("pok3.tga") ?? this.glow
        this.#emitRing(quads, origin, flatRing, { radius: 0.8 + t * 7.8, yOffset: 0.16, spin: t * 3.5, color: [0.85, 0.28, 1, alpha] })
        this.#emitCylinder(quads, origin, ringRed, {
          bottomRadius: 0.6 + t * 6.5, topRadius: 1.2 + t * 7.6, height: 2.0 * (1 - t * 0.4),
          spin: -t * 4, color: [1, 0.25, 0.55, alpha * 0.78],
        })
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2
          const dist = 0.7 + t * 5.8
          const c = [origin[0] + Math.cos(ang) * dist, origin[1] + 1.1, origin[2] + Math.sin(ang) * dist]
          this.#emitBillboard(quads, c, camera, slash, { hw: 0.85 + t * 0.55, angle: ang, color: [0.92, 0.35, 1, alpha] })
        }
        return
      }
      case "helljudgement": {
        // Massive dark-crimson infernal shockwave & pillars (NPC_HELLJUDGEMENT).
        const dur = 1150
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.94
        const flatRing = this.#effectTex("invenom_ring.bmp") ?? this.#effectTex("ring_liner.tga") ?? this.ring
        const ringRed = this.#effectTex("ring_red.tga") ?? this.swirl
        const cross = this.#effectTex("cross1.bmp") ?? this.#effectTex("curse.bmp") ?? this.glow
        this.#emitRing(quads, origin, flatRing, { radius: 1.2 + t * 9.5, yOffset: 0.14, spin: t * 2.4, color: [0.95, 0.1, 0.25, alpha] })
        this.#emitRing(quads, origin, this.circle, { radius: 1.0 + t * 7.2, yOffset: 0.18, spin: -t * 3.0, color: [0.65, 0.12, 0.9, alpha * 0.85] })
        this.#emitCylinder(quads, origin, ringRed, {
          bottomRadius: 1.0 + t * 6.2, topRadius: 2.0 + t * 8.4, height: 3.4 * (1 - t * 0.35),
          spin: t * 3, color: [0.9, 0.12, 0.32, alpha * 0.72],
        })
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + t * 1.4
          const dist = 1.4 + t * 5.2
          const c = [origin[0] + Math.cos(ang) * dist, origin[1] + 1.3 + t * 1.1, origin[2] + Math.sin(ang) * dist]
          this.#emitBillboard(quads, c, camera, cross, { hw: 0.85, hh: 1.15, color: [1, 0.18, 0.32, alpha] })
        }
        return
      }
      case "edp_aura": {
        // Assassin Cross Enchant Deadly Poison: swirling violet venom column + rising toxic sparks.
        const dur = 900
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.65
        const tex = this.#effectTex("ring_blue.tga") ?? this.swirl
        const spark = this.#effectTex("pok1.tga") ?? this.glow
        this.#emitCylinder(quads, origin, tex, {
          bottomRadius: 0.72, topRadius: 0.42 + t * 0.48, height: 2.3 * Math.min(1, t * 2.2), sides: 14,
          spin: t * 5.2, color: [0.68, 0.16, 0.92, alpha],
        })
        this.#emitRing(quads, origin, this.circle, { radius: 0.9 + t * 0.55, yOffset: 0.08, spin: -t * 3.2, color: [0.58, 0.14, 0.88, alpha * 0.75] })
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + t * 4.5
          const r = 0.45 + 0.35 * Math.sin(t * Math.PI)
          const pt = [origin[0] + Math.cos(ang) * r, origin[1] + 0.25 + ((t * 1.4 + i / 6) % 1) * 2.1, origin[2] + Math.sin(ang) * r]
          this.#emitBillboard(quads, pt, camera, spark, { hw: 0.18, color: [0.76, 0.26, 1, alpha] })
        }
        return
      }
      case "cloak_puff": {
        // Quick pale shadow-mist burst when entering Cloaking.
        const dur = 480
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = (1 - t) * 0.45
        const tex = this.#effectTex("fog.tga") ?? this.glow
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + t * 1.6
          const r = 0.2 + t * 0.65
          const pt = [origin[0] + Math.cos(ang) * r, origin[1] + 0.7 + t * 0.5, origin[2] + Math.sin(ang) * r]
          this.#emitBillboard(quads, pt, camera, tex, { hw: 0.55 + t * 0.35, color: [0.75, 0.8, 0.92, alpha], blend: [5, 6], glow: false })
        }
        return
      }
      case "grandcross":
      case "granddarkness": {
        // Authentic RO 4-arm cross of vertical light pillars (Holy Grand Cross / Dark Grand Cross).
        // Thirteen overlapping additive pillars sum quickly, so keep each pillar's alpha controlled
        // so the cross reads crisply instead of washing out into a solid white rectangle.
        const dur = 1350
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const dark = effect.name === "granddarkness"
        const fade = Math.sin(t * Math.PI)
        const pillarAlpha = fade * 0.24
        const tex = this.#effectTex(dark ? "ring_red.tga" : "ring_yellow.tga") ?? this.swirl
        const pillarCol = dark ? [0.78, 0.16, 0.94, pillarAlpha] : [1, 0.84, 0.38, pillarAlpha]
        const ringCol = dark ? [0.92, 0.18, 0.36, fade * 0.55] : [1, 0.82, 0.32, fade * 0.55]
        const arms = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [3, 0], [-3, 0], [0, 3], [0, -3]]
        for (const [gx, gz] of arms) {
          const center = gx === 0 && gz === 0
          const spot = [origin[0] + gx * 1.05, origin[1], origin[2] + gz * 1.05]
          this.#emitCylinder(quads, spot, tex, {
            bottomRadius: center ? 0.56 : 0.48, topRadius: center ? 0.56 : 0.48,
            height: 4.0 * Math.min(1, t * 2.6), sides: 4, spin: Math.PI / 4,
            color: pillarCol, glow: center ? undefined : false,
          })
        }
        this.#emitRing(quads, origin, this.circle, { radius: 3.3, yOffset: 0.09, spin: t * 1.5, color: ringCol, glow: false })
        return
      }
      case "breath_fire":
      case "breath_ice":
      case "breath_thunder":
      case "breath_acid":
      case "breath_dark": {
        // Sweeping elemental breath cone from boss toward target (or radiating outward if no target point).
        const dur = 820
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const target = effect.to?.()
        let dx = 0, dz = 1
        if (target) {
          const vx = target[0] - origin[0]
          const vz = target[2] - origin[2]
          const len = Math.hypot(vx, vz) || 1
          dx = vx / len
          dz = vz / len
        }
        const px = -dz, pz = dx
        const palette = {
          breath_fire: { tex: "fire_0001.bmp", color: [1, 0.48, 0.14], ring: "firering.tga" },
          breath_ice: { tex: "ice_block2.bmp", color: [0.65, 0.92, 1], ring: "freezing_circle.bmp", normal: true },
          breath_thunder: { tex: "lightning.bmp", color: [0.85, 0.92, 1], ring: "ring_liner.tga" },
          breath_acid: { tex: "gas_smoke.bmp", color: [0.52, 0.95, 0.28], ring: "ring2.bmp" },
          breath_dark: { tex: "devil_fire01.bmp", color: [0.76, 0.22, 0.96], ring: "invenom_ring.bmp" },
        }[effect.name]
        const puffTex = this.#effectTex(palette.tex) ?? this.glow
        const ringTex = this.#effectTex(palette.ring) ?? this.ring
        for (let i = 0; i < 12; i++) {
          const lt = (age - i * 38) / 480
          if (lt <= 0 || lt >= 1) continue
          const dist = 0.8 + lt * 7.2
          const spread = (scatter(i + 1, 13) - 0.5) * (0.8 + lt * 3.4)
          const c = [origin[0] + dx * dist + px * spread, origin[1] + 0.9 + (1 - lt) * 0.5, origin[2] + dz * dist + pz * spread]
          const alpha = Math.sin(lt * Math.PI) * 0.92
          this.#emitBillboard(quads, c, camera, puffTex, {
            hw: 0.55 + lt * 0.85, angle: lt * 3 + i,
            blend: palette.normal ? [5, 6] : [5, 2], discardBlack: !palette.normal,
            color: [...palette.color, alpha],
          })
        }
        this.#emitRing(quads, origin, ringTex, { radius: 0.9 + t * 2.8, yOffset: 0.1, spin: t * 3, color: [...palette.color, (1 - t) * 0.7] })
        return
      }
      case "wide_freeze":
      case "wide_curse":
      case "wide_stone":
      case "wide_stun":
      case "wide_silence":
      case "wide_sleep":
      case "wide_bleed":
      case "wide_drain": {
        // Wide-area boss status pulse wave radiating outward so the player clearly sees MVP status AoEs.
        const dur = 980
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.9
        const styles = {
          wide_freeze: { color: [0.45, 0.88, 1], cyl: "ring_blue.tga", flat: "freezing_circle.bmp" },
          wide_curse: { color: [0.72, 0.16, 0.95], cyl: "ring_red.tga", flat: "invenom_ring.bmp" },
          wide_stone: { color: [0.78, 0.68, 0.45], cyl: "ring_yellow.tga", flat: "ring_liner.tga" },
          wide_stun: { color: [1, 0.85, 0.25], cyl: "ring_yellow.tga", flat: "ring_liner.tga" },
          wide_silence: { color: [0.65, 0.78, 1], cyl: "ring_white.tga", flat: "ring2.bmp" },
          wide_sleep: { color: [0.74, 0.62, 1], cyl: "ring_blue.tga", flat: "ring2.bmp" },
          wide_bleed: { color: [0.95, 0.14, 0.2], cyl: "ring_red.tga", flat: "invenom_ring.bmp" },
          wide_drain: { color: [0.45, 0.55, 1], cyl: "ring_blue.tga", flat: "ring_liner.tga" },
        }[effect.name]
        const flatTex = this.#effectTex(styles.flat) ?? this.ring
        const cylTex = this.#effectTex(styles.cyl) ?? this.swirl
        this.#emitRing(quads, origin, flatTex, { radius: 1.0 + t * 9.5, yOffset: 0.14, spin: t * 2.5, color: [...styles.color, alpha] })
        this.#emitCylinder(quads, origin, cylTex, {
          bottomRadius: 0.8 + t * 7.8, topRadius: 1.4 + t * 8.8, height: 1.8 * (1 - t * 0.4),
          spin: -t * 3, color: [...styles.color, alpha * 0.62],
        })
        return
      }
      case "powerup": {
        // Classic RO MVP Power Up / Rush (EF_AGIUP 456): surging crimson-gold flaring power cylinders.
        const dur = 1200
        if (age >= dur) { effect.done = true; return }
        const ringRed = this.#effectTex("ring_red.tga") ?? this.swirl
        const ringYel = this.#effectTex("ring_yellow.tga") ?? this.swirl
        for (let i = 0; i < 3; i++) {
          const lt = (age - i * 140) / 860
          if (lt <= 0 || lt >= 1) continue
          const alpha = Math.sin(lt * Math.PI) * 0.85
          this.#emitCylinder(quads, origin, i % 2 === 0 ? ringRed : ringYel, {
            bottomRadius: 0.4 + lt * 2.4, topRadius: 0.8 + lt * 3.8, height: 2.8,
            spin: (i % 2 ? -1 : 1) * lt * 4, color: i % 2 === 0 ? [1, 0.25, 0.2, alpha] : [1, 0.82, 0.3, alpha * 0.8],
          })
        }
        return
      }
      case "summon": {
        // Summon Slave / Call Slave arcane summoning circle + rising light column.
        const dur = 920
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.88
        const ring = this.#effectTex("ring_white.tga") ?? this.swirl
        this.#emitRing(quads, origin, this.circle, { radius: 1.1 + t * 3.2, yOffset: 0.12, spin: t * 3.2, color: [0.72, 0.86, 1, alpha] })
        this.#emitCylinder(quads, origin, ring, {
          bottomRadius: 0.7 + t * 1.8, topRadius: 1.2 + t * 2.4, height: 3.0 * (1 - t * 0.25),
          spin: -t * 3, color: [0.85, 0.72, 1, alpha * 0.72],
        })
        return
      }
      case "soul_change": {
        // Official RO EF_SOULCHANGE (407) / PF_SOULCHANGE (Soul Exhale): luminous cyan-white SP orbs and
        // rising spirit rings streaming from caster into target (or swirling upward on the target alone).
        const dur = 820
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const dest = effect.to?.() ?? origin
        const hasSpan = Math.hypot(dest[0] - origin[0], dest[2] - origin[2]) > 0.25
        const spark = this.#effectTex("pok2.tga") ?? this.glow
        const ring = this.#effectTex("ring_blue.tga") ?? this.#effectTex("ring_white.tga") ?? this.swirl
        if (hasSpan) {
          for (let i = 0; i < 8; i++) {
            const lt = (age - i * 48) / 420
            if (lt <= 0 || lt >= 1) continue
            const arc = Math.sin(lt * Math.PI) * 1.15
            const sway = Math.sin(lt * Math.PI * 2 + i * 1.3) * 0.24
            const x = origin[0] + (dest[0] - origin[0]) * lt + sway
            const y = origin[1] + 0.95 + (dest[1] - origin[1]) * lt + arc
            const z = origin[2] + (dest[2] - origin[2]) * lt - sway
            const a = Math.sin(lt * Math.PI) * 0.95
            this.#emitBillboard(quads, [x, y, z], camera, spark, { hw: 0.34, color: [0.58, 0.88, 1, a] })
          }
        }
        // Rising SP aura cylinder & soft glowing ring at the recipient.
        const rt = Math.max(0, Math.min(1, (age - (hasSpan ? 140 : 0)) / 660))
        if (rt > 0 && rt < 1) {
          const alpha = Math.sin(rt * Math.PI) * 0.88
          this.#emitCylinder(quads, dest, ring, {
            bottomRadius: 0.72 + rt * 0.28, topRadius: 0.52 + rt * 0.22, height: 2.2 + rt * 1.4,
            spin: rt * 4.5, color: [0.48, 0.84, 1, alpha * 0.78],
          })
          this.#emitRing(quads, dest, ring, {
            radius: 0.65 + rt * 0.55, yOffset: 0.14 + rt * 1.8, spin: -rt * 4, color: [0.76, 0.95, 1, alpha * 0.9],
          })
        }
        return
      }
      case "blooddrain":
      case "energydrain": {
        // Official RO EF_BLOODDRAIN (216) / EF_ENERGYDRAIN (217): glowing orbs streaming from target into caster.
        const dur = 680
        if (age >= dur) { effect.done = true; return }
        const target = effect.to?.() ?? [origin[0] + 1.8, origin[1], origin[2] + 1.8]
        const blood = effect.name === "blooddrain"
        const color = blood ? [1, 0.18, 0.24] : [0.42, 0.56, 1]
        const spark = this.#effectTex("pok2.tga") ?? this.glow
        for (let i = 0; i < 6; i++) {
          const lt = (age - i * 55) / 420
          if (lt <= 0 || lt >= 1) continue
          const arc = Math.sin(lt * Math.PI) * 1.1
          const x = target[0] + (origin[0] - target[0]) * lt
          const y = target[1] + 1.0 + (origin[1] - target[1]) * lt + arc
          const z = target[2] + (origin[2] - target[2]) * lt
          this.#emitBillboard(quads, [x, y, z], camera, spark, { hw: 0.42, color: [...color, Math.sin(lt * Math.PI) * 0.95] })
        }
        return
      }
      case "arrival": {
        // Someone lands here: a low ring of blue light round the feet that swells and sinks again, with nothing
        // above it, as the original client shows it: brightest a third of a second after landing, gone after about
        // three quarters, and about a cell and a half wide.
        const dur = 750
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const swell = Math.sin(t * Math.PI)
        const tex = this.#effectTex("ring_blue.tga") ?? this.swirl
        for (const [foot, top, height, turn] of [[0.35, 0.8, 0.22, 2], [0.5, 0.85, 0.42, -2.5]]) {
          this.#emitCylinder(quads, origin, tex, {
            bottomRadius: foot, topRadius: top, height: height * swell, spin: t * turn, sides: 20, color: [0.3, 0.36, 1, 0.75 * swell],
          })
        }
        return
      }
      // The next ones are measured on recordings of the original client, and use the install's own pictures.
      case "berserk_streaks": {
        // Berserk Potion: a pale pillar of light behind the character at first, and red streaks that rise around the character.
        if (age >= 2480) { effect.done = true; return }
        this.#emitPillar(quads, origin, age, { lasts: 800, rise: 12 })
        this.#emitStreaks(quads, origin, camera, age, {
          from: 220, until: 1820, every: 67, lasts: 660, strength: 0.7, color: [1, 0.1, 0.1],
          height: (seconds, chance) => 0.6 + (3.6 + chance * 9) * seconds,
        })
        return
      }
      // Concentration Potion's pillar ends together with its file, and Awakening Potion's starts half a second late.
      case "concentration_pillar": {
        if (age >= 380) { effect.done = true; return }
        this.#emitPillar(quads, origin, age, { lasts: 833, rise: 24 })
        return
      }
      case "awakening_pillar": {
        if (age >= 1000) { effect.done = true; return }
        this.#emitPillar(quads, origin, age - 500, { lasts: 500, rise: 23 })
        return
      }
      case "slow": {
        // Slow Potion: the word SLOW sinks down the body, among white streaks.
        const dur = 1670
        if (age >= dur) { effect.done = true; return }
        this.#emitStreaks(quads, origin, camera, age, {
          from: 0, until: 800, every: 25, lasts: 830, strength: 0.78 * Math.min(1, (dur - age) / 250), color: [1, 1, 1],
          height: (seconds, chance) => 3.6 + chance * 1.4 - 5.4 * seconds * seconds,
        })
        const t = age / dur
        const word = this.#effectTex("slow.bmp")
        if (word) this.#emitBillboard(quads, lifted(origin, camera, 2.25 - 1.35 * (1 - (1 - t) ** 2)), camera, word, {
          hw: 1.09, hh: 0.272, color: [1, 1, 1, 0.78 * Math.min(1, age / 230, (dur - age) / 250)], blend: [5, 6], glow: false,
        })
        return
      }
      case "cold_burst": {
        // Coldproof Potion: ice splinters fly out from the character's middle, and white mist spreads at the feet.
        const dur = 570
        if (age >= dur) { effect.done = true; return }
        const ice = this.#effectTex("ice.tga")
        const mist = this.#effectTex("smoke.tga")
        const middle = lifted(origin, camera, 0.65)
        // Nine splinters: every third one is long and fast.
        if (ice && age < 280) for (let i = 0; i < 9; i++) {
          const long = i % 3 === 0
          const angle = (i * 40 - 15 + scatter(i, effect.start) * 45) * Math.PI / 180
          const seconds = age / 1000
          const tip = long ? 0.9 + 27 * seconds - 43 * seconds * seconds : 0.5 + 11 * seconds - 17 * seconds * seconds
          const tail = Math.max(0, tip - (long ? 2.85 : 1.3))
          const at = reach => beside(middle, camera, Math.cos(angle) * reach, Math.sin(angle) * reach)
          this.#emitSpindle(quads, at(tail), at(tip), camera, ice, {
            half: long ? 0.15 : 0.07, waist: 0.35, angle, color: [1, 1, 1, Math.min(1, (280 - age) / 130)], blend: [5, 6],
          })
        }
        // Two clouds of mist, one after the other.
        if (mist) for (const [i, delay] of [0, 115].entries()) {
          const lived = age - delay
          if (lived <= 0 || lived >= 450) continue
          const size = 0.1 + Math.min(1, lived / 170) * 1.4 + lived / 450 * 0.2
          this.#emitBillboard(quads, middle, camera, mist, {
            hw: size, angle: (scatter(i, effect.start) - 0.5) * 0.7, color: [1, 1, 1, Math.min(1, (450 - lived) / 140)], blend: [5, 6], glow: false,
          })
        }
        return
      }
      case "sunlight": {
        // Box of Sunlight: three beams of light, one inside the other, that fall on the character from high up on the left.
        const dur = 3000
        if (age >= dur) { effect.done = true; return }
        const light = this.#effectTex("cloud11.tga")
        if (!light) return
        const alpha = 0.157 * Math.min(1, age / 667, (dur - age) / 667)
        for (let beam = 0; beam < 3; beam++) {
          const radius = 0.8 + beam * 0.4 + (beam === 1 ? 0.1 * Math.sin(age / 1000 * Math.PI / 6) : 0)
          const edge = (side, high) => {
            const angle = (beam * 25 + side * 72) * Math.PI / 180
            return [origin[0] + Math.cos(angle) * radius - 14 * high, origin[1] + 60 * high, origin[2] - Math.sin(angle) * radius + 14 * high]
          }
          for (let side = 0; side < 5; side++) quads.push({
            texture: light, anchor: origin, flat: true, blend: [5, 2], color: [0.9, 1, 0.9, alpha], discardBlack: false, glow: false,
            corners: [...edge(side, 1), ...edge(side + 1, 1), ...edge(side, 0), ...edge(side + 1, 0)],
          })
        }
        return
      }
      case "goddess": {
        // Goddess Of Blessing: she appears high above the character, opens her wings, loses feathers and fades. All of it
        // rises slowly. Six faint copies of the wings follow 50 milliseconds apart. The original client leaves out the
        // opacity that the sprite files give their parts (`evenly`), or the feathers would hardly show.
        const dur = 2690
        if (age >= dur) { effect.done = true; return }
        const part = (name, late, opacity) => {
          const lived = age - late
          const alpha = lived > 0 ? opacity(lived) : 0
          if (alpha <= 0) return
          const act = this.effectSprites.get(`data/sprite/\uC774\uD329\uD2B8/${name}`)?.act.actions[0]
          const picture = Math.min((act?.frames.length ?? 1) - 1, Math.max(0, Math.floor(lived / 50) - 10))
          this.#emitEffectSprite(quads, name, [origin[0], origin[1] + 8 + 1.2 * lived / 1000, origin[2]], camera,
            picture * (act?.interval || 100), 1, [1, 1, 1, alpha], { glow: false, evenly: true })
        }
        const wings = "\uCC9C\uC0AC\uB0A0\uAC1C"
        part("\uCC9C\uC0AC", 0, lived => Math.min(0.96, lived / 850, (dur - lived) / 1060))
        part(wings, 0, lived => Math.min(0.784, lived / 850, (1800 - lived) / 708))
        for (let copy = 1; copy <= 6; copy++) {
          const most = (40 - copy * 3) / 255
          part(wings, copy * 50, lived => Math.min(most, lived / 4250, most - (lived - 1250) / 1417))
        }
        part("\uAE43\uD1381", 0, lived => Math.min(lived / 850, (1307 - lived) / 1417))
        part("\uAE43\uD1382", 0, lived => Math.min(0.588, lived / 850, (1833 - lived) / 1417))
        // Eight thin rays that shoot outwards over the ground.
        const ray = this.#effectTex("ring_blue.tga")
        const steps = (age - 1083) * 0.06
        const alpha = Math.min(0.137, steps * 0.0196, 0.137 - (steps - 9) * 0.0078)
        if (!ray || alpha <= 0) return
        const near = (1 + steps) / 5
        const far = near + (2 + steps * 2) / 5
        const tall = Math.min(4, 2 + steps * 0.4) / 5
        for (let i = 0; i < 8; i++) for (const [turn, low, high, share] of [[-1, 0.1, 0.4, 1 / 3], [0, 0.2, 1, 1], [1, 0.1, 0.4, 1 / 3]]) {
          const angle = (i * 45 + turn) * Math.PI / 180
          const spot = (reach, y) => [origin[0] + Math.cos(angle) * reach, origin[1] + 0.04 + y, origin[2] - Math.sin(angle) * reach]
          quads.push({
            texture: ray, anchor: origin, flat: true, blend: [5, 2], color: [1, 1, 1, alpha * share], discardBlack: false, glow: false,
            // The picture fades from the ground upwards.
            corners: [...spot(near, tall * low), ...spot(far, tall * high), ...spot(near, 0), ...spot(far, 0)],
          })
        }
        return
      }
      case "bright_pillar": {
        // Kronos and the Vanberk Card: a pale pillar of light rises behind the character, and thin streaks shoot up in it.
        const dur = 1333
        if (age >= dur) { effect.done = true; return }
        const light = this.#effectTex("alpha_down.tga")
        if (!light) return
        const ticks = age * 0.06 + 2
        const fade = Math.min(1, (dur - age) / 433)
        // The foot of its near side is in front of the character and covers the boots. The rest is behind.
        const height = Math.min(10, ticks * 0.4 - ticks * ticks * 0.00167)
        const boots = Math.min(1.9, height)
        const facing = [camera.eye[0] - origin[0], camera.eye[2] - origin[2]]
        for (let side = 0; side < 16; side++) {
          const [from, to] = [side, side + 1].map(at => [Math.sin(at * Math.PI / 8) * 1.2, Math.cos(at * Math.PI / 8) * 1.2])
          const near = (from[0] + to[0]) * facing[0] + (from[1] + to[1]) * facing[1] > 0
          const at = (foot, y) => [origin[0] + foot[0], origin[1] + 0.04 + y, origin[2] + foot[1]]
          for (const [low, high] of near && height > boots ? [[0, boots], [boots, height]] : [[0, height]]) quads.push({
            texture: light, anchor: origin, flat: true, underfoot: !near || low > 0, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 1, 0.5 * fade],
            corners: [...at(from, high), ...at(to, high), ...at(from, low), ...at(to, low)],
            uvs: [side / 16, 1 - high / height, (side + 1) / 16, 1 - high / height, side / 16, 1 - low / height, (side + 1) / 16, 1 - low / height],
          })
        }
        for (let i = 0; i * 83.3 < age; i++) {
          const lived = age - i * 83.3
          if (lived >= 833) continue
          const angle = scatter(i, 1) * Math.PI * 2
          const reach = 0.4 + scatter(i, 2) * 0.8
          const y = lived * 0.024
          const edge = (x, high) => [origin[0] + Math.cos(angle) * reach + camera.view[0] * x, origin[1] + y + high, origin[2] + Math.sin(angle) * reach + camera.view[8] * x]
          quads.push({
            texture: light, anchor: origin, flat: true, underfoot: true, blend: [5, 6], discardBlack: false, glow: false, color: [1, 1, 1, Math.min(1, (833 - lived) / 278) * fade],
            // The streaks are evenly bright, so they show only the bright part of the picture.
            corners: [...edge(-0.035, 2.2), ...edge(0.035, 2.2), ...edge(-0.035, -1.2), ...edge(0.035, -1.2)], uvs: [0, 0.6, 1, 0.6, 0, 0.95, 1, 0.95],
          })
        }
        return
      }
      case "green_sparks": {
        // Akaraje and Glass of Illusion: ten sparks fly off the body, rise, fall back and shrink away.
        const dur = 833
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        for (let i = 0; i < 10; i++) {
          const angle = scatter(i, 1 + effect.start) * Math.PI * 2
          const slope = (scatter(i, 2) * 100 - 50) * Math.PI / 180
          const start = 0.8 + scatter(i, 3) * 0.6
          const speed = 0.1 + scatter(i, 4) * 0.1
          const lift = 0.12 + scatter(i, 5) * 0.18
          const reach = start * Math.cos(slope) + speed * (ticks - ticks * ticks * 0.005)
          this.#emitEffectSprite(quads, "particle7", [
            origin[0] + Math.cos(angle) * reach, origin[1] + 2 + start * Math.sin(slope) + lift * (ticks - ticks * ticks / 50), origin[2] + Math.sin(angle) * reach,
          ], camera, age, (1 + scatter(i, 6)) * (1 - age / dur), [1, 1, 1, Math.min(1, (dur - age) / 278)], { normal: true, glow: false })
        }
        return
      }
      case "fire_ring": {
        // Bloody Eater: a ring of fire spreads from the feet and turns.
        const dur = 500
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        this.#emitBillboard(quads, lifted(origin, camera, 0.57), camera, this.#effectTex("firering.tga"), {
          hw: (10 + 5.7 * ticks) * spritePixelSize, angle: (scatter(effect.start, 1) * 360 + 18 * ticks - 0.12 * ticks * ticks) * Math.PI / 180,
          color: [1, 1, 1, Math.min(1, (dur - age) / 250)], blend: [5, 6], discardBlack: false, glow: false,
        })
        return
      }
      case "haste_rays": {
        // Ixion Wings: twenty rays grow out of the body and turn, and four sparks circle up around it.
        const dur = 1667
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        const middle = lifted(origin, camera, 1.14)
        const ray = this.#effectTex("alpha_center.tga")
        if (ray && ticks < 80) for (let i = 0; i < 20; i++) {
          const speed = 1 + scatter(i, 2) * 6
          const first = Math.min(ticks, 40)
          const angle = scatter(i, 1 + effect.start) * 360 + speed * (first - first * first / 240) + Math.max(0, ticks - 40) * (1.5 + scatter(i, 3))
          const long = first * (3.85 + scatter(i, 4) * 1.5) * spritePixelSize
          const half = 0.5 + scatter(i, 5) * 2.5
          const tip = side => beside(middle, camera, Math.cos((angle + side * half) * Math.PI / 180) * long, Math.sin((angle + side * half) * Math.PI / 180) * long)
          quads.push({
            texture: ray, anchor: middle, flat: false, blend: [5, 2], color: [1, 1, 1, 1], discardBlack: false, glow: false,
            corners: [...middle, ...middle, ...tip(1), ...tip(-1)], uvs: [0.5, 0, 0.5, 0, 0, 1, 1, 1],
          })
        }
        for (let i = 0; i < 4; i++) {
          const angle = (i * 90 + 0.3 * ticks + 0.1 * ticks * ticks) * Math.PI / 180
          this.#emitEffectSprite(quads, "particle1", [origin[0] + Math.cos(angle) * 1.4, origin[1] + 0.02 * ticks + 0.0002 * ticks * ticks, origin[2] - Math.sin(angle) * 1.4],
            camera, age, 1.2, [1, 1, 1, Math.min(1, (dur - age) / 167)], { glow: false })
        }
        return
      }
      case "wind_arcs": {
        // Hodremlin Card: four crescents of wind circle the body for five seconds.
        const dur = 5000
        if (age >= dur) { effect.done = true; return }
        const wind = this.#effectTex("cloud11.tga")
        if (!wind) return
        const ticks = age * 0.06
        const alpha = Math.min(110, ticks * 10) / 255
        for (let arc = 0; arc < 4; arc++) {
          const span = Math.min(120, 90 - arc * 20 + ticks * 3)
          const reach = 0.6 + arc * 0.04
          const edge = piece => {
            const angle = (arc * 10 + ticks * 5 + piece * span / 20) * Math.PI / 180
            const at = y => [origin[0] + Math.cos(angle) * reach, origin[1] + y, origin[2] - Math.sin(angle) * reach]
            return { low: at(1.6), high: at(2.2 - arc * 0.1) }
          }
          for (let piece = 0; piece < 20; piece++) {
            const [left, right] = [edge(piece), edge(piece + 1)]
            quads.push({
              texture: wind, anchor: origin, flat: true, underfoot: true, blend: [5, 2], discardBlack: false, glow: false, color: [0.39, 0.39, 1, alpha],
              uv: [piece / 20, (piece + 1) / 20], corners: [...left.high, ...right.high, ...left.low, ...right.low],
            })
          }
        }
        return
      }
      case "blue_pillar": {
        // A Gift Box: four wide tubes of blue light, one after the other, rise around the character and sink again.
        const dur = 16650
        if (age >= dur) { effect.done = true; return }
        const light = this.#effectTex("ring_blue.tga")
        if (!light) return
        const ticks = age * 0.06
        for (let tube = 0; tube < 4; tube++) {
          const clock = ticks + 3 + tube * 30
          const height = Math.sin(Math.min(90, clock - 200) * Math.PI / 180) * Math.max(0, 24 - Math.max(0, clock - 800) * 0.2)
          if (clock > 200 && height > 0) this.#emitCylinder(quads, origin, light, {
            bottomRadius: 2.2 + tube * 0.1, topRadius: 2.2 + tube * 0.1, height, yOffset: 0, spin: (tube * 90 + ticks) * Math.PI / 180,
            color: [0.39, 0.39, 1, 0.275 * Math.min(1, (dur - age) / 300)], blend: [5, 2], discardBlack: false, glow: false,
          })
        }
        return
      }
      case "light_sphere": {
        // Regeneration Potion: blue rays grow out of the character's middle in all directions, and each one swells and shrinks.
        const dur = 9000
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06
        const alpha = Math.max(0, 40 - Math.max(0, ticks - 500)) / 255
        const middle = [origin[0], origin[1] + 2, origin[2]]
        const ray = this.#effectTex("white02.bmp")
        const grown = Math.min(2, 0.2 * 1.02 ** ticks)
        if (ray && alpha > 0) for (const { group, color } of [{ group: 0, color: [0.41, 0.41, 1, alpha] }, { group: 1, color: [0.22, 0.22, 0.88, alpha] }]) {
          for (let i = 0; i < 160; i++) {
            const n = i + group * 160
            const slope = scatter(n, 1) * Math.PI * 2
            const angle = scatter(n, 2) * Math.PI * 2
            const long = grown * (1 + Math.sin((scatter(n, 3) * 360 + ticks * (1 + n % 2)) * Math.PI / 180))
            const tip = [middle[0] + Math.cos(slope) * Math.cos(angle) * long, middle[1] - Math.sin(slope) * long, middle[2] - Math.cos(slope) * Math.sin(angle) * long]
            for (const [x, z] of [[0.1, 0], [0, 0.1]]) quads.push({
              texture: ray, anchor: origin, flat: true, underfoot: true, blend: [5, 2], color, discardBlack: false, glow: false,
              corners: [...tip, ...tip, middle[0] + x, middle[1], middle[2] + z, middle[0] - x, middle[1], middle[2] - z], uvs: [1, 0, 1, 1, 0, 0, 0, 1],
            })
          }
        }
        this.#emitBillboard(quads, middle, camera, this.#effectTex("thunder_center.bmp"), {
          hw: 0.75, color: [0.7, 0.85, 1, Math.min(1, ticks / 60) * alpha * 6.375], blend: [5, 2], discardBlack: false, glow: false, underfoot: true,
        })
        return
      }
      case "red_beams": {
        // Glorious Tablet: twenty red beams with a white core burst from the body after 0.4 seconds.
        const dur = 850
        if (age >= dur) { effect.done = true; return }
        const beam = this.#effectTex("alpha_center.tga")
        const ticks = age * 0.06 - 23
        if (!beam || ticks <= 0) return
        const alpha = Math.min(ticks * 20, 200, 200 - (ticks - 12) * 15) / 255
        if (alpha <= 0) return
        const long = 0.4 * 1.15 ** ticks
        const middle = [origin[0], origin[1] + 2.4, origin[2]]
        for (const { half, color } of [{ half: 5, color: [1, 0, 0, alpha] }, { half: 2, color: [0, 1, 1, alpha] }]) {
          for (let i = 0; i < 20; i++) {
            const tilt = scatter(i, 1 + effect.start) * Math.PI * 2
            const tip = side => {
              const angle = ((i % 4) * 90 + Math.floor(i / 4) * 22 + side * half) * Math.PI / 180
              const across = Math.cos(angle) * long
              return [middle[0] + Math.cos(tilt) * across, middle[1] - Math.sin(tilt) * across, middle[2] - Math.sin(angle) * long]
            }
            quads.push({
              texture: beam, anchor: origin, flat: true, underfoot: true, blend: [5, 2], color, discardBlack: false, glow: false,
              corners: [...middle, ...middle, ...tip(-1), ...tip(1)], uvs: [0.5, 0, 0.5, 0, 0, 1, 1, 1],
            })
          }
        }
        return
      }
      case "coins": {
        // A Gift Box: five coins fly out a third of a second after its picture starts, and bounce off the ground. `onLand` is
        // called each time a coin touches it.
        const dur = 1500
        if (age >= dur) { effect.done = true; return }
        const ticks = age * 0.06 - 20
        // Its sprite is asked for at once, so that it is there when the coins are due.
        if (ticks <= 0) { this.#emitEffectSprite(quads, "\uB3D9\uC804", origin, camera, 0, 1, [1, 1, 1, 0]); return }
        for (let i = 0; i < 5; i++) {
          const lasts = 40 + scatter(i, 1 + effect.start) * 30
          if (ticks >= lasts) continue
          const angle = Math.floor(scatter(i, 2 + effect.start) * 12) * Math.PI / 6
          const speed = 0.1 + scatter(i, 3) * 0.1
          let rise = 0.4 + scatter(i, 4) * 0.8
          const pull = rise * 4 / lasts
          let y = 2
          let landed = 0
          for (let tick = 1; tick <= ticks; tick++) {
            rise -= pull
            y += rise
            if (y < 0 && rise < 0) {
              rise /= -1.5
              landed++
            }
          }
          if (landed > (effect.landed[i] ?? 0)) effect.onLand?.(now)
          effect.landed[i] = landed
          const reach = 0.4 + scatter(i, 5) * 0.2 + speed * (ticks - ticks * ticks / lasts / 7)
          this.#emitEffectSprite(quads, "\uB3D9\uC804", [origin[0] + Math.cos(angle) * reach, origin[1] + Math.max(0, y), origin[2] + Math.sin(angle) * reach],
            camera, age * 6, 2, [1, 1, 1, Math.min(1, (lasts - ticks) / lasts * 3)], { normal: true, glow: false })
        }
        return
      }
      case "golden_burst": {
        // Durian: four rings of golden light around the feet, checked ray by ray against a recording. Each ring is tall on one
        // side and runs out to nothing, and together they look like rays. The rings turn half a circle in a second, tip outward
        // and widen. The character stands in front of them, but the near sides pass over the feet after 0.17 seconds.
        const seconds = age / 1000
        const alpha = Math.min(seconds * 4.7, 0.784 - (seconds - 0.167) * 0.47)
        if (seconds > 0.167 && alpha <= 0) { effect.done = true; return }
        const light = this.#effectTex("ring_yellow.tga")
        if (!light || alpha <= 0) return
        const degrees = Math.PI / 180
        const tilt = Math.max(30, 80 - seconds * 60) * degrees
        const pieces = 20
        for (let ring = 0; ring < 4; ring++) {
          const foot = 0.2 + ring * 0.2 + seconds * 1.2
          const tallest = 5 + 0.75 * Math.sin((ring * 90 + seconds * 60) * degrees)
          const edge = piece => {
            const angle = (12 + ring * 90 + seconds * 180 + piece * 360 / pieces) * degrees
            const long = tallest * Math.sin(piece / pieces * Math.PI)
            const at = (reach, y) => [origin[0] + Math.cos(angle) * reach, origin[1] + y, origin[2] - Math.sin(angle) * reach]
            return { near: Math.sin(angle) < 0, top: at(foot + Math.cos(tilt) * long, 0.05 + Math.sin(tilt) * long), bottom: at(foot, 0.05) }
          }
          for (let piece = 0; piece < pieces; piece++) {
            const [left, right] = [edge(piece), edge(piece + 1)]
            quads.push({
              texture: light, anchor: origin, flat: true, underfoot: seconds < 0.17 || !left.near || !right.near, glow: false, blend: [5, 6], discardBlack: true, color: [1, 1, 1, alpha],
              uv: [piece / pieces, (piece + 1) / pieces], corners: [...left.top, ...right.top, ...left.bottom, ...right.bottom],
            })
          }
        }
        return
      }
      case "food": {
        // The light behind someone who eats (EF_EXIT). Sizes and times are measured on a recording of the original client.
        const dur = 1580
        if (age >= dur) { effect.done = true; return }
        const fade = Math.min(1, age / 500, (dur - age) / 300)
        const light = this.#effectTex("alpha_down.tga")
        if (light) this.#emitCylinder(quads, origin, light, {
          bottomRadius: 0.88, topRadius: 0.88, height: 7, color: [1, 1, 1, 0.36 * fade], blend: [5, 6], discardBlack: false, glow: false, underfoot: true,
        })
        // A star every 0.13 seconds, somewhere around the light. It slows down as it rises, and fades at the end.
        for (let i = 0; i * 133 < age; i++) {
          const seconds = (age - i * 133) / 1000
          if (seconds >= 0.78) continue
          const angle = i * 2.4 + effect.start
          const at = [origin[0] + Math.cos(angle) * 1.2, origin[1] + 13.2 * seconds - 4.6 * seconds * seconds, origin[2] + Math.sin(angle) * 1.2]
          const alpha = Math.min(1, (0.78 - seconds) / 0.2, (dur - age) / 300)
          this.#emitEffectSprite(quads, "particle1", at, camera, age, 0.5, [1, 1, 1, alpha], { glow: false })
        }
        return
      }
      case "teleport": {
        // Classic RO bright white-cyan vertical teleportation light pillar.
        const dur = 520
        if (age >= dur) { effect.done = true; return }
        const t = age / dur
        const alpha = Math.sin(t * Math.PI) * 0.9
        const tex = this.#effectTex("ring_white.tga") ?? this.swirl
        this.#emitCylinder(quads, origin, tex, {
          bottomRadius: 0.95 * (1 - t * 0.55), topRadius: 0.7 * (1 - t * 0.35), height: 4.5,
          spin: t * 5, color: [0.82, 0.94, 1, alpha],
        })
        return
      }
      default:
        effect.done = true
    }
  }

  #circleQuads(effect, origin, now, quads) {
    const age = now - effect.start
    if (age > effect.duration + 300) {
      effect.done = true
      return
    }
    const fadeIn = Math.min(1, age / 200)
    const fadeOut = age > effect.duration ? 1 - (age - effect.duration) / 300 : 1
    const alpha = 0.85 * fadeIn * fadeOut
    const size = effect.size * (0.8 + 0.2 * fadeIn)
    for (const [spin, radius, strength] of [[age * 0.0006, size, alpha], [-age * 0.0011, size * 0.62, alpha * 0.7]]) {
      const corner = (dx, dz) => {
        const x = dx * Math.cos(spin) - dz * Math.sin(spin)
        const z = dx * Math.sin(spin) + dz * Math.cos(spin)
        return [origin[0] + x, origin[1] + 0.06, origin[2] + z]
      }
      quads.push({
        texture: this.circle, anchor: origin, flat: true, blend: [5, 2], underfoot: true, glow: false,
        corners: [...corner(-radius, -radius), ...corner(radius, -radius), ...corner(-radius, radius), ...corner(radius, radius)],
        color: [...effect.color, strength * 0.65],
      })
    }
  }

  #auraQuads(effect, origin, camera, now, quads) {
    const age = now - effect.start
    const { duration } = effect
    if (age >= duration) {
      effect.done = true
      return
    }
    // What opens up does so over the first second, or over the whole cast when it is shorter.
    const opening = Math.min(1, age / Math.min(duration, 1000))
    const fade = (age < duration / 4 ? age / (duration / 4) : age > duration * 0.75 ? (duration - age) / (duration / 4) : 1) * (this.auraShare ?? 1)
    const first = quads.length
    for (const layer of effect.layers) {
      const texture = this.#effectTex(layer.texture)
      if (layer.flares) {
        this.#emitFlares(quads, origin, camera, texture, flareCones(age / flareTicks, duration / flareTicks), { color: layer.color, share: this.auraShare ?? 1 })
        continue
      }
      this.#emitCylinder(quads, origin, texture, {
        bottomRadius: layer.bottom,
        topRadius: layer.grow === "top" ? layer.top * opening : layer.top,
        height: layer.grow === "height" ? layer.height * opening : layer.height,
        spin: layer.spin ? (now / 4 / 180) * Math.PI : 0,
        sides: 24, around: camera,
        color: [...layer.color, layer.alpha * fade],
        blend: layer.add ? [5, 2] : [5, 6],
      })
    }
    // A sign that someone is casting, not light the spell throws: it stays out of the glow, or a party
    // casting together lights up the whole screen.
    for (let index = first; index < quads.length; index++) quads[index].glow = false
  }

  #targetQuads(effect, now, quads) {
    const age = now - effect.start
    if (age >= effect.duration) {
      effect.done = true
      return
    }
    const texture = this.#effectTex("magic_target.tga")
    if (!texture) return
    // The game turns the picture 0.5 / size radians each tick of 60 a second.
    const angle = (0.5 / effect.size) * Math.floor(age / (1000 / 60))
    const alpha = (128 + Math.trunc(40 * Math.sin(angle))) / 255
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const { size, points } = effect
    // The picture's place at a corner of the square (0..1 across it, north up), turned about the middle.
    const uvAt = (x, y) => {
      const u = x / size - 0.5
      const v = 0.5 - y / size
      return [cos * u - sin * v + 0.5, sin * u + cos * v + 0.5]
    }
    const point = (x, y) => points[y * (size + 1) + x]
    const tint = effect.side === "enemy" || effect.side === "team-b" ? [1, 0.36, 0.32]
      : effect.side === "ally" || effect.side === "team-a" ? [0.45, 0.82, 1]
      : [1, 1, 1]
    const tintAlpha = effect.side && (this.clarity === "clean" || this.clarity === "minimal") ? Math.min(1, alpha * 1.25) : alpha
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Top left, top right, bottom left, bottom right, as seen from the south.
        const order = [[x, y + 1], [x + 1, y + 1], [x, y], [x + 1, y]]
        quads.push({
          texture, anchor: point(x, y), flat: true, blend: [5, 6], color: [tint[0], tint[1], tint[2], tintAlpha], glow: false,
          corners: order.flatMap(([cx, cy]) => point(cx, cy)), uvs: order.flatMap(([cx, cy]) => uvAt(cx, cy)),
        })
      }
    }
  }

  // One piece a cell wide after another, so that the words follow the ground.
  #writingQuads({ points, picture }, quads) {
    const parts = points.length / 2 - 1
    for (let i = 0; i < parts; i++) {
      const left = i / parts, right = (i + 1) / parts
      const [northWest, southWest, northEast, southEast] = points.slice(i * 2, i * 2 + 4)
      quads.push({
        texture: picture.texture, anchor: northWest, flat: true, blend: [5, 6], color: [1, 1, 1, 0.92], glow: false, underfoot: true,
        corners: [...northWest, ...northEast, ...southWest, ...southEast], uvs: [left, 0, right, 0, left, 1, right, 1],
      })
    }
  }

  #lockOnQuads(effect, origin, now, quads) {
    const age = now - effect.start
    if (age >= effect.duration) {
      effect.done = true
      return
    }
    const texture = this.#effectTex("lockon128.tga")
    if (!texture) return
    const closing = Math.min(5, Math.max(1, age / 50))
    const half = ((6 - closing) * 3) / 2
    const flash = (20 - (Math.floor(age / 20) % 20)) / 20
    // The game turns its picture by an eighth of a turn before use, and then turns it 250 degrees a second.
    const spin = Math.PI / 4 + (now / 4 / 180) * Math.PI
    const cos = Math.cos(spin)
    const sin = Math.sin(spin)
    // In pieces that each follow the ground, so a slope does not cut the mark.
    const pieces = 6
    const at = (i, j) => {
      const dx = (i / pieces - 0.5) * 2 * half
      const dz = (j / pieces - 0.5) * 2 * half
      const x = origin[0] + dx * cos - dz * sin
      const z = origin[2] + dx * sin + dz * cos
      return [x, effect.ground ? effect.ground(x, z) : origin[1] + 0.06, z]
    }
    for (let j = 0; j < pieces; j++) {
      for (let i = 0; i < pieces; i++) {
        const order = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]
        quads.push({
          texture, anchor: origin, flat: true, blend: [5, 6], color: [1, flash, flash, 1], glow: false,
          corners: order.flatMap(([a, b]) => at(a, b)), uvs: order.flatMap(([a, b]) => [a / pieces, b / pieces]),
        })
      }
    }
  }

  // The Monk's spirit spheres, as the original client draws them: up to five lights on a circle around the character, 1.4 cells away
  // and 3 cells up. They move one degree further each tick (60 a second), and each sways by a fifth of a cell on its own. A light is
  // the game's own picture twice: a blue one, and a yellow one half as large that turns its middle white. A sixth sphere adds no
  // light but makes one of the five brighter, and the eleventh makes one brighter again. They come up within 200 ticks.
  #spiritLights(actor, feet, camera, now) {
    const texture = this.#effectTex("thunder_center.bmp")
    if (!texture) return []
    const { count, since = 0 } = actor.spirits
    const ticks = Math.max(0, now - since) * 0.06
    const seen = Math.min(200, ticks) / 255
    const { view } = camera
    const quads = []
    for (let index = 0; index < Math.min(5, count); index++) {
      const angle = (index * 72 + ticks) * Math.PI / 180
      const sway = way => 0.2 * Math.sin(scatter(index, way) * Math.PI * 2 + now * 0.0021 * (0.8 + 0.4 * scatter(index, way + 3)))
      const x = 1.4 * Math.sin(angle) + sway(1), z = -1.4 * Math.cos(angle) + sway(2)
      const center = [feet[0] + x, feet[1] + 3 + sway(3), feet[2] + z]
      const inFront = x * view[2] + z * view[10] >= 0
      const level = count - index >= 11 ? 2 : count > 10 || count - index >= 6 ? 1 : 0
      const light = (size, color) => {
        const half = 0.283 * (size + 0.05 * Math.sin(now * 0.0078 + index))
        const corner = (dx, dy) => beside(center, camera, dx * half, dy * half)
        quads.push({
          texture, anchor: center, flat: !inFront, blend: [5, 2], color: [...color, seen], inFront,
          corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)],
        })
      }
      if (level === 2) light(3, [0, 0, 0.5])
      if (level) light(level === 2 ? 1.7 : 1.3, [0, 0, 1])
      light(1, level ? [0.16, 0.16, 1] : [0, 0, 1])
      light(0.5, level === 2 ? [0.98, 0.98, 1] : level ? [0.59, 0.59, 1] : [1, 1, 0])
    }
    return quads
  }

  // Orbiting Spirit Spheres (Monk/Champion), Coins (Gunslinger), and Charms (Ninja) around each actor.
  // Split into `back` (drawn before actor sprites) and `front` (drawn after actor sprites) so spheres
  // cleanly weave behind and in front of the character without clipping or washing out on bright terrain.
  spiritQuads(actors, heightAt, camera, now) {
    const back = []
    const front = []
    const view = camera.view
    const right = [view[0], view[4], view[8]]
    const up = [view[1], view[5], view[9]]
    const towards = camera.eye.map((value, axis) => value - camera.target[axis])
    const tLen = Math.hypot(...towards) || 1
    const tx = towards[0] / tLen
    const tz = towards[2] / tLen
    const charmColors = { 1: [1, 0.45, 0.25], 2: [0.45, 0.78, 1], 3: [1, 0.92, 0.42], 4: [0.68, 0.95, 0.5] }
    for (const actor of actors) {
      if (actor.dead || actor.opacity(now) <= 0 || !actor.sheets?.body) continue
      const feet = actor.anchorPoint(heightAt, now)
      // Small blue lightning flickers round a Monk while Fury (86) or Steel Body (87) lasts.
      if (actor.buffs?.has(86) || actor.buffs?.has(87)) {
        for (const quad of this.#lightning(actor, feet, camera, now)) (quad.inFront ? front : back).push(quad)
      }
      // Pulsing fiery aura behind actors with Berserk (107).
      if (actor.buffs?.has(107)) {
        const pulse = 0.88 + 0.14 * Math.sin(now * 0.009)
        const center = [feet[0], feet[1] + 1.15, feet[2]]
        const w = 1.15 * pulse
        const h = 1.45 * pulse
        const corner = (dx, dy) => center.map((value, axis) => value + right[axis] * dx * w + up[axis] * dy * h)
        back.push({
          texture: this.glow, anchor: center, flat: true, blend: [5, 2],
          color: [1, 0.25, 0.15, 0.58],
          corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)],
        })
      }
      const count = actor.spirits?.count ?? 0
      if (count <= 0) continue
      const kind = actor.spirits.kind
      if (kind === "spirit") {
        for (const quad of this.#spiritLights(actor, feet, camera, now)) (quad.inFront ? front : back).push(quad)
        continue
      }
      const texture = kind === "coin" ? this.coinSphere : this.charmSphere
      const color = kind === "charm" ? (charmColors[actor.spirits.element] ?? [0.85, 0.72, 1]) : [1, 1, 1]
      const shown = Math.min(count, 15)
      const radius = 0.76
      const half = kind === "coin" ? 0.19 : 0.22
      const baseAngle = now * 0.0026
      for (let i = 0; i < shown; i++) {
        const angle = baseAngle + (i / shown) * Math.PI * 2
        const ox = Math.cos(angle) * radius
        const oz = Math.sin(angle) * radius
        const inFront = ox * tx + oz * tz >= 0
        const bob = Math.sin(now * 0.0032 + i * 1.4) * 0.08
        const center = [
          feet[0] + ox,
          feet[1] + 1.18 + bob + (inFront ? -0.06 : 0.08),
          feet[2] + oz,
        ]
        const corner = (dx, dy) => center.map((value, axis) => value + right[axis] * dx * half + up[axis] * dy * half)
        const quad = {
          texture, anchor: center, flat: !inFront, blend: [5, 6], color: [...color, 0.96],
          corners: [...corner(-1, 1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, -1)],
        }
        ;(inFront ? front : back).push(quad)
      }
    }
    return { back, front }
  }

}
