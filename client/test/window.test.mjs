// The frame that every window of the game shares (client/ui/window.mjs): what Esc closes, what must stay open, and
// where a window stands after it was dragged or the screen got smaller.
import assert from "node:assert/strict"
import { test } from "node:test"
import { tell } from "./support/page.mjs"

const { createWindow, docked, setDocking } = await import("../ui/window.mjs")

// Presses Esc and says whether a window took it; a key that nobody took goes on to the game.
function escape(target = {}) {
  let taken = false
  tell("keydown", { key: "Escape", target, stopImmediatePropagation() { taken = true } })
  return taken
}
// A window whose measured place follows its style, as a browser's does.
function open(options, { width = 320, height = 200 } = {}) {
  const closed = []
  const win = createWindow({ title: options.name, content: [], onClose: () => closed.push(options.name), ...options })
  Object.defineProperties(win.root, {
    offsetLeft: { get: () => Number.parseFloat(win.root.style.left) },
    offsetTop: { get: () => Number.parseFloat(win.root.style.top) },
  })
  Object.assign(win.root, { offsetWidth: width, offsetHeight: height })
  win.open()
  return { win, closed, place: () => [win.root.offsetLeft, win.root.offsetTop] }
}
function drag(win, from, to) {
  const at = ([clientX, clientY]) => ({ clientX, clientY, target: { closest: () => null }, preventDefault() {} })
  win.root.querySelectorAll("div").find(node => node.className === "win-head").listeners.pointerdown[0](at(from))
  tell("pointermove", at(to))
  tell("pointerup", at(to))
}

test("Esc closes the window on top, then the one under it, and then belongs to the game again", () => {
  const [bag, map, party] = ["bag", "map", "party"].map(name => open({ name }).win)
  const left = () => [bag, map, party].filter(win => win.isOpen).map(win => win.name)
  // A click on the bag brings it to the front.
  bag.root.listeners.pointerdown[0]()
  assert.ok(escape())
  assert.deepEqual(left(), ["map", "party"])
  assert.ok(escape())
  assert.deepEqual(left(), ["map"])
  assert.ok(escape())
  assert.equal(escape(), false)
})

test("Esc closes no window while a skill is aimed, a key is being chosen or something is typed", () => {
  const { win } = open({ name: "typing" })
  const page = document.documentElement.dataset
  for (const busy of ["aiming", "binding", "modal"]) {
    page[busy] = "true"
    assert.equal(escape(), false, busy)
    delete page[busy]
  }
  assert.equal(escape(new HTMLInputElement()), false)
  assert.ok(win.isOpen)
  win.close()
})

test("a window that must stay open is closed neither by its button nor by Esc, which closes the one under it", () => {
  let held = true
  const { win: under } = open({ name: "under" })
  const { win, closed } = open({ name: "held", canClose: () => !held })
  win.closeButton.click()
  assert.ok(escape())
  assert.deepEqual([win.isOpen, under.isOpen], [true, false])
  assert.deepEqual(closed, [])
  held = false
  win.closeButton.click()
  assert.equal(win.isOpen, false)
  assert.deepEqual(closed, ["held"])
})

test("a dragged window stands in the same place on the next visit, and its title bar cannot leave the screen", () => {
  const { win, place } = open({ name: "dragged", x: 40, y: 80 })
  drag(win, [100, 90], [400, 290])
  assert.deepEqual(place(), [340, 280])
  win.close()
  const next = open({ name: "dragged", x: 40, y: 80 })
  assert.deepEqual(next.place(), [340, 280])
  drag(next.win, [400, 290], [5000, 5000])
  assert.deepEqual(next.place(), [1200, 760], "80 pixels of the title bar are left to take hold of")
  next.win.close()
})

test("a browser window made smaller brings an open window back inside, and shrinks one too large for it", t => {
  t.after(() => Object.assign(globalThis, { innerWidth: 1280, innerHeight: 800 }))
  const { win, place } = open({ name: "corner", x: 900, y: 500 })
  const { win: large } = open({ name: "large" }, { width: 350, height: 764 })
  Object.assign(globalThis, { innerWidth: 700, innerHeight: 390 })
  tell("resize")
  assert.deepEqual(place(), [376, 186])
  assert.equal(large.root.style.zoom, "0.5")
  win.close()
  large.close()
})

test("a window docks at the nearest edge of the screen or of a window beside it", () => {
  const screen = { width: 1000, height: 700 }
  const bag = { x: 300, y: 200, width: 200, height: 300 }
  const at = (x, y, others = [bag]) => { const spot = docked({ x, y, width: 100, height: 80 }, others, screen); return [spot.x, spot.y] }
  assert.deepEqual(at(7, 400), [0, 400], "the left edge of the screen")
  assert.deepEqual(at(893, 615), [900, 620], "its lower right corner")
  assert.deepEqual(at(508, 195), [500, 200], "to the right of the bag, as high as it")
  assert.deepEqual(at(192, 426), [200, 420], "to the left of it, down to its foot")
  assert.deepEqual(at(304, 127), [300, 120], "on top of it")
  assert.deepEqual(at(508, 30), [508, 30], "too far above it to lie beside it")
  assert.deepEqual(at(520, 260), [520, 260])
  assert.deepEqual(at(520, 260, []), [520, 260])
})

test("a dragged window docks, unless /window turned that off", () => {
  const { win: bag } = open({ name: "dock-bag", x: 300, y: 200 })
  const { win, place } = open({ name: "dock-map", x: 700, y: 400 })
  drag(win, [710, 410], [635, 215])
  assert.deepEqual(place(), [620, 200])
  setDocking(false)
  drag(win, [630, 210], [635, 215])
  assert.deepEqual(place(), [625, 205])
  setDocking(true)
  bag.close()
  win.close()
})
