// The status effects on the character, shown as the game's own small pictures under the map with the
// time each has left.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { statusIcon } from "./icons.mjs"
import { attachTooltip } from "./tooltip.mjs"

/** Time left as the bar shows it: "45" seconds, "12:05" minutes, "2h" hours; "" for a status without an end. */
export function timeLeft(until, now) {
  if (until === undefined) return ""
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  if (seconds < 60) return String(seconds)
  if (seconds < 3600) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
  return `${Math.floor(seconds / 3600)}h`
}

/** Up to three letters that stand for a status name: "Weight Over 50" -> "WO5". */
export const initials = name => name.split(/[^A-Za-z0-9]+/).filter(Boolean).slice(0, 3).map(word => word[0].toUpperCase()).join("")

export function createStatuses({ state, locale, assets, clock = () => Date.now() }) {
  const root = el("div", { class: "statuses", role: "list", "aria-label": ui.statuses.title })
  const shown = new Map()
  // Badges that are not the server's statuses but sit with them, such as Bifrost's Rested EXP, by name.
  const extras = new Map()

  function setExtra(key, node) {
    if (extras.get(key) === node) return
    extras.get(key)?.remove()
    extras.delete(key)
    if (node) {
      extras.set(key, node)
      root.prepend(node)
    }
    root.hidden = shown.size === 0 && extras.size === 0
  }

  function build(status) {
    const info = locale.status(status.id)
    const time = el("span", { class: "time" })
    const label = el("span", { class: "st-name", textContent: info.short || info.name })
    // Always include a crisp initials fallback so missing or unreadable .tga icons never leave a blank box.
    const letters = el("span", { class: "letters", textContent: initials(info.name), "aria-hidden": "true" })
    const picture = info.icon ? statusIcon(assets, info.icon, letters) : null
    const art = el("span", { class: "st-art" }, picture, letters)
    const node = el("div", {
      class: `status ${info.debuff ? "debuff" : "buff"}`, role: "listitem", "aria-label": info.name,
    }, art, el("span", { class: "st-meta" }, label, time))
    attachTooltip(node, () => {
      const left = timeLeft(state.statuses.get(status.id)?.until, clock())
      return el("div", {},
        el("h4", { class: info.debuff ? "tip-penalty" : "", textContent: info.name }),
        ...(info.description ?? []).map(line => el("p", { textContent: line })),
        left ? el("p", { class: "muted", textContent: ui.statuses.left(left) }) : null)
    })
    return { node, time }
  }

  function tick() {
    const now = clock()
    if (state.expireStatuses(now)) return // that redraws, and comes back here
    for (const [id, entry] of shown) {
      const status = state.statuses.get(id)
      const left = timeLeft(status?.until, now)
      if (entry.time.textContent !== left) entry.time.textContent = left
      // The last seconds blink, so a buff about to end is noticed.
      entry.node.classList.toggle("ending", status?.until !== undefined && status.until - now < 5000)
    }
  }

  function render() {
    for (const [id, entry] of shown) {
      if (state.statuses.has(id)) continue
      entry.node.remove()
      shown.delete(id)
    }
    for (const status of state.statuses.values()) {
      if (shown.has(status.id)) continue
      const entry = build(status)
      if (!entry) continue
      shown.set(status.id, entry)
      root.append(entry.node)
    }
    root.hidden = shown.size === 0 && extras.size === 0
    tick()
  }

  state.on("statuses", render)
  setInterval(tick, 500)
  render()
  return { root, render, setExtra }
}
