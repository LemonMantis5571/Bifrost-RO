// A player, NPC or monster standing in the world: where it is, which way it faces and which animation
// frame to draw. Position follows a path of cells at the speed the server reports.
import { costumeOrder, costumeLayer } from "./costumes.mjs"
import { crownAnchor, outfitAnchor, outfitPose } from "./costume-base.mjs"
import { layerQuad, spritePixelSize } from "./sprites.mjs"
import { tickMs } from "./ticked-effect.mjs"

const defaultStepMs = 150
const invisibleOption = 0x0040
const soulLinkStatus = 149 // EFST_SOULLINK
// OPTION_HIDE, OPTION_CLOAK, OPTION_INVISIBLE and OPTION_CHASEWALK.
export const concealingOptions = 0x0002 | 0x0004 | invisibleOption | 0x4000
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
const playerActions = { idle: 0, walk: 1, sit: 2, pick: 3, ready: 4, attack: 5, hurt: 6, die: 8, attack2: 10, attack3: 11, cast: 12, skill: 12, perform: 12 }
// A pet's sprite carries four more actions after dying: its three performances and its special one, which
// rAthena's ZC_CHANGESTATE_PET names 1 to 4.
const creatureActions = { idle: 0, walk: 1, attack: 2, hurt: 3, die: 4, perform1: 5, perform2: 6, perform3: 7, perform4: 8 }
// A mercenary is drawn from one of the install's human body sprites (the bow, spear and sword mercenaries),
// whose actions are numbered as a player's.
export const actionsFor = kind => (kind === "player" || kind === "mercenary" ? playerActions : kind === "npc" ? { idle: 0 } : creatureActions)

// Official RO client walk cadence: floor(distCells * 170.2 / actDelayMs) % frameCount.
// Keeps stride continuously synced to ground distance without resetting legs on repeated clicks.
const walkDistToMotion = 170.2
const spriteLift = 0.2
// How far behind a merchant their cart stands, in cells.
const cartTrail = 1

// Monk / Champion jobs share a 15-frame ATTACK2 sheet packing Normal (0..4), Triple Attack (5..8),
// Chain Combo / Tiger Fist (9..12), and Combo Finish / Palm Push / Asura (13..14).
const monkJobs = new Set([15, 4016, 4038])
const monkSkillSlices = {
  271: { frame: 13, length: 2 }, // Guillotine Fist / Asura Strike
  372: { frame: 5, length: 8 }, // Chain Crush Combo
}

// Skills without a pose of their own when the cast ends (Snap, passive toggles, Zen). After Summon Spirit Sphere the
// character stays in the fighting stance, as in the original client.
export const idleActionSkills = new Set([29, 261, 262, 264, 268, 370, 401, 690])
const readyActionSkills = new Set([261])
// Skills with pictures of their own from an action, each shown for `step` milliseconds and the last held until `lasts`. Then the
// character stands at ease, or in the fighting stance (`ready`).
export const skillPoses = {
  263: { state: "attack3", frames: [0, 1, 2, 3, 4, 5, 6, 7], step: 47, lasts: 380 }, // Raging Trifecta Blow
  266: { state: "skill", frames: [3, 4], step: 240, lasts: 1100, ready: true }, // Occult Impaction
  267: { state: "skill", frames: [3, 4], step: 240, lasts: 1100, ready: true }, // Throw Spirit Sphere
  269: { state: "skill", frames: [3], step: 3000, lasts: 3000 }, // Blade Stop
  270: { state: "skill", frames: [1, 2], step: 720, lasts: 930 }, // Fury
  272: { state: "skill", frames: [5], step: 400, lasts: 400 }, // Raging Quadruple Blow
  273: { state: "skill", frames: [1, 2], step: 144, lasts: 370 }, // Raging Thrust
  371: { state: "skill", frames: [4], step: 500, lasts: 500 }, // Tiger Knuckle Fist
}
// Trap skills that play the PICKUP crouch gesture.
export const pickupActionSkills = new Set([115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125])
// Physical attack skills that play an attack swing rather than the spell-cast gesture.
export const attackActionSkills = new Set([
  5, 7, 42, 46, 47, 52, 56, 57, 58, 59, 62, 110, 136, 148, 153, 212, 219, 229, 230, 250, 251, 253,
  263, 266, 267, 271, 272, 273, 316, 368, 371, 372, 379, 382, 394, 397, 398, 399, 406,
  412, 413, 414, 415, 421, 480, 490, 499, 502, 503, 504, 512, 514, 515, 516, 518, 519, 520, 525, 526, 527, 528, 530, 531, 532, 1001, 1009,
])

export function attackSliceFor(job, weaponKind, skill) {
  if (!monkJobs.has(job)) return undefined
  if (weaponKind !== 0 && weaponKind !== 12) return undefined
  return (skill && monkSkillSlices[skill]) || { frame: 0, length: 5 }
}

// The order a player's sprites are drawn in, back to front, for the direction the sprite shows (0 = facing
// the camera, 4 = facing away). Matches RO EntityRender: shield goes behind on directions 2..5, headgear is
// ordered by `priority` (layerPriority, the client's own table): a larger number in front, a negative one behind
// the body and head; by default middle 100, upper 200, lower 300 and the garment 400, so Mid -> Top -> Bottom.
// The garment goes over the body when `robeOnTop` says so (garmentOnTop, the client's own tables), and otherwise
// by facing: behind when facing front (0..2, 6..7), over the back when facing away (3..5). docs/SPRITE_LAYERS.md
// has the evidence for each rule.
const facingAway = shown => shown >= 3 && shown <= 5
const shieldBehind = shown => shown >= 2 && shown <= 5
const slotPriority = { headMid: 100, headTop: 200, headBottom: 300, robe: 400 }
/**
 * @param {number} shown
 * @param {boolean} [robeOnTop]
 * @param {Record<string, number>} [priority]
 */
