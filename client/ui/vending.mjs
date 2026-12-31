// Vending, as the original client does it. A merchant who uses the Vending skill gets the shop window: a name for the
// shop and the cart's items to sell, each with how many and at what price, up to as many kinds as the skill's level
// allows (2 + level, the number ZC_OPENSTORE gives). Once open, the same window shows what is left and what sold;
// the sign over the merchant is the shop's name. Another player clicks the sign and gets the shop's goods to buy.
// rAthena's vending.cpp does the selling: only identified, unbroken, tradable items from the cart can be sold.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { itemDisplayName, itemTooltip } from "./inventory.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

// rAthena's vending_max_value: no price may be higher.
const highestPrice = 1000000000
const money = zeny => ui.shop.price(zeny)
const cardIds = item => (item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)

function ware({ info, item, locale, assets, sub, extra, onInspect }) {
  const row = el("div", { class: "ware" },
    icon(assets, info.icon),
    el("div", { style: { minWidth: 0 } }, el("div", { class: "name", textContent: itemDisplayName(info, item) }), sub ? el("div", { class: "sub", textContent: sub }) : null),
    extra)
  row.addEventListener("contextmenu", event => {
    event.preventDefault()
    onInspect?.(info, item)
  })
  attachTooltip(row, () => itemTooltip(info, item, locale, assets))
  return row
}

function number(value, max, label) {
  const input = el("input", { class: "input num", type: "number", min: 1, max, value, "aria-label": label })
  input.addEventListener("keydown", event => event.stopPropagation())
  return input
}

// The merchant's own shop: set up after the Vending skill, then running.
export function createVending({ state, locale, assets, session, onInspect }) {
  const words = ui.vending
  const content = el("div", { class: "vending-window" })
  const footer = el("div", { class: "vending-foot" })
  // What the merchant has chosen so far: cart index -> { amount, price }.
  let picks = new Map()
  let title = ""
  let drawing
  const win = createWindow({
    name: "vending", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 260)), y: 120, width: 520, content, footer,
    onOpen: () => render(),
    // Closing the window before the shop opens gives the shop up; an open shop stays open behind it.
    onClose: () => {
      if (state.vending?.phase !== "setup") return
      session.vendingCancel()
      state.stopVending()
    },
  })

  async function render() {
    const shop = state.vending
    if (!shop || !win.isOpen) return
    const token = (drawing = Symbol())
    hideTooltip()
    if (shop.phase === "setup") {
      const items = [...(state.cart?.items.values() ?? [])].filter(item => item.identified && !item.damaged).sort((a, b) => a.index - b.index)
      for (const index of picks.keys()) if (!state.cart?.items.has(index)) picks.delete(index)
      await locale.prepareItems(items.flatMap(item => [item.id, ...cardIds(item)]))
      if (token !== drawing) return
      win.setTitle(words.title)
      const name = el("input", { class: "input", maxLength: 79, value: title, placeholder: words.name, "aria-label": words.name, autocomplete: "off", spellcheck: false })
      name.addEventListener("keydown", event => event.stopPropagation())
      name.addEventListener("input", () => { title = name.value })
      const rows = items.map(item => {
        const pick = picks.get(item.index)
        const chosen = el("input", { type: "checkbox", checked: Boolean(pick), disabled: !pick && picks.size >= shop.slots, "aria-label": words.sell })
        const amount = number(pick?.amount ?? item.count, item.count, words.amount)
        const price = number(pick?.price ?? "", highestPrice, words.price)
        price.placeholder = words.price
        const update = () => {
          if (chosen.checked) {
            picks.set(item.index, {
              amount: Math.max(1, Math.min(item.count, Math.floor(Number(amount.value)) || 1)),
              price: Math.max(0, Math.min(highestPrice, Math.floor(Number(price.value)) || 0)),
            })
          } else picks.delete(item.index)
        }
        chosen.addEventListener("change", () => { update(); render() })
        amount.addEventListener("change", update)
        price.addEventListener("change", update)
        price.addEventListener("input", () => {
          if (!chosen.checked && price.value && picks.size < shop.slots) chosen.checked = true
          update()
          ready.disabled = !canOpen()
        })
        return ware({ info: locale.item(item.id), item, locale, assets, onInspect, sub: words.inCart(item.count), extra: el("div", { class: "vending-pick" }, chosen, amount, price) })
      })
      content.replaceChildren(
        el("label", { class: "field" }, el("span", { textContent: words.name }), name),
        el("p", { class: "muted small", textContent: words.setupHint(shop.slots) }),
        el("div", { class: "list vending-list" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: words.nothing })])))
      const canOpen = () => picks.size > 0 && [...picks.values()].every(pick => pick.price > 0)
      const ready = el("button", {
        class: "btn primary", type: "button", textContent: words.open, disabled: !canOpen(),
        onClick: () => {
          const shopName = title.trim()
          if (!shopName) return name.focus()
          if (!canOpen()) return
          state.openingShop(shopName)
          session.vendingOpen(shopName, [...picks].map(([index, pick]) => ({ index, ...pick })))
        },
      })
      footer.replaceChildren(el("span", { class: "faint", textContent: words.count(picks.size, shop.slots) }),
        el("button", { class: "btn", type: "button", textContent: ui.dialog.cancel, onClick: () => win.close() }), ready)
      return
    }
    await locale.prepareItems([...shop.items, ...shop.sales].flatMap(item => [item.id, ...cardIds(item)]))
    if (token !== drawing) return
    win.setTitle(`${words.title} · ${shop.title}`)
    const earned = shop.sales.reduce((sum, sale) => sum + sale.zeny, 0)
    content.replaceChildren(
      el("h4", { textContent: words.onSale }),
      el("div", { class: "list vending-list" }, ...shop.items.map(item => ware({
        info: locale.item(item.id), item, locale, assets, onInspect, sub: words.left(item.count), extra: el("span", { class: "price", textContent: money(item.price) }),
      }))),
      el("h4", { textContent: words.sales }),
      shop.sales.length
        ? el("ul", { class: "vending-sales" }, ...shop.sales.map(sale => el("li", { textContent: words.saleLine(locale.item(sale.id).name, sale.amount, money(sale.zeny)) })))
        : el("p", { class: "muted small", textContent: words.noSales }))
    footer.replaceChildren(el("span", { class: "faint", textContent: words.earned(money(earned)) }),
      el("button", { class: "btn danger", type: "button", textContent: words.close, onClick: () => { session.vendingClose(); state.stopVending() } }))
  }

  state.on("vending", detail => {
    if (detail?.type === "setup") {
      picks = new Map()
      title = ""
      win.open()
    }
    if (detail?.type === "opened") win.open()
    if (!state.vending) {
      // Closed here, given up, or refused by the server: the window has nothing left to show.
      win.close()
      return
    }
    // Without a detail it is about another's shop, such as a sign put up nearby; drawing anew would undo what is typed.
    if (detail) render()
  })
  state.on("cart", () => { if (state.vending?.phase === "setup") render() })
  return win
}

