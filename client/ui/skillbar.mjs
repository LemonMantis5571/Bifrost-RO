// The skill bar: nine slots a row, four rows, kept by the server with the character. The slots of the
// shown row have a key each (F1 to F9 unless the player chose others in Options; client/keys.mjs).
//
// A skill or an item gets onto it in three ways: dragged from the Skill Tree or the inventory; put there
// by the Skill Tree's "To the skill bar" (the first free slot); or by pressing a slot's key while the
// pointer is on a skill in the Skill Tree, which puts the skill in that slot.
//
// The bar stands at the bottom of the screen until the player drags it somewhere else by its grip; the
// browser remembers where. A double-click on the grip puts it back.
import { shortKey } from "../keys.mjs"
import { hotkeyCount } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { readDrag, startDrag } from "./drag.mjs"
import { attachTooltip } from "./tooltip.mjs"

const perRow = 9
const rows = 4
const placeKey = "bifrost.skillbar"

// `pointedSkill()` gives the learned skill the pointer is on in the Skill Tree, if any; `onNotice(text)`
// tells the player what was done.
export function createSkillbar({ state, locale, assets, session, keys, onUse, pointedSkill = () => undefined, onNotice = () => {} }) {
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
  const grip = el("button", { class: "grip", type: "button", title: ui.skillbar.move, "aria-label": ui.skillbar.move }, el("i"), el("i"), el("i"))
  const root = el("section", { class: "skillbar panel", "aria-label": ui.skillbar.label },
    grip,
    el("div", { class: "slots" }, ...slots),
    el("div", { class: "rows" }, rowButton, rowLabel))

  // ---- where the bar stands ----
  // Its own place is the bottom of the screen (the style sheet's). A place the player dragged it to is
  // kept as the middle of its top edge, as shares of the screen, so that it holds on a screen of another size.
  // The original look lays the screen out as the game does, so the bar has a place of its own in it.
  const placeKeyNow = () => (document.documentElement.dataset.skin === "on" ? `${placeKey}.original` : placeKey)
  const remembered = () => {
    try { return JSON.parse(localStorage.getItem(placeKeyNow()) ?? "null") } catch { return null }
  }
  function place(spot) {
    if (!spot) {
      root.classList.remove("moved")
      root.style.left = root.style.top = ""
      return
    }
    root.classList.add("moved")
    const width = root.offsetWidth || 480
    const height = root.offsetHeight || 60
    const left = Math.max(4, Math.min(innerWidth - width - 4, spot.x * innerWidth - width / 2))
    const top = Math.max(4, Math.min(innerHeight - height - 4, spot.y * innerHeight))
    root.style.left = `${left}px`
    root.style.top = `${top}px`
  }
  let spot = remembered()
  grip.addEventListener("pointerdown", event => {
    if (event.button !== 0) return
    event.preventDefault()
    const box = root.getBoundingClientRect()
    const offsetX = event.clientX - box.left
    const offsetY = event.clientY - box.top
    grip.setPointerCapture(event.pointerId)
    const move = moved => {
      spot = { x: (moved.clientX - offsetX + box.width / 2) / innerWidth, y: (moved.clientY - offsetY) / innerHeight }
      place(spot)
    }
    const stop = () => {
      grip.removeEventListener("pointermove", move)
      grip.removeEventListener("pointerup", stop)
      try { localStorage.setItem(placeKeyNow(), JSON.stringify(spot)) } catch { /* private mode */ }
    }
    grip.addEventListener("pointermove", move)
    grip.addEventListener("pointerup", stop)
  })
  grip.addEventListener("dblclick", () => {
    spot = null
    try { localStorage.removeItem(placeKeyNow()) } catch { /* private mode */ }
    place(spot)
  })
  addEventListener("resize", () => place(spot))
  // When the look changes, the bar goes to the place it has in the new one.
  if (globalThis.MutationObserver) {
    new MutationObserver(() => {
      spot = remembered()
      place(spot)
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] })
  }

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

  // Puts a skill in the first free slot, the shown row first. Says where it went; false when the bar is full.
  function put(skill) {
    const order = [...Array.from({ length: perRow }, (_, index) => row * perRow + index), ...Array.from({ length: perRow * rows }, (_, index) => index)]
    const already = order.find(slot => state.hotkeys[slot]?.skill && state.hotkeys[slot].id === skill.id)
    const free = already ?? order.find(slot => !state.hotkeys[slot])
    if (free === undefined) {
      onNotice(ui.skillbar.full)
      return false
    }
    assign(free, { skill: true, id: skill.id, count: skill.level })
    if (Math.floor(free / perRow) !== row) setRow(Math.floor(free / perRow))
    flash(free % perRow)
    const key = keyOfSlot(free % perRow)
    onNotice(key ? ui.skillbar.placedKey(skill.name, free % perRow + 1, key) : ui.skillbar.placed(skill.name, free % perRow + 1))
    return true
  }

  function flash(index) {
    slots[index].classList.remove("used")
    void slots[index].offsetWidth
    slots[index].classList.add("used")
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
    flash(index)
    onUse(key)
  }

  addEventListener("keydown", event => {
    if (event.target instanceof HTMLInputElement || root.closest("[hidden]")) return
    const action = keys ? keys.actionFor(event) : /^F[1-9]$/.test(event.key) ? `slot${event.key.slice(1)}` : undefined
    const slot = /^slot([1-9])$/.exec(action ?? "")
    if (slot) {
      event.preventDefault()
      const index = Number(slot[1]) - 1
      // With the pointer on a skill in the Skill Tree, the key gives the skill that slot.
      const skill = pointedSkill()
      if (skill) {
        assign(row * perRow + index, { skill: true, id: skill.id, count: skill.level })
        flash(index)
      } else use(index)
    } else if (action === "nextRow") {
      event.preventDefault()
      setRow((row + 1) % rows)
    }
  })
  keys?.onChange(() => render())

  state.on("hotkeys", render)
  state.on("inventory", render)
  setRow(0)
  // The bar is measured once it is on the page, so its remembered place is set then.
  queueMicrotask(() => requestAnimationFrame(() => place(spot)))
  return { root, render, put }
}
