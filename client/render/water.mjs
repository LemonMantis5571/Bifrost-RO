// Water: a see-through, moving surface over every part of the ground that lies under the map's water
// level. The level, the kind of water, how its waves move and how fast its pictures change come from the
// map (the RSW of older maps, the GND of newer ones); the pictures are the game's own 32 frames per kind.
import { attribute, buffer, createProgram, textureFromRgba } from "./gl.mjs"
import { CUBE_SIZE } from "../formats/coords.mjs"

// The folder of the water pictures has a Korean name ("water"), spelled with code points.
const folder = `data/texture/${String.fromCodePoint(0xc6cc, 0xd130)}/`
export const waterFrames = 32
/** The picture of water kind `type` at animation frame `frame` (0 to 31). */
export const waterTexture = (type, frame) => `${folder}water${type}${String(frame).padStart(2, "0")}.jpg`

// One picture covers this many ground cubes each way before it repeats.
const cubesPerPicture = 5
// The original game's clock: 60 ticks a second. `animSpeed` is ticks per picture, `waveSpeed` degrees per tick.
const tickMs = 1000 / 60
// Lava (4 and 6) is not see-through; water is.
const opacityOf = type => (type === 4 || type === 6 ? 1 : 0.62)

/** Which picture shows at `time` milliseconds. */
export const waterFrame = (time, animSpeed) => Math.floor(time / (tickMs * Math.max(1, animSpeed))) % waterFrames

/**
 * The water a map has, or undefined: newer maps keep it in the ground file, older ones in the world file.
 * @returns {{level:number,type:number,waveHeight:number,waveSpeed:number,wavePitch:number,animSpeed:number}|undefined}
 */
export function waterOf(gnd, rsw) {
  const water = gnd?.water?.zones?.[0] ?? gnd?.water ?? rsw?.water
  return water && Number.isFinite(water.level) ? water : undefined
}

/**
 * All valid water zones on the map (GND 1.9+ supports multiple levels and water types).
 * Falls back to the single primary zone from `waterOf(gnd, rsw)`.
 */
export function waterZonesOf(gnd, rsw) {
  if (gnd?.water?.zones?.length) {
    return gnd.water.zones.filter(zone => zone && Number.isFinite(zone.level))
  }
  const single = waterOf(gnd, rsw)
  return single ? [single] : []
}

/**
 * A flat sheet at the water level over every ground cube inside `bounds` (or the whole map) that dips under
 * it (or under the top of a wave).
 * @param {{width:number,height:number,surfaces:{heights:Float32Array}}} gnd
 * @param {{level:number,waveHeight:number}} water
 * @param {{x0:number,x1:number,y0:number,y1:number}} [bounds]
 * @returns {{positions:Float32Array,uvs:Float32Array,cubes:number}|undefined}  positions are x, y, z per vertex
 */
export function buildWaterMesh(gnd, water, bounds) {
  const positions = []
  const uvs = []
  const cubes = appendWaterCubes(gnd, water, bounds, positions, uvs)
  return cubes ? { positions: Float32Array.from(positions), uvs: Float32Array.from(uvs), cubes } : undefined
}

function appendWaterCubes(gnd, water, bounds, positions, uvs) {
  const { width, height, surfaces } = gnd
  const heights = surfaces.heights
  const x0 = bounds ? Math.max(0, bounds.x0) : 0
  const x1 = bounds ? Math.min(width, bounds.x1) : width
  const y0 = bounds ? Math.max(0, bounds.y0) : 0
  const y1 = bounds ? Math.min(height, bounds.y1) : height
  const level = water.level
  const top = level + Math.abs(water.waveHeight)
  let cubes = 0
  for (let y = y0; y < y1; y++) {
    const row = y * width
    const south = -(y * CUBE_SIZE)
    const north = south - CUBE_SIZE
    const v0 = y / cubesPerPicture
    const v1 = (y + 1) / cubesPerPicture
    for (let x = x0; x < x1; x++) {
      const base = (row + x) * 4
      // Any corner under the water's highest point means water shows here.
      if (!(heights[base] < top || heights[base + 1] < top || heights[base + 2] < top || heights[base + 3] < top)) continue
      cubes++
      const west = x * CUBE_SIZE
      const east = west + CUBE_SIZE
      const u0 = x / cubesPerPicture
      const u1 = (x + 1) / cubesPerPicture
      // Two triangles: south-west, south-east, north-west and north-west, south-east, north-east.
      positions.push(west, level, south, east, level, south, west, level, north, west, level, north, east, level, south, east, level, north)
      uvs.push(u0, v0, u1, v0, u0, v1, u0, v1, u1, v0, u1, v1)
    }
  }
  return cubes
}