export function layerOrder(shown, robeOnTop = facingAway(shown), priority = slotPriority) {
  const rank = part => priority[part] ?? slotPriority[part]
  // The sort is stable, so pieces with the same number keep the slots' order.
  const byRank = (a, b) => rank(a) - rank(b)
  const worn = ["headMid", "headTop", "headBottom"]
  const behind = worn.filter(part => rank(part) < 0).sort(byRank)
  const front = [...worn.filter(part => rank(part) >= 0), ...(robeOnTop ? ["robe"] : [])].sort(byRank)
  // A garment under the body is drawn first of all, then anything behind the body, then the body and head.
  const bodyBlock = [...(robeOnTop ? [] : ["robe"]), ...behind, "body", "head", ...front]
  return shieldBehind(shown) ? ["shield", ...bodyBlock, "weapon"] : [...bodyBlock, "weapon", "shield"]
}

// The client decides a garment's side frame by frame (its spreditinfo scripts' _New_DrawOnTop, read by
// server/locale/garment-layers.mjs into the text tables): over the body unless the frame is listed for the job
// and the action and facing (actNum = action * 8 + facing), and always over for a job with no list. Undefined
// without those tables, so layerOrder keeps its rule by facing.
export function garmentOnTop(layers, { robe, sex, job, act, frame }) {
  const tables = layers?.under?.[layers.sizes?.[robe] === "small" ? "small" : "big"]
  const byJob = tables?.[sex === "Female" || sex === 0 ? "female" : "male"]
  if (!byJob) return undefined
  const listed = byJob[layers.borrows?.[job] ?? job]?.[act]
  if (listed === undefined) return true
  return Array.isArray(listed) ? !listed.includes(frame) : !(frame >= 0 && frame <= 30 && (listed >> frame) & 1)
}

// How far in front a headgear look is drawn in `facing` (the client's GetLayerPriority): the look's own number for
// that facing, else its default, else the slot's. The garment always takes the slot default: the client's table is
// keyed by headgear look ids, which garment ids would collide with.
export function layerPriority(table, part, view, facing) {
  const item = part !== "robe" && view ? table?.items?.[view] : undefined
  return item?.dir?.[facing] ?? item?.d ?? table?.defaults?.[part] ?? slotPriority[part]
}

// Each worn piece's priority for a look in `facing`, for layerOrder.
/** @returns {Record<string, number>} */
export const lookPriority = (table, look, facing) => Object.fromEntries(["headMid", "headTop", "headBottom", "robe"].map(part => [part, layerPriority(table, part, look?.[part], facing)]))

// The garment and priority tables of the host's text tables, which the game sets once they have loaded.
let garmentLayers
let priorityTable
export const useGarmentLayers = layers => { garmentLayers = layers }
export const useLayerPriority = table => { priorityTable = table }

// States that play once, fitted into their duration. Dying also plays once, but holds its last frame.
const passing = new Set(["attack", "attack3", "hurt", "pick", "skill", "perform1", "perform2", "perform3", "perform4"])
// How long a player keeps the weapon drawn after a swing or a hit.
const readyMs = 3500

// Which armed attack action a weapon sprite has pictures for in direction 0 (some weapons swing with
// attack2, bows and a few others with attack3).
function armedAttack(weapon) {
  const drawn = action => weapon.act.actions[action * 8]?.frames.some(frame => frame.layers.some(layer => layer.sprIndex >= 0))
  return [playerActions.attack2, playerActions.attack3].find(drawn) ?? playerActions.attack
}

// A copy of a sprite's quad that is `pixels` larger on every side and nearly adds up with what is behind it.
function widened(quad, { view }, pixels) {
  const out = pixels * spritePixelSize
  const corners = quad.corners.map((value, i) => value + out * ((i < 3 || (i > 5 && i < 9) ? -1 : 1) * view[(i % 3) * 4] + (i < 6 ? -1 : 1) * view[(i % 3) * 4 + 1]))
  return { ...quad, corners, color: [5, 5, 5, 0.2] }
}

// Makes one picture of a figure larger or smaller, about the place where the figure stands.
function scaled(quad, origin, size) {
  quad.corners = quad.corners.map((value, index) => origin[index % 3] + (value - origin[index % 3]) * size)
  quad.top *= size
  quad.reach *= size
}

