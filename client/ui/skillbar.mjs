// The skill bar: nine slots a row, up to four rows shown at once (default 2 rows, expandable 1–4 with the
// bar button or F12, just like Ragnarok Online's hotkey bar). Kept by the server with the character.
//
// Row 1 defaults to F1–F9, Row 2 to 1–9, and Rows 3–4 are bindable in Options -> Keys (client/keys.mjs).
// A skill or an item gets onto any visible slot by dragging from the Skill Tree or Inventory, by "To the
// skill bar", or by pressing a slot's key while the pointer is on a skill in the Skill Tree.
//
// The bar stays in its theme's place until dragged by its grip; double-click the grip to reset.
import { preferences as localStorage } from "../preferences.mjs"
import { shortKey } from "../keys.mjs"
import { hotkeyCount } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { readDrag, startDrag } from "./drag.mjs"
import { openMenu } from "./menu.mjs"
import { attachTooltip } from "./tooltip.mjs"

const perRow = 9
const totalRows = 4
const placeKey = "bifrost.skillbar"
const rowsKey = "bifrost.skillbar.rows"

function readVisibleRows() {
  try {
    const value = Number(localStorage.getItem(rowsKey))
    if (value >= 1 && value <= totalRows) return value
  } catch { /* private mode */ }
  return 2
}