/**
 * Builds water draw batches for a map. On GND 1.9+ multi-zone maps, each zone is clipped to its own
 * `splitWidth x splitHeight` cell (row-major, south-to-north like GND cubes) and zones with identical
 * rendering parameters are merged into a single batch so maps with 64-100 zones stay a handful of draw calls.
 * @param {{width:number,height:number,surfaces:{heights:Float32Array},water?:any}} gnd
 * @param {{water?:any}|undefined} rsw
 * @returns {Array<{water:any,positions:Float32Array,uvs:Float32Array,cubes:number}>}
 */
export function buildWaterMeshes(gnd, rsw) {
  const gndWater = gnd?.water
  if (gndWater?.zones?.length) {
    const splitW = gndWater.splitWidth | 0
    const splitH = gndWater.splitHeight | 0
    const hasGrid = splitW > 0 && splitH > 0 && splitW * splitH === gndWater.zones.length
    const groups = new Map()
    for (let zi = 0; zi < gndWater.zones.length; zi++) {
      const water = gndWater.zones[zi]
      if (!water || !Number.isFinite(water.level)) continue
      const bounds = hasGrid
        ? {
            x0: Math.floor(((zi % splitW) * gnd.width) / splitW),
            x1: Math.floor((((zi % splitW) + 1) * gnd.width) / splitW),
            y0: Math.floor((Math.floor(zi / splitW) * gnd.height) / splitH),
            y1: Math.floor(((Math.floor(zi / splitW) + 1) * gnd.height) / splitH),
          }
        : undefined
      const key = `${water.level}|${water.type}|${water.waveHeight}|${water.waveSpeed}|${water.wavePitch}|${water.animSpeed}`
      let group = groups.get(key)
      if (!group) {
        group = { water, positions: [], uvs: [], cubes: 0 }
        groups.set(key, group)
      }
      group.cubes += appendWaterCubes(gnd, water, bounds, group.positions, group.uvs)
    }
    const batches = []
    for (const group of groups.values()) {
      if (!group.cubes) continue
      batches.push({
        water: group.water,
        positions: Float32Array.from(group.positions),
        uvs: Float32Array.from(group.uvs),
        cubes: group.cubes,
      })
    }
    return batches
  }
  const single = waterOf(gnd, rsw)
  if (!single) return []
  const mesh = buildWaterMesh(gnd, single)
  return mesh ? [{ water: single, ...mesh }] : []
}

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUv;
uniform mat4 uViewProjection;
uniform float uWaveOffset;
uniform float uWavePitch;
uniform float uWaveHeight;
out vec2 vUv;
out float vDistance;
void main() {
  vUv = aUv;
  // A wave that runs diagonally across the map; every corner moves by where it is, so the sheet stays whole.
  float wave = sin(radians(uWaveOffset + 0.5 * uWavePitch * (aPosition.x - aPosition.z))) * uWaveHeight;
  gl_Position = uViewProjection * vec4(aPosition.x, aPosition.y + wave, aPosition.z, 1.0);
  vDistance = gl_Position.w;
}`

const fragmentSource = `#version 300 es
precision highp float;
in vec2 vUv;
in float vDistance;
uniform sampler2D uTexture;
uniform vec3 uLight;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform float uOpacity;
out vec4 outColor;
void main() {
  vec3 lit = texture(uTexture, vUv).rgb * uLight;
  float fog = smoothstep(uFogRange.x, uFogRange.y, vDistance);
  outColor = vec4(mix(lit, uFogColor, fog), uOpacity);
}`

export class WaterSurface {
  #gl
  #program
  #zones = []
  #texturesByType = new Map()
  #generation = 0

  constructor(gl) {
    this.#gl = gl
    this.#program = createProgram(gl, vertexSource, fragmentSource, "water")
  }

  /** How many ground cubes have water over them (0 when the map has none). */
  get cubes() { return this.#zones.reduce((total, zone) => total + zone.count / 6, 0) }

  // Builds sheets for every water batch on the map and loads shared frame textures per water type.
  load(gnd, rsw, assets) {
    this.dispose()
    const batches = buildWaterMeshes(gnd, rsw)
    if (!batches.length) return
    const gl = this.#gl
    const { program } = this.#program
    const generation = this.#generation
    for (const mesh of batches) {
      const { water } = mesh
      const vertexArray = gl.createVertexArray()
      const buffers = [buffer(gl, mesh.positions), buffer(gl, mesh.uvs)]
      gl.bindVertexArray(vertexArray)
      attribute(gl, gl.getAttribLocation(program, "aPosition"), buffers[0], 3)
      attribute(gl, gl.getAttribLocation(program, "aUv"), buffers[1], 2)
      gl.bindVertexArray(null)
      const count = mesh.positions.length / 3
      let textures = this.#texturesByType.get(water.type)
      if (!textures) {
        textures = new Array(waterFrames)
        this.#texturesByType.set(water.type, textures)
        for (let frame = 0; frame < waterFrames; frame++) {
          assets.image(waterTexture(water.type, frame)).then(image => {
            if (image && this.#generation === generation) textures[frame] = textureFromRgba(gl, image.rgba, image.width, image.height)
          }).catch(() => {})
        }
      }
      this.#zones.push({ water, vertexArray, buffers, count, textures })
    }
  }

  // Drawn after the solid world and before the characters: see-through, and it leaves the depth alone.
  draw(camera, lighting, now) {
    if (!this.#zones.length) return
    const gl = this.#gl
    const { program, uniforms } = this.#program
    gl.useProgram(program)
    gl.uniformMatrix4fv(uniforms.uViewProjection, false, camera.viewProjection)
    gl.uniform3fv(uniforms.uLight, lighting.ambient.map((value, axis) => Math.min(1, value + lighting.diffuse[axis] * 0.5)))
    gl.uniform3fv(uniforms.uFogColor, lighting.fogColor)
    gl.uniform2fv(uniforms.uFogRange, lighting.fogRange)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(uniforms.uTexture, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    for (const zone of this.#zones) {
      const { water, textures, vertexArray, count } = zone
      const wanted = waterFrame(now, water.animSpeed)
      let texture
      for (let step = 0; step < waterFrames && !texture; step++) texture = textures[(wanted + waterFrames - step) % waterFrames]
      if (!texture) continue
      gl.uniform1f(uniforms.uWaveOffset, ((now / tickMs) * water.waveSpeed) % 360)
      gl.uniform1f(uniforms.uWavePitch, water.wavePitch)
      gl.uniform1f(uniforms.uWaveHeight, water.waveHeight)
      gl.uniform1f(uniforms.uOpacity, opacityOf(water.type))
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.bindVertexArray(vertexArray)
      gl.drawArrays(gl.TRIANGLES, 0, count)
    }
    gl.bindVertexArray(null)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }

  dispose() {
    const gl = this.#gl
    this.#generation++
    for (const zone of this.#zones) {
      gl.deleteVertexArray(zone.vertexArray)
      for (const vbo of zone.buffers) gl.deleteBuffer(vbo)
    }
    for (const textures of this.#texturesByType.values()) {
      for (const texture of textures) if (texture) gl.deleteTexture(texture)
    }
    this.#zones = []
    this.#texturesByType.clear()
  }
}
