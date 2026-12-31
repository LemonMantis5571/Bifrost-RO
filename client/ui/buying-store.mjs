// Buying stores and the Universal Catalog / Search Store window, matching rAthena's buyingstore.cpp
// and searchstore.cpp (PACKETVER 20220406). A player with Open Buying Store picks stackable items they
// already carry, sets a Zeny budget, and opens a sign overhead; others click the sign to sell into it.
// Using a Universal Catalog Silver / Gold opens the Search Store window to locate vending or buying stores.
import { nonStackableKinds } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { itemDisplayName, itemTooltip } from "./inventory.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

const highestPrice = 99990000
const money = zeny => ui.shop.price(zeny)
const cardIds = item => (item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)

function ware({ info, item, locale, assets, sub, extra, onInspect }) {
  const row = el("div", { class: "ware" },
    icon(assets, info.icon),
    el("div", { style: { minWidth: 0 } },
      el("div", { class: "name", textContent: itemDisplayName(info, item) }),
      sub ? el("div", { class: "sub", textContent: sub }) : null),
    extra)
  row.addEventListener("contextmenu", event => {
    event.preventDefault()
    onInspect?.(info, item)
  })
  attachTooltip(row, () => itemTooltip(info, item, locale, assets))
  return row
}

function numberInput(value, max, label, min = 1) {
  const input = el("input", { class: "input num", type: "number", min, max, value, "aria-label": label })
  input.addEventListener("keydown", event => event.stopPropagation())
  return input
}

