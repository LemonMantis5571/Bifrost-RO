// Map weather effects (snow in Lutie, sakura petals in Amatsu & Gonryun, drifting autumn leaves in
// Payon & Louyang, rain in Niflheim & Umbala, drifting cloud wisps in Yuno & Einbroch), rendered as
// batched camera-facing WebGL quads through EffectRenderer so an entire storm takes two draw calls.
import { textureFromRgba } from "./gl.mjs"

const snowMaps = new Set(["xmas", "xmas_fild01", "xmas_dun01", "xmas_dun02", "xmas_in", "ice_dun01", "ice_dun02", "ice_dun03"])
const sakuraMaps = new Set(["amatsu", "ama_fild01", "gonryun", "gon_fild01"])
const leafMaps = new Set(["payon", "pay_arche", "louyang", "lou_fild01"])
const rainMaps = new Set(["niflheim", "nif_fild01", "nif_fild02", "umbala", "comodo"])
const cloudMaps = new Set(["yuno", "einbroch", "einbech", "lighthalzen", "hugel"])
const sandMaps = new Set(["morocc", "moc_ruins", "veins"])

/** Returns the classic Pre-Renewal ambient weather kind for `map`, or undefined when clear. */
export function weatherForMap(map) {
  const name = String(map ?? "").toLowerCase().replace(/\.gat$/, "")
  if (!name) return undefined
  if (snowMaps.has(name)) return "snow"
  if (sakuraMaps.has(name)) return "sakura"
  if (leafMaps.has(name) || /^pay_fild\d+$/.test(name)) return "leaves"
  if (rainMaps.has(name) || /^um_fild\d+$/.test(name)) return "rain"
  if (cloudMaps.has(name) || /^(yuno|ein|lhz|hu)_fild\d+$/.test(name)) return "clouds"
  if (sandMaps.has(name) || /^(moc|ve|ra)_fild\d+$/.test(name)) return "sand"
  return undefined
}

const presets = {
  snow: {
    count: 96, span: 44, height: 22, fall: 2.3, driftX: 0.9, driftZ: 0.4, sway: 0.7,
    size: 0.24, aspect: 1, color: [0.96, 0.98, 1, 0.85], shape: "dot",
  },
  sakura: {
    count: 72, span: 42, height: 20, fall: 1.7, driftX: 1.5, driftZ: 0.5, sway: 1.3,
    size: 0.28, aspect: 0.65, color: [1, 0.74, 0.84, 0.88], shape: "petal",
  },
  leaves: {
    count: 64, span: 42, height: 20, fall: 1.9, driftX: 1.3, driftZ: 0.6, sway: 1.2,
    size: 0.30, aspect: 0.62, color: [0.92, 0.56, 0.24, 0.85], shape: "petal",
  },
  rain: {
    count: 112, span: 40, height: 24, fall: 18.0, driftX: 1.6, driftZ: 0.4, sway: 0,
    size: 0.08, aspect: 6.5, color: [0.74, 0.84, 0.98, 0.52], shape: "streak",
  },
  clouds: {
    count: 24, span: 56, height: 20, fall: 0.08, driftX: 1.8, driftZ: 0.3, sway: 0.15,
    size: 3.2, aspect: 0.45, color: [0.96, 0.98, 1, 0.14], shape: "dot",
  },
  sand: {
    count: 56, span: 48, height: 10, fall: 0.35, driftX: 4.8, driftZ: 1.1, sway: 0.65,
    size: 0.72, aspect: 0.36, color: [0.93, 0.80, 0.56, 0.24], shape: "dot",
  },
}

// Deterministic hash so particles start well-distributed across the camera volume without Math.random().
function hash(seed) {
  let x = (seed * 2654435761) >>> 0
  x = ((x ^ (x >>> 16)) * 2246822519) >>> 0
  x = ((x ^ (x >>> 13)) * 3266489917) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 0x100000000
}

function makeTexture(gl, shape) {
  const size = 16
  const rgba = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1
      const v = (y + 0.5) / size * 2 - 1
      let a = 0
      if (shape === "streak") {
        const dx = Math.abs(u)
        const dy = Math.abs(v)
        a = Math.max(0, 1 - dx * 2.2) * Math.max(0, 1 - dy)
      } else if (shape === "ring") {
        const d = Math.hypot(u, v)
        a = Math.max(0, 1 - Math.abs(d - 0.72) * 5.2)
      } else if (shape === "petal") {
        // Slightly angled soft oval for petals and leaves.
        const rx = u * 0.85 - v * 0.5
        const ry = u * 0.5 + v * 0.85
        const d = Math.hypot(rx * 1.1, ry * 1.75)
        a = Math.max(0, 1 - d) ** 1.4
      } else {
        const d = Math.hypot(u, v)
        a = Math.max(0, 1 - d) ** 1.8
      }
      const at = (y * size + x) * 4
      rgba[at] = 255
      rgba[at + 1] = 255
      rgba[at + 2] = 255
      rgba[at + 3] = Math.round(Math.min(1, a) * 255)
    }
  }
  return textureFromRgba(gl, rgba, size, size)
}

