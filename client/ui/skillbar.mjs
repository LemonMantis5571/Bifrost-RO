// The skill bar: nine slots a row, four rows, kept by the server with the character. The slots of the
// shown row have a key each (F1 to F9 unless the player chose others in Options; client/keys.mjs);
// skills and items are dragged onto it from the Skill Tree and the inventory.
import { shortKey } from "../keys.mjs"
import { hotkeyCount } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { readDrag, startDrag } from "./drag.mjs"
import { attachTooltip } from "./tooltip.mjs"

const perRow = 9
const rows = 4

export function createSkillbar({ state, locale, assets, session, keys, onUse }) {
  // The key of a slot of the shown row, as it is written on the slot ("" when it has none).
  const keyOfSlot = index => keys?.get(`slot${index + 1}`) ?? `F${index + 1}`
  let row = 0
  const slots = Array.from({ length: perRow }, (_, index) => {
    const node = el("button", { class: "slot", type: "button", dataset: { slot: index } })
    node.addEventListener("click", () => use(index))
    node.addEventListener("contextmenu", event => {
      event.preventDefault()
      assign(row * perRow + index, undefined)
    })
    node.addEventListener("dragover", event => {
      if (!readDrag(event)) return
      event.preventDefault()
      node.classList.add("drop-target")
    })
    node.addEventListener("dragleave", () => node.classList.remove("drop-target"))
    node.addEventListener("drop", event => {
      node.classList.remove("drop-target")
      const dragged = readDrag(event)
      if (!dragged) return
      event.preventDefault()
      if (dragged.kind === "skill") assign(row * perRow + index, { skill: true, id: dragged.id, count: dragged.level })
      else if (dragged.kind === "item") assign(row * perRow + index, { skill: false, id: dragged.id, count: 0 })
      else if (dragged.kind === "hotkey" && dragged.slot !== row * perRow + index) {
        // Moving a slot along the bar swaps the two.
        const target = row * perRow + index
        const moved = state.hotkeys[dragged.slot]
        assign(dragged.slot, state.hotkeys[target] ?? undefined)
        assign(target, moved ?? undefined)
      }
    })
    node.draggable = true
    node.addEventListener("dragstart", event => {
      const key = state.hotkeys[row * perRow + index]
      if (!key) return event.preventDefault()
      startDrag(event, { kind: "hotkey", slot: row * perRow + index })
    })
    attachTooltip(node, () => tip(row * perRow + index))
    return node
  })
  const rowLabel = el("span", { textContent: "1" })
  const rowButton = el("button", {
    class: "icon-btn", type: "button", textContent: "▲", title: ui.skillbar.nextRow, "aria-label": ui.skillbar.nextRow,
    onClick: () => setRow((row + 1) % rows),
  })
  const root = el("section", { class: "skillbar panel", "aria-label": ui.skillbar.label },
    el("div", { class: "slots" }, ...slots),
    el("div", { class: "rows" }, rowButton, rowLabel))

  function setRow(value) {
    row = value
    rowLabel.textContent = String(row + 1)
    rowButton.title = `${ui.skillbar.nextRow} (${ui.skillbar.row(((row + 1) % rows) + 1)})`
    render()
  }

  function assign(slot, key) {
    if (slot < 0 || slot >= hotkeyCount) return
    state.setHotkey(slot, key)
    session.setHotkey(0, slot, key ?? {})
  }

  function tip(slot) {
    const key = state.hotkeys[slot]
    if (!key) return el("p", { textContent: ui.skillbar.empty })
    const name = key.skill ? locale.skill(key.id).name : locale.item(key.id).name
    return el("div", {}, el("h4", { textContent: name }), el("p", { class: "muted", textContent: ui.skillbar.clear }))
  }

  async function render() {
    const keys = slots.map((_, index) => state.hotkeys[row * perRow + index])
    await locale.prepareItems(keys.filter(key => key && !key.skill).map(key => key.id))
    slots.forEach((node, index) => {
      const key = keys[index]
      const label = el("span", { class: "key", textContent: shortKey(keyOfSlot(index)) })
      if (!key) return node.replaceChildren(label)
      const info = key.skill ? locale.skill(key.id) : locale.item(key.id)
      const count = key.skill ? undefined : [...state.items.values()].filter(item => item.id === key.id).reduce((sum, item) => sum + item.count, 0)
      node.replaceChildren(...[label, icon(assets, info.icon), count !== undefined && el("span", { class: "count", textContent: String(count) })].filter(Boolean))
      node.setAttribute("aria-label", keyOfSlot(index) ? `${keyOfSlot(index)}: ${info.name}` : info.name)
      node.style.opacity = count === 0 ? "0.45" : ""
    })
  }

  function use(index) {
    const key = state.hotkeys[row * perRow + index]
    if (!key) return
    slots[index].classList.remove("used")
    void slots[index].offsetWidth
    slots[index].classList.add("used")
    onUse(key)
  }

  addEventListener("keydown", event => {
    if (event.target instanceof HTMLInputElement || root.closest("[hidden]")) return
    const action = keys ? keys.actionFor(event) : /^F[1-9]$/.test(event.key) ? `slot${event.key.slice(1)}` : undefined
    const slot = /^slot([1-9])$/.exec(action ?? "")
    if (slot) {
      event.preventDefault()
      use(Number(slot[1]) - 1)
    } else if (action === "nextRow") {
      event.preventDefault()
      setRow((row + 1) % rows)
    }
  })
  keys?.onChange(() => render())

  state.on("hotkeys", render)
  state.on("inventory", render)
  setRow(0)
  return { root, render }
}
