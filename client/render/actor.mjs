// A player, NPC or monster standing in the world: where it is, which way it faces and which animation
// frame to draw. Position follows a path of cells at the speed the server reports.
import { layerQuad, spritePixelSize } from "./sprites.mjs"

const defaultStepMs = 150
// Further than this from where the server has the actor, the actor is put there outright.
const correctionRadius = 3
// How long one stretch of a walk takes, in steps: the server counts a diagonal step as 1.4 straight ones.
const stepCost = (dx, dy) => (Math.abs(dx) === 1 && Math.abs(dy) === 1 ? 1.4 : Math.hypot(dx, dy))
const sameCell = (a, b) => a.x === b.x && a.y === b.y

// The server numbers directions N, NW, W, SW, S, SE, E, NE; sprite files number them S, SW, W, NW, N, NE, E, SE.
export const spriteDirection = protocolDirection => (4 - protocolDirection + 8) % 8

// Direction a sprite faces when it moves by (dx, dy) in cell coordinates (y grows to the north).
export function directionOf(dx, dy) {
  if (!dx && !dy) return undefined
  const angle = Math.atan2(dy, dx) // east = 0, north = pi/2
  const octant = Math.round(angle / (Math.PI / 4))
  return (6 - octant + 8) % 8 // east -> 6, north -> 4, west -> 2, south -> 0
}

// ACT files number their actions differently for player sprites and for everything else. A player's
// "ready" stance (weapon drawn, after a fight) and the armed attacks are the only actions in which weapon
// and shield sprites have pictures; an unarmed player punches with "attack".
const playerActions = { idle: 0, walk: 1, sit: 2, pick: 3, ready: 4, attack: 5, hurt: 6, die: 8, attack2: 10, attack3: 11, cast: 12 }
const creatureActions = { idle: 0, walk: 1, attack: 2, hurt: 3, die: 4 }
export const actionsFor = kind => (kind === "player" ? playerActions : kind === "npc" ? { idle: 0 } : creatureActions)

// The order a player's sprites are drawn in, back to front, for the direction the sprite shows (0 = facing
// the camera, 4 = facing away). A garment hangs behind a character seen from the front and covers it seen
// from the back; the shield is carried on the side away from the camera when the character faces away.
const facingAway = shown => shown >= 3 && shown <= 5
export function layerOrder(shown) {
  return facingAway(shown)
    ? ["shield", "body", "robe", "head", "headBottom", "headTop", "headMid", "weapon"]
    : ["robe", "body", "head", "headBottom", "headTop", "headMid", "weapon", "shield"]
}

// States that play once, fitted into their duration. Dying also plays once, but holds its last frame.
const passing = new Set(["attack", "hurt", "pick"])
// How long a player keeps the weapon drawn after a swing or a hit.
const readyMs = 3500