export class Actor {
  constructor({ id, kind, name = "", self = false, sheets = {}, cell, direction = 0, speed = defaultStepMs, sex }) {
    this.id = id
    // Filled in by the scene where it knows them: who the character is and wears, its party and its cart.
    this.characterId = undefined
    this.look = undefined
    this.partyName = undefined
    this.cart = undefined
    this.cartSheet = undefined
    // Whether the player of this client sees through hiding (Clairvoyance, a Maya Purple card).
    this.intravision = false
    this.kind = kind
    this.name = name
    this.self = self
    /** @type {Record<string, any>} the sprite of each part: body, head, weapon, ... */
    this.sheets = sheets
    this.direction = direction
    // Where the head looks while standing or sitting: 0 straight, 1 right, 2 left (the server's head_dir).
    this.headDir = 0
    this.speed = speed || defaultStepMs
    this.sex = sex
    this.cell = { ...cell }
    this.path = undefined
    this.pathStart = 0
    this.walkDist = 0
    this.state = "idle"
    this.stateSince = 0
    this.stateUntil = undefined
    this.attackSlice = undefined
    this.weaponKind = 0
    this.sitting = false
    this.dead = false
    this.fade = undefined
    this.speech = undefined
    this.spirits = { count: 0, kind: "spirit", element: 0 }
    this.opt1 = 0
    this.opt2 = 0
    this.option = 0
    this.buffs = new Set()
    this.bodyFlash = undefined
    this.bodyTint = undefined
    this.blur = undefined
    this.copies = []
    this.pose = undefined
    // What an effect does to the figure, and until when: turned red (`redShare` of it), a bright edge, not shown.
    this.redUntil = undefined
    this.redShare = 1
    this.edgeUntil = undefined
    this.hiddenUntil = undefined
    // The colours that effects give it for a while (colour).
    this.tints = []
    // How large it is drawn, and how it gets there (resize).
    this.size = { from: 1, to: 1, start: 0, duration: 0 }
    this.sounds = []
    this.heard = undefined
  }

  teleport(cell, now) {
    this.cell = { ...cell }
    this.path = undefined
    this.stopPerformance()
    if (this.dead) return
    // Asura Strike puts the character behind the target, in the fighting stance.
    if (this.struckAt !== undefined && now - this.struckAt < 1000) this.#ready(now)
    else this.setState("idle", now)
  }

  setState(state, now) {
    this.pose = undefined
    if (this.state !== state) {
      this.state = state
      this.stateSince = now
    }
    this.stateUntil = undefined
  }

  // Root (Blade Stop) stops both where and as they are, dark, until it ends. What one does meanwhile still shows.
  lock(active, now) {
    this.locked = active
    this.lockedAt = now
    if (this.dead) return
    if (this.path) {
      this.cell = { ...this.position(now) }
      this.path = undefined
      this.setState("idle", now)
    }
    this.sitting = false
    if (active) this.stateUntil = undefined
    else this.setState("idle", now)
  }

