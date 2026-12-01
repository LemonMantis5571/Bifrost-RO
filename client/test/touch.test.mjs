// Fingers where a mouse would be (client/touch.mjs): a held finger is a right click, and on the world a drag
// turns the camera and a pinch zooms it. Whatever a touch became, the click it ends with is no tap.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createGestures, holdMs, installLongPress, isLongPress } from "../touch.mjs"

globalThis.MouseEvent ??= class extends Event {
  constructor(type, init = {}) {
    super(type, init)
    Object.assign(this, { clientX: init.clientX, clientY: init.clientY, button: init.button })
  }
}

const pointer = (type, fields) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerType: "touch", isPrimary: true, pointerId: 1, ...fields })

// A page with long press installed, a clock the test turns, and what reached the page's own listeners.
function page() {
  const target = new EventTarget()
  let now = 0
  const pending = new Map()
  let next = 0
  const timers = {
    setTimeout: (run, ms) => { pending.set(++next, { run, at: now + ms }); return next },
    clearTimeout: id => pending.delete(id),
  }
  installLongPress(target, { timers })
  const seen = []
  target.addEventListener("contextmenu", event => seen.push({ type: "menu", x: event.clientX, y: event.clientY, held: isLongPress(event) }))
  target.addEventListener("click", () => seen.push({ type: "click" }))
  const wait = ms => {
    now += ms
    for (const [id, timer] of [...pending]) if (timer.at <= now) { pending.delete(id); timer.run() }
  }
  const send = (type, fields) => target.dispatchEvent(pointer(type, fields))
  const click = () => target.dispatchEvent(new Event("click", { bubbles: true, cancelable: true }))
  return { target, seen, wait, send, click }
}

test("a finger held still is a right click where it rests, and its lifting is no tap", () => {
  const { seen, wait, send, click } = page()
  send("pointerdown", { clientX: 40, clientY: 60 })
  wait(holdMs - 1)
  assert.deepEqual(seen, [])
  wait(1)
  send("pointerup", { clientX: 40, clientY: 60 })
  click()
  assert.deepEqual(seen, [{ type: "menu", x: 40, y: 60, held: true }])
  // The next touch is a tap again.
  send("pointerdown", { clientX: 40, clientY: 60 })
  send("pointerup", { clientX: 40, clientY: 60 })
  click()
  assert.deepEqual(seen.at(-1), { type: "click" })
})

test("a finger that moves, or lifts early, or is joined by a second one, is no hold", () => {
  const { seen, wait, send, click } = page()
  send("pointerdown", { clientX: 0, clientY: 0 })
  send("pointermove", { clientX: 11, clientY: 0 })
  wait(holdMs)
  send("pointerdown", { clientX: 0, clientY: 0 })
  wait(holdMs / 2)
  send("pointerup", { clientX: 0, clientY: 0 })
  wait(holdMs)
  send("pointerdown", { clientX: 0, clientY: 0 })
  send("pointerdown", { clientX: 90, clientY: 0, pointerId: 2, isPrimary: false })
  wait(holdMs)
  click()
  assert.deepEqual(seen, [{ type: "click" }])
})

test("the browser's own menu for a hold gives way to one held right click, and a mouse's passes as it is", () => {
  const { target, seen, wait, send } = page()
  send("pointerdown", { clientX: 5, clientY: 7 })
  wait(300)
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 7 }))
  wait(holdMs)
  send("pointerup", { clientX: 5, clientY: 7 })
  assert.deepEqual(seen, [{ type: "menu", x: 5, y: 7, held: true }])
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1, clientY: 2 }))
  assert.deepEqual(seen.at(-1), { type: "menu", x: 1, y: 2, held: false })
})

test("on the world one finger dragged turns the camera and two fingers pinch it", () => {
  const turns = []
  const zooms = []
  const gestures = createGestures({ onTurn: (dx, dy) => turns.push([dx, dy]), onZoom: ratio => zooms.push(ratio) })
  gestures.down({ pointerId: 1, clientX: 100, clientY: 100 })
  gestures.move({ pointerId: 1, clientX: 105, clientY: 100 })
  assert.equal(gestures.state, "pressing", "a few pixels are still a tap")
  gestures.move({ pointerId: 1, clientX: 130, clientY: 90 })
  gestures.move({ pointerId: 1, clientX: 140, clientY: 90 })
  gestures.up({ pointerId: 1 })
  assert.deepEqual(turns, [[30, -10], [10, 0]])

  gestures.down({ pointerId: 1, clientX: 100, clientY: 100 })
  gestures.down({ pointerId: 2, clientX: 200, clientY: 100 })
  gestures.move({ pointerId: 2, clientX: 250, clientY: 100 })
  gestures.up({ pointerId: 2 })
  // The finger left over after a pinch neither turns nor taps.
  gestures.move({ pointerId: 1, clientX: 160, clientY: 100 })
  gestures.up({ pointerId: 1 })
  assert.deepEqual(zooms, [1.5])
  assert.equal(turns.length, 2)
  assert.equal(gestures.state, "idle")
})
