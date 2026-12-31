// What fingers do where a mouse would. A phone has no right button and no wheel, so:
//   a tap is a click (the browser sends its own click, which the page already answers);
//   a finger held still for half a second is a right click, anywhere: the world's menu, an item's menu, a
//   skill bar slot cleared, an aimed skill dropped;
//   on the world, one finger dragged turns the camera, as the right button's drag does, and two fingers pinch
//   to zoom, as the wheel does.
// A touch that became a hold, a turn or a pinch is not a tap: the click the browser sends when the finger
// lifts is swallowed, or it would walk the character, or press the first entry of the menu just opened under
// the finger.

export const holdMs = 500
// How far, in pixels, a finger that is held still may wander.
export const slop = 10

let swallowing = false
const ours = new WeakSet()

// Whether `event` is a right click a held finger made.
export const isLongPress = event => ours.has(event)

// The click that ends the current touch is not a tap.
export const swallowClick = () => { swallowing = true }

/**
 * Turns a finger held still into a contextmenu event at the element under it, on every browser: iOS sends
 * none, and Android sends its own, which is replaced by this one so that every hold is told the same way.
 */
export function installLongPress(target = globalThis, { timers = globalThis } = {}) {
  let press
  const end = () => {
    if (press) timers.clearTimeout(press.timer)
    press = undefined
  }
  const fire = () => {
    if (!press) return
    press.fired = true
    swallowClick()
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: press.x, clientY: press.y, button: 2 })
    ours.add(event)
    press.element.dispatchEvent(event)
  }
  target.addEventListener("pointerdown", event => {
    if (event.isPrimary) swallowing = false
    if (event.pointerType !== "touch") return
    // A second finger is a pinch, not a hold.
    if (!event.isPrimary) return end()
    end()
    press = { x: event.clientX, y: event.clientY, element: event.target, fired: false }
    press.timer = timers.setTimeout(fire, holdMs)
  }, true)
  target.addEventListener("pointermove", event => {
    if (press && !press.fired && event.isPrimary && Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) end()
  }, true)
  target.addEventListener("pointerup", end, true)
  target.addEventListener("pointercancel", end, true)
  target.addEventListener("contextmenu", event => {
    if (ours.has(event) || !press) return
    // The browser's own, for the same hold: one menu is enough.
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!press.fired) {
      timers.clearTimeout(press.timer)
      fire()
    }
  }, true)
  target.addEventListener("click", event => {
    if (!swallowing) return
    swallowing = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
}

/**
 * One finger dragged on the world turns it, two fingers pinch it. `onTurn(dx, dy)` gets the drag in pixels,
 * `onZoom(ratio)` how much farther apart the fingers are than before (above 1: spread, so closer in).
 * Feed it the touch pointer events of the world's canvas.
 */
export function createGestures({ onTurn = (..._) => {}, onZoom = (..._) => {} } = {}) {
  const fingers = new Map()
  // idle, pressing (one finger, not yet moved), turning, or pinching; after a pinch, the finger left over
  // does nothing until it lifts.
  let state = "idle"
  let start
  const apart = () => {
    const [a, b] = [...fingers.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  let distance = 0
  return {
    down({ pointerId, clientX, clientY }) {
      fingers.set(pointerId, { x: clientX, y: clientY })
      if (fingers.size === 1) {
        state = "pressing"
        start = { x: clientX, y: clientY }
      } else if (fingers.size === 2) {
        state = "pinching"
        distance = apart()
        swallowClick()
      }
    },
    move({ pointerId, clientX, clientY }) {
      const finger = fingers.get(pointerId)
      if (!finger) return
      const last = { ...finger }
      finger.x = clientX
      finger.y = clientY
      if (state === "pressing" && Math.hypot(clientX - start.x, clientY - start.y) > slop) {
        state = "turning"
        swallowClick()
        onTurn(clientX - start.x, clientY - start.y)
      } else if (state === "turning") {
        onTurn(clientX - last.x, clientY - last.y)
      } else if (state === "pinching" && fingers.size === 2) {
        const now = apart()
        if (distance > 0 && now > 0) onZoom(now / distance)
        distance = now
      }
    },
    up({ pointerId }) {
      fingers.delete(pointerId)
      if (!fingers.size) state = "idle"
      else if (state === "pinching") state = "settling"
    },
    get state() { return state },
  }
}