// The player's own Buying Store: setup after using Open Buying Store (ALL_BUYING_STORE), then open view.
export function createBuyingStore({ state, locale, assets, session, onInspect }) {
  const words = ui.buying
  const content = el("div", { class: "vending-window buying-window" })
  const footer = el("div", { class: "vending-foot" })
  // Item id -> { amount, price }.
  let picks = new Map()
  let title = ""
  let zenyLimit = 0
  let drawing
  const win = createWindow({
    name: "buying", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 260)), y: 120, width: 520, content, footer,
    onOpen: () => render(),
    onClose: () => {
      if (state.buying?.phase !== "setup") return
      session.buyingStoreCancel()
      state.stopBuying()
    },
  })

  async function render() {
    const shop = state.buying
    if (!shop || !win.isOpen) return
    const token = (drawing = Symbol())
    hideTooltip()
    if (shop.phase === "setup") {
      // rAthena requires carrying at least one stackable, identified, unequipped item of each type you want to buy.
      const byId = new Map()
      for (const item of state.items.values()) {
        if (item.equipped || !item.identified || nonStackableKinds.has(item.kind)) continue
        const existing = byId.get(item.id)
        if (!existing) byId.set(item.id, { ...item })
        else existing.count += item.count
      }
      const items = [...byId.values()].sort((a, b) => a.id - b.id)
      for (const id of picks.keys()) if (!byId.has(id)) picks.delete(id)
      await locale.prepareItems(items.map(item => item.id))
      if (token !== drawing) return
      win.setTitle(words.title)
      const nameInput = el("input", { class: "input", maxLength: 79, value: title, placeholder: words.name, "aria-label": words.name, autocomplete: "off", spellcheck: false })
      nameInput.addEventListener("keydown", event => event.stopPropagation())
      nameInput.addEventListener("input", () => { title = nameInput.value })
      const limitInput = numberInput(zenyLimit || Math.min(state.self.zeny, highestPrice), Math.min(state.self.zeny || highestPrice, highestPrice), words.zenyLimit, 1)
      limitInput.addEventListener("input", () => {
        zenyLimit = Math.max(0, Math.min(state.self.zeny, Math.floor(Number(limitInput.value)) || 0))
        ready.disabled = !canOpen()
      })
      if (!zenyLimit && state.self.zeny > 0) zenyLimit = Math.min(state.self.zeny, highestPrice)
      const canOpen = () => picks.size > 0 && zenyLimit > 0 && zenyLimit <= state.self.zeny && [...picks.values()].every(pick => pick.price > 0 && pick.amount > 0)
      const ready = el("button", {
        class: "btn primary", type: "button", textContent: words.open, disabled: !canOpen(),
        onClick: () => {
          const shopName = title.trim()
          if (!shopName) return nameInput.focus()
          if (!canOpen()) return
          state.openingBuyingShop(shopName)
          session.buyingStoreOpen(shopName, zenyLimit, [...picks].map(([id, pick]) => ({ id, ...pick })))
        },
      })
      const rows = items.map(item => {
        const pick = picks.get(item.id)
        const chosen = el("input", { type: "checkbox", checked: Boolean(pick), disabled: !pick && picks.size >= shop.slots, "aria-label": words.buy })
        const amount = numberInput(pick?.amount ?? 1, 9999, words.amount)
        const price = numberInput(pick?.price ?? "", highestPrice, words.price)
        price.placeholder = words.price
        const update = () => {
          if (chosen.checked) {
            picks.set(item.id, {
              amount: Math.max(1, Math.min(9999, Math.floor(Number(amount.value)) || 1)),
              price: Math.max(0, Math.min(highestPrice, Math.floor(Number(price.value)) || 0)),
            })
          } else picks.delete(item.id)
          ready.disabled = !canOpen()
        }
        chosen.addEventListener("change", () => { update(); render() })
        amount.addEventListener("change", update)
        price.addEventListener("change", update)
        price.addEventListener("input", () => {
          if (!chosen.checked && price.value && picks.size < shop.slots) chosen.checked = true
          update()
        })
        return ware({ info: locale.item(item.id), item, locale, assets, onInspect, sub: words.inBag(item.count), extra: el("div", { class: "vending-pick" }, chosen, amount, price) })
      })
      content.replaceChildren(
        el("div", { class: "buying-fields" },
          el("label", { class: "field" }, el("span", { textContent: words.name }), nameInput),
          el("label", { class: "field" }, el("span", { textContent: words.zenyLimit }), limitInput)),
        el("p", { class: "muted small", textContent: words.setupHint(shop.slots) }),
        el("div", { class: "list vending-list" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: words.nothing })])))
      footer.replaceChildren(el("span", { class: "faint", textContent: words.count(picks.size, shop.slots) }),
        el("button", { class: "btn", type: "button", textContent: ui.dialog.cancel, onClick: () => win.close() }), ready)
      return
    }
    await locale.prepareItems([...shop.items, ...shop.purchases].map(item => item.id))
    if (token !== drawing) return
    win.setTitle(shop.title ? `${words.title} · ${shop.title}` : words.title)
    content.replaceChildren(
      el("h4", { textContent: words.wanted }),
      el("div", { class: "list vending-list" }, ...shop.items.map(item => ware({
        info: locale.item(item.id), item, locale, assets, onInspect,
        sub: words.remaining(item.count), extra: el("span", { class: "price", textContent: money(item.price) }),
      }))),
      el("h4", { textContent: words.bought }),
      shop.purchases.length
        ? el("ul", { class: "vending-sales" }, ...shop.purchases.map(p => el("li", { textContent: words.buyLine(locale.item(p.id).name, p.amount, money(p.zeny)) })))
        : el("p", { class: "muted small", textContent: words.noPurchases }))
    footer.replaceChildren(
      el("span", { class: "faint", textContent: words.budgetLeft(money(shop.zenyLimit)) }),
      el("button", { class: "btn danger", type: "button", textContent: words.close, onClick: () => { session.buyingStoreClose(); state.stopBuying() } }))
  }

  state.on("buying", detail => {
    if (detail?.type === "setup") {
      picks = new Map()
      title = ""
      zenyLimit = 0
      win.open()
    }
    if (detail?.type === "opened") win.open()
    if (!state.buying) {
      win.close()
      return
    }
    render()
  })
  state.on("inventory", () => { if (state.buying?.phase === "setup") render() })
  return win
}