// Which armed attack action a weapon sprite has pictures for in direction 0 (some weapons swing with
// attack2, bows and a few others with attack3).
function armedAttack(weapon) {
  const drawn = action => weapon.act.actions[action * 8]?.frames.some(frame => frame.layers.some(layer => layer.sprIndex >= 0))
  return [playerActions.attack2, playerActions.attack3].find(drawn) ?? playerActions.attack
}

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
    this.stateUntil = undefined
    this.sitting = false
    this.dead = false
    this.fade = undefined
    this.speech = undefined
    this.sounds = []
    this.heard = undefined
  }

  teleport(cell, now) {
    this.cell = { ...cell }
    this.path = undefined
    if (!this.dead) this.setState("idle", now)
  }

  setState(state, now) {
    if (this.state !== state) {
      this.state = state
      this.stateSince = now
    }
    this.stateUntil = undefined
  }

  // Plays `state` once over `duration` milliseconds, then stands again (a player in a fight stands ready).
  #play(state, now, duration) {
    this.state = state
    this.stateSince = now
    this.stateUntil = now + Math.max(120, duration)
  }

  // Shows the casting pose for a spell with a cast time.
  cast(now, duration) {
    if (this.dead || this.kind !== "player" || !duration) return
    this.path = undefined
    this.sitting = false
    this.#play("cast", now, duration)
  }

  // What follows a finished action: players stay ready for a while after fighting, then stand.
  #settle(now) {
    if (this.kind === "player" && (this.state === "attack" || this.state === "hurt" || this.state === "cast")) {
      this.state = "ready"
      this.stateSince = now
      this.stateUntil = now + readyMs
    } else {
      this.setState("idle", now)
    }
  }

  // Swings at the cell `towards`. The whole animation is fitted into the server's attack motion.
  attack(towards, now, motion) {
    if (this.dead) return
    const here = this.position(now)
    this.path = undefined
    const facing = towards && directionOf(Math.round(towards.x - here.x), Math.round(towards.y - here.y))
    if (facing !== undefined) this.direction = facing
    this.sitting = false
    this.#play("attack", now, motion || 480)
  }

  // Flinches, unless the actor is busy walking or swinging.
  hurt(now, motion) {
    if (this.dead || this.path || this.state === "attack" || this.state === "cast") return
    this.#play("hurt", now, Math.min(motion || 300, 480))
  }

  pickUp(now) {
    if (this.dead || this.path) return
    this.#play("pick", now, 400)
  }

  // Falls down and stays down. `now` may lie in the past for an actor that was already dead when seen.
  die(now) {
    this.path = undefined
    this.dead = true
    this.sitting = false
    this.state = "die"
    this.stateSince = now
    this.stateUntil = undefined
  }

  revive(now) {
    if (!this.dead) return
    this.dead = false
    this.fade = undefined
    this.setState("idle", now)
  }

  // Starts walking along `path` (an array of cells beginning at the current cell). `firstMs` sets how
  // long the first stretch takes, whatever its length (see followWalk).
  walk(path, now, { firstMs } = {}) {
    if (this.dead) return
    const steps = path?.filter((step, index) => index === 0 || !sameCell(step, path[index - 1]))
    if (!steps?.length) return
    this.cell = { ...steps[0] }
    if (steps.length === 1) {
      this.path = undefined
      this.setState("idle", now)
      return
    }
    this.sitting = false
    this.path = steps.map(step => ({ ...step }))
    this.pathStart = now
    this.segments = []
    let total = 0
    for (let i = 1; i < steps.length; i++) {
      const dx = steps[i].x - steps[i - 1].x
      const dy = steps[i].y - steps[i - 1].y
      total += i === 1 && firstMs !== undefined ? firstMs : this.speed * stepCost(dx, dy)
      this.segments.push(total)
    }
    this.setState("walk", now)
  }

  // The server says the actor walks from `from` to `to`; `findRoute` gives the cells it walks through
  // (the server's own route, see pathfinding.mjs). The actor on screen is usually a little short of
  // `from`, because it hears of every step a moment late. It joins the route at the route's next cell and
  // is given exactly the time the server takes to get there, so the two come together without the actor
  // jumping or walking back. Only when it is far from where the server has it is it put there outright.
  followWalk(from, to, now, findRoute) {
    const current = this.position(now)
    const route = findRoute(from, to) ?? [from, to]
    const apart = Math.hypot(current.x - from.x, current.y - from.y)
    if (apart > correctionRadius || apart < 0.02) return this.walk(route, now)
    if (route.length < 2) return this.walk([current, to], now)
    const next = route[1]
    this.walk([current, ...route.slice(1)], now, { firstMs: this.speed * stepCost(next.x - from.x, next.y - from.y) })
  }

  stopAt(cell, now) {
    const current = this.position(now)
    const distance = Math.hypot(current.x - cell.x, current.y - cell.y)
    if (distance > 0 && distance <= 2.5 && !this.dead) this.walk([current, cell], now)
    else this.teleport(cell, now)
  }

  // Current fractional cell position; finishes the walk when the path is used up.
  position(now) {
    if (this.stateUntil !== undefined && now >= this.stateUntil && this.state !== "die") this.#settle(now)
    if (!this.path) return this.cell
    const elapsed = Math.max(0, now - this.pathStart)
    const last = this.segments.at(-1)
    if (elapsed >= last) {
      this.cell = { ...this.path.at(-1) }
      this.path = undefined
      this.setState("idle", now)
      return this.cell
    }
    const index = this.segments.findIndex(end => elapsed < end)
    const start = index === 0 ? 0 : this.segments[index - 1]
    const ratio = (elapsed - start) / (this.segments[index] - start)
    const from = this.path[index]
    const to = this.path[index + 1]
    const facing = directionOf(to.x - from.x, to.y - from.y)
    if (facing !== undefined) this.direction = facing
    this.cell = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio }
    return this.cell
  }

  // The action this actor shows right now, by name.
  get action() {
    if (this.dead) return "die"
    return this.sitting && this.state === "idle" ? "sit" : this.state
  }

  // How long the death animation takes, so the scene knows when a monster's body may fade.
  dieDuration() {
    const act = this.sheets.body?.act.actions[(actionsFor(this.kind).die ?? 0) * 8]
    return act ? act.frames.length * (act.interval || 150) : 600
  }

  // Which frame of an action shows now, and how many times a looping action has started over (`lap`).
  #frameAt(act, now) {
    const count = act.frames.length
    const elapsed = Math.max(0, now - this.stateSince)
    if (this.dead) return { index: Math.min(count - 1, Math.floor(elapsed / (act.interval || 150))), lap: 0 }
    if (passing.has(this.state) && this.stateUntil !== undefined) {
      return { index: Math.min(count - 1, Math.floor((elapsed / (this.stateUntil - this.stateSince)) * count)), lap: 0 }
    }
    // The few frames of standing still and of sitting are head poses, not an animation.
    if ((this.state === "idle" && count <= 3) || this.action === "sit") return { index: 0, lap: 0 }
    const frames = Math.floor(elapsed / (act.interval || 150))
    return { index: frames % count, lap: Math.floor(frames / count) }
  }

  #frame(sheet, actionIndex, now) {
    const act = sheet.act.actions[actionIndex] ?? sheet.act.actions[0]
    if (!act?.frames.length) return undefined
    return act.frames[this.#frameAt(act, now).index]
  }

  // Animation frames name the sounds that go with them (a Poring's bounce, a wolf's howl). Collects the
  // ones of every frame shown since the last call, each once, whichever way the sprite is turned.
  #noteSounds(sheet, act, action, now) {
    const { index, lap } = this.#frameAt(act, now)
    const last = this.heard
    this.heard = { action, since: this.stateSince, lap, index }
    // Nothing for the frame an actor is first seen in, nor for one that was already lying dead.
    if (!last || this.stateSince === -Infinity) return
    const sameRun = last.action === action && last.since === this.stateSince && last.lap === lap
    if (sameRun && last.index === index) return
    const first = sameRun && index > last.index ? last.index + 1 : 0
    for (let frame = first; frame <= index; frame++) {
      const name = sheet.act.events[act.frames[frame].eventId]
      if (name && /[.]wav$/i.test(name)) this.sounds.push(name)
    }
  }

  // The sounds of the frames shown since the last call.
  takeSounds() {
    return this.sounds.length ? this.sounds.splice(0) : this.sounds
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
    const set = actionsFor(this.kind)
    let action = set[this.action] ?? set.idle
    if (this.action === "attack" && this.sheets.weapon) {
      if (this.armedFor !== this.sheets.weapon) this.armedAttack = armedAttack(this.armedFor = this.sheets.weapon)
      action = this.armedAttack
    }
    const actionIndex = action * 8 + shown
    const bodyFrame = this.#frame(body, actionIndex, now)
    if (!bodyFrame) return []
    if (body.act.events.length) this.#noteSounds(body, body.act.actions[actionIndex] ?? body.act.actions[0], action, now)
    const bodyAnchor = bodyFrame.anchors?.[0]
    const quads = []
    let figure = 0 // the body's and head's quads, which the name tag and hit box are measured from
    for (const part of layerOrder(shown)) {
      const sheet = this.sheets[part]
      if (!sheet) continue
      const frame = part === "body" ? bodyFrame : this.#frame(sheet, actionIndex, now)
      if (!frame) continue
      // Everything worn hangs off the body's attachment point, the head and headgear in particular.
      const anchor = frame.anchors?.[0]
      const offset = part !== "body" && bodyAnchor && anchor ? [bodyAnchor.x - anchor.x, bodyAnchor.y - anchor.y] : [0, 0]
      for (const layer of frame.layers) {
        if (layer.sprIndex < 0) continue
        const quad = layerQuad(sheet, layer, origin, camera, offset)
        if (!quad) continue
        quads.push(quad)
        if (part === "body" || part === "head") figure++
      }
    }
    // The name tag should stay level while the animation bobs up and down.
    if (figure && this.measuredSheets !== this.sheets && !this.dead) {
      const measured = quads.filter(quad => quad.sheet === body || quad.sheet === this.sheets.head)
      this.spriteTop = Math.max(0, ...measured.map(quad => quad.top))
      this.spriteReach = Math.max(0, ...measured.map(quad => quad.reach))
      this.measuredSheets = this.sheets
    }
    const opacity = this.opacity(now)
    if (opacity < 1) for (const quad of quads) quad.color[3] *= opacity
    return quads
  }

  // 1 while solid; a body that is fading out goes down to 0.
  opacity(now) {
    if (!this.fade) return 1
    return Math.min(1, Math.max(0, 1 - (now - this.fade.start) / this.fade.duration))
  }

  anchorPoint(heightAt, now) {
    const position = this.position(now)
    return [position.x + 0.5, heightAt(position.x, position.y), -(position.y + 0.5)]
  }

  // Project the top of the actual billboard for labels and hit targets.
  headPoint(camera, heightAt, now, gap = 0) {
    const lift = (this.spriteTop || 60 * spritePixelSize) + gap
    return this.anchorPoint(heightAt, now).map((value, axis) => value + camera.view[axis * 4 + 1] * lift)
  }
}
