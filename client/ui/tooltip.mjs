// One floating tooltip that follows the pointer over anything that provides `data-tip` content.
import { el } from "./dom.mjs"

const node = el("div", { class: "tooltip", hidden: true, role: "tooltip" })
document.addEventListener("DOMContentLoaded", () => document.body.append(node))
if (document.body) document.body.append(node)

let lastEvent
const placeAt = event => {
  if (!event || node.hidden) return
  const gap = 14
  const { width, height } = node.getBoundingClientRect()
  node.style.left = `${Math.max(6, Math.min(innerWidth - width - 6, event.clientX + gap))}px`
  node.style.top = `${Math.max(6, Math.min(innerHeight - height - 6, event.clientY + gap))}px`
}

// Re-clamp automatically if async artwork (card paintings or collection portraits) expands the tooltip.
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => placeAt(lastEvent)).observe(node)
}

export function attachTooltip(target, build) {
  const place = event => {
    if (event.pointerType === "touch") return
    lastEvent = event
    placeAt(event)
  }
  target.addEventListener("pointerenter", async event => {
    // Tapping on a touchscreen fires pointerenter without pointerleave; skip hover tooltips on touch
    // so tapping skills or potions never leaves a floating card stuck over the battlefield.
    if (event.pointerType === "touch") return
    lastEvent = event
    const content = await build()
    if (!content || !target.isConnected) return
    node.replaceChildren(content)
    node.hidden = false
    place(event)
  })
  target.addEventListener("pointermove", place)
  target.addEventListener("pointerleave", () => { node.hidden = true })
}

export const hideTooltip = () => { node.hidden = true }
