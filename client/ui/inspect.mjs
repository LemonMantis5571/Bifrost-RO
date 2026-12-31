// Two classic RO inspection popups: View Equipment (ZC_EQUIPWIN_MICROSCOPE_V7, 0x0b37) for checking another
// player's worn gear, and Monster Sense (ZC_MONSTER_INFO, 0x018c) for Wizard's Estimation skill.
import { equipSlots } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { itemSlot } from "./inventory.mjs"
import { createWindow } from "./window.mjs"

const sizeNames = ["Small", "Medium", "Large"]
const raceNames = ["Formless", "Undead", "Brute", "Plant", "Insect", "Fish", "Demon", "Demi-Human", "Angel", "Dragon"]
const elementNames = ["Neutral", "Water", "Earth", "Fire", "Wind", "Poison", "Holy", "Shadow", "Ghost", "Undead"]

/** Label, equipment slot, and whether the row is left out while the slot is empty. @type {[string, number, boolean?][]} */
const inspectOrder = [
  ["Top", equipSlots.headTop],
  ["Mid", equipSlots.headMid],
  ["Low", equipSlots.headBottom],
  ["Weapon", equipSlots.weapon],
  ["Shield", equipSlots.shield],
  ["Armor", equipSlots.armor],
  ["Garment", equipSlots.garment],
  ["Shoes", equipSlots.shoes],
  ["Acc L", equipSlots.accessoryLeft],
  ["Acc R", equipSlots.accessoryRight],
  ["C. Top", equipSlots.costumeTop, true],
  ["C. Mid", equipSlots.costumeMid, true],
  ["C. Low", equipSlots.costumeLow, true],
  ["C. Garment", equipSlots.costumeGarment, true],
]

/** Shows another player's equipped gear received via 0x0b37. */
export function createEquipInspect({ state, locale, assets, onInspect }) {
  const body = el("div", { class: "inspect-window" })
  const win = createWindow({
    name: "equipInspect", title: ui.windows.equipInspect, x: Math.max(20, Math.round(innerWidth / 2 - 180)), y: 110, width: 360, content: body,
  })
  let drawing

  async function render() {
    const info = state.inspect
    if (!info) return
    const token = (drawing = Symbol())
    const jobName = locale.jobName(info.job)
    const ids = info.items.flatMap(item => [item.id, ...(item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)])
    await locale.prepareItems(ids).catch(() => {})
    if (token !== drawing) return

    const head = el("div", { class: "inspect-head" },
      el("strong", { textContent: info.name || "Player" }),
      el("span", { class: "faint", textContent: jobName }))

    const rows = inspectOrder.flatMap(([label, bit, optional]) => {
      const item = info.items.find(entry => (entry.equipped & bit) === bit)
      if (optional && !item) return []
      return [el("div", { class: "inspect-slot" },
        el("span", { class: "inspect-label faint", textContent: label }),
        item
          ? itemSlot({ item, info: locale.item(item.id), assets, locale, onInspect })
          : el("div", { class: "inspect-empty faint", textContent: "—" }))]
    })
    body.replaceChildren(head, el("div", { class: "inspect-grid" }, ...rows))
    win.open()
  }

  state.on("inspect", render)
  return win
}

/** Shows the classic Wizard Sense / Estimation monster card received via 0x018c. */
export function createSense({ state, locale }) {
  const body = el("div", { class: "sense-window" })
  const win = createWindow({
    name: "sense", title: ui.windows.sense, x: Math.max(20, Math.round(innerWidth / 2 - 170)), y: 140, width: 340, content: body,
  })

  function render() {
    const m = state.sense
    if (!m) return
    const name = locale.entity(m.job)?.name || `Monster #${m.job}`
    // Only the element is sent, not its level (clif_skill_estimation); the table below holds what the level does.
    const elemLabel = elementNames[m.element] ?? "Neutral"
    const summary = el("div", { class: "sense-summary" },
      el("div", { class: "sense-title", textContent: `${name} (Lv. ${m.level})` }),
      el("div", { class: "sense-meta" },
        el("span", { textContent: `HP: ${m.hp.toLocaleString("en-US")}` }),
        el("span", { textContent: `DEF: ${m.def}` }),
        el("span", { textContent: `MDEF: ${m.mdef}` }),
        el("span", { textContent: sizeNames[m.size] ?? "?" }),
        el("span", { textContent: raceNames[m.race] ?? "?" }),
        el("span", { textContent: elemLabel })))

    const entries = [
      ["Water", m.table.water], ["Earth", m.table.earth], ["Fire", m.table.fire],
      ["Wind", m.table.wind], ["Poison", m.table.poison], ["Holy", m.table.holy],
      ["Shadow", m.table.dark], ["Ghost", m.table.ghost], ["Undead", m.table.undead],
    ]
    const grid = el("div", { class: "sense-elements" }, ...entries.map(([label, pct]) => {
      const tone = pct > 100 ? "weak" : pct < 100 ? "resist" : "neutral"
      return el("div", { class: `sense-elem ${tone}` },
        el("span", { textContent: label }),
        el("strong", { textContent: `${pct}%` }))
    }))

    body.replaceChildren(summary, grid)
    win.open()
  }

  state.on("sense", render)
  return win
}
