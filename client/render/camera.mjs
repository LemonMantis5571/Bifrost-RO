// The Ragnarok view: a fixed-pitch camera that follows the player. The wheel zooms and the right
// mouse button turns it. World frame: +X east, +Y up, -Z north (see formats/coords.mjs).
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

  resize(width, height) {
    this.aspect = width / Math.max(1, height)
  }

  zoom(delta) {
    this.distance = Math.min(130, Math.max(18, this.distance * Math.exp(delta * 0.0012)))
  }

  rotate(deltaYaw, deltaPitch = 0) {
    this.yaw += deltaYaw
    this.pitch = Math.min(toRadians(75), Math.max(toRadians(25), this.pitch + deltaPitch))
  }

  update() {
    const horizontal = Math.cos(this.pitch) * this.distance
    this.eye = [
      this.target[0] + Math.sin(this.yaw) * horizontal,
      this.target[1] + Math.sin(this.pitch) * this.distance,
      this.target[2] + Math.cos(this.yaw) * horizontal,
    ]
    mat4.lookAt(this.eye, this.target, [0, 1, 0], this.view)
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
