// Inventory and Equipment windows. What happens when an item is used, offered or dropped is decided by
// main.mjs (it depends on whether a trade or a shop is open); these windows show and pass on.
import { equipSlots } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { startDrag } from "./drag.mjs"
import { bar } from "./hud.mjs"
import { icon } from "./icons.mjs"
import { attachTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

// rAthena item types as sent in the inventory list.
export const usable = new Set([0, 2, 11, 18])
export const gear = new Set([4, 5, 7, 8, 10])
const tabOf = kind => (usable.has(kind) ? "items" : gear.has(kind) ? "equipment" : "other")

export function itemTooltip(info, item) {
  const rows = []
  // The English item text from the game usually spells out Type, Weight, Attack and so on itself; each fact
  // is shown once, from the text when it has it and from the item's data otherwise.
  const stated = label => (info.description ?? []).some(line => new RegExp(`^${label} ?:`, "i").test(line.trim()))
  const add = (label, value) => value !== undefined && value !== null && value !== "" && !stated(label) && rows.push(el("div", { class: "kv" }, el("span", { textContent: label }), el("span", { textContent: String(value) })))
  add(ui.tooltip.type, info.type)
  add(ui.tooltip.weight, info.weight !== undefined ? info.weight : undefined)
  add(ui.tooltip.attack, info.atk || undefined)
  add(ui.tooltip.defense, info.def || undefined)
  add(ui.tooltip.slots, info.slots || undefined)
  add(ui.tooltip.requiredLevel, info.requiredLevel || undefined)
  const description = (info.description ?? []).map(line => el("p", { textContent: line }))
  const title = item?.identified === false ? ui.tooltip.unidentified : `${item?.refine ? `+${item.refine} ` : ""}${info.name}`
  return el("div", {}, el("h4", { textContent: title }), ...rows, ...description)
}

// The slot a gear item goes to: the first location bit it can be worn in.
export function wearLocation(item) {
  const mask = item.location || item.equipped
  if (!mask) return 0
  for (let bit = 1; bit <= 0x8000; bit <<= 1) if (mask & bit) return bit
  return mask
}

// One square slot with the item's icon and count, draggable onto the skill bar, the trade or the ground.
// `drag` names where the item is ("item" in the bag, "stored" in the storage), for whatever it is dropped on.
export function itemSlot({ item, info, assets, onActivate, onMenu, offered = false, drag = "item" }) {
  const node = el("div", {
    class: `slot${item.equipped ? " equipped" : ""}${offered ? " offered" : ""}`, role: "listitem", tabIndex: 0, draggable: !offered,
    dataset: { index: item.index, itemId: item.id }, "aria-label": `${info.name}${item.count > 1 ? ` ×${item.count}` : ""}`,
  }, icon(assets, info.icon), item.count > 1 ? el("span", { class: "count", textContent: String(item.count) }) : null)
  attachTooltip(node, () => itemTooltip(info, item))
  node.addEventListener("dblclick", () => onActivate?.(item))
  node.addEventListener("keydown", event => { if (event.key === "Enter") onActivate?.(item) })
  node.addEventListener("contextmenu", event => {
    event.preventDefault()
    onMenu?.(item, event.clientX, event.clientY)
  })
  node.addEventListener("dragstart", event => startDrag(event, { kind: drag, index: item.index, id: item.id }))
  return node
}

export function createInventory({ state, locale, assets, onActivate, onMenu }) {
  let tab = "items"
  const grid = el("div", { class: "item-grid", role: "list" })
  const weight = bar("exp", { thin: true })
  const weightText = el("span")
  const zeny = el("span", { class: "zeny" })
  const tabButtons = Object.entries(ui.inventory.tabs).map(([key, label]) => el("button", {
    type: "button", role: "tab", textContent: label, dataset: { tab: key },
    onClick: () => { tab = key; render() },
  }))
  const footer = el("div", { class: "inventory-foot", style: { display: "flex", width: "100%", gap: "14px", alignItems: "center" } },
    el("div", { class: "weight" }, weightText, weight.root), zeny)
  const win = createWindow({
    name: "inventory", title: ui.windows.inventory, hint: ui.windows.shortcuts.inventory, x: 280, y: 120, width: 362,
    content: el("div", {}, el("div", { class: "tabs", role: "tablist" }, ...tabButtons), grid, el("p", { class: "faint", style: { margin: "10px 0 0", fontSize: "11.5px" }, textContent: ui.inventory.hint })),
    footer, onOpen: () => render(),
  })

  async function render() {
    if (!win.isOpen) return
    for (const button of tabButtons) button.setAttribute("aria-selected", String(button.dataset.tab === tab))
    const items = [...state.items.values()].filter(item => tabOf(item.kind) === tab && !item.equipped).sort((a, b) => a.index - b.index)
    await locale.prepareItems(items.map(item => item.id))
    const offered = new Set(state.trade?.mine.items.map(item => item.index) ?? [])
    grid.replaceChildren(...(items.length
      ? items.map(item => itemSlot({ item, info: locale.item(item.id), assets, onActivate, onMenu, offered: offered.has(item.index) }))
      : [el("p", { class: "empty-note", style: { gridColumn: "1 / -1" }, textContent: ui.inventory.empty })]))
    const { weight: carried, maxWeight, zeny: money } = state.self
    weight.set(carried, maxWeight)
    weightText.textContent = ui.inventory.weight(Math.floor(carried / 10), Math.floor(maxWeight / 10))
    zeny.textContent = ui.inventory.zeny(money.toLocaleString("en-US"))
  }

  state.on("inventory", () => render())
  state.on("self", () => render())
  state.on("trade", () => render())
  return win
}

const leftSlots = ["headTop", "headMid", "headBottom", "armor", "accessoryLeft"]
const rightSlots = ["weapon", "shield", "garment", "shoes", "accessoryRight", "ammo"]

// `drawSelf(canvas)` draws the character as they look now.
export function createEquipment({ state, locale, assets, session, drawSelf = () => {} }) {
  const left = el("div", { class: "column" })
  const right = el("div", { class: "column" })
  const figure = el("div", { class: "figure" })
  const picture = el("canvas", { class: "portrait", width: 200, height: 240, "aria-hidden": "true" })
  const win = createWindow({
    name: "equipment", title: ui.windows.equipment, hint: ui.windows.shortcuts.equipment, x: 660, y: 120, width: 470,
    content: el("div", { class: "paper-doll" }, left, figure, right),
    footer: el("span", { textContent: ui.equipment.hint }), onOpen: () => render(),
  })

  function slotRow(slot, side, worn) {
    const item = worn.find(entry => entry.equipped & equipSlots[slot])
    const info = item && locale.item(item.id)
    const square = el("div", { class: "slot" }, info ? icon(assets, info.icon) : null)
    const label = el("div", { class: "label" }, ui.equipment.slots[slot],
      el("strong", { class: info ? "" : "none", textContent: info ? `${item.refine ? `+${item.refine} ` : ""}${info.name}` : ui.equipment.empty }))
    const row = el("div", { class: `equip-slot ${side}`, dataset: { slot } }, square, label)
    if (item) {
      attachTooltip(row, () => itemTooltip(info, item))
      row.addEventListener("dblclick", () => session.unequip(item.index))
    }
    return row
  }

  async function render() {
    if (!win.isOpen) return
    const worn = state.equipment
    await locale.prepareItems(worn.map(item => item.id))
    left.replaceChildren(...leftSlots.map(slot => slotRow(slot, "left", worn)))
    right.replaceChildren(...rightSlots.map(slot => slotRow(slot, "right", worn)))
    const { self } = state
    const d = self.derived
    const stats = [["ATK", d.atk ?? 0, d.atkBonus ?? d.atk2 ?? 0], ["MATK", d.matk ?? 0, d.matkBonus ?? d.matk2 ?? 0], ["DEF", d.def ?? 0, d.defBonus ?? d.def2 ?? 0], ["MDEF", d.mdef ?? 0, d.mdefBonus ?? d.mdef2 ?? 0]]
    drawSelf(picture)
    figure.replaceChildren(
      picture,
      el("strong", { textContent: self.name }),
      el("span", { textContent: `${ui.hud.level(self.level)} ${locale.jobName(self.job)}` }),
      el("dl", {}, ...stats.flatMap(([label, base, bonus]) => [el("dt", { textContent: label }), el("dd", { textContent: bonus ? `${base} + ${bonus}` : String(base) })])))
  }

  state.on("inventory", () => render())
  state.on("self", () => render())
  return win
}
