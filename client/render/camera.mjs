// The Ragnarok view: a fixed-pitch camera that follows the player. The wheel or a pinch zooms, and the right
// mouse button or a finger drags it round. World frame: +X east, +Y up, -Z north (see formats/coords.mjs).
import { mat4 } from "./math.mjs"

const toRadians = degrees => (degrees * Math.PI) / 180

export class Camera {
  target = [0, 0, 0]
  yaw = 0
  pitch = toRadians(50)
  distance = 46
  fov = toRadians(20)
  near = 4
  far = 600
  aspect = 1
  view = new Float32Array(16)
  projection = new Float32Array(16)
  viewProjection = new Float32Array(16)
  inverse = new Float32Array(16)
  eye = [0, 0, 0]
  // The Options window's "Screen shake" (display.mjs). Without it the strongest skills leave the picture still.
  shakes = true
  // The original client's /camera (client/toggles.mjs). Without it the wheel and a pinch leave the distance as it is.
  zooms = true
  #shake = undefined
  #swaying = false
  // When the swaying last began or ended, and how much of it there was then, from 0 to 1.
  #swayed = { at: -Infinity, was: 0 }

  shake(intensity = 0.25, duration = 360, now = performance.now()) {
    if (!this.shakes) return
    const next = { start: now, duration, intensity }
    if (!this.#shake || intensity >= this.#shake.intensity) this.#shake = next
  }

  // The picture tilts and drifts like a ship for as long as it is `on`, and comes and goes within a second. This is what
  // Hallucination does: the original client then keeps a shake of its own going (SCREEN_SHAKE_ILLUSION in roBrowserLegacy's
  // StatusChangeEffects.js). How far and how fast it moves is Bifrost's own choice.
  sway(on, now = performance.now()) {
    if (on === this.#swaying) return
    this.#swayed = { at: now, was: this.#swayAt(now) }
    this.#swaying = on
  }

  #swayAt(now) {
    const { at, was } = this.#swayed
    return Math.min(1, Math.max(0, was + (this.#swaying ? 1 : -1) * (now - at) / 1000))
  }

  resize(width, height) {
    this.aspect = width / Math.max(1, height)
  }

  zoom(delta) {
    this.scale(Math.exp(delta * 0.0012))
  }

  // Moves the camera `factor` times as far away, within the distances the wheel keeps to.
  scale(factor) {
    if (!this.zooms) return
    this.distance = Math.min(130, Math.max(18, this.distance * factor))
  }

  // A drag of the turning button, or of a finger, by dx and dy pixels.
  turn(dx, dy) {
    this.rotate(dx * -0.006, dy * 0.004)
  }

  rotate(deltaYaw, deltaPitch = 0) {
    this.yaw += deltaYaw
    this.pitch = Math.min(toRadians(75), Math.max(toRadians(25), this.pitch + deltaPitch))
  }

  // Restores the classic north-facing isometric camera angle and distance.
  reset() {
    this.yaw = 0
    this.pitch = toRadians(50)
    this.distance = 46
  }

  update(now = performance.now()) {
    let sx = 0
    let sy = 0
    let sz = 0
    if (this.#shake) {
      const age = now - this.#shake.start
      if (age >= this.#shake.duration) {
        this.#shake = undefined
      } else if (age >= 0) {
        const amp = this.#shake.intensity * (1 - age / this.#shake.duration)
        sx = Math.sin(age * 0.095) * amp
        sy = Math.cos(age * 0.13) * amp * 0.7
        sz = Math.sin(age * 0.11 + 1.3) * amp
      }
    }
    // To the right as the camera sees it, along the ground.
    const right = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)]
    const sway = this.shakes ? this.#swayAt(now) : 0
    const roll = Math.sin(now * 0.0013) * 0.09 * sway
    const aside = Math.sin(now * 0.0021) * 0.9 * sway
    const target = [this.target[0] + sx + right[0] * aside, this.target[1] + sy + Math.sin(now * 0.0017) * 0.5 * sway, this.target[2] + sz + right[2] * aside]
    const horizontal = Math.cos(this.pitch) * this.distance
    this.eye = [
      target[0] + Math.sin(this.yaw) * horizontal,
      target[1] + Math.sin(this.pitch) * this.distance,
      target[2] + Math.cos(this.yaw) * horizontal,
    ]
    mat4.lookAt(this.eye, target, [right[0] * Math.sin(roll), Math.cos(roll), right[2] * Math.sin(roll)], this.view)
    mat4.perspective(this.fov, this.aspect, this.near, this.far, this.projection)
    mat4.multiply(this.projection, this.view, this.viewProjection)
    mat4.invert(this.viewProjection, this.inverse)
  }

  // World-space ray through a point given in normalised device coordinates.
  ray(ndcX, ndcY) {
    const near = mat4.transform(this.inverse, [ndcX, ndcY, -1])
    const far = mat4.transform(this.inverse, [ndcX, ndcY, 1])
    const a = near.slice(0, 3).map(value => value / near[3])
    const b = far.slice(0, 3).map(value => value / far[3])
    const direction = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const length = Math.hypot(...direction)
    return { origin: a, direction: direction.map(value => value / length) }
  }

  // Projects a world point to CSS pixels; returns undefined when it is behind the camera.
  project(point, width, height) {
    const clip = mat4.transform(this.viewProjection, point)
    if (clip[3] <= 0) return undefined
    return { x: ((clip[0] / clip[3]) * 0.5 + 0.5) * width, y: (1 - ((clip[1] / clip[3]) * 0.5 + 0.5)) * height, depth: clip[2] / clip[3] }
  }
}