// `pointedSkill()` gives the learned skill the pointer is on in the Skill Tree, if any; `onNotice(text)`
// tells the player what was done.
export function createSkillbar({ state, locale, assets, session, keys, onUse, pointedSkill = (..._) => undefined, onNotice = (..._) => {} }) {
  const keyOfSlot = slot => keys?.get(`slot${slot + 1}`) ?? (slot < 9 ? `F${slot + 1}` : slot < 18 ? String(slot - 8) : "")
  // When collapsed to 1 row, `activeRow` lets the player cycle rows 1..4; when 2..4 rows are shown,
  // rows 0..visibleRows-1 are displayed stacked from top to bottom.
  let activeRow = 0
  let visibleRows = readVisibleRows()
  let renderSeq = 0

  const slotIndexAt = (rowIndex, colIndex) => (visibleRows === 1 ? activeRow : rowIndex) * perRow + colIndex

  const rowNodes = []
  const slotGrid = []
  for (let r = 0; r < totalRows; r++) {
    const rowSlots = []
    for (let c = 0; c < perRow; c++) {
      const node = el("button", { class: "slot", type: "button", dataset: { row: r, slot: c } })
      node.addEventListener("click", () => use(slotIndexAt(r, c)))
      node.addEventListener("contextmenu", event => {
        event.preventDefault()
        const slot = slotIndexAt(r, c)
        const key = state.hotkeys[slot]
        const known = key?.skill ? state.skills.get(key.id) : undefined
        // Multi-level skills open a compact level-picker + clear menu so touch and trackpad players
        // can cast lower levels (e.g. Lv.1 Storm Gust or Fire Wall) without a mouse scroll wheel.
        if (key?.skill && known?.level > 1) {
          const current = key.count > 0 ? Math.min(key.count, known.level) : known.level
          const skillName = locale.skill(key.id)?.name ?? `Skill ${key.id}`
          const items = [
            {
              label: `Max (Lv. ${known.level})${key.count === 0 ? " ✓" : ""}`,
              action: () => assign(slot, { skill: true, id: key.id, count: 0 }),
            },
            ...Array.from({ length: known.level - 1 }, (_, idx) => {
              const lv = known.level - 1 - idx
              return {
                label: `Cast at Lv. ${lv}${key.count > 0 && current === lv ? " ✓" : ""}`,
                action: () => assign(slot, { skill: true, id: key.id, count: lv }),
              }
            }),
            { label: "Clear slot", danger: true, action: () => assign(slot, undefined) },
          ]
          openMenu(event.clientX, event.clientY, items, skillName)
          return
        }
        assign(slot, undefined)
      })
      // Mouse wheel on a skill slot adjusts its cast level (0 = always cast max learned level).
      node.addEventListener("wheel", event => {
        const slot = slotIndexAt(r, c)
        const key = state.hotkeys[slot]
        if (!key?.skill) return
        const known = state.skills.get(key.id)
        if (!known || known.level <= 1) return
        event.preventDefault()
        const current = key.count > 0 ? Math.min(key.count, known.level) : known.level
        const next = Math.max(1, Math.min(known.level, current + (event.deltaY < 0 ? 1 : -1)))
        assign(slot, { skill: true, id: key.id, count: next === known.level ? 0 : next })
      }, { passive: false })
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
        const target = slotIndexAt(r, c)
        // Store count: 0 for skills so leveling a skill upgrades its hotkey automatically.
        if (dragged.kind === "skill") assign(target, { skill: true, id: dragged.id, count: 0 })
        else if (dragged.kind === "item") assign(target, { skill: false, id: dragged.id, count: 0 })
        else if (dragged.kind === "hotkey" && dragged.slot !== target) {
          const moved = state.hotkeys[dragged.slot]
          assign(dragged.slot, state.hotkeys[target] ?? undefined)
          assign(target, moved ?? undefined)
        }
      })
      node.draggable = true
      node.addEventListener("dragstart", event => {
        const slot = slotIndexAt(r, c)
        if (!state.hotkeys[slot]) return event.preventDefault()
        startDrag(event, { kind: "hotkey", slot })
      })
      attachTooltip(node, () => tip(slotIndexAt(r, c)))
      rowSlots.push(node)
    }
    slotGrid.push(rowSlots)
    rowNodes.push(el("div", { class: "slots", dataset: { row: r, label: r + 1 } }, ...rowSlots))
  }

  const rowLabel = el("span", { class: "row-badge", textContent: String(visibleRows) })
  const expandButton = el("button", {
    class: "icon-btn row-expand", type: "button", textContent: "▼", title: ui.skillbar.toggleRows, "aria-label": ui.skillbar.toggleRows,
    onClick: () => setVisibleRows((visibleRows % totalRows) + 1),
  })
  const cycleButton = el("button", {
    class: "icon-btn row-cycle", type: "button", textContent: "▲", title: ui.skillbar.nextRow, "aria-label": ui.skillbar.nextRow,
    onClick: () => setActiveRow((activeRow + 1) % totalRows),
  })
  const grip = el("button", { class: "grip", type: "button", title: ui.skillbar.move, "aria-label": ui.skillbar.move }, el("i"), el("i"), el("i"))
  const stack = el("div", { class: "slot-rows" }, ...rowNodes)
  const root = el("section", { class: "skillbar panel", "aria-label": ui.skillbar.label },
    grip,
    stack,
    el("div", { class: "rows" }, expandButton, rowLabel, cycleButton))

  // ---- where the bar stands ----
  const placeKeyNow = () => (document.documentElement.dataset.skin === "on" || document.documentElement.dataset.theme === "night" ? `${placeKey}.original` : placeKey)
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
  if (globalThis.MutationObserver) {
    new MutationObserver(() => {
      spot = remembered()
      place(spot)
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin", "data-theme"] })
  }

  function applyRowLayout() {
    root.style.setProperty("--bar-rows", String(visibleRows))
    root.dataset.rows = String(visibleRows)
    rowNodes.forEach((node, index) => { node.hidden = index >= visibleRows })
    cycleButton.hidden = visibleRows > 1
    expandButton.textContent = visibleRows === totalRows ? "▲" : "▼"
    const toggleKey = keys?.get("toggleRows")
    expandButton.title = toggleKey ? `${ui.skillbar.toggleRows} (${toggleKey})` : ui.skillbar.toggleRows
    rowLabel.textContent = visibleRows === 1 ? String(activeRow + 1) : `${visibleRows}×`
    cycleButton.title = `${ui.skillbar.nextRow} (${ui.skillbar.row(((activeRow + 1) % totalRows) + 1)})`
    render()
    if (spot) place(spot)
  }

  localStorage.onRestore(() => {
    visibleRows = readVisibleRows()
    spot = remembered()
    if (!spot) { root.style.left = ""; root.style.top = "" }
    applyRowLayout()
  })

  function setVisibleRows(count) {
    visibleRows = Math.max(1, Math.min(totalRows, count))
    try { localStorage.setItem(rowsKey, String(visibleRows)) } catch { /* private mode */ }
    applyRowLayout()
  }

  function setActiveRow(value) {
    activeRow = ((value % totalRows) + totalRows) % totalRows
    applyRowLayout()
  }

  function assign(slot, key) {
    if (slot < 0 || slot >= hotkeyCount) return
    state.setHotkey(slot, key)
    session.setHotkey(0, slot, key ?? {})
  }

  // Puts a skill, or an item from the bag (`skill: false`), in the first free slot: the visible rows first, then the
  // remaining ones.
  function put({ id, name, skill = true }) {
    const visibleSlots = []
    for (let r = 0; r < visibleRows; r++) {
      for (let c = 0; c < perRow; c++) visibleSlots.push(slotIndexAt(r, c))
    }
    const order = [...visibleSlots, ...Array.from({ length: perRow * totalRows }, (_, i) => i).filter(i => !visibleSlots.includes(i))]
    const already = order.find(slot => state.hotkeys[slot] && Boolean(state.hotkeys[slot].skill) === skill && state.hotkeys[slot].id === id)
    const free = already ?? order.find(slot => !state.hotkeys[slot])
    if (free === undefined) {
      onNotice(ui.skillbar.full)
      return false
    }
    assign(free, { skill, id, count: 0 })
    const targetRow = Math.floor(free / perRow)
    if (visibleRows === 1 && targetRow !== activeRow) setActiveRow(targetRow)
    else if (visibleRows > 1 && targetRow >= visibleRows) setVisibleRows(targetRow + 1)
    flashSlot(free)
    const key = keyOfSlot(free)
    onNotice(key ? ui.skillbar.placedKey(name, (free % perRow) + 1, key) : ui.skillbar.placed(name, (free % perRow) + 1))
    return true
  }

  function flashSlot(slot) {
    const targetRow = Math.floor(slot / perRow)
    const col = slot % perRow
    const displayRow = visibleRows === 1 ? (targetRow === activeRow ? 0 : -1) : (targetRow < visibleRows ? targetRow : -1)
    if (displayRow < 0) return
    const node = slotGrid[displayRow][col]
    node.classList.remove("used")
    void node.offsetWidth
    node.classList.add("used")
  }

  function tip(slot) {
    const key = state.hotkeys[slot]
    if (!key) return el("p", { textContent: ui.skillbar.empty })
    const name = key.skill ? locale.skill(key.id).name : locale.item(key.id).name
    if (key.skill) {
      const known = state.skills.get(key.id)
      const lv = known ? (key.count > 0 ? Math.min(key.count, known.level) : known.level) : 0
      const levelNote = known && known.level > 1 ? `Lv. ${lv}/${known.level} (scroll to adjust)` : lv ? `Lv. ${lv}` : ""
      return el("div", {}, el("h4", { textContent: name }), levelNote ? el("p", { class: "muted", textContent: levelNote }) : null, el("p", { class: "muted", textContent: ui.skillbar.clear }))
    }
    return el("div", {}, el("h4", { textContent: name }), el("p", { class: "muted", textContent: ui.skillbar.clear }))
  }

  // The skills that may follow the last one while its combo window is open (ZC_COMBODELAY): their slots glow
  // until the window closes, so the next hit of the chain is pressed in time.
  let comboSkills = new Set()
  let comboTimer
  function showCombo(skills, delay) {
    clearTimeout(comboTimer)
    comboSkills = new Set(skills)
    render()
    if (!comboSkills.size) return
    comboTimer = setTimeout(() => {
      comboSkills = new Set()
      render()
    }, Math.max(200, delay))
  }

  async function render() {
    const seq = ++renderSeq
    const activeSlots = []
    for (let r = 0; r < visibleRows; r++) {
      for (let c = 0; c < perRow; c++) activeSlots.push({ r, c, slot: slotIndexAt(r, c) })
    }
    const itemIds = activeSlots.map(({ slot }) => state.hotkeys[slot]).filter(key => key && !key.skill).map(key => key.id)
    await locale.prepareItems(itemIds)
    if (seq !== renderSeq) return
    for (const { r, c, slot } of activeSlots) {
      const node = slotGrid[r][c]
      const key = state.hotkeys[slot]
      const bound = keyOfSlot(slot)
      const label = bound ? el("span", { class: "key", textContent: shortKey(bound) }) : null
      if (!key) {
        node.classList.remove("combo-ready")
        node.replaceChildren(...[label].filter(Boolean))
        node.style.opacity = ""
        node.removeAttribute("aria-label")
        continue
      }
      const info = key.skill ? locale.skill(key.id) : locale.item(key.id)
      let badge
      let dim = false
      let cdMask = null
      if (key.skill) {
        const known = state.skills.get(key.id)
        if (!known?.level) dim = true
        else if (key.count > 0 && key.count < known.level) badge = `Lv${key.count}`
        const cd = state.cooldowns?.get(key.id)
        const leftMs = cd ? cd.until - Date.now() : 0
        if (leftMs > 50) {
          const secs = leftMs >= 10000 ? `${Math.ceil(leftMs / 1000)}` : `${(leftMs / 1000).toFixed(1)}`
          cdMask = el("span", { class: "cd-mask", textContent: secs })
        }
      } else {
        const count = [...state.items.values()].filter(item => item.id === key.id).reduce((sum, item) => sum + item.count, 0)
        badge = String(count)
        dim = count === 0
      }
      node.classList.toggle("combo-ready", !!key.skill && comboSkills.has(key.id))
      node.replaceChildren(...[icon(assets, info.icon), label, badge !== undefined && el("span", { class: "count", textContent: badge }), cdMask].filter(Boolean))
      node.setAttribute("aria-label", bound ? `${bound}: ${info.name}` : info.name)
      node.style.opacity = dim ? "0.45" : ""
    }
  }

  let cdTimer
  function watchCooldowns() {
    clearInterval(cdTimer)
    const now = Date.now()
    for (const [id, cd] of state.cooldowns ?? []) {
      if (cd.until <= now) state.cooldowns.delete(id)
    }
    render()
    if (!state.cooldowns?.size) return
    cdTimer = setInterval(() => {
      const t = Date.now()
      for (const [id, cd] of state.cooldowns) {
        if (cd.until <= t) state.cooldowns.delete(id)
      }
      render()
      if (!state.cooldowns.size) clearInterval(cdTimer)
    }, 120)
  }

  function use(slot) {
    const key = state.hotkeys[slot]
    if (!key) return
    flashSlot(slot)
    onUse(key)
  }

  addEventListener("keydown", event => {
    if (event.defaultPrevented || state.npc?.menu) return
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || root.closest("[hidden]")) return
    const action = keys ? keys.actionFor(event) : /^F[1-9]$/.test(event.key) ? `slot${event.key.slice(1)}` : event.key === "F12" ? "toggleRows" : undefined
    const slotMatch = /^slot([1-9]|[12]\d|3[0-6])$/.exec(action ?? "")
    if (slotMatch) {
      event.preventDefault()
      const num = Number(slotMatch[1]) - 1
      // When collapsed to 1 row, slot1..slot9 act on the currently cycled row; otherwise every slot1..slot36
      // maps directly to its own row so all visible rows work simultaneously.
      const slot = visibleRows === 1 && num < perRow ? activeRow * perRow + num : num
      const skill = pointedSkill()
      if (skill) {
        assign(slot, { skill: true, id: skill.id, count: 0 })
        flashSlot(slot)
      } else use(slot)
    } else if (action === "toggleRows") {
      event.preventDefault()
      setVisibleRows((visibleRows % totalRows) + 1)
    } else if (action === "nextRow") {
      event.preventDefault()
      if (visibleRows > 1) setVisibleRows((visibleRows % totalRows) + 1)
      else setActiveRow((activeRow + 1) % totalRows)
    }
  })
  keys?.onChange(() => applyRowLayout())

  state.on("hotkeys", render)
  state.on("inventory", render)
  state.on("skills", render)
  state.on("cooldowns", watchCooldowns)
  applyRowLayout()
  queueMicrotask(() => requestAnimationFrame(() => place(spot)))
  return { root, render, put, showCombo }
}
