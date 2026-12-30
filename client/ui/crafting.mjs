// Rich crafting modal for Arrow Crafting (0x01ad) and Blacksmith Forging / Alchemist Pharmacy (0x018d):
// displays item icons, live bag stock counts, and optional batch crafting (Craft x1 / x5 / x10 / All)
// instead of clicking the skill repeatedly as in the original client.
import { bagCount } from "../homunculus-ai.mjs"
import { nothingChosen } from "../protocol.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { createWindow } from "./window.mjs"

export { bagCount }

export function createCrafting({ state, locale, assets, session, onNotice }) {
  const body = el("div", { class: "craft-window" })
  const win = createWindow({
    name: "crafting", title: ui.crafting.choose,
    x: Math.max(20, Math.round(innerWidth / 2 - 200)), y: 120, width: 400, content: body,
    onClose: () => {
      stopBatch()
      const unanswered = current && !current.answered && state.map === current.map
      if (unanswered && current.mode === "arrow") session.craftArrows(nothingChosen.item)
      else if (unanswered) session.makeItem(nothingChosen.item)
      current = undefined
    },
  })

  // { mode: "arrow" | "make", entries: [...], map: string, answered: whether the server got a choice from this list }
  let current
  let batchTimer
  let batchRemaining = 0
  let activeEntry

  function stopBatch(message) {
    clearTimeout(batchTimer)
    batchTimer = undefined
    batchRemaining = 0
    activeEntry = undefined
    if (message) onNotice?.(message)
    render()
  }

  function stepBatch() {
    if (!current || !activeEntry || batchRemaining <= 0 || state.map !== current.map) {
      return stopBatch()
    }
    if (current.mode === "arrow") {
      // Nothing is sent here, so the list stays unanswered.
      if (bagCount(state.items, activeEntry.itemId) <= 0) return stopBatch("Out of crafting materials.")
      session.craftArrows(activeEntry.itemId)
    } else {
      session.makeItem(activeEntry.itemId, activeEntry.materials)
    }
    current.answered = true
    batchRemaining--
    render()
    if (batchRemaining > 0) {
      batchTimer = setTimeout(stepBatch, 550)
    } else {
      activeEntry = undefined
      render()
    }
  }

  function startCraft(entry, times) {
    stopBatch()
    activeEntry = entry
    batchRemaining = Math.max(1, times)
    stepBatch()
  }

  async function openList(mode, entries) {
    stopBatch()
    current = { mode, entries, map: state.map }
    win.setTitle(mode === "arrow" ? "Arrow Crafting" : ui.crafting.choose)
    const ids = entries.flatMap(entry => [entry.itemId, ...(entry.materials ?? []).filter(Boolean)])
    await locale.prepareItems(ids).catch(() => {})
    win.open()
    render()
  }

  function render() {
    if (!win.isOpen || !current) return
    const { mode, entries } = current
    const status = batchRemaining > 0
      ? el("div", { class: "craft-batch-bar" },
        el("span", { textContent: `Crafting... ${batchRemaining} left` }),
        el("button", { type: "button", class: "btn small danger", textContent: "Stop", onClick: () => stopBatch("Crafting stopped.") }))
      : null

    const rows = entries.map(entry => {
      const info = locale.item(entry.itemId)
      const stock = mode === "arrow" ? bagCount(state.items, entry.itemId) : undefined
      const mats = (entry.materials ?? []).filter(Boolean).map(id => `${locale.item(id).name} (${bagCount(state.items, id)})`)
      const maxBatch = mode === "arrow" ? Math.max(1, stock || 1) : 10
      const iconNode = info?.icon ? icon(assets, info.icon, "craft-icon") : el("span", { class: "craft-icon" })
      return el("div", { class: "craft-row" },
        iconNode,
        el("div", { class: "craft-meta" },
          el("strong", { textContent: info?.name || `Item #${entry.itemId}` }),
          mode === "arrow"
            ? el("span", { class: "faint", textContent: `In bag: ${stock}` })
            : mats.length ? el("span", { class: "faint", textContent: mats.join(" · ") }) : null),
        el("div", { class: "craft-btns" },
          el("button", {
            type: "button", class: "btn small primary", textContent: "Craft",
            disabled: batchRemaining > 0,
            onClick: () => startCraft(entry, 1),
          }),
          maxBatch > 1 ? el("button", {
            type: "button", class: "btn small", textContent: mode === "arrow" && stock <= 10 ? `\u00d7${stock}` : "\u00d75",
            disabled: batchRemaining > 0,
            onClick: () => startCraft(entry, mode === "arrow" ? Math.min(5, stock) : 5),
          }) : null))
    })

    body.replaceChildren(
      status,
      el("div", { class: "craft-list scroll" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: "No craftable items available." })])),
    )
  }

  state.on("inventory", () => { if (win.isOpen && current) render() })
  state.on("map", () => { if (current && state.map !== current.map) { stopBatch(); win.close() } })

  return Object.assign(win, {
    openArrowMaterials: itemIds => openList("arrow", itemIds.map(itemId => ({ itemId }))),
    openRecipes: items => openList("make", items),
    stopBatch,
  })
}
