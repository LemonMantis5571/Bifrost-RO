// The Item History window: what the character got and lost, newest first, with how, where and when. It is a Bifrost
// addition, for finding out what became of an item that is gone; the original game had none. The host reads the lines
// from rAthena's item log (server/world/items.mjs) and gives a player only their own character's.
import { itemDisplayName } from "../item-links.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { cardIdsOf, itemTooltip } from "./inventory.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

const sides = ["all", "gained", "lost"]

/** How a line's item came or went: "Given in a trade · Prontera". */
export function wayText(line, locale) {
  const way = (ui.itemHistory.ways[line.way] ?? ui.itemHistory.ways.other)[line.amount < 0 ? "lost" : "gained"]
  return line.map ? `${way} · ${locale.mapName(line.map)}` : way
}

/** The day a line belongs to, as its heading says it. */
export function dayText(at, now = Date.now()) {
  const start = time => new Date(time).setHours(0, 0, 0, 0)
  // Rounded, because the day the clocks change is not 24 hours long.
  const ago = Math.round((start(now) - start(at)) / 86400000)
  if (ago === 0) return ui.itemHistory.today
  if (ago === 1) return ui.itemHistory.yesterday
  return new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
}

const timeText = at => new Date(at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })

export function createItemHistory({ state, locale, assets, api }) {
  let side = "all"
  let only // the one item whose lines are shown, while there is one
  let lines = []
  let more = false
  let asking = false
  let failed = false
  let request = 0
  const tabs = el("div", { class: "tabs", role: "tablist" })
  const filter = el("div", { class: "ih-filter" })
  const list = el("div", { class: "ih-list scroll" })
  const win = createWindow({
    name: "itemhistory", title: ui.windows.itemHistory, x: Math.max(20, Math.round(innerWidth / 2 - 200)), y: 90, width: 400,
    content: el("div", {}, tabs, filter, list, el("p", { class: "faint ih-note", textContent: ui.itemHistory.note })),
    // Items come and go while the window is shut, so it asks again.
    onOpen: () => load(),
    onClose: () => { only = undefined },
  })

  // Asks for the newest lines, or for those older than the ones shown.
  async function load(older = false) {
    const seq = ++request
    if (!older) lines = []
    asking = true
    failed = false
    draw()
    const search = new URLSearchParams()
    if (older && lines.length) search.set("before", lines.at(-1).id)
    if (only) search.set("item", only)
    if (side !== "all") search.set("side", side)
    try {
      const page = await api.request(`items?${search}`)
      await locale.prepareItems(page.lines.flatMap(line => [line.item, ...cardIdsOf(line)]))
      if (seq !== request) return
      lines = [...lines, ...page.lines]
      more = page.more
    } catch {
      if (seq !== request) return
      failed = true
    }
    asking = false
    draw()
  }

  function show(itemId) {
    only = itemId
    side = "all"
    if (win.isOpen) load()
    // Opening asks for the lines.
    win.open()
  }

  // The log knows what an item is before the player does, so one that still waits for a Magnifier keeps its secret.
  const secret = id => [...state.items.values()].some(item => item.id === id && item.identified === false)

  function row(line) {
    const info = locale.item(line.item)
    const item = { id: line.item, refine: line.refine, cards: line.cards, identified: !secret(line.item) }
    const name = itemDisplayName(info, item)
    const node = el("button", {
      type: "button", class: "ih-row", title: only ? undefined : ui.itemHistory.onlyThis, disabled: Boolean(only), onClick: () => show(line.item),
    },
    icon(assets, info.icon),
    el("span", { class: "ih-what" }, el("strong", { textContent: name }), el("span", { textContent: wayText(line, locale) })),
    el("span", { class: "ih-when" },
      el("strong", { class: line.amount < 0 ? "lost" : "gained", textContent: ui.itemHistory.amount(line.amount) }), el("span", { textContent: timeText(line.at) })))
    attachTooltip(node, () => itemTooltip(info, item, locale, assets))
    return node
  }

  function draw() {
    if (!win.isOpen) return
    hideTooltip()
    tabs.replaceChildren(...sides.map(name => el("button", {
      type: "button", role: "tab", textContent: ui.itemHistory.sides[name], "aria-selected": String(name === side), onClick: () => { side = name; load() },
    })))
    filter.replaceChildren(...(only ? [
      el("span", { textContent: ui.itemHistory.only(secret(only) ? ui.tooltip.unidentified : locale.item(only).name) }),
      el("button", { type: "button", class: "btn small", textContent: ui.itemHistory.everything, onClick: () => show(undefined) }),
    ] : []))
    const rows = []
    let day
    for (const line of lines) {
      const heading = dayText(line.at)
      if (heading !== day) rows.push(el("h4", { class: "ih-day", textContent: day = heading }))
      rows.push(row(line))
    }
    if (asking) rows.push(el("p", { class: "empty-note", textContent: ui.itemHistory.asking }))
    else if (failed) {
      rows.push(el("p", { class: "empty-note", textContent: ui.itemHistory.failed }),
        el("button", { type: "button", class: "btn small wide", textContent: ui.itemHistory.again, onClick: () => load(lines.length > 0) }))
    } else if (!lines.length) rows.push(el("p", { class: "empty-note", textContent: ui.itemHistory.empty }))
    else if (more) rows.push(el("button", { type: "button", class: "btn small wide", textContent: ui.itemHistory.older, onClick: () => load(true) }))
    list.replaceChildren(...rows)
  }

  return Object.assign(win, { show })
}
