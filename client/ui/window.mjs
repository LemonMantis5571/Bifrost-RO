// Draggable windows. Position is remembered per window name; Esc closes the window on top. One that is dragged near the
// edge of the screen or of another window is drawn to it, as in the original client, whose /window turns that off.
import { preferences as localStorage } from "../preferences.mjs"
import { el } from "./dom.mjs"
import { ui } from "../strings.mjs"

let topLayer = 10
/** @type {HTMLElement | undefined} */
let activeRoot
const open = new Set()

const remembered = name => {
  try { return JSON.parse(localStorage.getItem(`bifrost.window.${name}`) ?? "null") } catch { return null }
}
const remember = (name, position) => {
  try { localStorage.setItem(`bifrost.window.${name}`, JSON.stringify(position)) } catch { /* private mode */ }
}

// How near an edge has to be to draw a window to it, in pixels (roBrowserLegacy's Draggable.js, which follows the
// original client).
const dockWithin = 10
let docks = true
/** The original client's /window (client/toggles.mjs). */
export function setDocking(on) { docks = on }

/**
 * Where a window dragged to `box` comes to lie: at the nearest edge within reach of each side, or where it is.
 * @param {{ x: number, y: number, width: number, height: number }} box
 * @param {{ x: number, y: number, width: number, height: number }[]} others the other windows on the screen
 * @param {{ width: number, height: number }} screen
 */
export function docked(box, others, screen) {
  // Two stretches of one side count as beside each other when they meet or are within reach of it.
  const beside = (from, length, otherFrom, otherLength) => from + length + dockWithin >= otherFrom && otherFrom + otherLength + dockWithin >= from
  const nearest = (value, edges) => edges.reduce((best, edge) => (Math.abs(edge - value) < Math.abs(best - value) ? edge : best), Infinity)
  const along = (at, size, across, acrossSize, whole) => {
    const own = [0, screen[whole] - box[size]]
    const edge = nearest(box[at], own)
    // The screen's own edge comes before those of the windows.
    if (Math.abs(edge - box[at]) < dockWithin) return edge
    const edges = others.filter(other => beside(box[across], box[acrossSize], other[across], other[acrossSize]))
      .flatMap(other => [other[at], other[at] + other[size], other[at] - box[size], other[at] + other[size] - box[size]])
    const best = nearest(box[at], edges)
    return Math.abs(best - box[at]) <= dockWithin ? best : box[at]
  }
  return { x: along("x", "width", "y", "height", "width"), y: along("y", "height", "x", "width", "height") }
}

// A phone turned on its side, or a browser window made smaller, keeps every open window on the screen.
globalThis.addEventListener?.("resize", () => {
  for (const win of open) win.place()
})

globalThis.addEventListener?.("keydown", event => {
  // While a skill is being aimed, Esc cancels the aim instead (see controls.mjs), while Options waits for a
  // key, Esc is its answer, and while a card's window is open over the game (card-window.mjs), Esc closes that.
  const { aiming, binding, modal } = document.documentElement.dataset
  const busy = aiming || binding || modal
  if (event.key !== "Escape" || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || busy) return
  const top = [...open]
    .filter(win => win.closable)
    .sort((a, b) => Number(b.root.style.zIndex) - Number(a.root.style.zIndex))[0]
  if (top) {
    top.close()
    event.stopImmediatePropagation()
  }
}, true)

/**
 * @param {object} options
 * @param {string} options.name the window's place is remembered under this name
 * @param {string} options.title
 * @param {number} [options.x]
 * @param {number} [options.y]
 * @param {number} [options.width]
 * @param {any} options.content
 * @param {any} [options.footer] an element shown under the content
 * @param {string} [options.hint] a short note in the title bar (a keyboard shortcut)
 * @param {() => void} [options.onClose]
 * @param {() => void} [options.onOpen]
 * @param {() => boolean} [options.canClose] can refuse to close the window; the close button then does nothing
 */
