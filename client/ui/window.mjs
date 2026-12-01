// Draggable windows. Position is remembered per window name; Esc closes the window on top.
import { el } from "./dom.mjs"
import { ui } from "../strings.mjs"

let topLayer = 10
const open = new Set()

const remembered = name => {
  try { return JSON.parse(localStorage.getItem(`bifrost.window.${name}`) ?? "null") } catch { return null }
}
const remember = (name, position) => {
  try { localStorage.setItem(`bifrost.window.${name}`, JSON.stringify(position)) } catch { /* private mode */ }
}

globalThis.addEventListener?.("keydown", event => {
  // While a skill is being aimed, Esc cancels the aim instead (see controls.mjs), and while Options waits
  // for a key, Esc is its answer.
  const busy = document.documentElement.dataset.aiming || document.documentElement.dataset.binding
  if (event.key !== "Escape" || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || busy) return
  const top = [...open]
    .filter(win => win.closable)
    .sort((a, b) => Number(b.root.style.zIndex) - Number(a.root.style.zIndex))[0]
  if (top) {
    top.close()
    event.stopImmediatePropagation()
  }
}, true)

// `canClose` can refuse to close the window (the close button then does nothing). `footer` is an optional
// element shown under the content; `hint` a short note in the title bar (a keyboard shortcut).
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

  const raise = () => { root.style.zIndex = ++topLayer }
  // Keeps the title bar reachable after the browser window got smaller.
  const keepOnScreen = () => {
    const left = Math.min(Math.max(-root.offsetWidth + 80, root.offsetLeft), Math.max(0, innerWidth - 80))
    const top = Math.min(Math.max(0, root.offsetTop), Math.max(0, innerHeight - 40))
    root.style.left = `${left}px`
    root.style.top = `${top}px`
  }
  root.addEventListener("pointerdown", raise)
  head.addEventListener("pointerdown", event => {
    if (event.target.closest("button")) return
    event.preventDefault()
    const offsetX = event.clientX - root.offsetLeft
    const offsetY = event.clientY - root.offsetTop
    const move = moveEvent => {
      root.style.left = `${moveEvent.clientX - offsetX}px`
      root.style.top = `${moveEvent.clientY - offsetY}px`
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
      // A window opens wholly inside the browser window when it fits.
      const fullWidth = root.offsetWidth
      const fullHeight = root.offsetHeight
      if (fullWidth < innerWidth) root.style.left = `${Math.min(Math.max(4, root.offsetLeft), innerWidth - fullWidth - 4)}px`
      if (fullHeight < innerHeight) root.style.top = `${Math.min(Math.max(4, root.offsetTop), innerHeight - fullHeight - 4)}px`
      keepOnScreen()
      onOpen?.()
    },
    close() {
      if (root.hidden || canClose?.() === false) return
      root.hidden = true
      open.delete(api)
      onClose?.()
    },
    toggle() { api.isOpen ? api.close() : api.open() },
  }
  mini.addEventListener("click", () => {
    const shaded = root.classList.toggle("minimized")
    mini.setAttribute("aria-pressed", String(shaded))
  })
  close.addEventListener("click", () => api.close())
  return api
}
