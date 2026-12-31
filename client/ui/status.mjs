// Status window: base stats with their raise buttons, and the combat numbers derived from them.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { equippedRefineTotals, formatRefineBonus } from "./inventory.mjs"
import { attachTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

/**
 * The attack speed players know, up to 190, from the delay in milliseconds that the server sends
 * (amotion; clif_check in rAthena turns it round in the same way).
 * @param {number | undefined} delay
 */
export const attackSpeed = delay => (delay ? Math.max(0, Math.floor((2000 - delay) / 10)) : 0)

export function createStatus({ state, session, locale }) {
  const points = el("div", { class: "points-banner" })
  const rows = el("div", { class: "stats" })
  const derived = el("div", { class: "derived" })
  let renderSeq = 0
  const win = createWindow({
    name: "status", title: ui.windows.status, hint: ui.windows.shortcuts.status, x: 280, y: 90, width: 300, onOpen: () => render(),
    content: el("div", { class: "status-body" }, points, rows, derived),
  })

  async function render() {
    if (!win.isOpen) return
    const seq = ++renderSeq
    const wornRefined = state.equipment.filter(item => item.refine > 0)
    if (locale && wornRefined.length) {
      await locale.prepareItems(wornRefined.map(item => item.id))
      if (seq !== renderSeq || !win.isOpen) return
    }
    const { self } = state
    points.replaceChildren(el("span", { textContent: ui.status.points }), el("span", { class: "num", textContent: String(self.statusPoints) }))
    rows.replaceChildren(...Object.entries(ui.status.stats).map(([stat, label]) => {
      const cost = self.costs[stat]
      const bonus = self.bonus[stat]
      const maxed = !(cost > 0)
      const button = el("button", {
        class: "plus", type: "button", textContent: "+", title: ui.status.raise(label), "aria-label": ui.status.raise(label),
        disabled: maxed || self.statusPoints < cost, onClick: () => session.addStat(stat),
      })
      return el("div", { class: "stat-row", dataset: { stat } },
        el("span", { class: "label", textContent: label }),
        el("span", { class: "value" }, String(self.stats[stat]), bonus ? el("small", { textContent: ` + ${bonus}` }) : null),
        // The number first: the game's own window has a small box for it, and "pt" is dropped there.
        el("span", { class: "cost" }, el("b", { textContent: maxed ? "-" : String(cost) }), el("i", { textContent: maxed ? "" : ui.status.cost(cost).replace(String(cost), "") })), button)
    }))
    const d = self.derived
    const refineTotals = equippedRefineTotals(locale ? state.equipment : [], locale)
    const entries = [
      ["atk", `${d.atk ?? 0} + ${d.atk2 ?? d.atkBonus ?? 0}`], ["matk", `${d.matk ?? 0} ~ ${d.matk2 ?? d.matkBonus ?? 0}`],
      ["hit", d.hit ?? 0], ["critical", d.critical ?? 0], ["def", `${d.def ?? 0} + ${d.def2 ?? d.defBonus ?? 0}`],
      ["mdef", `${d.mdef ?? 0} + ${d.mdef2 ?? d.mdefBonus ?? 0}`], ["flee", `${d.flee ?? 0} + ${d.flee2 ?? d.fleeBonus ?? 0}`],
      ["aspd", attackSpeed(d.aspd)],
    ]
    derived.replaceChildren(...entries.map(([key, value]) => {
      const hasAtkTip = key === "atk" && refineTotals.atk > 0
      const hasDefTip = key === "def" && refineTotals.def > 0
      const row = el("div", { class: hasAtkTip || hasDefTip ? "has-tip" : "", dataset: { derived: key } },
        el("span", { textContent: ui.status.derived[key] }),
        el("span", { textContent: String(value) }))
      if (hasAtkTip) {
        attachTooltip(row, () => el("div", {},
          el("h4", { textContent: ui.tooltip.refineBonus }),
          el("p", { class: "tip-bonus", textContent: refineTotals.overMax ? `Total: +${refineTotals.atk} ATK (+0~${refineTotals.overMax} over-upgrade)` : `Total: +${refineTotals.atk} ATK` }),
          ...refineTotals.weapons.map(w => el("p", { class: "tip-meta" }, el("span", { class: "tip-k", textContent: w.label }), el("span", { class: "tip-v", textContent: formatRefineBonus(w.bonus) })))))
      } else if (hasDefTip) {
        attachTooltip(row, () => el("div", {},
          el("h4", { textContent: ui.tooltip.refineBonus }),
          el("p", { class: "tip-bonus", textContent: `Total: +${refineTotals.def} DEF` }),
          ...refineTotals.armors.map(a => el("p", { class: "tip-meta" }, el("span", { class: "tip-k", textContent: a.label }), el("span", { class: "tip-v", textContent: formatRefineBonus(a.bonus) })))))
      }
      return row
    }))
  }

  state.on("self", render)
  state.on("inventory", render)
  return win
}