export function createWindow({ name, title, x = 40, y = 80, width = 320, content, footer, hint, onClose, onOpen, canClose }) {
  const saved = remembered(name)
  const body = el("div", { class: "win-body" }, content)
  const dot = el("span", { class: "win-dot", "aria-hidden": "true" })
  const mini = el("button", { class: "icon-btn win-mini", type: "button", "aria-label": "Minimize", title: "Minimize", textContent: "_" })
  const close = el("button", { class: "icon-btn win-close", type: "button", "aria-label": ui.windows.close, title: ui.windows.close, textContent: "×" })
  const titleText = el("span", { class: "win-title", textContent: title })
  const hintText = el("span", { class: "win-hint", textContent: hint ?? "" })
  const head = el("div", { class: "win-head" }, dot, titleText, hintText, mini, close)
  const foot = footer ? el("div", { class: "win-foot" }, footer) : null
  const root = el("section", {
    class: `win panel win-${name}`, role: "dialog", "aria-label": title, hidden: true,
    style: { width: `${width}px`, left: `${saved?.x ?? x}px`, top: `${saved?.y ?? y}px` },
  }, head, body, foot)

  const raise = () => {
    root.style.zIndex = ++topLayer
    if (activeRoot && activeRoot !== root) activeRoot.classList.remove("active")
    activeRoot = root
    root.classList.add("active")
  }
  // A window drawn from a picture of a fixed size (the Original look's Quest Log is 350 by 375) cannot shrink
  // with the screen, so where it is larger than the browser window (a phone held sideways is 390 pixels tall)
  // it is zoomed down to fit. A zoomed window's left, top and size stay in its own pixels, which the browser
  // scales: the screen is innerWidth / zoom of them wide.
  const zoom = () => Number(root.style.zoom) || 1
  const fit = () => {
    root.style.zoom = ""
    const scale = Math.min(1, (innerWidth - 8) / root.offsetWidth, (innerHeight - 8) / root.offsetHeight)
    if (scale < 1) root.style.zoom = String(scale)
  }
  // Keeps the title bar reachable after the browser window got smaller.
  const keepOnScreen = () => {
    const left = Math.min(Math.max(-root.offsetWidth + 80, root.offsetLeft), Math.max(0, innerWidth / zoom() - 80))
    const top = Math.min(Math.max(0, root.offsetTop), Math.max(0, innerHeight / zoom() - 40))
    root.style.left = `${left}px`
    root.style.top = `${top}px`
  }
  root.addEventListener("pointerdown", raise)
  head.addEventListener("pointerdown", event => {
    if (event.target.closest("button")) return
    event.preventDefault()
    const offsetX = event.clientX / zoom() - root.offsetLeft
    const offsetY = event.clientY / zoom() - root.offsetTop
    const others = [...open].filter(win => win !== api).map(win => win.box)
    const move = moveEvent => {
      const box = { ...api.box, x: moveEvent.clientX - offsetX * zoom(), y: moveEvent.clientY - offsetY * zoom() }
      const { x, y } = docks ? docked(box, others, { width: innerWidth, height: innerHeight }) : box
      root.style.left = `${x / zoom()}px`
      root.style.top = `${y / zoom()}px`
      keepOnScreen()
    }
    const stop = () => {
      removeEventListener("pointermove", move)
      removeEventListener("pointerup", stop)
      removeEventListener("pointercancel", stop)
      remember(name, { x: root.offsetLeft, y: root.offsetTop })
    }
    addEventListener("pointermove", move)
    addEventListener("pointerup", stop)
    addEventListener("pointercancel", stop)
  })

  const api = {
    root, body, name,
    closeButton: close,
    get isOpen() { return !root.hidden },
    /** Where it lies on the screen, in the browser window's pixels. */
    get box() { return { x: root.offsetLeft * zoom(), y: root.offsetTop * zoom(), width: root.offsetWidth * zoom(), height: root.offsetHeight * zoom() } },
    get closable() { return canClose?.() !== false },
    setTitle(text) { titleText.textContent = text },
    // The note in the title bar: the key that opens the window.
    setHint(text) { hintText.textContent = text ?? "" },
    open() {
      if (!root.hidden) {
        root.classList.remove("minimized")
        return raise()
      }
      root.classList.remove("minimized")
      root.hidden = false
      open.add(api)
      raise()
      // Placed once its content is in, which onOpen may draw, and again whenever it changes size.
      onOpen?.()
      api.place()
    },
    // Fits the window to the browser window and puts it wholly inside, where it fits.
    place() {
      fit()
      const width = innerWidth / zoom()
      const height = innerHeight / zoom()
      if (root.offsetWidth < width) root.style.left = `${Math.min(Math.max(4, root.offsetLeft), width - root.offsetWidth - 4)}px`
      if (root.offsetHeight < height) root.style.top = `${Math.min(Math.max(4, root.offsetTop), height - root.offsetHeight - 4)}px`
      keepOnScreen()
    },
    close() {
      if (root.hidden || canClose?.() === false) return
      root.hidden = true
      root.classList.remove("active")
      if (activeRoot === root) activeRoot = undefined
      open.delete(api)
      onClose?.()
    },
    toggle() { api.isOpen ? api.close() : api.open() },
  }
  localStorage.onRestore(() => {
    const saved = remembered(name)
    root.style.left = `${Number.isFinite(saved?.x) ? saved.x : x}px`
    root.style.top = `${Number.isFinite(saved?.y) ? saved.y : y}px`
    if (!root.hidden) api.place()
  })
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { if (!root.hidden) api.place() }).observe(root)
  mini.addEventListener("click", () => {
    const shaded = root.classList.toggle("minimized")
    mini.setAttribute("aria-pressed", String(shaded))
  })
  close.addEventListener("click", () => api.close())
  return api
}
