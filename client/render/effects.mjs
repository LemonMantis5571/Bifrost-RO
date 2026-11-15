// Skill and event effects drawn over the world: the game's own STR animations (Fire Wall, Storm Gust, hit
// sparks, ...) and a few effects drawn by Bifrost itself where the game's file is unreadable or the
// original is built into the game program (the casting circle under a caster, the base level up glow).
//
// STR effects are flat pictures facing the camera, laid out in the effect's own pixels with the anchor
// (usually the target's feet) at (320, 320) and y growing downwards. A pixel is the same size as a sprite
// pixel. Ground effects lie flat on the floor.
import { layerState, parseStr } from "../formats/str.mjs"
import { createProgram, textureFromRgba } from "./gl.mjs"
import { spritePixelSize } from "./sprites.mjs"

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUv;
uniform mat4 uViewProjection;
uniform vec3 uAnchor;
uniform vec3 uTowardsEye;
uniform float uPull;
out vec2 vUv;
void main() {
  vUv = aUv;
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
uniform sampler2D uTexture;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = texture(uTexture, vUv) * uColor;
  if (outColor.a < 0.004) discard;
}`

// Direct3D blend factors as STR files name them.
const blendFactor = (gl, value) => ({
  1: gl.ZERO, 2: gl.ONE, 3: gl.SRC_COLOR, 4: gl.ONE_MINUS_SRC_COLOR, 5: gl.SRC_ALPHA, 6: gl.ONE_MINUS_SRC_ALPHA,
  7: gl.DST_ALPHA, 8: gl.ONE_MINUS_DST_ALPHA, 9: gl.DST_COLOR, 10: gl.ONE_MINUS_DST_COLOR, 11: gl.SRC_ALPHA_SATURATE,
  12: gl.SRC_ALPHA, 13: gl.ONE_MINUS_SRC_ALPHA,
}[value] ?? gl.ONE)

const turn = Math.PI * 2 / 1024
// How many quads go to the graphics card in one call.
const quadsPerCall = 64

export class EffectRenderer {
  #gl
  #program
  #vertexArray
  #buffer
  #scratch = new Float32Array(quadsPerCall * 6 * 5)

  constructor(gl) {
    this.#gl = gl
    this.#program = createProgram(gl, vertexSource, fragmentSource, "effects")
    this.#vertexArray = gl.createVertexArray()
    gl.bindVertexArray(this.#vertexArray)
    this.#buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer)
    gl.bufferData(gl.ARRAY_BUFFER, this.#scratch.byteLength, gl.DYNAMIC_DRAW)
    const { program } = this.#program
    for (const [name, size, offset] of [["aPosition", 3, 0], ["aUv", 2, 12]]) {
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 20, offset)
    }
    gl.bindVertexArray(null)
  }

  // `quads`: { texture, corners: [x,y,z]*4 (top left, top right, bottom left, bottom right), color: rgba 0..1,
  // blend: [src, dst] as Direct3D factors, anchor: [x,y,z], flat: lies in the world as it is (no pull
  // towards the camera), uv: [left, right] the part of the texture's width it shows (all of it unless given) }.
  // Flat quads that follow each other with the same texture, colour and blending go to the graphics card
  // together: a ring of forty pieces is one call, not forty.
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
    const towards = camera.eye.map((value, axis) => value - camera.target[axis])
    const length = Math.hypot(...towards) || 1
    gl.uniform3f(uniforms.uTowardsEye, towards[0] / length, towards[1] / length, towards[2] / length)
    const scratch = this.#scratch
    const alike = (a, b) => a.flat && b.flat && a.texture === b.texture && a.blend[0] === b.blend[0] && a.blend[1] === b.blend[1]
      && a.color[0] === b.color[0] && a.color[1] === b.color[1] && a.color[2] === b.color[2] && a.color[3] === b.color[3]
    for (let first = 0; first < quads.length;) {
      const quad = quads[first]
      let count = 0
      // Two triangles a quad: top left, top right, bottom left; bottom left, top right, bottom right.
      while (first + count < quads.length && count < quadsPerCall && (count === 0 || alike(quad, quads[first + count]))) {
        const { corners, uv } = quads[first + count]
        const left = uv ? uv[0] : 0
        const right = uv ? uv[1] : 1
        let at = count * 30
        for (const corner of [0, 1, 2, 2, 1, 3]) {
          scratch[at++] = corners[corner * 3]
          scratch[at++] = corners[corner * 3 + 1]
          scratch[at++] = corners[corner * 3 + 2]
          scratch[at++] = corner % 2 ? right : left
          scratch[at++] = corner < 2 ? 0 : 1
        }
        count++
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, scratch.subarray(0, count * 30))
      gl.blendFunc(blendFactor(gl, quad.blend[0]), blendFactor(gl, quad.blend[1]))
      gl.uniform4fv(uniforms.uColor, quad.color)
      gl.uniform3fv(uniforms.uAnchor, quad.anchor)
      let extent = 0
      if (!quad.flat) {
        for (let corner = 0; corner < 4; corner++) {
          extent = Math.max(extent, Math.hypot(...quad.anchor.map((value, axis) => quad.corners[corner * 3 + axis] - value)))
        }
      }
      gl.uniform1f(uniforms.uPull, quad.flat ? -1 : 1.5 + extent)
      gl.bindTexture(gl.TEXTURE_2D, quad.texture)
      gl.drawArrays(gl.TRIANGLES, 0, count * 6)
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
function strCorners(state, origin, camera, scale, flat = false) {
  const view = camera.view
  const right = flat ? [1, 0, 0] : [view[0], view[4], view[8]]
  const up = flat ? [0, 0, -1] : [view[1], view[5], view[9]]
  const angle = state.angle * turn
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const px = state.position[0] - 320
  const py = state.position[1] - 320
  const corner = index => {
    const x = state.xy[index]
    const y = state.xy[index + 4]
    const sx = (px + x * cos - y * sin) * scale
    const sy = (py + x * sin + y * cos) * scale
    // A flat one is lifted a hair off the ground, so the ground does not show through it in stripes.
    return origin.map((value, axis) => value + right[axis] * sx - up[axis] * sy + (flat && axis === 1 ? 0.04 : 0))
  }
  // The file goes clockwise from the top left; the strip wants top left, top right, bottom left, bottom right.
  return [...corner(0), ...corner(1), ...corner(3), ...corner(2)]
}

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

// Textures Bifrost draws itself, white so that a colour tints them.
function makeTexture(gl, size, paint) {
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext("2d")
  paint(context, size)
  const { data } = context.getImageData(0, 0, size, size)
  return textureFromRgba(gl, new Uint8Array(data.buffer), size, size, { repeat: false })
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

export class Effects {
  constructor(gl, assets) {
    this.gl = gl
    this.assets = assets
    this.renderer = new EffectRenderer(gl)
    this.files = new Map()
    this.textures = new Map()
    this.playing = []
    this.pings = []
    this.cursor = undefined
    // The cells a skill aimed at the ground would reach (their corners), and the cells that skills being
    // cast on a spot will reach.
    this.area = undefined
    this.zones = []
    this.cell = makeTexture(gl, 64, paintCell)
    this.circle = makeTexture(gl, 256, paintCircle)
    this.glow = makeTexture(gl, 64, paintGlow)
    this.beam = makeTexture(gl, 64, paintBeam)
    this.shadow = makeTexture(gl, 64, paintShadow)
    this.swirl = makeTexture(gl, 128, paintSwirl)
    this.ring = makeTexture(gl, 128, paintRing)
    this.portals = []
  }

  // An STR file and its textures, loaded once. Resolves to undefined when the game files lack it.
  #load(name) {
    if (!this.files.has(name)) {
      const path = `data/texture/effect/${name}.str`
      const folder = path.slice(0, path.lastIndexOf("/") + 1)
      this.files.set(name, this.assets.bytes(path).then(async bytes => {
        if (!bytes) return undefined
        const str = parseStr(bytes)
        const textures = await Promise.all(str.layers.map(layer => Promise.all(layer.textures.map(file => this.#texture(folder + file)))))
        return { str, textures }
      }).catch(error => {
        console.warn(`Skipped effect ${name}: ${error.message}`)
        return undefined
      }))
    }
    return this.files.get(name)
  }

  #texture(path) {
    const key = path.toLowerCase()
    if (!this.textures.has(key)) {
      this.textures.set(key, this.assets.image(key).then(image => (image ? textureFromRgba(this.gl, image.rgba, image.width, image.height, { repeat: false }) : undefined)).catch(() => undefined))
    }
    return this.textures.get(key)
  }

  // Plays the game effect `name` at `at()` (a function giving the world anchor each frame, so it follows a
  // moving target). `loop` keeps it going until `stop()` is called on the returned handle.
  // `flat` lays it on the ground instead of standing it up to face the camera.
  play(name, at, { start = performance.now(), loop = false, scale = 1, delay = 0, flat = false } = {}) {
    const effect = { kind: "str", name, at, start: start + delay, loop, scale, flat, loaded: undefined, done: false }
    this.#load(name).then(loaded => {
      if (loaded) effect.loaded = loaded
      else effect.done = true
    })
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // The glowing circle under a caster, in the colour of the spell's element, for `duration` milliseconds.
  castCircle(at, duration, element = "neutral", { start = performance.now(), size = 2.6 } = {}) {
    const effect = { kind: "circle", at, start, duration, color: elementColors[element] ?? elementColors.neutral, size, done: false }
    this.playing.push(effect)
    return { stop: () => { effect.done = true } }
  }

  // The cells a skill being cast on a spot will reach (the corners of each), marked on the ground in the
  // colour of the spell's element for as long as the cast lasts.
  zone(cells, duration, element = "neutral", { start = performance.now() } = {}) {
    this.zones.push({ cells, start, duration, color: elementColors[element] ?? elementColors.neutral })
  }

  // Columns of light rising around a character: the base level up.
  rise(at, color = [1, 0.85, 0.35], { start = performance.now(), duration = 1600 } = {}) {
    this.playing.push({ kind: "rise", at, start, duration, color, done: false })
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
    // The game's pictures, asked for once; until they are there (or where an installation lacks them)
    // Bifrost's own stand in.
    this.portalRing ??= this.#texture("data/texture/effect/ring_blue.tga").then(texture => { this.ringTexture = texture })
    this.portalSpark ??= this.#texture("data/texture/effect/pok1.tga").then(texture => { this.sparkTexture = texture })
    return { stop: () => { portal.done = true } }
  }

  // The portals' light this frame. They are part of the place, like a lamp, not something that happens,
  // so they are drawn apart from the effects (and do not start the glow).
  portalQuads(camera, now) {
    const quads = []
    this.portals = this.portals.filter(portal => !portal.done)
    const ringTexture = this.ringTexture ?? this.swirl
    const sparkTexture = this.sparkTexture ?? this.glow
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
    this.zones = []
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
    // Where an aimed skill would land, about the pointer's cell.
    if (this.area) {
      const glow = 0.52 + 0.1 * Math.sin(now / 260)
      for (const corners of this.area) {
        quads.push({ texture: this.cell, anchor: centre(corners), flat: true, blend: [5, 6], corners, color: [1, 0.86, 0.32, glow] })
      }
    }
    // Where the skills being cast will land.
    this.zones = this.zones.filter(zone => now - zone.start < zone.duration + 300)
    for (const zone of this.zones) {
      const age = now - zone.start
      const strength = 0.5 * Math.min(1, age / 200) * (age > zone.duration ? 1 - (age - zone.duration) / 300 : 1)
      for (const corners of zone.cells) {
        quads.push({ texture: this.cell, anchor: centre(corners), flat: true, blend: [5, 6], corners, color: [...zone.color, strength] })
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

  // The shadow on the ground under whoever stands at `corners` (a square of ground round their feet).
  shadowQuad(corners, anchor, strength) {
    return { texture: this.shadow, anchor, flat: true, blend: [5, 6], corners, color: [0, 0, 0, strength] }
  }

  // Everything the playing effects draw this frame.
  quads(camera, now) {
    const quads = []
    this.playing = this.playing.filter(effect => !effect.done)
    for (const effect of this.playing) {
      const origin = effect.at?.()
      if (!origin) {
        effect.done = true
        continue
      }
      if (now < effect.start) continue
      if (effect.kind === "str") this.#strQuads(effect, origin, camera, now, quads)
      else if (effect.kind === "circle") this.#circleQuads(effect, origin, now, quads)
      else if (effect.kind === "rise") this.#riseQuads(effect, origin, camera, now, quads)
    }
    return quads
  }

  #strQuads(effect, origin, camera, now, quads) {
    if (!effect.loaded) return
    const { str, textures } = effect.loaded
    let frame = Math.floor(((now - effect.start) * str.fps) / 1000)
    if (frame > str.maxKey) {
      if (!effect.loop) {
        effect.done = true
        return
      }
      frame %= str.maxKey + 1
    }
    const scale = spritePixelSize * effect.scale
    str.layers.forEach((layer, index) => {
      const state = layerState(layer, frame)
      const texture = state && textures[index][state.aniframe]
      if (!texture || state.color[3] <= 0) return
      quads.push({
        texture, corners: strCorners(state, origin, camera, scale, effect.flat), anchor: origin, flat: effect.flat,
        color: state.color.map(value => Math.max(0, Math.min(255, value)) / 255), blend: [state.srcBlend, state.dstBlend],
      })
    })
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
        texture: this.circle, anchor: origin, flat: true, blend: [5, 2],
        corners: [...corner(-radius, -radius), ...corner(radius, -radius), ...corner(-radius, radius), ...corner(radius, radius)],
        color: [...effect.color, strength],
      })
    }
  }

  #riseQuads(effect, origin, camera, now, quads) {
    const age = (now - effect.start) / effect.duration
    if (age >= 1) {
      effect.done = true
      return
    }
    const view = camera.view
    const right = [view[0], view[4], view[8]]
    const alpha = Math.sin(Math.PI * age)
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + age * 3
      const center = [origin[0] + Math.cos(angle) * 0.7, origin[1], origin[2] + Math.sin(angle) * 0.7]
      const height = 1.2 + 2.6 * age
      const width = 0.18
      const at = (dx, dy) => center.map((value, axis) => value + right[axis] * dx + (axis === 1 ? dy : 0))
      quads.push({
        texture: this.beam, anchor: origin, blend: [5, 2], color: [...effect.color, alpha * 0.9],
        corners: [...at(-width, height), ...at(width, height), ...at(-width, 0), ...at(width, 0)],
      })
    }
    const glow = 1.1 + age * 0.6
    const top = [origin[0], origin[1] + 1, origin[2]]
    const up = [view[1], view[5], view[9]]
    const at = (dx, dy) => top.map((value, axis) => value + right[axis] * dx + up[axis] * dy)
    quads.push({
      texture: this.glow, anchor: origin, blend: [5, 2], color: [...effect.color, alpha * 0.8],
      corners: [...at(-glow, glow), ...at(glow, glow), ...at(-glow, -glow), ...at(glow, -glow)],
    })
  }

}
