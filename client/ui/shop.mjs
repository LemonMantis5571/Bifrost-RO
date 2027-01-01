// NPC shops: first the choice between buying and selling, then the shop's goods with a basket, or the
// player's items with what the shop pays for them.
import { nonStackableKinds } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el, fill } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { itemDisplayName, itemTooltip } from "./inventory.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

const money = zeny => ui.shop.price(zeny)

// The most of one ware a basket takes: a stack (MAX_AMOUNT in rAthena's mmo.hpp), and in the Cash Shop 99, over which
// the server refuses the whole purchase (cashshop_buylist in cashshop.cpp).
const mostBought = 30000
const mostForCash = 99
// The pieces of gear a bag has room for (INVENTORY_BASE_SIZE in mmo.hpp).
const mostGear = 100

function shopSubtitle(info) {
  if (info.locations?.length) return info.locations.join(" / ")
  return info.subType || info.type || ""
}

export function createShop({ state, locale, assets, session, onInspect }) {
  // Basket: item id (buying) or inventory index (selling) -> amount.
  let basket = new Map()
  let mode
  let lastZeny
  let query = ""
  let cashTab = 0
  let useKafra = false
  // The goods have been asked for again (renew), and the window was closed before they came.
  let renewing = false
  let unwanted = false
  const search = el("input", {
    class: "inv-search shop-search", type: "search", placeholder: "Filter by name or ID…",
    "aria-label": "Filter shop items by name or ID", autocomplete: "off",
  })
  search.addEventListener("input", () => {
    query = search.value.trim().toLowerCase()
    render()
  })
  search.addEventListener("keydown", event => event.stopPropagation())
  const content = el("div")
  const confirm = el("button", { class: "btn primary", type: "button" })
  const leave = el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() })
  const shopHint = el("span", { class: "faint", style: { marginRight: "auto", fontSize: "11.5px", alignSelf: "center" }, textContent: "Right-click any item to inspect." })
  const footer = el("div", { style: { display: "flex", width: "100%", justifyContent: "flex-end", gap: "8px" } }, shopHint, leave, confirm)
  const win = createWindow({
    name: "shop", title: ui.windows.shop, x: Math.max(20, Math.round(innerWidth / 2 - 280)), y: 110, width: 560, content, footer,
    onClose: () => {
      unwanted = renewing
      renewing = false
      if (state.shop?.mode === "market") session.marketShopClose()
      else if (state.shop?.mode === "mainCash") session.mainCashShopClose()
      else if (state.shop) session.shopClose()
      // The next shop starts with an empty basket, also one of the same kind: a ware it does not sell would show no
      // price, and the server refuses the whole purchase for it.
      mode = undefined
      state.closeShop()
    },
  })

  const isGear = id => nonStackableKinds.has(state.shop?.items?.find(item => item.id === id)?.kind)
  // The most of a ware the basket takes, where the shop sells `most` at once.
  const room = (id, most) => {
    if (!isGear(id)) return most
    const others = [...basket].reduce((sum, [other, amount]) => (other !== id && isGear(other) ? sum + amount : sum), 0)
    return Math.min(most, mostGear - others)
  }
  // What to ask the server for. Gear goes one piece to a line: a line that asks for more of it is taken for a forged
  // packet and gives a single piece (npc_buylist and npc_cashshop_buylist in rAthena's npc.cpp).
  const order = () => [...basket].flatMap(([id, amount]) => (isGear(id) ? Array.from({ length: amount }, () => ({ id, amount: 1 })) : [{ id, amount }]))

  // One more of a ware, by a click on it, up to the most there is.
  const add = (key, max) => {
    const amount = Math.min(max, (basket.get(key) ?? 0) + 1)
    if (amount > 0) basket.set(key, amount)
  }

  const stepper = (key, max, onChange) => {
    const input = el("input", { class: "input num", type: "number", min: 1, max, value: basket.get(key) })
    input.addEventListener("keydown", event => event.stopPropagation())
    input.addEventListener("change", () => {
      const value = Math.max(1, Math.min(max, Math.floor(Number(input.value)) || 1))
      basket.set(key, value)
      onChange()
    })
    return el("div", { class: "stepper" }, input,
      el("button", { class: "icon-btn", type: "button", textContent: "×", title: ui.shop.remove, "aria-label": ui.shop.remove, onClick: () => { basket.delete(key); onChange() } }))
  }

  const ware = (info, sub, price, extra, onClick, item) => {
    const label = itemDisplayName(info, item)
    const row = el("div", { class: "ware", role: "button", tabIndex: 0 },
      icon(assets, info.icon), el("div", { style: { minWidth: 0 } }, el("div", { class: "name", textContent: label }), sub ? el("div", { class: "sub", textContent: sub }) : null),
      extra ?? el("span", { class: "price", textContent: money(price) }))
    if (onClick) {
      row.addEventListener("click", event => { if (!event.target.closest("input, button")) onClick() })
      row.addEventListener("keydown", event => {
        if (event.key !== "Enter") return
        event.preventDefault()
        event.stopPropagation()
        onClick()
      })
    }
    row.addEventListener("contextmenu", event => {
      if (!onInspect) return
      event.preventDefault()
      onInspect(info, item)
    })
    attachTooltip(row, () => itemTooltip(info, item, locale, assets))
    return row
  }

  function totals(total, { selling }) {
    const after = state.self.zeny + (selling ? total : -total)
    return el("div", { class: "shop-total" },
      el("div", {}, el("span", { textContent: ui.shop.total }), el("strong", { class: "num", textContent: money(total) })),
      el("div", { class: after < 0 ? "short" : "" }, el("span", { textContent: ui.shop.after }), el("span", { class: "num", textContent: money(after) })))
  }

  async function render() {
    const shop = state.shop
    if (!shop) return win.close()
    if (shop.mode !== mode) {
      basket = new Map()
      query = ""
      search.value = ""
    }
    mode = shop.mode
    lastZeny = state.self.zeny
    hideTooltip()
    win.setTitle(mode === "cash" || mode === "mainCash" ? ui.shop.cashTitle : mode === "market" ? ui.shop.marketTitle : ui.windows.shop)
    confirm.hidden = mode === "choose"
    if (mode === "choose") {
      content.replaceChildren(el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.shop.choose }),
        el("div", { class: "shop choose" },
          el("button", { class: "choice", type: "button", onClick: () => session.shopDeal(shop.npcId, false) }, ui.shop.buy),
          el("button", { class: "choice", type: "button", onClick: () => session.shopDeal(shop.npcId, true) }, ui.shop.sell)))
      return win.open()
    }
    if (mode === "cash" || mode === "mainCash") {
      const tabIds = mode === "mainCash" ? [...shop.tabs.keys()].sort((a, b) => a - b) : [0]
      if (mode === "mainCash" && tabIds.length && !shop.tabs.has(cashTab)) cashTab = tabIds[0]
      const list = mode === "mainCash" ? (shop.tabs.get(cashTab) ?? []) : shop.items
      await locale.prepareItems([...list.map(i => i.id), ...[...basket.keys()].map(k => Number(String(k).split(":")[0]))])
      if (state.shop !== shop) return
      const keyOf = (id, tab) => (mode === "mainCash" ? `${id}:${tab}` : id)
      const priceOf = key => {
        if (mode === "mainCash") {
          const [id, tab] = String(key).split(":").map(Number)
          return shop.tabs.get(tab)?.find(i => i.id === id)?.price ?? 0
        }
        const entry = shop.items.find(i => i.id === key)
        return entry ? entry.discount || entry.price : 0
      }
      const total = [...basket].reduce((sum, [key, amount]) => sum + priceOf(key) * amount, 0)
      const spendKafra = useKafra ? Math.min(total, shop.kafraPoints ?? 0) : 0
      const spendCash = total - spendKafra
      const canAfford = spendCash <= (shop.cashPoints ?? 0)
      const redraw = () => render()
      const filtered = query
        ? list.filter(item => String(item.id).includes(query) || locale.item(item.id).name.toLowerCase().includes(query))
        : list
      const hadFocus = document.activeElement === search
      const pointsBar = el("div", { class: "shop-points" },
        el("span", { textContent: ui.shop.cashPoints(shop.cashPoints ?? 0) }),
        el("span", { textContent: ui.shop.kafraPoints(shop.kafraPoints ?? 0) }),
        (shop.kafraPoints ?? 0) > 0 ? el("label", { class: "check" },
          el("input", { type: "checkbox", checked: useKafra, onChange: e => { useKafra = e.target.checked; redraw() } }),
          el("span", { textContent: ui.shop.useKafraPoints })) : null)
      const tabBar = mode === "mainCash" && tabIds.length
        ? el("div", { class: "tabs" }, ...tabIds.map(t => el("button", {
          type: "button", class: t === cashTab ? "tab active" : "tab",
          textContent: ui.shop.cashTabs[t] ?? `Tab ${t + 1}`,
          onClick: () => { cashTab = t; redraw() },
        })))
        : null
      fill(content, pointsBar, tabBar, el("div", { class: "shop" },
        el("div", {}, el("h4", { textContent: ui.shop.goods }), search, el("div", { class: "list" },
          ...(filtered.length
            ? filtered.map(item => {
              const info = locale.item(item.id)
              const k = keyOf(item.id, cashTab)
              return ware(info, shopSubtitle(info), 0, el("span", { class: "price", textContent: ui.shop.points(item.discount || item.price) }),
                () => { add(k, room(k, mostForCash)); redraw() })
            })
            : [el("p", { class: "empty-note", textContent: ui.storage.noMatch })]))),
        el("div", {}, el("h4", { textContent: ui.shop.cart }), el("div", { class: "list" },
          ...(basket.size ? [...basket].map(([k]) => {
            const id = Number(String(k).split(":")[0])
            return ware(locale.item(id), ui.shop.points(priceOf(k)), 0, stepper(k, room(k, mostForCash), redraw))
          }) : [el("p", { class: "empty-note", textContent: ui.shop.emptyCart })])),
        el("div", { class: "shop-total" },
          el("div", {}, el("span", { textContent: ui.shop.total }), el("strong", { class: "num", textContent: ui.shop.points(total) })),
          el("div", { class: canAfford ? "" : "short" }, el("span", { textContent: ui.shop.pointsAfter }),
            el("span", { class: "num", textContent: ui.shop.points((shop.cashPoints ?? 0) - spendCash) }))))))
      if (hadFocus) search.focus()
      confirm.textContent = ui.shop.confirmBuy
      confirm.disabled = !basket.size || !canAfford
      confirm.onclick = () => {
        if (mode === "mainCash") {
          const items = [...basket].map(([k, amount]) => {
            const [id, tab] = String(k).split(":").map(Number)
            return { id, amount, tab }
          })
          session.mainCashShopBuy(spendKafra, items)
        } else {
          session.cashShopBuy(spendKafra, order())
        }
        basket = new Map()
        render()
      }
      return win.open()
    }
    if (mode === "market") {
      await locale.prepareItems(shop.items.map(item => item.id))
      if (state.shop !== shop) return
      for (const [id, amount] of [...basket]) {
        const entry = shop.items.find(item => item.id === id)
        if (!entry || entry.qty <= 0) basket.delete(id)
        else if (amount > entry.qty) basket.set(id, entry.qty)
      }
      const priceOf = id => shop.items.find(item => item.id === id)?.price ?? 0
      const stockOf = id => shop.items.find(item => item.id === id)?.qty ?? 0
      const total = [...basket].reduce((sum, [id, amount]) => sum + priceOf(id) * amount, 0)
      const redraw = () => render()
      const filtered = query
        ? shop.items.filter(item => String(item.id).includes(query) || locale.item(item.id).name.toLowerCase().includes(query))
        : shop.items
      const hadFocus = document.activeElement === search
      content.replaceChildren(el("div", { class: "shop" },
        el("div", {}, el("h4", { textContent: ui.shop.goods }), search, el("div", { class: "list" },
          ...(filtered.length
            ? filtered.map(item => {
              const info = locale.item(item.id)
              const sub = item.qty > 0 ? ui.shop.stock(item.qty) : ui.shop.outOfStock
              return ware(info, sub, item.price, undefined,
                item.qty > 0 ? () => { add(item.id, room(item.id, item.qty)); redraw() } : undefined)
            })
            : [el("p", { class: "empty-note", textContent: ui.storage.noMatch })]))),
        el("div", {}, el("h4", { textContent: ui.shop.cart }), el("div", { class: "list" },
          ...(basket.size ? [...basket].map(([id]) => ware(locale.item(id), money(priceOf(id)), 0, stepper(id, room(id, Math.max(1, stockOf(id))), redraw)))
            : [el("p", { class: "empty-note", textContent: ui.shop.emptyCart })])),
        totals(total, { selling: false }))))
      if (hadFocus) search.focus()
      confirm.textContent = ui.shop.confirmBuy
      confirm.disabled = !basket.size || total > state.self.zeny
      confirm.onclick = () => {
        session.marketShopBuy(order())
        basket = new Map()
        render()
      }
      return win.open()
    }
    if (mode === "buy") {
      await locale.prepareItems(shop.items.map(item => item.id))
      // The shop may have closed while the item names loaded.
      if (state.shop !== shop) return
      const priceOf = id => {
        const ware = shop.items.find(item => item.id === id)
        return ware ? ware.discount || ware.price : 0
      }
      const total = [...basket].reduce((sum, [id, amount]) => sum + priceOf(id) * amount, 0)
      const redraw = () => render()
      const filtered = query
        ? shop.items.filter(item => String(item.id).includes(query) || locale.item(item.id).name.toLowerCase().includes(query))
        : shop.items
      const hadFocus = document.activeElement === search
      content.replaceChildren(el("div", { class: "shop" },
        el("div", {}, el("h4", { textContent: ui.shop.goods }), search, el("div", { class: "list" },
          ...(filtered.length
            ? filtered.map(item => {
              const info = locale.item(item.id)
              return ware(info, shopSubtitle(info), item.discount || item.price, undefined,
                () => { add(item.id, room(item.id, mostBought)); redraw() })
            })
            : [el("p", { class: "empty-note", textContent: ui.storage.noMatch })]))),
        el("div", {}, el("h4", { textContent: ui.shop.cart }), el("div", { class: "list" },
          ...(basket.size ? [...basket].map(([id]) => ware(locale.item(id), money(priceOf(id)), 0, stepper(id, room(id, mostBought), redraw)))
            : [el("p", { class: "empty-note", textContent: ui.shop.emptyCart })])),
        totals(total, { selling: false }))))
      if (hadFocus) search.focus()
      confirm.textContent = ui.shop.confirmBuy
      confirm.disabled = !basket.size || total > state.self.zeny
      confirm.onclick = () => {
        session.shopBuy(order())
        basket = new Map()
        render()
      }
      return win.open()
    }
    // Selling: prune any basketed items that already left the bag or shrunk.
    for (const [index, amount] of [...basket]) {
      const live = state.items.get(index)
      if (!live || live.equipped) basket.delete(index)
      else if (amount > live.count) basket.set(index, live.count)
    }
    const sellable = shop.items.map(entry => ({ ...entry, item: state.items.get(entry.index) })).filter(entry => entry.item && !entry.item.equipped)
    await locale.prepareItems(sellable.flatMap(entry => [entry.item.id, ...(entry.item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)]))
    if (state.shop !== shop) return
    const priceOf = index => sellable.find(entry => entry.index === index)?.overcharge || sellable.find(entry => entry.index === index)?.price || 0
    const total = [...basket].reduce((sum, [index, amount]) => sum + priceOf(index) * amount, 0)
    const redraw = () => render()
    content.replaceChildren(el("div", { class: "shop" },
      el("div", {}, el("h4", { textContent: ui.shop.sellable }), el("div", { class: "list" },
        ...sellable.filter(entry => !basket.has(entry.index)).map(entry => ware(locale.item(entry.item.id), entry.item.count > 1 ? ui.inventory.quantity(entry.item.count) : "",
          entry.overcharge || entry.price, undefined, () => { basket.set(entry.index, entry.item.count); redraw() }, entry.item)),
        sellable.length ? null : el("p", { class: "empty-note", textContent: ui.inventory.empty }))),
      el("div", {}, el("h4", { textContent: ui.shop.selling }), el("div", { class: "list" },
        ...(basket.size ? [...basket].map(([index]) => {
          const item = state.items.get(index)
          return item ? ware(locale.item(item.id), money(priceOf(index)), 0, stepper(index, item.count, redraw), undefined, item) : null
        }).filter(Boolean) : [el("p", { class: "empty-note", textContent: ui.shop.emptySell })])),
      totals(total, { selling: true }))))
    confirm.textContent = ui.shop.confirmSell
    confirm.disabled = !basket.size
    confirm.onclick = () => {
      session.shopSell([...basket].map(([index, amount]) => ({ index, amount })))
      basket = new Map()
      render()
    }
    win.open()
  }

  state.on("shop", () => {
    if (state.shop) {
      const drop = unwanted && (state.shop.mode === "buy" || state.shop.mode === "sell")
      renewing = false
      unwanted = false
      if (drop) return state.closeShop()
    }
    render()
  })
  state.on("inventory", () => { if (state.shop?.mode === "sell") render() })
  // rAthena ends the visit to an ordinary shop with every purchase or sale, also with one it refuses, and answers
  // the next with "not enough Zeny" (npc_shopid in clif_parse_NpcBuyListSend). To go on, the same goods are asked
  // for again; a shop that a script opened directly cannot be asked, so its window closes.
  function renew() {
    const shop = state.shop
    if (shop?.mode !== "buy" && shop?.mode !== "sell") return
    if (shop.npcId === undefined) return win.close()
    renewing = true
    session.shopDeal(shop.npcId, shop.mode === "sell")
  }

  // Only redraw buy totals when Zeny actually changes, so HP/SP regen never wipes quantity inputs.
  state.on("self", () => { if ((state.shop?.mode === "buy" || state.shop?.mode === "market") && state.self.zeny !== lastZeny) render() })
  return Object.assign(win, { renew })
}
