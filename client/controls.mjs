// What the pointer and the keyboard do in the world: walk, talk, fight, pick things up, sit and aim skills.
//
// The server only lets a character act on something within reach and does not walk it there, so every
// action on a distant target is a pursuit: walk until the target is in range, then act.
import { ui } from "./strings.mjs"
import { readDrag } from "./ui/drag.mjs"

// The server measures range as the straight-line distance between two cells, rounded down, so a diagonal
// neighbour is one cell away.
export const cellDistance = (a, b) => Math.max(0, Math.floor(Math.hypot(a.x - b.x, a.y - b.y) - 0.0625))

// The cell to walk to from `from` so that `target` is within `range`: on the line between the two, as far
// from the target as the range allows, or closer when that cell cannot be stood on.
export function approachCell(from, target, range, walkable = () => true) {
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

const stepMs = 120
const retryMs = 450
const giveUpMs = 12000

// `onContext(target, x, y)` runs on a right click (not a drag) in the world; `onDropItem(item)` when an
// item from the inventory is dropped on the world.
export function createControls({ canvas, scene, session, state, onHint = () => {}, onContext = () => {}, onDropItem = () => {} }) {
  let pursuit
  let aiming
  let pointer

  const round = cell => ({ x: Math.round(cell.x), y: Math.round(cell.y) })
  const selfCell = () => (scene.selfCell ? round(scene.selfCell) : undefined)
  const livingCell = id => {
    const actor = scene.actors.get(id)
    return actor && !actor.dead ? round(actor.position(performance.now())) : undefined
  }

  // `goal()` is the cell to reach (undefined once the target is gone), `range()` how close is close
  // enough, `act()` what to do there. A pursuit that is not `once` stays to be resumed, as an attack does
  // when the monster walks off.
  function pursue(next) {
    pursuit = { ...next, started: performance.now(), movedAt: 0, actedAt: 0, engaged: false, destination: undefined }
    step()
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
    if (cellDistance(here, goal) <= range) {
      if (pursuit.engaged || now - pursuit.actedAt < retryMs) return
      pursuit.actedAt = now
      pursuit.act()
      if (pursuit.once) pursuit = undefined
      else pursuit.engaged = true
      return
    }
    pursuit.engaged = false
    const stale = !pursuit.destination || cellDistance(pursuit.destination, goal) > range
    if (stale && now - pursuit.movedAt >= retryMs) walkTowards(here, goal, range, now)
  }

  function walkTowards(from, goal, range, now) {
    const cell = approachCell(from, goal, range, (x, y) => scene.isWalkable(x, y))
    pursuit.destination = cell
    pursuit.movedAt = now
    session.move(cell.x, cell.y)
  }

  function attack(actor) {
    pursue({
      target: actor.id, goal: () => livingCell(actor.id), range: () => state.attackRange,
      act: () => session.attack(actor.id),
    })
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
    delete document.documentElement.dataset.aiming
    onHint("")
    refreshCursor()
  }

  // Uses a skill from the Skill Tree: at once on the character itself, otherwise on the next thing clicked.
  function aim(skill) {
    if (state.self.dead) return
    const how = aimOf(skill.kind)
    if (!how) return
    if (how === "self") {
      session.useSkill(skill.id, skill.level, state.accountId)
      return
    }
    aiming = { ...skill, how }
    document.documentElement.dataset.aiming = "true"
    onHint(how === "ground" ? ui.skills.aimGround(skill.name) : ui.skills.aimActor(skill.name))
    refreshCursor()
  }

  // A click that hits nothing the skill can be used on keeps the skill aimed.
  function cast(target) {
    const skill = aiming
    const range = () => (skill.range > 0 ? skill.range : state.attackRange)
    if (skill.how === "ground") {
      const cell = target?.kind === "cell" ? { x: target.x, y: target.y } : target?.actor ? round(target.actor.cell) : undefined
      if (!cell) return
      stopAiming()
      pursue({ once: true, goal: () => cell, range, act: () => session.useSkillAt(skill.id, skill.level, cell.x, cell.y) })
    } else if (target?.kind === "actor" && target.actor.self) {
      stopAiming()
      session.useSkill(skill.id, skill.level, state.accountId)
    } else if (target?.kind === "actor" && target.actor.kind !== "npc" && !target.actor.dead) {
      stopAiming()
      const { id } = target.actor
      pursue({ once: true, target: id, goal: () => livingCell(id), range, act: () => session.useSkill(skill.id, skill.level, id) })
    }
  }

  canvas.addEventListener("click", event => {
    if (state.self.dead) return
    const target = scene.pick(event.clientX, event.clientY, { includeSelf: Boolean(aiming) })
    if (aiming) return cast(target)
    if (!target) return
    if (target.kind === "cell") {
      pursuit = undefined
      session.move(target.x, target.y)
    } else if (target.kind === "item") {
      take(target.item)
    } else if (target.actor.kind === "npc") {
      pursuit = undefined
      session.talkToNpc(target.actor.id)
    } else if (target.actor.kind === "monster" && !target.actor.dead) {
      attack(target.actor)
    } else {
      pursuit = undefined
      session.move(Math.round(target.actor.cell.x), Math.round(target.actor.cell.y))
    }
  })

  const cursorFor = target => {
    if (aiming) return "aim"
    if (!target || state.self.dead) return ""
    if (target.kind === "item") return "take"
    if (target.kind !== "actor") return ""
    return target.actor.kind === "npc" ? "talk" : target.actor.kind === "monster" && !target.actor.dead ? "attack" : ""
  }

  function refreshCursor() {
    const target = pointer ? scene.pick(pointer.x, pointer.y, { includeSelf: Boolean(aiming) }) : undefined
    scene.setHover(target)
    canvas.dataset.cursor = cursorFor(target)
  }

  canvas.addEventListener("pointermove", event => { pointer = { x: event.clientX, y: event.clientY } })

  // A right click that does not turn the camera opens a menu for what is under the pointer.
  let rightDown
  canvas.addEventListener("pointerdown", event => {
    if (event.button === 2) rightDown = { x: event.clientX, y: event.clientY, time: performance.now() }
  })
  canvas.addEventListener("pointerup", event => {
    if (event.button !== 2 || !rightDown) return
    const still = Math.hypot(event.clientX - rightDown.x, event.clientY - rightDown.y) < 5 && performance.now() - rightDown.time < 600
    rightDown = undefined
    if (!still) return
    if (aiming) return stopAiming()
    const target = scene.pick(event.clientX, event.clientY)
    if (target) onContext(target, event.clientX, event.clientY)
  })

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
    } else if (event.key === "Insert" && !state.self.dead) {
      event.preventDefault()
      pursuit = undefined
      session.sit(!state.self.sitting)
    }
  })

  setInterval(() => {
    if (!scene.map) return
    step()
    refreshCursor()
  }, stepMs)

  return {
    aim,
    get aiming() { return Boolean(aiming) },
    get pursuing() { return Boolean(pursuit) },
    reset() {
      pursuit = undefined
      stopAiming()
    },
    attack,
    take,
    // Map events the controls react to.
    handle(event) {
      if (event.type === "attackOutOfRange" && pursuit?.target === event.target) {
        // The server's idea of where both stand is the one that counts: walk from there.
        pursuit.engaged = false
        pursuit.actedAt = 0
        walkTowards(event.position, event.targetPosition, event.range, performance.now())
      } else if (event.type === "vanish" && pursuit?.target === event.id) {
        pursuit = undefined
      }
    },
  }
}
