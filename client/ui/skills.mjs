// The Skill Tree window: every skill of the job in its place on a grid, as the game lays the tree out,
// with a tab for each job the character has been. The layout comes from the English skill tables; levels
// and the "can raise" flags come from the server, so what is shown is always what the game will accept.
//
// A cell shows the skill's picture, its level and its name. Hold the pointer on it to read about it; click
// it to see all of it below. A learned skill is used with a double-click (or Use), and dragged onto the
// skill bar. A "+" stands on every skill that a point can be spent on.
import { gridPlaces } from "../skill-grid.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { startDrag } from "./drag.mjs"
import { icon } from "./icons.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

// How many lines of a skill's description the pointer shows; the rest is read below the grid.
const tooltipLines = 7

export function createSkills({ state, locale, assets, session, onUse = () => {} }) {
  let selected
  let tab = 0
  // What the window was last drawn for; the character's health changing is no reason to draw it again.
  let drawnFor
  const points = el("span", { class: "skill-points" })
  const tabs = el("div", { class: "tabs", role: "tablist" })
  const grid = el("div", { class: "skill-grid scroll", role: "grid" })
  const info = el("div", { class: "skill-info scroll", "aria-live": "polite" })
  const win = createWindow({
    name: "skills", title: ui.windows.skills, hint: ui.windows.shortcuts.skills, x: 300, y: 90, width: 520, onOpen: () => render(),
    content: el("div", { class: "skill-window" }, tabs, grid, info),
    footer: el("div", { class: "skill-foot" }, points, el("span", { class: "faint", textContent: ui.skills.useHint })),
  })

  const entriesFor = group => group.skills.map(entry => {
    const known = state.skills.get(entry.id)
    const data = locale.skill(entry.id)
    return {
      ...entry, data, level: known?.level ?? 0, sp: known?.sp, upgradable: known?.upgradable ?? false, available: Boolean(known),
      max: entry.maxLevel ?? data.maxLevel ?? 1,
    }
  })

  // A learned skill that is not passive can be used; the server's skill list says how it is aimed.
  const usable = entry => {
    const known = state.skills.get(entry.id)
    return Boolean(known?.level && known.kind)
  }
  const raisable = entry => entry.upgradable && state.self.skillPoints > 0

  function use(entry) {
    const known = state.skills.get(entry.id)
    if (usable(entry)) onUse({ id: entry.id, level: known.level, kind: known.kind, range: known.range, name: entry.data.name })
  }

  // What a skill needs first, each with whether the character has it.
  const needs = entry => (entry.requires ?? []).map(need => ({
    text: `${locale.skill(need.id).name} ${need.level}`, met: (state.skills.get(need.id)?.level ?? 0) >= need.level,
  }))
  const needsLine = entry => {
    const list = needs(entry)
    if (!list.length) return null
    return el("p", { class: "skill-needs" }, `${ui.skills.requires}: `,
      ...list.flatMap((need, index) => [index ? ", " : "", el("span", { class: need.met ? "met" : "unmet", textContent: need.text })]))
  }
  const facts = entry => [
    entry.available ? ui.skills.level(entry.level, entry.max) : ui.skills.locked,
    entry.sp ? ui.skills.sp(entry.sp) : "",
  ].filter(Boolean).join(" · ")

  function tip(entry) {
    const lines = (entry.data.description ?? []).filter(line => line.trim())
    return el("div", {},
      el("h4", { textContent: entry.data.name }),
      el("p", { class: "muted", textContent: facts(entry) }),
      needsLine(entry),
      ...lines.slice(0, tooltipLines).map(line => el("p", { textContent: line })),
      lines.length > tooltipLines ? el("p", { class: "muted", textContent: ui.skills.more }) : null)
  }

  function cell(entry, place) {
    const locked = !entry.available || (entry.level === 0 && !entry.upgradable)
    const node = el("div", {
      class: `skill-cell${locked ? " locked" : ""}${entry.level ? " learned" : ""}${entry.id === selected ? " selected" : ""}`,
      role: "gridcell", tabIndex: 0, dataset: { skill: entry.id }, draggable: usable(entry),
      "aria-label": `${entry.data.name}, ${facts(entry)}`,
      style: { gridColumn: String(place.column), gridRow: String(place.row) },
    },
    el("div", { class: "skill-icon" }, icon(assets, entry.data.icon, "icon big"),
      el("span", { class: "skill-level", textContent: entry.available ? `${entry.level}/${entry.max}` : "" })),
    el("div", { class: "skill-name", textContent: entry.data.name }),
    raisable(entry) ? el("button", {
      class: "skill-plus", type: "button", textContent: "+", title: ui.skills.raise, "aria-label": `${ui.skills.raise}: ${entry.data.name}`,
      onClick: event => { event.stopPropagation(); session.addSkillPoint(entry.id) },
      onDblclick: event => event.stopPropagation(),
    }) : null)
    node.addEventListener("click", () => select(entry))
    node.addEventListener("dblclick", () => use(entry))
    node.addEventListener("keydown", event => {
      if (event.key !== "Enter") return
      if (selected === entry.id) use(entry)
      else select(entry)
    })
    node.addEventListener("dragstart", event => {
      const known = state.skills.get(entry.id)
      if (!usable(entry)) return event.preventDefault()
      hideTooltip()
      startDrag(event, { kind: "skill", id: entry.id, level: known.level })
    })
    attachTooltip(node, () => tip(entry))
    return node
  }

  // Marks a skill and shows all of it below, without drawing the grid again (a double-click is two
  // clicks on the same cell).
  function select(entry) {
    selected = entry.id
    for (const node of grid.children) node.classList?.toggle("selected", node.dataset.skill === String(entry.id))
    renderInfo(entry)
  }

  function renderInfo(entry) {
    if (!entry) {
      info.replaceChildren(el("p", { class: "muted", textContent: ui.skills.selectHint }))
      return
    }
    const { data } = entry
    // The game's own description usually lists "Skill Form" and "Max Level" itself; show each fact once.
    const stated = label => (data.description ?? []).some(line => new RegExp(`^${label} ?:`, "i").test(line.trim()))
    const extra = [stated("Max Level") ? "" : ui.skills.maxLevel(entry.max), stated("Skill Form") ? "" : data.kind ?? ""].filter(Boolean)
    info.replaceChildren(
      el("div", { class: "skill-info-head" },
        icon(assets, data.icon, "icon big"),
        el("div", {}, el("h3", { textContent: data.name }), el("p", { class: "muted", textContent: [facts(entry), ...extra].join(" · ") })),
        raisable(entry) ? el("button", { type: "button", class: "btn small", textContent: ui.skills.raiseShort, onClick: () => session.addSkillPoint(entry.id) }) : null,
        usable(entry) ? el("button", { type: "button", class: "btn small primary", textContent: ui.skills.use, onClick: () => use(entry) }) : null),
      needsLine(entry),
      ...(data.description ?? []).map(line => el("p", { textContent: line })),
    )
  }

  function render() {
    if (!win.isOpen) return
    hideTooltip()
    const groups = locale.skillTree(state.self.job, [...state.skills.keys()])
    tab = Math.min(tab, Math.max(0, groups.length - 1))
    tabs.replaceChildren(...groups.map((group, index) => el("button", {
      type: "button", role: "tab", textContent: group.name, "aria-selected": String(index === tab),
      onClick: () => { tab = index; render() },
    })))
    tabs.hidden = groups.length < 2
    const entries = groups[tab] ? entriesFor(groups[tab]) : []
    const places = gridPlaces(entries)
    grid.replaceChildren(...(entries.length ? entries.map((entry, index) => cell(entry, places[index])) : [el("p", { class: "empty-note", textContent: ui.skills.empty })]))
    renderInfo(entries.find(entry => entry.id === selected))
    points.textContent = ui.skills.pointsLeft(state.self.skillPoints)
    points.classList.toggle("some", state.self.skillPoints > 0)
    drawnFor = `${state.self.job}:${state.self.skillPoints}`
  }

  state.on("skills", render)
  state.on("self", () => {
    const now = `${state.self.job}:${state.self.skillPoints}`
    if (now !== drawnFor) render()
  })
  return win
}