function wrap(value, span) {
  const half = span * 0.5
  return ((((value + half) % span) + span) % span) - half
}

export class WeatherSystem {
  #gl
  #textures = new Map()
  // What falls, each kind with its particles.
  #falling = new Map()
  enabled = true

  constructor(gl) {
    this.#gl = gl
  }

  get kinds() {
    return [...this.#falling.keys()]
  }

  // Each map begins with its own weather.
  setMap(map) {
    this.#falling.clear()
    this.add(weatherForMap(map))
  }

  // Lets another kind fall as well, until the character leaves the map.
  add(kind) {
    const preset = kind ? presets[kind] : undefined
    if (!preset || this.#falling.has(kind)) return
    this.#falling.set(kind, Array.from({ length: preset.count }, (_, i) => ({
      ox: (hash(i * 5 + 1) - 0.5) * preset.span,
      oy: hash(i * 5 + 2) * preset.height,
      oz: (hash(i * 5 + 3) - 0.5) * preset.span,
      phase: hash(i * 5 + 4) * Math.PI * 2,
      speed: 0.78 + hash(i * 5 + 5) * 0.44,
      scale: 0.75 + hash(i * 5 + 6) * 0.5,
    })))
  }

  #texture(shape) {
    if (!this.#textures.has(shape)) this.#textures.set(shape, makeTexture(this.#gl, shape))
    return this.#textures.get(shape)
  }

  /** Builds batched world-space quads around `camera.target` for the active map weather. */
  quads(camera, now) {
    return this.enabled ? [...this.#falling].flatMap(([kind, particles]) => this.#fall(kind, particles, camera, now)) : []
  }

  #fall(kind, particles, camera, now) {
    const preset = presets[kind]
    const texture = this.#texture(preset.shape)
    const t = now * 0.001
    const [tx, ty, tz] = camera.target
    const view = camera.view
    const rx = view[0], ry = view[4], rz = view[8]
    const ux = view[1], uy = view[5], uz = view[9]
    const quads = []
    for (const p of particles) {
      const swayX = preset.sway ? Math.sin(t * 1.4 + p.phase) * preset.sway : 0
      const swayZ = preset.sway ? Math.cos(t * 1.1 + p.phase) * preset.sway * 0.6 : 0
      const x = tx + wrap(p.ox + t * preset.driftX * p.speed + swayX - tx, preset.span)
      const z = tz + wrap(p.oz + t * preset.driftZ * p.speed + swayZ - tz, preset.span)
      const yOffset = ((p.oy - t * preset.fall * p.speed) % preset.height + preset.height) % preset.height
      const y = ty + yOffset + (kind === "clouds" ? 6 : 0.4)
      const halfW = preset.size * p.scale
      const halfH = halfW * preset.aspect
      const dxX = rx * halfW, dxY = ry * halfW, dxZ = rz * halfW
      const dyX = ux * halfH, dyY = uy * halfH, dyZ = uz * halfH
      quads.push({
        texture,
        flat: true,
        color: preset.color,
        blend: [5, 6],
        anchor: [x, y, z],
        corners: [
          x - dxX + dyX, y - dxY + dyY, z - dxZ + dyZ,
          x + dxX + dyX, y + dxY + dyY, z + dxZ + dyZ,
          x - dxX - dyX, y - dxY - dyY, z - dxZ - dyZ,
          x + dxX - dyX, y + dxY - dyY, z + dxZ - dyZ,
        ],
      })
    }
    if (kind === "rain") {
      const ring = this.#texture("ring")
      const splashY = ty + 0.08
      const count = Math.min(24, particles.length)
      for (let i = 0; i < count; i++) {
        const p = particles[i]
        const cycle = (t * 2.2 * p.speed + p.phase) % 1
        const r = 0.14 + cycle * 0.42
        const sx = tx + wrap(p.ox - tx, preset.span * 0.65)
        const sz = tz + wrap(p.oz - tz, preset.span * 0.65)
        quads.push({
          texture: ring,
          flat: true,
          color: [0.80, 0.88, 1, (1 - cycle) * 0.34],
          blend: [5, 6],
          anchor: [sx, splashY, sz],
          corners: [
            sx - r, splashY, sz - r,
            sx + r, splashY, sz - r,
            sx - r, splashY, sz + r,
            sx + r, splashY, sz + r,
          ],
        })
      }
    }
    return quads
  }
}