// Another player's Buying Store: shows wanted items alongside what this character carries and lets them sell.
export function createBuyingBrowser({ state, locale, assets, session, onInspect }) {
  const words = ui.buying
  const content = el("div", { class: "vending-window buying-window" })
  const total = el("span", { class: "vending-total" })
  const sell = el("button", { class: "btn primary", type: "button", textContent: words.sell })
  const footer = el("div", { class: "vending-foot" }, total, el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() }), sell)
  // Item id -> quantity to sell.
  let basket = new Map()
  let drawing
  const win = createWindow({
    name: "buyingbrowse", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 240)), y: 140, width: 480, content, footer,
    onClose: () => state.stopBuyingBrowsing(),
  })

  function bagMatch(itemId) {
    return [...state.items.values()].find(item => item.id === itemId && !item.equipped && item.identified)
  }

  const earnTotal = shop => [...basket].reduce((sum, [id, amount]) => sum + (shop.items.find(i => i.id === id)?.price ?? 0) * amount, 0)
  function showTotal(shop) {
    const earned = earnTotal(shop)
    total.textContent = words.sellTotal(money(earned), money(shop.zenyLimit))
    total.classList.toggle("short", earned > shop.zenyLimit)
    sell.disabled = !basket.size || earned > shop.zenyLimit
  }

  async function render() {
    const shop = state.buyingBrowsing
    if (!shop) return win.close()
    const token = (drawing = Symbol())
    hideTooltip()
    await locale.prepareItems(shop.items.map(item => item.id))
    if (token !== drawing || state.buyingBrowsing !== shop) return
    win.setTitle(shop.title ? `${words.title} · ${shop.title}` : words.title)
    content.replaceChildren(el("div", { class: "list vending-list" }, ...shop.items.map(item => {
      const owned = bagMatch(item.id)
      const maxSell = Math.min(item.count, owned?.count ?? 0)
      const amount = el("input", {
        class: "input num", type: "number", min: 0, max: maxSell, value: Math.min(maxSell, basket.get(item.id) ?? 0),
        disabled: maxSell <= 0, "aria-label": words.amount,
      })
      amount.addEventListener("keydown", event => event.stopPropagation())
      amount.addEventListener("input", () => {
        const value = Math.max(0, Math.min(maxSell, Math.floor(Number(amount.value)) || 0))
        if (value) basket.set(item.id, value)
        else basket.delete(item.id)
        showTotal(shop)
      })
      const sub = `${words.remaining(item.count)} · ${words.inBag(owned?.count ?? 0)}`
      return ware({
        info: locale.item(item.id), item, locale, assets, onInspect, sub,
        extra: el("div", { class: "vending-pick" }, el("span", { class: "price", textContent: money(item.price) }), amount),
      })
    })))
    showTotal(shop)
    sell.onclick = () => {
      const items = []
      for (const [id, amount] of basket) {
        const owned = bagMatch(id)
        if (owned && amount > 0) items.push({ index: owned.index, id, amount })
      }
      if (!items.length) return
      session.buyingStoreSell(shop.owner, shop.storeId, items)
      win.close()
    }
    win.open()
  }

  state.on("buying", detail => {
    if (detail?.type === "browsing") {
      basket = new Map()
      render()
    } else if (!state.buyingBrowsing) win.close()
  })
  return win
}

