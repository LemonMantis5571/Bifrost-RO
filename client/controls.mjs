// What the pointer and the keyboard do in the world: walk, talk, fight, pick things up, sit and aim skills.
//
// The server only lets a character act on something within reach and does not walk it there, so every
// action on a distant target is a pursuit: walk until the target is in range, then act.
import { createFollowing } from "./following.mjs"
import { ui } from "./strings.mjs"
import { createGestures, isLongPress } from "./touch.mjs"
import { readDrag } from "./ui/drag.mjs"

// The server measures range as the straight-line distance between two cells, rounded down, so a diagonal
// neighbour is one cell away.
export const cellDistance = (a, b) => Math.max(0, Math.floor(Math.hypot(a.x - b.x, a.y - b.y) - 0.0625))

// The cell to walk to from `from` so that `target` is within `range`: on the line between the two, as far
// from the target as the range allows, or closer when that cell cannot be stood on.
export function approachCell(from, target, range, walkable = (..._) => true) {
  const dx = from.x - target.x
  const dy = from.y - target.y
  const length = Math.hypot(dx, dy)
  if (!length) return { x: target.x, y: target.y }
  for (let keep = Math.min(Math.max(1, range > 1 ? range - 1 : 1), Math.floor(length)); keep > 0; keep--) {
    const cell = { x: Math.round(target.x + (dx / length) * keep), y: Math.round(target.y + (dy / length) * keep) }
    if (walkable(cell.x, cell.y)) return cell
  }
  return { x: target.x, y: target.y }
}

// How a skill is aimed, from the `inf` value in the server's skill list.
export function aimOf(kind) {
  if (kind & 4) return "self"
  if (kind & (2 | 32)) return "ground"
  if (kind & (1 | 16)) return "actor"
  return undefined // passive
}

const stepMs = 80
const retryMs = 240
const walkRetryMs = 200
const giveUpMs = 12000
// A leg of a long walk takes at most about thirty steps; one that is not done after this long has met something.
const journeyPatienceMs = 9000
// How long after asking for a leg the character may still be standing where it was.
const legStartMs = 600
// How near to a foe or an item the pointer has to be for /snap, /itemsnap and /skillsnap, in pixels.
const snapReach = 36
const trapSkills = new Set([124, 131]) // Remove Trap, Spring Trap
const writtenSkills = new Set([125, 220]) // Talkie Box, Graffiti: the player says what they say

