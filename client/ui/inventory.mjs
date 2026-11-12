// Inventory and Equipment windows.
import { equipSlots } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { attachTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

// rAthena item types as sent in the inventory list.
const usable = new Set([0, 2, 11, 18])
const gear = new Set([4, 5, 7, 8, 10])
const tabOf = kind => (usable.has(kind) ? "items" : gear.has(kind) ? "equipment" : "other")

export function itemTooltip(info, item) {
  const rows = []
  const add = (label, value) => value !== undefined && value !== null && value !== "" && rows.push(el("div", { class: "kv" }, el("span", { textContent: label }), el("span", { textContent: String(value) })))
  add(ui.tooltip.type, info.type)
  add(ui.tooltip.weight, info.weight !== undefined ? info.weight : undefined)
  add(ui.tooltip.attack, info.atk || undefined)
  add(ui.tooltip.defense, info.def || undefined)
  add(ui.tooltip.slots, info.slots || undefined)
  add(ui.tooltip.requiredLevel, info.requiredLevel || undefined)
  const description = (info.description ?? []).map(line => el("p", { textContent: line }))
  return el("div", {}, el("h4", { textContent: item?.identified === false ? ui.tooltip.unidentified : info.name }), ...rows, ...description)
}

function wearLocation(item) {
  const mask = item.location || item.equipped
  if (!mask) return 0
  for (let bit = 1; bit <= 0x8000; bit <<= 1) if (mask & bit) return bit
  return mask
}

export function createInventory({ state, locale, assets, session }) {
  let tab = "items"
  const list = el("div", { class: "item-grid", role: "list" })
  const footer = el("div", { class: "window-footer" }, el("span"), el("span"))
  const tabButtons = Object.entries(ui.inventory.tabs).map(([key, label]) => el("button", {
    type: "button", role: "tab", textContent: label, dataset: { tab: key },
    onClick: () => { tab = key; render() },
  }))
  const tabs = el("div", { class: "tabs", role: "tablist" }, ...tabButtons)
  const content = el("div", {}, tabs, list, footer, el("p", { class: "muted", textContent: ui.inventory.hint }))
  const win = createWindow({ name: "inventory", title: ui.windows.inventory, x: 40, y: 190, width: 420, content, onOpen: () => render() })

  async function render() {
    if (!win.isOpen) return
    for (const button of tabButtons) button.setAttribute("aria-selected", String(button.dataset.tab === tab))
    const items = [...state.items.values()].filter(item => tabOf(item.kind) === tab).sort((a, b) => a.index - b.index)
    await locale.prepareItems(items.map(item => item.id))
    list.replaceChildren(...(items.length ? items.map(item => row(item)) : [el("p", { class: "muted", textContent: ui.inventory.empty })]))
    const { weight, maxWeight, zeny } = state.self
    footer.children[0].textContent = ui.inventory.weight(Math.floor(weight / 10), Math.floor(maxWeight / 10))
    footer.children[1].textContent = ui.inventory.zeny(zeny.toLocaleString("en-US"))
  }

  function row(item) {
    const info = locale.item(item.id)
    const node = el("div", { class: `item-row${item.equipped ? " equipped" : ""}`, role: "listitem", tabIndex: 0, dataset: { index: item.index, itemId: item.id } },
      icon(assets, info.icon),
      el("span", { class: "name", textContent: item.identified === false ? ui.tooltip.unidentified : info.name }),
      el("span", { class: "count", textContent: item.count > 1 ? ui.inventory.quantity(item.count) : "" }))
    attachTooltip(node, () => itemTooltip(info, item))
    const activate = () => {
      if (item.equipped) session.unequip(item.index)
      else if (usable.has(item.kind)) session.use(item.index)
      else if (gear.has(item.kind) && item.location) session.equip(item.index, wearLocation(item))
    }
    node.addEventListener("dblclick", activate)
    node.addEventListener("keydown", event => { if (event.key === "Enter") activate() })
    return node
  }

  state.on("inventory", () => render())
  return win
}

export function createEquipment({ state, locale, assets, session }) {
  const list = el("div", { class: "equip-list" })
  const win = createWindow({ name: "equipment", title: ui.windows.equipment, x: 480, y: 190, width: 330, content: list, onOpen: () => render() })

  async function render() {
    if (!win.isOpen) return
    const worn = state.equipment
    await locale.prepareItems(worn.map(item => item.id))
    list.replaceChildren(...Object.entries(equipSlots).map(([slot, mask]) => {
      const item = worn.find(entry => entry.equipped & mask)
      const info = item && locale.item(item.id)
      const node = el("div", { class: "equip-slot", dataset: { slot } },
        el("span", { class: "slot", textContent: ui.equipment.slots[slot] }),
        icon(assets, info?.icon),
        el("span", { textContent: info ? info.name : ui.equipment.empty, class: info ? "" : "muted" }))
      if (item) {
        attachTooltip(node, () => itemTooltip(info, item))
        node.addEventListener("dblclick", () => session.unequip(item.index))
      }
      return node
    }))
  }

  state.on("inventory", () => render())
  return win
}
