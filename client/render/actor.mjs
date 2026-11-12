// A player, NPC or monster standing in the world: where it is, which way it faces and which animation
// frame to draw. Position follows a path of cells at the speed the server reports.
import { layerQuad } from "./sprites.mjs"

const defaultStepMs = 150

// The server numbers directions N, NW, W, SW, S, SE, E, NE; sprite files number them S, SW, W, NW, N, NE, E, SE.
export const spriteDirection = protocolDirection => (4 - protocolDirection + 8) % 8

// Direction a sprite faces when it moves by (dx, dy) in cell coordinates (y grows to the north).
export function directionOf(dx, dy) {
  if (!dx && !dy) return undefined
  const angle = Math.atan2(dy, dx) // east = 0, north = pi/2
  const octant = Math.round(angle / (Math.PI / 4))
  return (6 - octant + 8) % 8 // east -> 6, north -> 4, west -> 2, south -> 0
}

export const actions = { idle: 0, walk: 1, sit: 2, pick: 3, ready: 4, attack: 5, hurt: 6, die: 8 }

export class Actor {
  constructor({ id, kind, name = "", self = false, sheets = {}, cell, direction = 0, speed = defaultStepMs, sex }) {
    this.id = id
    this.kind = kind
    this.name = name
    this.self = self
    this.sheets = sheets
    this.direction = direction
    this.speed = speed || defaultStepMs
    this.sex = sex
    this.cell = { ...cell }
    this.path = undefined
    this.pathStart = 0
    this.state = "idle"
    this.stateSince = 0
    this.sitting = false
    this.speech = undefined
  }

  teleport(cell, now) {
    this.cell = { ...cell }
    this.path = undefined
    this.setState("idle", now)
  }

  setState(state, now) {
    if (this.state !== state) {
      this.state = state
      this.stateSince = now
    }
  }

  // Starts walking along `path` (an array of cells beginning at the current cell).
  walk(path, now) {
    if (!path || path.length < 2) {
      this.path = undefined
      this.setState("idle", now)
      return
    }
    this.path = path.map(step => ({ ...step }))
    this.pathStart = now
    this.segments = []
    let total = 0
    for (let i = 1; i < path.length; i++) {
      const dx = path[i].x - path[i - 1].x
      const dy = path[i].y - path[i - 1].y
      total += this.speed * (dx && dy ? Math.SQRT2 : 1)
      this.segments.push(total)
    }
    this.setState("walk", now)
  }

  // Current fractional cell position; finishes the walk when the path is used up.
  position(now) {
    if (!this.path) return this.cell
    const elapsed = now - this.pathStart
    const last = this.segments.at(-1)
    if (elapsed >= last) {
      this.cell = { ...this.path.at(-1) }
      this.path = undefined
      this.setState("idle", now)
      return this.cell
    }
    let index = this.segments.findIndex(end => elapsed < end)
    const start = index === 0 ? 0 : this.segments[index - 1]
    const ratio = (elapsed - start) / (this.segments[index] - start)
    const from = this.path[index]
    const to = this.path[index + 1]
    const facing = directionOf(to.x - from.x, to.y - from.y)
    if (facing !== undefined) this.direction = facing
    this.cell = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio }
    return this.cell
  }

  #frame(sheet, actionIndex, now) {
    const act = sheet.act.actions[actionIndex] ?? sheet.act.actions[0]
    if (!act?.frames.length) return undefined
    const interval = act.interval || 150
    const loops = this.state === "idle" && act.frames.length <= 3 ? 0 : Math.floor((now - this.stateSince) / interval)
    return { frame: act.frames[loops % act.frames.length], count: act.frames.length }
  }

  // Camera-facing quads for every sprite layer of this actor.
  quads(camera, heightAt, now) {
    const body = this.sheets.body
    if (!body) return []
    const position = this.position(now)
    const ground = heightAt(position.x, position.y)
    const origin = [position.x + 0.5, ground, -(position.y + 0.5)]
    const turn = Math.round((camera.yaw * 4) / Math.PI)
    const shown = (this.direction + turn + 16) % 8
    const base = actions[this.sitting ? "sit" : this.state] ?? 0
    const actionIndex = base * 8 + shown
    const bodyFrame = this.#frame(body, actionIndex, now)
    if (!bodyFrame) return []
    const quads = []
    const add = (sheet, layer, offset) => {
      if (layer.sprIndex < 0) return
      const quad = layerQuad(sheet, layer, origin, camera, offset)
      if (quad) quads.push(quad)
    }
    for (const layer of bodyFrame.frame.layers) add(body, layer, [0, 0])
    const head = this.sheets.head
    if (head) {
      const headFrame = this.#frame(head, actionIndex, now)
      if (headFrame) {
        const bodyAnchor = bodyFrame.frame.anchors?.[0]
        const headAnchor = headFrame.frame.anchors?.[0]
        const offset = bodyAnchor && headAnchor ? [bodyAnchor.x - headAnchor.x, bodyAnchor.y - headAnchor.y] : [0, 0]
        for (const layer of headFrame.frame.layers) add(head, layer, offset)
      }
    }
    this.spriteHeight = Math.max(...bodyFrame.frame.layers.map(layer => (layer.height || 0) + Math.max(0, -layer.y)), 60)
    return quads
  }

  // Where the sprite's head is in world space, for name tags and click targets.
  anchorPoint(heightAt, now, lift = 2.6) {
    const position = this.position(now)
    return [position.x + 0.5, heightAt(position.x, position.y) + lift, -(position.y + 0.5)]
  }
}