// Another player's shop, from its sign: what it sells, how many of each to buy, and what that costs.
export function createShopBrowser({ state, locale, assets, session, onInspect }) {
  const words = ui.vending
  const content = el("div", { class: "vending-window" })
  const total = el("span", { class: "vending-total" })
  const buy = el("button", { class: "btn primary", type: "button", textContent: words.buy })
  const footer = el("div", { class: "vending-foot" }, total, el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() }), buy)
  // Cart index -> how many to buy.
  let basket = new Map()
  let drawing
  const win = createWindow({
    name: "shopbrowse", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 240)), y: 140, width: 480, content, footer,
    onClose: () => state.stopBrowsing(),
  })

  const cost = shop => [...basket].reduce((sum, [index, amount]) => sum + (shop.items.find(item => item.index === index)?.price ?? 0) * amount, 0)
  function showTotal(shop) {
    const price = cost(shop)
    total.textContent = words.total(money(price), money(state.self.zeny))
    total.classList.toggle("short", price > state.self.zeny)
    buy.disabled = !basket.size || price > state.self.zeny
  }

  async function render() {
    const shop = state.browsing
    if (!shop) return win.close()
    const token = (drawing = Symbol())
    hideTooltip()
    await locale.prepareItems(shop.items.flatMap(item => [item.id, ...cardIds(item)]))
    if (token !== drawing || state.browsing !== shop) return
    win.setTitle(shop.title ? `${words.title} · ${shop.title}` : words.title)
    content.replaceChildren(el("div", { class: "list vending-list" }, ...shop.items.map(item => {
      const amount = el("input", { class: "input num", type: "number", min: 0, max: item.count, value: basket.get(item.index) ?? 0, "aria-label": words.amount })
      amount.addEventListener("keydown", event => event.stopPropagation())
      amount.addEventListener("input", () => {
        const value = Math.max(0, Math.min(item.count, Math.floor(Number(amount.value)) || 0))
        if (value) basket.set(item.index, value)
        else basket.delete(item.index)
        showTotal(shop)
      })
      return ware({
        info: locale.item(item.id), item, locale, assets, onInspect, sub: words.left(item.count),
        extra: el("div", { class: "vending-pick" }, el("span", { class: "price", textContent: money(item.price) }), amount),
      })
    })))
    showTotal(shop)
    buy.onclick = () => {
      const items = [...basket].map(([index, amount]) => ({ index, amount }))
      // The server closes the shop's window whether the purchase works or not (clif_parse_PurchaseReq2).
      session.vendingBuy(shop.owner, shop.shopId, items)
      win.close()
    }
    win.open()
  }

  state.on("vending", detail => {
    if (detail?.type === "browsing") {
      basket = new Map()
      render()
    } else if (!state.browsing) win.close()
  })
  state.on("self", () => { if (win.isOpen && state.browsing) showTotal(state.browsing) })
  return win
}
