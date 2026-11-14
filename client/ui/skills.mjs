// The Skill Tree window. The layout comes from the English skill tables; levels and the "can raise"
// flags come from the server, so what is shown is always what the game will accept. A learned skill can be
// used from here (double-click or Use) or dragged onto the skill bar.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { startDrag } from "./drag.mjs"
import { icon } from "./icons.mjs"
import { createWindow } from "./window.mjs"

export function createSkills({ state, locale, assets, session, onUse = () => {} }) {
  let selected
  let tab = 0
  let showInfo = true
  const points = el("span", { class: "muted" })
  const infoToggle = el("input", { type: "checkbox", checked: true, onChange: () => { showInfo = infoToggle.checked; render() } })
  const header = el("label", { class: "view-info" }, infoToggle, ui.skills.viewInfo)
  const tabs = el("div", { class: "tabs", role: "tablist" })
  const list = el("div", { class: "skill-list", role: "list" })
  const info = el("div", { class: "skill-info", "aria-live": "polite" })
  const win = createWindow({
    name: "skills", title: ui.windows.skills, hint: ui.windows.shortcuts.skills, x: 300, y: 110, width: 400, onOpen: () => render(),
    content: el("div", { class: "skill-window" }, tabs, list, header, info),
    footer: el("div", { style: { display: "flex", width: "100%", justifyContent: "space-between", gap: "10px" } }, points, el("span", { class: "faint", textContent: ui.skills.useHint })),
  })

  const entriesFor = group => group.skills.map(entry => {
    const known = state.skills.get(entry.id)
    const data = locale.skill(entry.id)
    return { ...entry, data, level: known?.level ?? 0, sp: known?.sp, upgradable: known?.upgradable ?? false, available: Boolean(known) }
  })

  function render() {
    if (!win.isOpen) return
    const groups = locale.skillTree(state.self.job, [...state.skills.keys()])
    tab = Math.min(tab, Math.max(0, groups.length - 1))
    tabs.replaceChildren(...groups.map((group, index) => el("button", {
      type: "button", role: "tab", textContent: group.name, "aria-selected": String(index === tab),
      onClick: () => { tab = index; render() },
    })))
    const entries = groups[tab] ? entriesFor(groups[tab]) : []
    list.replaceChildren(...(entries.length ? entries.map(row) : [el("p", { class: "empty-note", textContent: ui.skills.empty })]))
    info.hidden = !showInfo
    if (showInfo) renderInfo(entries.find(entry => entry.id === selected))
    points.textContent = ui.skills.pointsLeft(state.self.skillPoints)
  }

  // A learned skill that is not passive can be used; the server's skill list says how it is aimed.
  const usable = entry => {
    const known = state.skills.get(entry.id)
    return Boolean(known?.level && known.kind)
  }

  function use(entry) {
    const known = state.skills.get(entry.id)
    if (usable(entry)) onUse({ id: entry.id, level: known.level, kind: known.kind, range: known.range, name: entry.data.name })
  }

  function row(entry) {
    const max = entry.maxLevel ?? entry.data.maxLevel ?? 1
    const locked = !entry.available || (entry.level === 0 && !entry.upgradable)
    const raise = el("button", {
      class: "plus", type: "button", textContent: "+", title: ui.skills.raise, "aria-label": `${ui.skills.raise}: ${entry.data.name}`,
      disabled: !(entry.upgradable && state.self.skillPoints > 0),
      onClick: event => { event.stopPropagation(); session.addSkillPoint(entry.id) },
    })
    const pips = max <= 15 ? el("div", { class: "pips", "aria-hidden": "true" }, ...Array.from({ length: max }, (_, index) => el("i", { class: index < entry.level ? "on" : "" }))) : null
    const node = el("div", {
      class: `skill-row${locked ? " locked" : ""}${entry.id === selected ? " selected" : ""}`, role: "listitem", tabIndex: 0,
      dataset: { skill: entry.id }, draggable: usable(entry),
    },
    el("div", { class: "slot-icon" }, icon(assets, entry.data.icon, "icon big")),
    el("div", {},
      el("div", { class: "name", textContent: entry.data.name }),
      el("div", { class: "meta", textContent: entry.available ? ui.skills.level(entry.level, max) : ui.skills.locked }),
      pips),
    el("span", { class: "meta", textContent: entry.sp ? ui.skills.sp(entry.sp) : "" }),
    raise)
    node.addEventListener("click", () => { selected = entry.id; render() })
    node.addEventListener("dblclick", () => use(entry))
    node.addEventListener("keydown", event => {
      if (event.key === "Enter") { selected = entry.id; render() }
    })
    node.addEventListener("dragstart", event => {
      const known = state.skills.get(entry.id)
      if (!usable(entry)) return event.preventDefault()
      startDrag(event, { kind: "skill", id: entry.id, level: known.level })
    })
    return node
  }

  function renderInfo(entry) {
    if (!entry) {
      info.replaceChildren(el("p", { class: "muted", textContent: ui.skills.selectHint }))
      return
    }
    const { data } = entry
    // The game's own description usually lists "Skill Form" and "Max Level" itself; show each fact once.
    const stated = label => (data.description ?? []).some(line => new RegExp(`^${label} ?:`, "i").test(line.trim()))
    const facts = [stated("Max Level") ? "" : ui.skills.maxLevel(entry.maxLevel ?? data.maxLevel), stated("Skill Form") ? "" : data.kind ?? ""].filter(Boolean)
    info.replaceChildren(
      ...(usable(entry) ? [el("button", { type: "button", class: "btn small primary skill-use", textContent: ui.skills.use, onClick: () => use(entry) })] : []),
      el("h3", { textContent: data.name }),
      ...(facts.length ? [el("p", { class: "muted", textContent: facts.join(" · ") })] : []),
      ...(data.description ?? []).map(line => el("p", { textContent: line })),
    )
  }

  state.on("skills", render)
  state.on("self", render)
  return win
}
