// Status window: base stats with their raise buttons, and the combat numbers derived from them.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createStatus({ state, session }) {
  const points = el("div", { class: "points-banner" })
  const rows = el("div", { class: "stats" })
  const derived = el("div", { class: "derived" })
  const win = createWindow({
    name: "status", title: ui.windows.status, hint: ui.windows.shortcuts.status, x: 280, y: 90, width: 300, onOpen: () => render(),
    content: el("div", {}, points, rows, derived),
  })

  function render() {
    if (!win.isOpen) return
    const { self } = state
    points.replaceChildren(el("span", { textContent: ui.status.points }), el("span", { class: "num", textContent: String(self.statusPoints) }))
    rows.replaceChildren(...Object.entries(ui.status.stats).map(([stat, label]) => {
      const cost = self.costs[stat]
      const bonus = self.bonus[stat]
      const button = el("button", {
        class: "plus", type: "button", textContent: "+", title: ui.status.raise(label), "aria-label": ui.status.raise(label),
        disabled: self.statusPoints < cost, onClick: () => session.addStat(stat),
      })
      return el("div", { class: "stat-row" },
        el("span", { class: "label", textContent: label }),
        el("span", { class: "value" }, String(self.stats[stat]), bonus ? el("small", { textContent: ` + ${bonus}` }) : null),
        el("span", { class: "cost", textContent: ui.status.cost(cost) }), button)
    }))
    const d = self.derived
    const entries = [
      ["atk", `${d.atk ?? 0} + ${d.atkBonus ?? d.atk2 ?? 0}`], ["matk", `${d.matk ?? 0} + ${d.matkBonus ?? d.matk2 ?? 0}`],
      ["hit", d.hit ?? 0], ["critical", d.critical ?? 0], ["def", `${d.def ?? 0} + ${d.defBonus ?? d.def2 ?? 0}`],
      ["mdef", `${d.mdef ?? 0} + ${d.mdefBonus ?? d.mdef2 ?? 0}`], ["flee", `${d.flee ?? 0} + ${d.fleeBonus ?? d.flee2 ?? 0}`],
      ["aspd", d.aspd ?? 0],
    ]
    derived.replaceChildren(...entries.map(([key, value]) => el("div", {}, el("span", { textContent: ui.status.derived[key] }), el("span", { textContent: String(value) }))))
  }

  state.on("self", render)
  return win
}
