// The Skill Tree window. The layout comes from the English skill tables; levels and the "can raise"
// flags come from the server, so what is shown is always what the game will accept.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { createWindow } from "./window.mjs"

export function createSkills({ state, locale, assets, session }) {
  let selected
  let tab = 0
  let showInfo = true
  const points = el("span", { class: "muted" })
  const infoToggle = el("input", { type: "checkbox", checked: true, onChange: () => { showInfo = infoToggle.checked; render() } })
  const header = el("label", { class: "muted" }, infoToggle, " ", ui.skills.viewInfo)
  const tabs = el("div", { class: "skill-tabs", role: "tablist" })
  const list = el("div", { class: "skill-list", role: "list" })
  const info = el("div", { class: "skill-info", "aria-live": "polite" })
  const footer = el("div", { class: "window-footer" }, points)
  const win = createWindow({
    name: "skills", title: ui.windows.skills, x: 130, y: 150, width: 380, onOpen: () => render(),
    content: el("div", { class: "skill-window" }, header, tabs, list, info, footer),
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
    list.replaceChildren(...(entries.length ? entries.map(row) : [el("p", { class: "muted", textContent: ui.skills.empty })]))
    info.hidden = !showInfo
    if (showInfo) renderInfo(entries.find(entry => entry.id === selected))
    points.textContent = ui.skills.pointsLeft(state.self.skillPoints)
  }

  function row(entry) {
    const locked = !entry.available || (entry.level === 0 && !entry.upgradable)
    const raise = el("button", {
      class: "skill-raise", type: "button", textContent: "+", title: ui.skills.raise, "aria-label": `${ui.skills.raise}: ${entry.data.name}`,
      disabled: !(entry.upgradable && state.self.skillPoints > 0),
      onClick: event => { event.stopPropagation(); session.addSkillPoint(entry.id) },
    })
    const node = el("div", { class: `skill-row${locked ? " locked" : ""}${entry.id === selected ? " selected" : ""}`, role: "listitem", tabIndex: 0, dataset: { skill: entry.id } },
      icon(assets, entry.data.icon, "icon big"),
      el("div", {}, el("div", { class: "name", textContent: entry.data.name }),
        el("div", { class: "meta", textContent: entry.available ? ui.skills.level(entry.level, entry.maxLevel ?? entry.data.maxLevel) : ui.skills.locked })),
      el("span", { class: "meta", textContent: entry.sp ? ui.skills.sp(entry.sp) : "" }),
      raise)
    node.addEventListener("click", () => { selected = entry.id; render() })
    node.addEventListener("keydown", event => { if (event.key === "Enter") { selected = entry.id; render() } })
    return node
  }

  function renderInfo(entry) {
    if (!entry) {
      info.replaceChildren(el("p", { class: "muted", textContent: ui.skills.selectHint }))
      return
    }
    const { data } = entry
    info.replaceChildren(
      el("h3", { textContent: data.name }),
      el("p", { class: "muted", textContent: `${ui.skills.maxLevel(entry.maxLevel ?? data.maxLevel)} · ${data.kind ?? ""}`.replace(/ · $/, "") }),
      ...(data.description ?? []).map(line => el("p", { textContent: line })),
    )
  }

  state.on("skills", render)
  state.on("self", render)
  return win
}