// `onContext(target, x, y)` runs on a right click (not a drag) in the world; `onDropItem(item)` when an
// item from the inventory is dropped on the world.
// `askWords(name)` asks for the words of a Talkie Box or a Graffiti, and gives undefined when the player wants none after all.
// `onNotice(text)` tells the player that someone is followed, or was lost.
// `snaps(what)` says whether the pointer is drawn to what it comes near (client/toggles.mjs): "snap" to foes, "itemsnap" to items on
// the ground, "skillsnap" to whom a skill is aimed at.
// `keys` says which key sits the character down (client/keys.mjs); without it, Insert does.
export function createControls({ canvas, scene, session, state, keys, onHint = (..._) => {}, onContext = (..._) => {}, onDropItem = (..._) => {}, onNotice = (..._) => {}, snaps = (..._) => false, askWords = /** @type {(name: string) => Promise<string | undefined>} */ (async () => undefined) }) {
  let pursuit
  let aiming
  let pointer
  let lastPointerTouch = false
  // Classic RO /noshift (/ns): lets supportive skills (Heal, Resurrection, ...) target Undead/hostiles directly.
  let noShift = false
  // A walk to a cell too far off for one request: { goal, leg, askedAt }. The server only walks about
  // thirty steps at a time, so the way is asked for leg by leg, each as far as the server will go.
  let journey
  // The foe picked with the target button. It keeps the ring until it is gone or the player turns to another, and the
  // attack button and quick casts take it before the nearest one.
  let picked

  const round = cell => ({ x: Math.round(cell.x), y: Math.round(cell.y) })
  const selfCell = () => (scene.selfCell ? round(scene.selfCell) : undefined)
  // Ground skills normally placed at the caster's own feet rather than on an enemy (Safety Wall, Pneuma,
  // Sanctuary, Volcano, Deluge, Violent Gale, Land Protector, Basilisk/Fog Wall/etc.).
  const selfGroundSkills = new Set([12, 25, 70, 285, 286, 287, 288, 369, 405])
  const actorCell = (id, { allowDead = false } = {}) => {
    const actor = scene.actors.get(id)
    return actor && (allowDead || !actor.dead) ? round(actor.position(performance.now())) : undefined
  }
  const livingCell = id => actorCell(id)
  // What a click fights: a living monster, except what guards the character's own castle, or a living player the
  // map lets this one fight (GameState.isEnemy: battlegrounds, the War of Emperium, PvP). The original client asks
  // for Shift or /ns before it attacks a player; Bifrost's battlegrounds never did, and sieges follow them.
  const hostile = actor => !actor.dead && ((actor.kind === "monster" && !state.isOwnDefender?.(actor.id)) || (actor.kind === "player" && !actor.self && Boolean(state.isEnemy?.(actor.id))))
  // What the pointer is on. The original client's /snap draws the pointer to a foe it comes near, and /itemsnap to an item on
  // the ground; a page cannot move the pointer, so here they count as under it. /skillsnap does the same for a skill that is aimed at somebody: a skill that
  // helps (16 in rAthena's e_skill_inf, INF_SUPPORT_SKILL) finds players, any other one foes. Nothing is drawn to while Shift holds the character where it stands.
  function pickAt(x, y, { shift = false, touch = false } = {}) {
    const found = scene.pick(x, y, { includeSelf: Boolean(aiming), trapsOnly: aiming?.how === "trap", touch })
    if (shift || (found && found.kind !== "cell")) return found
    if (aiming) {
      if (!["actor", "capture"].includes(aiming.how) || !snaps("skillsnap")) return found
      const helps = aiming.kind & 16 && !noShift
      return scene.nearActor(x, y, snapReach, actor => (helps ? actor.kind === "player" && !hostile(actor) : hostile(actor))) ?? found
    }
    const foe = snaps("snap") ? scene.nearActor(x, y, snapReach, hostile) : undefined
    return foe ?? (snaps("itemsnap") ? scene.nearItem(x, y, snapReach) : undefined) ?? found
  }
  // Where to walk to intercept a moving target: ahead along its active walk path instead of where it used to be.
  const actorChaseCell = (id, { allowDead = false } = {}) => {
    const actor = scene.actors.get(id)
    if (!actor || (!allowDead && actor.dead)) return undefined
    const live = round(actor.position(performance.now()))
    if (!actor.path?.length) return live
    const dest = actor.path.at(-1)
    if (cellDistance(live, dest) <= 6) return round(dest)
    let nearestIdx = 0
    let bestD = Infinity
    for (let i = 0; i < actor.path.length; i++) {
      const d = Math.hypot(actor.path[i].x - live.x, actor.path[i].y - live.y)
      if (d < bestD) { bestD = d; nearestIdx = i }
    }
    return round(actor.path[Math.min(actor.path.length - 1, nearestIdx + 3)])
  }
  const cellOf = target => {
    if (!target) return undefined
    if (target.kind === "cell") return { x: target.x, y: target.y }
    if (target.kind === "item") return { x: target.item.x, y: target.item.y }
    if (target.kind === "actor") return round(target.actor.position(performance.now()))
    return undefined
  }

  // `goal()` is the cell to reach (undefined once the target is gone), `range()` how close is close
  // enough, `act()` what to do there. A pursuit that is not `once` stays to be resumed, as an attack does
  // when the monster walks off.
  function pursue(next) {
    journey = undefined
    if (next.target !== undefined && next.target !== picked) picked = undefined
    pursuit = { ...next, started: performance.now(), movedAt: -Infinity, actedAt: -Infinity, attempts: 0, engaged: false, destination: undefined }
    step()
  }

  // Walks to `goal`: there at once when the server will, otherwise leg by leg. The cell the character
  // sets out for flashes, so a click always shows where it led.
  function walkTo(goal, { mark = true } = {}) {
    pursuit = undefined
    journey = undefined
    const leg = scene.destinationFor(goal)
    if (!leg) return false
    if (leg.x !== goal.x || leg.y !== goal.y) journey = { goal: { x: goal.x, y: goal.y }, leg, askedAt: performance.now(), tries: 0 }
    if (mark) scene.markCell(leg)
    session.move(leg.x, leg.y)
    return true
  }

  // Walking after someone. Whoever hides or cloaks is out of sight, and the way to them is not asked for twice while
  // it is being walked.
  let followed
  const following = createFollowing({
    here: selfCell,
    whereTo(id) {
      const actor = scene.actors.get(id)
      if (!actor || actor.unseen || (actor.concealed && !actor.intravision)) return undefined
      return round(actor.path?.at(-1) ?? actor.position(performance.now()))
    },
    can: () => (state.self.dead || state.npc || pursuit ? "wait" : state.self.sitting || state.chatRoom ? "face" : "walk"),
    face(cell) {
      const turned = scene.turnSelfTowards(cell)
      if (turned) session.turn(turned.direction, turned.headDirection)
    },
    walk(cell) {
      if (!scene.selfStanding && followed?.x === cell.x && followed.y === cell.y) return
      followed = cell
      walkTo(cell, { mark: false })
    },
    onLost: name => onNotice(ui.world.followLost(name)),
  })
  function follow(id) {
    const actor = scene.actors.get(id)
    if (!actor || actor.self || state.self.dead) return false
    pursuit = undefined
    const name = actor.name?.split("#")[0] ?? ""
    followed = undefined
    following.start(id, name)
    onNotice(ui.world.following(name))
    return true
  }

  // What a click on free ground or on someone to walk up to does. Sitting, the server moves nobody (unit_can_move,
  // pc_issit), and with Shift held the character is asked to stay: both turn it on the spot, as in the original client.
  function goTo(cell, { stay = false } = {}) {
    if (!stay && !state.self.sitting) return walkTo(cell)
    const turned = scene.turnSelfTowards(cell)
    if (turned) session.turn(turned.direction, turned.headDirection)
  }

  // Once a leg is walked, the next is asked for. The next is only worked out when the character has
  // really arrived and stands still: asked for a step early, the server would plan it from the cell
  // before, and one step more can be one too many for it. A leg that was refused or cut short is asked
  // for again from where the character stands, a few times; a journey that makes no way is dropped.
  function continueJourney(now = performance.now()) {
    if (!journey) return
    if (state.self.dead) return void (journey = undefined)
    const here = scene.selfStanding
    if (!here) {
      if (now - journey.askedAt > journeyPatienceMs) journey = undefined
      return
    }
    if (here.x !== journey.leg.x || here.y !== journey.leg.y) {
      // Standing somewhere else: either the walk has not begun yet, or it did not get there.
      if (now - journey.askedAt < legStartMs) return
      if (++journey.tries > 3) return void (journey = undefined)
    }
    const leg = scene.destinationFor(journey.goal)
    if (!leg || (leg.x === here.x && leg.y === here.y)) return void (journey = undefined)
    session.move(leg.x, leg.y)
    if (leg.x === journey.goal.x && leg.y === journey.goal.y) journey = undefined
    else journey = { ...journey, leg, askedAt: now }
  }

  function step(now = performance.now()) {
    if (!pursuit) return
    const here = selfCell()
    const goal = !state.self.dead && pursuit.goal()
    if (!here || !goal || (pursuit.once && now - pursuit.started > giveUpMs)) {
      pursuit = undefined
      return
    }
    const range = pursuit.range()
    const chase = pursuit.chase?.() ?? goal
    if (cellDistance(here, goal) <= range) {
      // A skill is asked for again until the server answers. On a slow connection the answer is still on its way after
      // retryMs, and asking then would use the skill twice.
      const patience = pursuit.skillId ? Math.max(retryMs, (session.latency ?? 0) * 1.25 + 60) : retryMs
      if (pursuit.engaged || now - pursuit.actedAt < patience) return
      // Starting a conversation while an old leg is still walking can carry the player out of NPC range.
      if (pursuit.standing && !scene.selfStanding) return
      pursuit.actedAt = now
      pursuit.attempts++
      pursuit.act()
      if (pursuit.once && !pursuit.skillId) {
        pursuit = undefined
      } else if (pursuit.skillId && !pursuit.target && pursuit.attempts >= 3) {
        pursuit = undefined
      } else if (!pursuit.once) {
        pursuit.engaged = true
      }
      return
    }
    pursuit.engaged = false
    const standing = Boolean(scene.selfStanding)
    const stoppedShort = standing && pursuit.destination && now - pursuit.movedAt >= legStartMs
    const maxDrift = range <= 2 ? 1 : range
    const stale = !pursuit.destination || cellDistance(pursuit.destination, chase) > maxDrift || stoppedShort
    if (stale && now - pursuit.movedAt >= walkRetryMs) walkTowards(here, chase, range, now)
  }

  function walkTowards(from, goal, range, now) {
    const cell = approachCell(from, goal, range, (x, y) => scene.isWalkable(x, y))
    const leg = scene.destinationFor?.(cell) ?? cell
    pursuit.destination = leg
    pursuit.movedAt = now
    session.move(leg.x, leg.y)
  }

  function attack(actor) {
    pursue({
      target: actor.id, goal: () => livingCell(actor.id), chase: () => actorChaseCell(actor.id), range: () => state.attackRange,
      act: () => session.attack(actor.id),
    })
  }

  function talk(id) {
    if (state.self.dead || state.npc) return
    pursue({ once: true, standing: true, target: id, goal: () => actorCell(id), range: () => 3, act: () => session.talkToNpc(id) })
  }

  function take(item) {
    pursue({
      once: true, goal: () => (scene.groundItems.has(item.id) ? { x: item.x, y: item.y } : undefined), range: () => 1,
      act: () => session.pickUp(item.id),
    })
  }

  function stopAiming() {
    if (!aiming) return
    aiming = undefined
    scene.setAim(undefined)
    delete document.documentElement.dataset.aiming
    onHint("")
    refreshCursor()
  }

  function hostilesByDistance() {
    const here = selfCell()
    if (!here || !scene.actors) return []
    const now = performance.now()
    const found = []
    for (const actor of scene.actors.values()) {
      if (actor.self || actor.dead || actor.concealed || actor.unseen || !hostile(actor)) continue
      const pos = actor.position ? actor.position(now) : actor.cell
      if (pos) found.push({ actor, away: Math.hypot(pos.x - here.x, pos.y - here.y) })
    }
    return found.sort((a, b) => a.away - b.away).map(({ actor }) => actor)
  }
  /** @param {{ excludeId?: number }} [options] */
  const nearestHostile = ({ excludeId } = {}) => hostilesByDistance().find(actor => actor.id !== excludeId)

  function pickedFoe() {
    const actor = picked === undefined ? undefined : scene.actors?.get(picked)
    if (actor && !actor.dead && !actor.concealed && hostile(actor)) return actor
    picked = undefined
    return undefined
  }

  function currentOrNearestHostile() {
    const chosen = pickedFoe()
    if (chosen) return chosen
    if (pursuit?.target !== undefined) {
      const locked = scene.actors?.get(pursuit.target)
      if (locked && !locked.dead && !locked.concealed && hostile(locked)) return locked
    }
    return nearestHostile()
  }

  function quickCastAimed() {
    if (!aiming) return false
    if (aiming.how === "actor") {
      // Pure supportive skills (Heal, Blessing, Increase AGI, Kyrie, Assumptio, ...) quick-cast on self
      // unless /noshift is enabled with a hostile target locked.
      if ((aiming.kind & 16) && !(aiming.kind & 1)) {
        const locked = noShift ? pickedFoe() ?? scene.actors?.get(pursuit?.target) : undefined
        if (locked && !locked.dead && hostile(locked)) {
          cast({ kind: "actor", actor: locked })
          return true
        }
        cast({ kind: "actor", actor: { self: true, id: state.accountId, kind: "player" } })
        return true
      }
      const foe = currentOrNearestHostile()
      if (!foe) return false
      cast({ kind: "actor", actor: foe })
      return true
    }
    if (aiming.how === "ground") {
      const here = selfCell()
      const foe = selfGroundSkills.has(aiming.id) ? undefined : currentOrNearestHostile()
      const cell = foe ? round(foe.position ? foe.position(performance.now()) : foe.cell) : here
      if (!cell) return false
      cast({ kind: "cell", x: cell.x, y: cell.y })
      return true
    }
    return false
  }

  // Uses a skill from the Skill Tree: at once on the character itself, otherwise on the next thing clicked.
  // Tapping the same skill again while already aiming quick-casts it on the active/nearest target (or self
  // for supportive skills), making skill play fast on touchscreens without a mouse.
  function aim(skill) {
    if (state.self.dead) return
    const how = trapSkills.has(skill.id) ? "trap" : aimOf(skill.kind)
    if (!how) return
    if (how === "self") {
      // Casting a self-buff interrupts auto-attack on the server, so let pursuit re-engage right after.
      if (pursuit) pursuit.engaged = false
      session.useSkill(skill.id, skill.level, state.accountId)
      return
    }
    if (aiming && aiming.id === skill.id && quickCastAimed()) return
    aiming = { ...skill, how }
    // A skill for a spot on the ground shows the cells it would reach about the pointer.
    const castRange = skill.range > 0 ? skill.range : state.attackRange
    scene.setAim(how === "ground" ? { id: skill.id, level: skill.level, range: castRange } : undefined)
    document.documentElement.dataset.aiming = "true"
    // A phone has no Esc key: its hint says to tap the hint instead.
    const touch = Boolean(globalThis.matchMedia?.("(pointer: coarse)").matches)
    onHint(how === "ground" ? ui.skills.aimGround(skill.name, touch)
      : how === "trap" ? ui.skills.aimTrap(skill.name, touch) : ui.skills.aimActor(skill.name, touch))
    refreshCursor()
  }

  // A taming item was used (ZC_START_CAPTURE): the next monster clicked is the one to tame. rAthena refuses
  // one farther away than its pet_distance_check, so the character walks up to it first.
  function aimCapture() {
    if (state.self.dead) return
    aiming = { id: "capture", how: "capture" }
    scene.setAim(undefined)
    document.documentElement.dataset.aiming = "true"
    onHint(ui.pet.aim(Boolean(globalThis.matchMedia?.("(pointer: coarse)").matches)))
    refreshCursor()
  }

  // A click that hits nothing the skill can be used on keeps the skill aimed.
  function cast(target) {
    const skill = aiming
    const range = () => (skill.range > 0 ? skill.range : state.attackRange)
    if (skill.how === "capture") {
      if (target?.kind !== "actor" || target.actor.kind !== "monster" || target.actor.dead) return
      stopAiming()
      const { id } = target.actor
      pursue({ once: true, target: id, goal: () => actorCell(id), chase: () => actorChaseCell(id), range: () => 3, act: () => session.catchPet(id) })
      return
    }
    if (skill.how === "ground") {
      const cell = cellOf(target)
      if (!cell) return
      stopAiming()
      const castAt = act => {
        const here = selfCell()
        if (here && cellDistance(here, cell) <= range()) {
          pursuit = undefined
          journey = undefined
          act()
          return
        }
        pursue({ once: true, skillId: skill.id, goal: () => cell, range, act })
      }
      if (writtenSkills.has(skill.id)) {
        // The cell was chosen on this map, and by someone who still stood: either can have changed by the time the words come.
        const { map } = scene
        askWords(skill.name).then(words => {
          if (words && scene.map === map && !state.self.dead) castAt(() => session.useSkillAtWith(skill.id, skill.level, cell.x, cell.y, words))
        })
      } else castAt(() => session.useSkillAt(skill.id, skill.level, cell.x, cell.y))
    } else if (skill.how === "trap") {
      if (target?.kind !== "trap") return
      stopAiming()
      const { id } = target
      pursue({ once: true, skillId: skill.id, target: id, goal: () => scene.trapCell(id), range,
        act: () => session.useSkill(skill.id, skill.level, id) })
    } else if (target?.kind === "actor" && target.actor.self) {
      stopAiming()
      session.useSkill(skill.id, skill.level, state.accountId)
    } else if (target?.kind === "actor" && target.actor.kind !== "npc") {
      // Resurrection (54) and supportive skills (inf & 16) can target fallen players.
      const allowDead = target.actor.kind === "player" && (skill.id === 54 || Boolean(skill.kind & 16))
      if (target.actor.dead && !allowDead) return
      stopAiming()
      const { id } = target.actor
      pursue({
        once: true, skillId: skill.id, target: id,
        goal: () => actorCell(id, { allowDead }),
        chase: () => actorChaseCell(id, { allowDead }),
        range,
        act: () => session.useSkill(skill.id, skill.level, id),
      })
    }
  }

  canvas.addEventListener("click", event => {
    if (state.self.dead || state.npc) return
    const target = pickAt(event.clientX, event.clientY, { shift: event.shiftKey, touch: lastPointerTouch })
    if (aiming) return cast(target)
    following.stop()
    if (!target) return
    if (target.kind === "cell") {
      goTo(target, { stay: event.shiftKey })
    } else if (target.kind === "item") {
      take(target.item)
    } else if (target.actor.kind === "npc") {
      const { id } = target.actor
      talk(id)
    } else if (hostile(target.actor)) {
      attack(target.actor)
    } else {
      goTo(round(target.actor.cell), { stay: event.shiftKey })
    }
  })

  const cursorFor = target => {
    if (aiming) return "aim"
    if (!target || state.self.dead) return ""
    if (target.kind === "item") return "take"
    if (target.kind !== "actor") return ""
    return target.actor.kind === "npc" ? "talk" : hostile(target.actor) ? "attack" : ""
  }

  function refreshCursor() {
    const target = pointer ? pickAt(pointer.x, pointer.y, { shift: pointer.shift }) : undefined
    scene.setHover(target, target?.kind === "actor" && hostile(target.actor))
    const groundCell = aiming?.how === "ground" ? cellOf(target) : (target?.kind === "cell" ? target : undefined)
    scene.setCursorCell(groundCell && !state.self.dead ? groundCell : undefined)
    canvas.dataset.cursor = cursorFor(target)
  }

  let cursorFrame = 0
  canvas.addEventListener("pointermove", event => {
    pointer = { x: event.clientX, y: event.clientY, shift: event.shiftKey }
    if (!cursorFrame) {
      cursorFrame = requestAnimationFrame(() => {
        cursorFrame = 0
        if (scene.map) refreshCursor()
      })
    }
  })

  // A right click that does not turn the camera, or a finger held still (client/touch.mjs), drops an aimed
  // skill or opens a menu for what is under it; on the character itself, the menu sits it down or stands it up.
  const contextAt = (x, y, touch = false) => {
    if (aiming) return stopAiming()
    const target = scene.pick(x, y, { includeSelf: true, touch })
    if (target) onContext(target, x, y)
  }
  let rightDown
  canvas.addEventListener("pointerdown", event => {
    lastPointerTouch = event.pointerType === "touch"
    if (event.button === 2) rightDown = { x: event.clientX, y: event.clientY, time: performance.now() }
  })
  canvas.addEventListener("pointerup", event => {
    if (event.button !== 2 || !rightDown) return
    const still = Math.hypot(event.clientX - rightDown.x, event.clientY - rightDown.y) < 5 && performance.now() - rightDown.time < 600
    rightDown = undefined
    if (!still) return
    // With Shift held, the original client's right click follows whoever is under it.
    const other = event.shiftKey && !aiming ? scene.pick(event.clientX, event.clientY) : undefined
    if (other?.kind !== "actor" || !follow(other.actor.id)) contextAt(event.clientX, event.clientY, false)
  })
  canvas.addEventListener("contextmenu", event => {
    if (isLongPress(event)) contextAt(event.clientX, event.clientY, true)
  })

  // Fingers on the world: one dragged turns the camera, two pinch it closer or farther.
  const gestures = createGestures({ onTurn: (dx, dy) => scene.camera.turn(dx, dy), onZoom: ratio => scene.camera.scale(1 / ratio) })
  const touchOnly = handle => event => { if (event.pointerType === "touch") handle(event) }
  canvas.addEventListener("pointerdown", touchOnly(event => gestures.down(event)))
  canvas.addEventListener("pointermove", touchOnly(event => gestures.move(event)))
  canvas.addEventListener("pointerup", touchOnly(event => gestures.up(event)))
  canvas.addEventListener("pointercancel", touchOnly(event => gestures.up(event)))

  canvas.addEventListener("dragover", event => {
    if (readDrag(event)?.kind !== "item") return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
  })
  canvas.addEventListener("drop", event => {
    const dragged = readDrag(event)
    if (dragged?.kind !== "item") return
    event.preventDefault()
    const item = state.items.get(dragged.index)
    if (item && !item.equipped) onDropItem(item)
  })
  canvas.addEventListener("pointerleave", () => {
    pointer = undefined
    refreshCursor()
  })

  addEventListener("keydown", event => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || !scene.map) return
    if (event.key === "Escape") {
      stopAiming()
      pursuit = undefined
      journey = undefined
      picked = undefined
      following.stop()
    } else if ((keys ? keys.actionFor(event) === "sit" : event.key === "Insert") && !state.self.dead) {
      event.preventDefault()
      pursuit = undefined
      journey = undefined
      session.sit(!state.self.sitting)
    }
  })

  const timer = setInterval(() => {
    if (!scene.map) return
    step()
    following.step()
    continueJourney()
    refreshCursor()
    // What the character is fighting or chasing with a skill keeps a ring under it.
    scene.setTarget(pickedFoe()?.id ?? (pursuit && (!pursuit.once || pursuit.skillId) ? pursuit.target : undefined))
  }, stepMs)
  // Node's timers have it, browsers' do not: the tests must not wait for this one.
  ;/** @type {any} */ (timer).unref?.()

  function selectActor(id) {
    if (state.self.dead) return false
    if (id === state.accountId) {
      if (!aiming) return false
      cast({ kind: "actor", actor: { self: true, id: state.accountId, kind: "player" } })
      return true
    }
    const actor = scene.actors.get(id)
    if (!actor) return false
    if (aiming) {
      cast({ kind: "actor", actor })
      return true
    }
    if (hostile(actor)) {
      attack(actor)
      return true
    }
    return false
  }

  function attackNearest() {
    if (state.self.dead || state.npc) return false
    if (aiming) return quickCastAimed()
    // The picked foe first. If already attacking a target, switch to the next nearest hostile; otherwise lock onto
    // the closest one. A skill on its way to a foe is no attack yet, so the button then attacks that same foe.
    const chosen = pickedFoe()
    const attacked = pursuit?.skillId ? undefined : pursuit?.target
    const next = (chosen?.id !== attacked ? chosen : undefined) ?? nearestHostile({ excludeId: attacked }) ?? nearestHostile()
    if (!next) return false
    following.stop()
    attack(next)
    return true
  }

  function lootNearest() {
    if (state.self.dead || state.npc) return false
    const here = selfCell()
    if (!here || !scene.groundItems?.size) return false
    let best
    let bestDist = Infinity
    for (const item of scene.groundItems.values()) {
      const d = Math.hypot(item.x - here.x, item.y - here.y)
      if (d < bestDist) { best = item; bestDist = d }
    }
    if (!best) return false
    following.stop()
    take(best)
    return true
  }

  function toggleSit() {
    if (state.self.dead) return false
    pursuit = undefined
    journey = undefined
    session.sit(!state.self.sitting)
    return true
  }

  // Moves the target ring to the next foe, nearest first and around again, without swinging an attack.
  function cycleTarget() {
    if (state.self.dead || state.npc) return false
    const foes = hostilesByDistance()
    if (!foes.length) return false
    const current = pickedFoe()?.id ?? pursuit?.target
    picked = foes[(foes.findIndex(actor => actor.id === current) + 1) % foes.length].id
    scene.setTarget(picked)
    return true
  }

  function resetCamera() {
    scene.camera?.reset?.()
  }

  // What the character was about ends; whom it aims at and whom it was walking to belong to the map before.
  function forget() {
    picked = undefined
    pursuit = undefined
    journey = undefined
    stopAiming()
  }

  return {
    aim,
    cancelAim: stopAiming,
    selectActor,
    cycleTarget,
    attackNearest,
    lootNearest,
    toggleSit,
    resetCamera,
    get noShift() { return noShift },
    setNoShift(value) { noShift = Boolean(value); return noShift },
    get aiming() { return Boolean(aiming) },
    get pursuing() { return Boolean(pursuit) },
    reset() {
      following.stop()
      forget()
    },
    /** Another map, or another place on this one. Whoever was followed there is followed on. */
    arrived() {
      following.moved()
      forget()
    },
    follow,
    get followed() { return following.target?.id },
    // What the player asks for elsewhere than in the world (a menu, the map) ends the following as a click does.
    attack: actor => { following.stop(); attack(actor) },
    talk: id => { following.stop(); talk(id) },
    take: item => { following.stop(); take(item) },
    walkTo: goal => { following.stop(); return walkTo(goal) },
    get journeying() { return Boolean(journey) },
    // Map events the controls react to.
    handle(event) {
      if (["npcSay", "npcNext", "npcMenu", "npcInput", "shopChoice", "shopGoods"].includes(event.type)) {
        pursuit = undefined
        journey = undefined
        stopAiming()
      }
      if (event.type === "attackOutOfRange" && pursuit?.target === event.target) {
        // The server's idea of where both stand is the one that counts: walk from there.
        pursuit.engaged = false
        pursuit.actedAt = -Infinity
        walkTowards(event.position, event.targetPosition, event.range, performance.now())
      } else if ((event.type === "cast" || event.type === "skillEffect" || event.type === "groundSkill")
        && event.source === state.accountId && pursuit?.skillId && (!event.skill || event.skill === pursuit.skillId)) {
        // Server confirmed our pursued skill started casting or executed.
        pursuit = undefined
      } else if (event.type === "skillFailed" && pursuit?.skillId === event.skill) {
        // Hard failures (SP/HP/cooldown/weapon/gems/weight) stop immediately; out-of-range retries keep chasing.
        if (event.cause >= 1 && event.cause <= 9) {
          pursuit = undefined
        } else {
          const here = selfCell()
          const goal = pursuit.goal()
          if (here && goal && cellDistance(here, goal) <= pursuit.range() && pursuit.attempts >= 2) {
            pursuit = undefined
          } else {
            pursuit.destination = undefined
            pursuit.movedAt = -Infinity
            step()
          }
        }
      } else if (event.type === "petCapture") {
        aimCapture()
      } else if (event.type === "itemSkill" && event.skill) {
        // Server granted a one-shot skill from a Delayconsume item (Butterfly Wing, Fly Wing, Magnifier, Ygg Leaf, scrolls).
        aim(event.skill)
      } else if ((event.type === "walk" || event.type === "stop" || event.type === "jump" || event.type === "fastMove")
        && pursuit?.target === event.id) {
        // Target moved: re-evaluate intercept path immediately instead of walking to its old cell.
        step()
      } else if (event.type === "vanish") {
        if (pursuit?.target === event.id) pursuit = undefined
        if (event.id === state.accountId && event.reason === 1) {
          following.stop()
          pursuit = undefined
          journey = undefined
          stopAiming()
        }
      }
    },
  }
}
