// The Storage window: what is in the storage that is open, a tab for each of the account's storages, a
// search box, the order to show the items in, and the button that tidies all the storages.
//
// Taking and storing are decided by main.mjs (they ask how many); this window shows and passes on.
import { preferences as localStorage } from "../preferences.mjs"
import { inOrder, storageNumber } from "../storage-tidy.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { readDrag } from "./drag.mjs"
import { itemSlot } from "./inventory.mjs"
import { createWindow } from "./window.mjs"

const orderKey = "bifrost.storage.order"
// How long to wait for the server to open the storage a tab asked for.
const patience = 5000

export function createStorage({ state, locale, assets, session, onTake, onStore, onTidy, onInspect, onNotice = () => {} }) {
  let order = "stored"
  try {
    order = localStorage.getItem(orderKey) ?? order
  } catch {
    // Private browsing without storage: the order lasts for this visit.
  }
  localStorage.onRestore(() => { order = localStorage.getItem(orderKey) ?? "stored"; if (win.isOpen) render() })
  let query = ""
  // The storage a tab asked for and the server has not opened yet.
  let awaited
  let awaitTimer
  let busy = ""
  let drawing

  const count = el("span", { class: "storage-count" })
  const grid = el("div", { class: "item-grid storage-grid", role: "list" })
  const note = el("p", { class: "storage-note", role: "status", hidden: true })
  const search = el("input", { type: "search", placeholder: ui.storage.search, "aria-label": ui.storage.search, autocomplete: "off" })
  search.addEventListener("input", () => {
    query = search.value.trim().toLowerCase()
    render()
  })
  search.addEventListener("keydown", event => event.stopPropagation())
  const sort = el("select", { "aria-label": ui.storage.order },
    ...Object.entries(ui.storage.orders).map(([key, label]) => el("option", { value: key, textContent: label })))
  sort.value = order in ui.storage.orders ? order : "stored"
  sort.addEventListener("change", () => {
    order = sort.value
    try {
      localStorage.setItem(orderKey, order)
    } catch {
      // See above.
    }
    render()
  })

  const tabs = el("div", { class: "tabs storage-tabs", role: "tablist", "aria-label": ui.storage.tabs, hidden: locale.storages < 2 },
    ...Array.from({ length: locale.storages }, (_, index) => el("button", {
      type: "button", role: "tab", textContent: String(index + 1), "aria-label": ui.storage.number(index + 1), title: ui.storage.number(index + 1),
      dataset: { number: index + 1 }, onClick: () => switchTo(index + 1),
    })))
  const tidy = el("button", { type: "button", class: "btn small", textContent: ui.storage.tidy, title: ui.storage.tidyHint, hidden: locale.storages < 2, onClick: () => onTidy() })
  const footer = el("div", { class: "storage-foot" }, el("span", { class: "faint", textContent: ui.storage.hint }), tidy)

  const content = el("div", { class: "storage-window" }, tabs, el("div", { class: "storage-tools" }, search, sort, count), note, grid)
  const win = createWindow({
    name: "storage", title: ui.windows.storage, x: Math.max(20, innerWidth - 420), y: 300, width: 396, content, footer,
    // Closing the window closes the storage on the server too.
    onClose: () => {
      clearTimeout(awaitTimer)
      awaited = undefined
      if (state.storage) session.storageClose()
    },
    canClose: () => !busy,
  })

  // The guild's storage has no number: it is not one of the account's storages and has no tab of its own.
  const current = () => (state.storage ? (state.storage.guild ? undefined : storageNumber(state.storage.name)) : awaited)

  function switchTo(number) {
    if (busy || number === current()) return
    awaited = number
    clearTimeout(awaitTimer)
    // A storage only opens in a town; when the server says no, nothing arrives and the window goes.
    awaitTimer = setTimeout(() => {
      if (awaited === undefined) return
      awaited = undefined
      if (!state.storage) {
        onNotice(ui.storage.refused(number))
        win.close()
      }
    }, patience)
    if (state.storage) session.storageClose()
    session.storageOpen(number)
    render()
  }

  async function render() {
    const storage = state.storage
    const token = (drawing = Symbol())
    const number = current()
    for (const button of tabs.children) button.setAttribute("aria-selected", String(Number(button.dataset.number) === number))
    tidy.textContent = busy ? ui.storage.stop : ui.storage.tidy
    const guild = Boolean(storage?.guild)
    tabs.hidden = guild || locale.storages < 2
    tidy.hidden = guild || locale.storages < 2
    content.classList.toggle("busy", Boolean(busy))
    note.hidden = !busy && storage?.ready !== false && Boolean(storage)
    note.textContent = busy || (storage ? ui.storage.reading : ui.storage.opening(number ?? 1))
    if (!storage) {
      win.setTitle(ui.windows.storage)
      count.textContent = ""
      grid.replaceChildren()
      return
    }
    win.setTitle(guild ? ui.storage.guild : locale.storages > 1 ? ui.storage.number(number) : ui.windows.storage)
    count.textContent = ui.storage.count(storage.count, storage.max)
    const items = [...storage.items.values()]
    const ids = items.flatMap(item => [item.id, ...(item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)])
    await locale.prepareItems(ids)
    if (token !== drawing) return
    const infoOf = id => locale.item(id)
    const visible = inOrder(items.filter(item => !query || infoOf(item.id).name.toLowerCase().includes(query)), order, infoOf)
    grid.replaceChildren(...(visible.length
      ? visible.map(item => itemSlot({ item, info: infoOf(item.id), assets, locale, drag: "stored", onActivate: stored => !busy && onTake(stored), onInspect }))
      : [el("p", { class: "empty-note", style: { gridColumn: "1 / -1" }, textContent: items.length ? ui.storage.noMatch : ui.storage.empty })]))
  }

  // An item dragged over from the bag is stored.
  win.root.addEventListener("dragover", event => {
    if (readDrag(event)?.kind === "item") event.preventDefault()
  })
  win.root.addEventListener("drop", event => {
    const payload = readDrag(event)
    if (payload?.kind !== "item" || busy) return
    event.preventDefault()
    onStore(payload.index)
  })

  state.on("storage", () => {
    if (state.storage) {
      if (awaited !== undefined && !state.storage.guild && storageNumber(state.storage.name) === awaited) {
        awaited = undefined
        clearTimeout(awaitTimer)
      }
      win.open()
      render()
    } else if (awaited !== undefined || busy) {
      render() // between two storages: the window stays and says which one is coming
    } else {
      win.close()
    }
  })

  return Object.assign(win, {
    // While the storages are being tidied the window shows how far it is and takes no other orders.
    setBusy(text) {
      busy = text
      render()
    },
    // Shows one of the storages, as its tab does.
    show: switchTo,
  })
}