  // Plays `state` once over `duration` milliseconds, then stands again (a player in a fight stands ready).
  #play(state, now, duration) {
    this.pose = undefined
    this.state = state
    this.stateSince = now
    this.stateUntil = now + Math.max(120, duration)
  }

  // Zen's flash: for a second the figure is added to what is behind it as light, so that it turns white on light ground. It starts
  // 83 ms into the cast, and a yellow tint then fades within 0.1 seconds (filmed in the original client).
  flashBody(now = performance.now(), hold = 1000) {
    this.bodyFlash = { start: now + 83, hold, duration: hold + 100 }
  }

  // Colours the figure from `from` to `until` milliseconds after `now`.
  tintBody(now, { from, until, tint }) {
    this.bodyTint = { from: now + from, until: now + until, tint }
  }

  // Gives the figure a colour, its own light multiplied by it, as an effect of the original client does (SetColor of Body.js and BodyTint.js in
  // roBrowserLegacy's src/Renderer/Effects/Rag): `after` milliseconds from now and for `lasts`. It flickers when only one tick out of `every` shows
  // it, and goes over to the colour `to` if there is one, which one that `stays` keeps until it is taken away (uncolour).
  colour(tint, now) {
    const { color, to = color, after = 0, lasts, every = 1, stays = false } = tint
    if (stays && this.tints.some(one => one.tint === tint)) return
    this.tints.push({ tint, color, to, since: now + after, until: now + after + lasts, every, stays })
  }

  uncolour(tint) {
    this.tints = this.tints.filter(one => one.tint !== tint)
  }

  // Shows the casting stance (ACTION.SKILL frame 0, hands raised channeling — exact RO onEntityCastSkill).
  cast(now, duration) {
    if (this.dead || this.kind !== "player" || !duration) return
    this.path = undefined
    this.sitting = false
    this.#play("cast", now, duration)
  }

  // Ends an interrupted cast immediately instead of holding the casting pose.
  cancelCast(now) {
    if (this.state === "cast") this.setState("idle", now)
  }

  // Sits down or stands up, as the server says. Sitting also ends a fighting stance still held. An actor that is a
  // step behind the server finishes its walk first and is shown sitting where it ends.
  sit(sitting, now) {
    this.sitting = sitting
    if (sitting && !this.path && !this.dead) this.setState("idle", now)
  }

  // Looks towards `cell` without leaving its own, and says whether it could. As in the original client, a cell one
  // eighth of a turn aside turns only the head, and asked for again the body; one farther round turns the body
  // until only that last eighth is left to the head. Straight ahead or behind has no side for the head to take, so
  // the body turns alone.
  lookTowards(cell, now) {
    const here = this.position(now)
    const facing = directionOf(Math.round(cell.x - here.x), Math.round(cell.y - here.y))
    if (this.dead || this.path || facing === undefined) return false
    const turn = (facing - this.direction + 8) % 8 // eighths of a turn clockwise, as sprite files number directions
    const [side, step] = turn < 4 ? [1, 1] : [2, -1]
    const headFirst = turn % 4 !== 0 && !((turn === 1 || turn === 7) && this.headDir === side)
    this.direction = headFirst ? (facing - step + 8) % 8 : facing
    this.headDir = headFirst ? side : 0
    return true
  }

  // Plays the release motion when a skill fires (ACTION.SKILL frames 0..N, then settles into READYFIGHT). Someone
  // sitting has cast nothing: rAthena takes no skill from them (clif_parse_skill_toid, pc_issit), but names whoever
  // receives Kyrie Eleison, Magnificat, Angelus or Gloria as its source too (clif_skill_nodamage(target, *target)
  // in src/map/skills/acolyte). Playing the motion for them stood them up on screen while they still sat.
  /**
   * @param {number} now
   * @param {{ skill?: number, towards?: any, duration?: number }} [options]
   */
  skillMotion(now, { skill, towards, duration = 560 } = {}) {
    if (this.dead || this.sitting || this.kind !== "player") return
    if (towards) {
      const here = this.position(now)
      const facing = directionOf(Math.round(towards.x - here.x), Math.round(towards.y - here.y))
      if (facing !== undefined) this.direction = facing
    }
    if (skill && idleActionSkills.has(skill)) {
      if (readyActionSkills.has(skill) && !this.path && this.state === "idle") this.#ready(now)
      return
    }
    if (this.path || this.state === "attack") return
    if (skillPoses[skill]) {
      this.#pose(skillPoses[skill], now)
      return
    }
    if (skill && pickupActionSkills.has(skill)) {
      this.#play("pick", now, duration)
      return
    }
    this.#play("skill", now, duration)
  }

  // A pet's performance (1 to 3, or 4 for its special one), played once at its sprite's own pace. A sprite
  // without that action, or a pet on the move, does nothing.
  petPerform(value, now) {
    if (this.dead || this.kind !== "pet" || this.path) return
    const action = this.sheets.body?.act.actions[(creatureActions[`perform${value}`] ?? -1) * 8]
    if (!action?.frames.length) return
    this.#play(`perform${value}`, now, action.frames.length * (action.interval || 150))
  }

  startPerformance(now) {
    if (this.dead || this.kind !== "player" || this.performanceSince !== undefined) return
    this.performanceSince = now
    if (!this.path && !this.sitting) this.setState("idle", now)
  }

  stopPerformance() {
    this.performanceSince = undefined
  }

  // What follows a finished action: players stay ready (lively 6-frame fighting stance) for a while after fighting/casting.
  #settle(now) {
    this.attackSlice = undefined
    this.sonicBlow = undefined
    if (this.pose && !this.pose.ready) this.setState("idle", now)
    else if (this.kind === "player" && (this.pose || this.state === "attack" || this.state === "hurt" || this.state === "cast" || this.state === "skill")) {
      this.#ready(now)
    } else {
      this.setState("idle", now)
    }
  }

  #pose(pose, now) {
    this.#play(pose.state, now, pose.lasts)
    this.pose = pose
  }

  #ready(now) {
    this.pose = undefined
    this.state = "ready"
    this.stateSince = now
    this.stateUntil = now + readyMs
  }

  // Swings at the cell `towards`. Applies Monk/Champion combo frame slices when applicable and plays at crisp
  // RO swing timing rather than stretching every frame linearly across a slow attackMotion.
  attack(towards, now, motion, skill) {
    if (this.dead) return
    const here = this.position(now)
    this.path = undefined
    const facing = towards && directionOf(Math.round(towards.x - here.x), Math.round(towards.y - here.y))
    if (facing !== undefined) this.direction = facing
    this.sitting = false
    this.sonicBlow = undefined
    this.struckAt = this.kind === "player" && skill === 271 ? now : undefined
    if (this.kind === "player" && skillPoses[skill]) {
      this.attackSlice = undefined
      this.#pose(skillPoses[skill], now)
      return
    }
    if (this.kind === "player" && skill && !attackActionSkills.has(skill)) {
      this.attackSlice = undefined
      if (!idleActionSkills.has(skill)) this.#play(pickupActionSkills.has(skill) ? "pick" : "skill", now, Math.min(motion || 520, 580))
      return
    }
    this.attackSlice = this.kind === "player" ? attackSliceFor(this.look?.job, this.weaponKind, skill) : undefined
    if (this.kind === "player" && skill === 136) {
      const action = this.sheets.weapon ? armedAttack(this.sheets.weapon) : playerActions.attack
      const frameCount = this.sheets.body?.act.actions[action * 8 + this.direction]?.frames.length || 5
      const opening = Math.max(120, Math.min(480, motion || 480))
      const followUp = frameCount * 30
      this.sonicBlow = { opening, followUp }
      this.#play("attack", now, opening + 7 * followUp)
      return
    }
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
    this.stopPerformance()
    this.dead = true
    this.hiddenUntil = undefined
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
  /**
   * @param {any[]} path
   * @param {number} now
   * @param {{ firstMs?: number }} [options]
   */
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
    this.headDir = 0
    this.path = steps.map(step => ({ ...step }))
    this.pathStart = now
    this.walkStartDist = this.walkDist
    this.walkLengths = [0]
    this.segments = []
    let total = 0
    for (let i = 1; i < steps.length; i++) {
      const dx = steps[i].x - steps[i - 1].x
      const dy = steps[i].y - steps[i - 1].y
      total += i === 1 && firstMs !== undefined ? firstMs : this.speed * stepCost(dx, dy)
      this.segments.push(total)
      this.walkLengths.push(this.walkLengths.at(-1) + Math.hypot(dx, dy))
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

  // Rapid straight-line dash for Body Relocation (Snap) and similar instant-relocation skills.
  dashTo(cell, now, duration) {
    if (this.dead) return
    const current = this.position(now)
    // 15 milliseconds a cell.
    duration ??= Math.max(15, 15 * Math.hypot(cell.x - current.x, cell.y - current.y))
    const dx = cell.x - current.x
    const dy = cell.y - current.y
    const facing = directionOf(dx, dy)
    if (facing !== undefined) this.direction = facing
    if (Math.hypot(dx, dy) < 0.05) return this.teleport(cell, now)
    this.sitting = false
    this.headDir = 0
    this.cell = { ...current }
    this.path = [{ ...current }, { x: cell.x, y: cell.y }]
    this.pathStart = now
    this.segments = [duration]
    this.walkStartDist = this.walkDist
    this.walkLengths = [0, Math.hypot(dx, dy)]
    this.setState("walk", now)
    // It leaves an afterimage on the way and one where it ends.
    this.blur = { next: now + 33, until: now + duration + 34 }
  }

  // Current fractional cell position; finishes the walk when the path is used up.
  position(now) {
    if (this.stateUntil !== undefined && now >= this.stateUntil && this.state !== "die") this.#settle(now)
    if (!this.path) return this.cell
    const elapsed = Math.max(0, now - this.pathStart)
    const last = this.segments.at(-1)
    if (elapsed >= last) {
      this.walkDist = this.walkStartDist + this.walkLengths.at(-1)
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
    const nextX = from.x + (to.x - from.x) * ratio
    const nextY = from.y + (to.y - from.y) * ratio
    // Derive stride from path progress, not how often labels, input or rendering sample position.
    this.walkDist = this.walkStartDist + this.walkLengths[index]
      + (this.walkLengths[index + 1] - this.walkLengths[index]) * ratio
    this.cell = { x: nextX, y: nextY }
    return this.cell
  }

  // The action this actor shows right now, by name.
  get action() {
    if (this.dead) return "die"
    if (this.sitting && this.state === "idle") return "sit"
    if (this.performanceSince !== undefined && (this.state === "idle" || this.state === "ready")) return "perform"
    return this.state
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
    const baseInterval = act.interval || 150
    if (this.dead) {
      return { index: Math.min(count - 1, Math.floor(elapsed / baseInterval)), lap: 0 }
    }
    if (this.state === "cast") {
      // Official RO casting holds frame 0 of ACTION.SKILL (hands-raised channeling pose) until release.
      return { index: 0, lap: 0 }
    }
    if (this.pose && this.state === this.pose.state) {
      const { frames, step } = this.pose
      return { index: Math.min(count - 1, frames[Math.min(frames.length - 1, Math.floor(elapsed / step))]), lap: 0 }
    }
    if (this.action === "perform") {
      const frame = Math.floor(Math.max(0, now - this.performanceSince) / 250)
      return { index: (1 + frame % 3) % count, lap: Math.floor(frame / 3) }
    }
    if (this.state === "attack" && this.sonicBlow) {
      const { opening, followUp } = this.sonicBlow
      if (elapsed < opening) return { index: Math.min(count - 1, Math.floor(elapsed / Math.min(baseInterval, opening / count))), lap: 0 }
      const elapsedFollowUp = elapsed - opening
      return { index: Math.min(count - 1, Math.floor((elapsedFollowUp % followUp) / 30)), lap: Math.min(7, 1 + Math.floor(elapsedFollowUp / followUp)) }
    }
    if (passing.has(this.state) && this.stateUntil !== undefined) {
      const duration = Math.max(1, this.stateUntil - this.stateSince)
      const start = this.state === "attack" && this.attackSlice && this.attackSlice.frame < count ? this.attackSlice.frame : 0
      const span = this.state === "attack" && this.attackSlice
        ? Math.max(1, Math.min(this.attackSlice.length, count - start))
        : count
      // Play at authentic ACT cadence (sped up for high ASPD when duration < span * baseInterval), holding the
      // follow-through frame rather than dragging a slow swing into sluggish slow-motion.
      const frameStep = Math.max(24, Math.min(baseInterval, duration / span))
      const offset = Math.min(span - 1, Math.floor(elapsed / frameStep))
      return { index: start + offset, lap: 0 }
    }
    // The few frames of standing still and of sitting are head poses, not an animation: straight, right, left
    // (the original client picks the body's frame by head_dir as well, so the shoulders follow the head).
    if ((this.state === "idle" && count <= 3) || this.action === "sit") return { index: this.#headPose(count), lap: 0 }
    if (this.state === "walk") {
      // Continuous distance-driven walk cycle (matches RO client): feet stay locked to ground distance
      // and never reset to frame 0 on repeated clicks or path updates.
      const phase = (this.walkDist * walkDistToMotion) / Math.max(24, baseInterval)
      const frames = Math.floor(phase)
      return { index: frames % count, lap: Math.floor(frames / count) }
    }
    const frames = Math.floor(elapsed / baseInterval)
    return { index: frames % count, lap: Math.floor(frames / count) }
  }

  // The frame of a 3-frame standing or sitting pose that shows the head's direction; a monster has none.
  #headPose(count) {
    return this.kind === "player" && count === 3 ? this.headDir : 0
  }

  // Picks the frame of an attached sprite part (`head`, headgear, `weapon`, `shield`, `robe`).
  // In RO, IDLE and SIT actions on head/headgear ACT files pack 3 head-direction (doridori: straight,
  // right, left) segments back-to-back (e.g. 24 frames = 8 straight + 8 right + 8 left, 3 frames = 1 each).
  // Slicing to `floor(count / 3)` keeps animated headgears flapping in place without turning sideways.
  #partFrame(part, sheet, actionIndex, shown, bodyFrameIndex, bodyCount, now) {
    const exact = sheet.act.actions[actionIndex]
    const act = exact ?? sheet.act.actions[shown] ?? sheet.act.actions[0]
    if (!act?.frames.length) return undefined
    const count = act.frames.length
    const isHeadgear = part === "headTop" || part === "headMid" || part === "headBottom"
    const isRobe = part === "robe"
    const hasDoridori = (isHeadgear || part === "head") && (!exact || this.action === "idle" || this.action === "sit")
    const usableCount = hasDoridori && count >= 3 ? Math.floor(count / 3) : count
    if (isHeadgear && !this.dead && usableCount > 1 && (this.action === "idle" || this.action === "sit" || usableCount !== bodyCount || !exact)) {
      const interval = act.interval || 150
      const segment = hasDoridori && count >= 3 && this.kind === "player" ? this.headDir * usableCount : 0
      return act.frames[segment + Math.floor(Math.max(0, now) / interval) % usableCount]
    }
    if (isRobe && !this.dead && count > 3 && (this.action === "idle" || this.action === "sit" || count !== bodyCount || !exact)) {
      const interval = act.interval || 150
      return act.frames[Math.floor(Math.max(0, now) / interval) % count]
    }
    if (hasDoridori && usableCount <= 1) return act.frames[this.action === "idle" || this.action === "sit" ? this.#headPose(count) : 0]
    // An 8-action static attachment falling back to its idle directional pose uses frame 0 (facing straight).
    if (!exact && count <= 3) return act.frames[0]
    if (usableCount === bodyCount) return act.frames[bodyFrameIndex]
    if (this.action === "sit" || (this.state === "idle" && usableCount <= 3)) return act.frames[0]
    if (this.dead || this.state === "cast" || passing.has(this.state)) {
      return act.frames[Math.min(usableCount - 1, Math.floor((bodyFrameIndex * usableCount) / Math.max(1, bodyCount)))]
    }
    return act.frames[bodyFrameIndex % usableCount]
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

  // The server can make a character, a monster or an NPC small or large (`@size`, `@monstersmall`). It grows or shrinks from the size
  // it has, slowly at first and at the end, as in the original client, or is that large at once.
  resize(size, now = 0, duration = 0) {
    this.size = { from: this.sizeAt(now), to: size, start: now, duration }
  }

  sizeAt(now) {
    const { from, to, start, duration } = this.size
    const part = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1
    return from + (to - from) * (1 - Math.cos(part * Math.PI)) / 2
  }

  // Camera-facing quads for every sprite layer of this actor.
  quads(camera, heightAt, now, costume) {
    // Measure the underlying job once, even if the actor first appears already dressed.
    // Picking and ground rings must keep the same bounds after changing outfits.
    const replaced = costume?.base === "outfit"
    const size = this.sizeAt(now)
    const measured = this.measuredSheets === this.sheets && this.measuredSize === size
    if (replaced && !measured && !this.dead) this.quads(camera, heightAt, now)
    const body = this.sheets.body
    const bodyOpacity = this.opacity(now)
    if (!body || bodyOpacity <= 0) return []
    // An effect of the server's can hide the figure for a few seconds (Shadow Armor Scroll). Its shadow, name and health bar
    // stay, as in the original client.
    if (this.hiddenUntil > now) return []
    const position = this.position(now)
    const ground = heightAt(position.x, position.y)
    // Lift sprites +0.2 cells above the tile floor (matches RO SPRITE_LIFT) so feet sit cleanly on their shadow.
    const origin = [position.x + 0.5, ground + spriteLift, -(position.y + 0.5)]
    const turn = Math.round((camera.yaw * 4) / Math.PI)
    const shown = (this.direction + turn + 16) % 8
    const set = actionsFor(this.kind)
    // Stone Curse and Freeze stop the character where they are: the same pose, held on the frame it had reached
    // (the original client changes neither the action nor the frame for them).
    const frozen = this.opt1 === 1 || this.opt1 === 2 || (this.locked && this.stateSince <= this.lockedAt)
    if (frozen) this.stillAt ??= now
    else this.stillAt = undefined
    const clock = this.stillAt ?? now
    let action = set[this.action] ?? set.idle
    if (this.action === "attack" && this.sheets.weapon) {
      if (this.armedFor !== this.sheets.weapon) this.armedAttack = armedAttack(this.armedFor = this.sheets.weapon)
      action = this.armedAttack
    }
    const actionIndex = action * 8 + shown
    const bodyAct = body.act.actions[actionIndex] ?? body.act.actions[shown] ?? body.act.actions[0]
    if (!bodyAct?.frames.length) return []
    const bodyFrameIndex = this.#frameAt(bodyAct, clock).index
    const bodyFrame = bodyAct.frames[bodyFrameIndex]
    if (!bodyFrame) return []
    if (body.act.events.length && this.action !== "perform" && !frozen) this.#noteSounds(body, bodyAct, action, now)
    const outfit = replaced && outfitPose(this.action, bodyFrameIndex, bodyAct.frames.length, shown)
    const headFrame = this.sheets.head && this.#partFrame("head", this.sheets.head, actionIndex, shown, bodyFrameIndex, bodyAct.frames.length, clock)
    const bodyAnchor = outfit ? outfitAnchor(outfit, headFrame) : bodyFrame.anchors?.[0]
    const quads = []
    // Keep name tags above hats without widening the selectable area or the ground ring.
    this.costumeTop = 0
    let figure = 0 // the body's and head's quads, which the name tag and hit box are measured from
    const cart = this.#cartQuads(position, heightAt, camera, shown)
    // The cart trails behind the merchant: hidden by the body when they face the camera, in front of it
    // when they walk away.
    if (!facingAway(shown)) quads.push(...cart)
    const robeOnTop = this.sheets.robe && this.look
      ? garmentOnTop(garmentLayers, { robe: this.look.robe, sex: this.look.sex ?? this.sex, job: this.look.job, act: actionIndex, frame: bodyFrameIndex })
      : undefined
    for (const part of costumeOrder(layerOrder(shown, robeOnTop ?? facingAway(shown), lookPriority(priorityTable, this.look, shown)), costume, shown)) {
      if (typeof part !== "string") {
        if (outfit && outfit.column === 15 && part.slot === "crown") continue
        const anchor = part.slot === "crown" ? crownAnchor(bodyAnchor, headFrame) : bodyAnchor
        const layer = costumeLayer(part, anchor, shown, clock, bodyFrameIndex, bodyAct.frames.length, outfit)
        const quad = layerQuad(part.sheet, layer, origin, camera)
        if (quad) {
          quads.push(quad)
          this.costumeTop = Math.max(this.costumeTop, quad.top)
        }
        continue
      }
      const sheet = this.sheets[part]
      if (!sheet) continue
      const frame = part === "body" ? bodyFrame : part === "head" ? headFrame : this.#partFrame(part, sheet, actionIndex, shown, bodyFrameIndex, bodyAct.frames.length, clock)
      if (!frame) continue
      // Everything worn hangs off the body's attachment point, the head and headgear in particular.
      const anchor = frame.anchors?.[0]
      const offset = part !== "body" && bodyAnchor && anchor ? [bodyAnchor.x - anchor.x, bodyAnchor.y - anchor.y] : [0, 0]
      for (const layer of frame.layers) {
        if (layer.sprIndex < 0) continue
        const quad = layerQuad(sheet, layer, origin, camera, offset)
        if (!quad) continue
        quads.push(quad)
        if (part === "body" || part === "head") {
          figure++
          if (replaced) this.costumeTop = Math.max(this.costumeTop, quad.top)
        }
      }
    }
    if (facingAway(shown)) quads.push(...cart)
    if (size !== 1) {
      for (const quad of quads) scaled(quad, origin, size)
      this.costumeTop *= size
    }
    // The name tag should stay level while the animation bobs up and down.
    if (figure && !replaced && !measured && !this.dead) {
      const solid = quads.filter(quad => quad.sheet === body || quad.sheet === this.sheets.head)
      this.spriteTop = Math.max(0, ...solid.map(quad => quad.top))
      this.spriteReach = Math.max(0, ...solid.map(quad => quad.reach))
      // Samurai Specter's ACT includes faint wisps high above its helmet. Keep them in the
      // selection bounds but anchor monster bars to the solid figure when one is present.
      if (this.kind === "monster") {
        const top = Math.max(0, ...solid.filter(quad => quad.color[3] >= 0.5).map(quad => quad.top))
        this.monsterLabelOffset = top ? top - this.spriteTop : 0
      }
      this.measuredSheets = this.sheets
      this.measuredSize = size
    }
    let opacity = bodyOpacity
    let tint = this.concealed && this.intravision ? [0, 0, 0] : this.#statusTint(now)
    if (this.bodyFlash) {
      const age = now - this.bodyFlash.start
      if (age >= this.bodyFlash.duration) {
        this.bodyFlash = undefined
      } else if (age >= 0) {
        // As light: nearly see-through, and its colours as much stronger. The renderer leaves out what is fainter than 0.04.
        const lit = age < this.bodyFlash.hold
        const fade = Math.max(0, age - this.bodyFlash.hold) / (this.bodyFlash.duration - this.bodyFlash.hold)
        const flashTint = lit ? [19.6, 19.6, 15.7] : [1, 1, 0.8 + 0.2 * fade]
        tint = (tint ?? [1, 1, 1]).map((value, channel) => value * flashTint[channel])
        if (lit) opacity *= 0.05
      }
    }
    if (this.bodyTint && now >= this.bodyTint.until) this.bodyTint = undefined
    if (this.bodyTint && now >= this.bodyTint.from) tint = (tint ?? [1, 1, 1]).map((value, channel) => value * this.bodyTint.tint[channel])
    // Berserk Potion turns the body red, and the colour fades over the last quarter of a second. Some effects turn it only
    // light red (`redShare`).
    const red = this.redUntil === undefined ? 0 : Math.min(1, (this.redUntil + 250 - now) / 250) * this.redShare
    if (red > 0) tint = (tint ?? [1, 1, 1]).map((value, channel) => value * (1 - (channel ? 0.53 : 0.02) * red))
    else this.redUntil = undefined
    this.tints = this.tints.filter(({ until, stays }) => stays || now < until)
    for (const { color, to, since, until, every } of this.tints) {
      if (now < since || Math.floor((now - since) / tickMs) % every) continue
      const gone = Math.min(1, (now - since) / (until - since))
      tint = (tint ?? [1, 1, 1]).map((value, channel) => value * (color[channel] + (to[channel] - color[channel]) * gone) / 255)
    }
    if (opacity < 1 || tint) {
      for (const quad of quads) {
        if (tint) {
          quad.color[0] *= tint[0]
          quad.color[1] *= tint[1]
          quad.color[2] *= tint[2]
        }
        if (opacity < 1) quad.color[3] *= opacity
      }
    }
    // A bright edge (Glorious Tablet, and for as long as a Soul Link lasts): as in the original client, each part of the figure is drawn twice behind it, a little
    // larger and as light.
    const edged = this.edgeUntil > now || this.buffs.has(soulLinkStatus)
    const drawn = edged ? [...quads.flatMap(quad => [4, 2].map(pixels => widened(quad, camera, pixels))), ...quads] : quads
    if (this.blur && now >= this.blur.next) {
      const copies = quads.map(quad => ({ ...quad, color: [...quad.color], corners: [...quad.corners] }))
      if (now <= this.blur.until) this.copies.push({ since: now, quads: copies })
      this.blur = now + 83 > this.blur.until ? undefined : { ...this.blur, next: this.blur.next + 83 }
    }
    if (this.copies.length) {
      // Afterimages: 0.7 as strong as the figure, and gone after 22 ticks (60 a second).
      const strength = copy => 0.7 - (now - copy.since) * 60 / 1000 * 8 / 255
      this.copies = this.copies.filter(copy => strength(copy) > 0)
      return [...this.copies.flatMap(copy => copy.quads.map(quad => ({ ...quad, color: [...quad.color.slice(0, 3), quad.color[3] * strength(copy)] }))), ...drawn]
    }
    return drawn
  }

  // The pushed cart's quads. The cart stands one cell behind the merchant, opposite the way they face, and
  // faces the same way. Its act has one action per direction, whose frames turn the wheels: they turn with
  // the ground walked, as the body's steps do, and rest on the first frame when the merchant stands.
  #cartQuads(position, heightAt, camera, shown) {
    const sheet = this.cart ? this.cartSheet : undefined
    if (!sheet || this.dead) return []
    // The sprite direction (0 south, counted clockwise from above) as an angle on the map, north being +y.
    const angle = ((6 - this.direction) * Math.PI) / 4
    const x = position.x - Math.cos(angle) * cartTrail
    const y = position.y - Math.sin(angle) * cartTrail
    const origin = [x + 0.5, heightAt(x, y) + spriteLift, -(y + 0.5)]
    const act = sheet.act.actions[shown] ?? sheet.act.actions[0]
    if (!act?.frames.length) return []
    const rolling = this.state === "walk"
      ? Math.floor((this.walkDist * walkDistToMotion) / Math.max(24, act.interval || 150)) % act.frames.length
      : 0
    const quads = []
    for (const layer of act.frames[rolling].layers) {
      if (layer.sprIndex < 0) continue
      const quad = layerQuad(sheet, layer, origin, camera, [0, 0])
      if (quad) quads.push(quad)
    }
    return quads
  }

  // Visual colour tint for active status conditions (Frozen, Stone Curse, Poison, Curse, Blind, Bleeding, Fury, Berserk, Steel Body).
  #statusTint(now) {
    // Frozen, Stone Curse and Curse as the original client colours them: deep blue; a mid grey while the stone sets
    // and nearly black once it has; bright red.
    if (this.opt1 === 2) return [0.25, 0.42, 1.05] // Frozen
    if (this.opt1 === 6) return [0.38, 0.38, 0.38] // Petrifying (OPT1_STONEWAIT)
    if (this.opt1 === 1) return [0.16, 0.15, 0.14] // Stone Curse
    if (this.opt1 === 7) return [1.28, 0.72, 0.52] // Burning
    if (this.locked) return [0.25, 0.25, 0.25] // Root (Blade Stop)
    if (this.opt2 & 0x0002) return [0.85, 0.28, 0.25] // Curse (OPT2_CURSE = 0x0002)
    if (this.opt2 & 0x0081) return [0.76, 0.54, 1.04] // Poison / Deadly Poison (0x0001 | 0x0080)
    if (this.opt2 & 0x0040) return [1.14, 0.62, 0.62] // Bleeding (0x0040)
    if (this.buffs.has(107)) {
      const pulse = 0.08 * Math.sin(now * 0.008)
      return [1.32 + pulse, 0.65, 0.62] // Berserk / Frenzy
    }
    if (this.buffs.has(86)) return [0.98, 0.785, 0.785] // Fury
    if (this.buffs.has(31)) return [0.5, 0.52, 0.62] // Energy Coat (EFST_ENERGYCOAT): classic darker sprite tint
    if (this.opt2 & 0x0010) return [0.72, 0.74, 0.82] // Blind (0x0010)
    return undefined
  }

  // Hiding, Cloaking and Chase Walk (rAthena's OPTION_HIDE, OPTION_CLOAK, OPTION_CHASEWALK) and the other
  // invisible states. As in the game, nobody else sees a concealed character or monster: it is not drawn,
  // has no name and cannot be clicked (the server would refuse any attack on it anyway) until Ruwach, Sight
  // or a hit brings it out. Only the player sees themselves, faintly.
  get concealed() {
    return (this.option & concealingOptions) !== 0
  }

  opacity(now) {
    const cloaked = this.option & invisibleOption ? 0 : this.concealed ? (this.intravision ? 1 : this.self ? 0.42 : 0) : 1
    if (!this.fade) return cloaked
    return cloaked * Math.min(1, Math.max(0, 1 - (now - this.fade.start) / this.fade.duration))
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
