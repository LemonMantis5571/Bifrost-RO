// Draggable windows in the Ragnarok style. Position is remembered per window name.
import { el } from "./dom.mjs"
import { ui } from "../strings.mjs"

let topLayer = 10

const remembered = name => {
  try { return JSON.parse(localStorage.getItem(`bifrost.window.${name}`) ?? "null") } catch { return null }
}
const remember = (name, position) => {
  try { localStorage.setItem(`bifrost.window.${name}`, JSON.stringify(position)) } catch { /* private mode */ }
}

export function createWindow({ name, title, x = 40, y = 80, width = 320, content, onClose, onOpen }) {
  const saved = remembered(name)
  const body = el("div", { class: "win-body" }, content)
  const close = el("button", { class: "win-close", type: "button", "aria-label": ui.windows.close, title: ui.windows.close, textContent: "×" })
  const titleBar = el("div", { class: "win-title" }, el("span", { class: "win-name", textContent: title }), close)
  const root = el("section", {
    class: "win", role: "dialog", "aria-label": title, hidden: true,
    style: { width: `${width}px`, left: `${saved?.x ?? x}px`, top: `${saved?.y ?? y}px` },
  }, titleBar, body)

  const raise = () => { root.style.zIndex = ++topLayer }
  root.addEventListener("pointerdown", raise)
  titleBar.addEventListener("pointerdown", event => {
    if (event.target === close) return
    event.preventDefault()
    const offsetX = event.clientX - root.offsetLeft
    const offsetY = event.clientY - root.offsetTop
    const move = moveEvent => {
      const maxX = Math.max(0, innerWidth - 80)
      const maxY = Math.max(0, innerHeight - 40)
      root.style.left = `${Math.min(maxX, Math.max(-width + 80, moveEvent.clientX - offsetX))}px`
      root.style.top = `${Math.min(maxY, Math.max(0, moveEvent.clientY - offsetY))}px`
    }
    const stop = () => {
      removeEventListener("pointermove", move)
      removeEventListener("pointerup", stop)
      remember(name, { x: root.offsetLeft, y: root.offsetTop })
    }
    addEventListener("pointermove", move)
    addEventListener("pointerup", stop)
  })

  const api = {
    root, body, name,
    get isOpen() { return !root.hidden },
    open() {
      if (!root.hidden) return raise()
      root.hidden = false
      raise()
      onOpen?.()
    },
    close() {
      if (root.hidden) return
      root.hidden = true
      onClose?.()
    },
    toggle() { api.isOpen ? api.close() : api.open() },
  }
  close.addEventListener("click", () => api.close())
  return api
}