// Universal Catalog / Search Store: opened by Universal Catalog Silver/Gold (ZC_SEARCH_STORE_INFO_OPEN).
export function createSearchStore({ state, locale, assets, session, worldApi, onInspect }) {
  const words = ui.searchStore
  const content = el("div", { class: "search-store-window" })
  const footer = el("div", { class: "vending-foot" })
  let searchType = 0
  let queryText = ""
  let minPrice = 0
  let maxPrice = 0
  let statusNote = ""
  let drawing
  const win = createWindow({
    name: "searchstore", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 280)), y: 110, width: 560, content, footer,
    onClose: () => {
      if (state.searchStore) session.searchStoreClose()
      state.closeSearchStore()
    },
  })

  async function runSearch() {
    const trimmed = queryText.trim()
    let ids = []
    if (/^\d+$/.test(trimmed)) {
      ids = [Number(trimmed)]
    } else if (trimmed) {
      try {
        // Names are looked up in the Atlas, which knows every item of the server.
        const data = await worldApi.request(`search?q=${encodeURIComponent(trimmed)}&kind=item&offset=0`)
        ids = (data?.entries ?? []).map(entry => Number(entry.id)).filter(n => n > 0).slice(0, 10)
      } catch {
        ids = []
      }
    }
    if (!ids.length) {
      statusNote = words.noMatch
      render()
      return
    }
    statusNote = ""
    // A maximum of 0 means none here, but rAthena swaps the two when the maximum is the lower one (searchstore_query).
    session.searchStore({ searchType, minPrice, maxPrice: minPrice && !maxPrice ? highestPrice : maxPrice, items: ids })
  }

  async function render() {
    const catalog = state.searchStore
    if (!catalog) return win.close()
    const token = (drawing = Symbol())
    hideTooltip()
    await locale.prepareItems(catalog.results.flatMap(entry => [entry.id, ...cardIds(entry)]))
    if (token !== drawing || !state.searchStore) return

    const typeSelect = el("select", { class: "input", "aria-label": words.title },
      el("option", { value: "0", textContent: words.vending, selected: searchType === 0 }),
      el("option", { value: "1", textContent: words.buying, selected: searchType === 1 }))
    typeSelect.addEventListener("change", () => { searchType = Number(typeSelect.value) })

    const queryInput = el("input", { class: "input", type: "search", value: queryText, placeholder: words.itemQuery, "aria-label": words.itemQuery, autocomplete: "off" })
    queryInput.addEventListener("keydown", event => {
      event.stopPropagation()
      if (event.key === "Enter") { event.preventDefault(); runSearch() }
    })
    queryInput.addEventListener("input", () => { queryText = queryInput.value })

    const minInput = numberInput(minPrice || "", highestPrice, words.minPrice, 0)
    minInput.placeholder = words.minPrice
    minInput.addEventListener("input", () => { minPrice = Math.max(0, Math.floor(Number(minInput.value)) || 0) })

    const maxInput = numberInput(maxPrice || "", highestPrice, words.maxPrice, 0)
    maxInput.placeholder = words.maxPrice
    maxInput.addEventListener("input", () => { maxPrice = Math.max(0, Math.floor(Number(maxInput.value)) || 0) })

    const goBtn = el("button", { class: "btn primary", type: "button", textContent: words.search, onClick: () => runSearch() })
    const controls = el("div", { class: "search-store-controls" }, typeSelect, queryInput, minInput, maxInput, goBtn)

    const rows = catalog.results.map(entry => {
      const info = locale.item(entry.id)
      const sub = `${entry.title || "Shop"} · ×${entry.amount}`
      const locateBtn = el("button", {
        class: "btn", type: "button", textContent: words.locate,
        onClick: () => session.searchStoreClick(entry.owner, entry.storeId),
      })
      return ware({
        info, item: entry, locale, assets, onInspect, sub,
        extra: el("div", { class: "vending-pick" }, el("span", { class: "price", textContent: money(entry.price) }), locateBtn),
      })
    })
    content.replaceChildren(
      controls,
      statusNote ? el("p", { class: "muted small", textContent: statusNote }) : null,
      el("div", { class: "list vending-list" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: words.empty })])))

    const nextBtn = catalog.nextPage
      ? el("button", { class: "btn", type: "button", textContent: words.nextPage, onClick: () => session.searchStoreNextPage() })
      : null
    footer.replaceChildren(
      el("span", { class: "faint", textContent: words.usesLeft(catalog.uses) }),
      nextBtn,
      el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() }))
    win.open()
  }

  state.on("searchStore", detail => {
    if (detail?.type === "failed") {
      statusNote = words.failed[detail.reason] ?? words.failed[0]
    } else if (detail?.type === "open") {
      statusNote = ""
    }
    if (!state.searchStore) return win.close()
    render()
  })
  return win
}
