// Auction House window, matching rAthena's auction.cpp and clif_parse_Auction_* (0x024b–0x025f).
// Hosts with `feature.auction: on` open this window from an Auction Broker NPC; players can browse
// active listings by category/name, place bids or buy out, view their own selling/bidding tabs,
// and register an unequipped inventory item for auction.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { itemDisplayName, itemTooltip } from "./inventory.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

const money = zeny => ui.shop.price(zeny)
const cardIds = item => (item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)

/** What the server's answer to a bid, a listing, a cancellation or an early end says to the player. */
export function auctionAnswer(detail) {
  if (detail?.type === "ended") return ui.auction.ended[detail.result] ?? ui.auction.ended[1]
  if (detail?.type !== "result") return undefined
  return detail.listed ? ui.auction.listed : ui.auction.results[detail.result] ?? ui.auction.results[0]
}

export function createAuction({ state, locale, assets, session, onInspect }) {
  const words = ui.auction
  const content = el("div", { class: "auction-window" })
  const footer = el("div", { class: "vending-foot" })
  let tab = "search"
  let category = 0
  let query = ""
  let page = 1
  let startPrice = 1000
  let buyNowPrice = 10000
  let hours = 12
  let drawing
  const win = createWindow({
    name: "auction", title: words.title, x: Math.max(20, Math.round(innerWidth / 2 - 300)), y: 100, width: 600, content, footer,
    onClose: () => {
      if (state.auction) session.auctionCancelReg(1)
      state.closeAuction()
    },
  })

  function runSearch(targetPage = 1) {
    page = Math.max(1, targetPage)
    state.releaseAuctionItem()
    const isId = category === 5
    session.auctionSearch({
      type: category,
      auctionId: isId ? (Number(query.trim()) || 0) : 0,
      text: isId ? "" : query.trim(),
      page,
    })
  }

  // Takes an item for the auction. The one taken before goes back to the bag first: the server forgets it otherwise.
  function pick(index) {
    if (state.auction.selectedItem) putBack()
    session.auctionSetItem(index, 1)
  }
  function putBack() {
    session.auctionCancelReg(1)
    state.releaseAuctionItem()
    render()
  }

  // The server gives an item back by itself when it is asked for a list (clif_parse_Auction_search and _buysell).
  function switchTab(next) {
    tab = next
    if (tab !== "register") state.releaseAuctionItem()
    if (tab === "selling") session.auctionMyInfo(0)
    else if (tab === "buying") session.auctionMyInfo(1)
    else if (tab === "search") runSearch(1)
    render()
  }

  async function render() {
    const auction = state.auction
    if (!auction) return win.close()
    const token = (drawing = Symbol())
    hideTooltip()
    const bagItems = [...state.items.values()].filter(i => !i.equipped && i.identified).sort((a, b) => a.index - b.index)
    await locale.prepareItems([
      ...(auction.selectedItem ? [auction.selectedItem.id, ...cardIds(auction.selectedItem)] : []),
      ...auction.items.flatMap(entry => [entry.id, ...cardIds(entry)]),
      ...bagItems.flatMap(entry => [entry.id, ...cardIds(entry)]),
    ])
    if (token !== drawing || !state.auction) return

    const tabBar = el("div", { class: "tabs" }, ...Object.entries(words.tabs).map(([key, label]) => el("button", {
      type: "button", class: tab === key ? "tab active" : "tab", textContent: label,
      onClick: () => switchTab(key),
    })))

    if (tab === "register") {
      const selected = auction.selectedItem
      const startInput = el("input", { class: "input num", type: "number", min: 1, max: 500000000, value: startPrice, "aria-label": words.startPrice })
      const buyInput = el("input", { class: "input num", type: "number", min: 0, max: 500000000, value: buyNowPrice, "aria-label": words.buyNowPrice })
      const hoursInput = el("input", { class: "input num", type: "number", min: 1, max: 48, value: hours, "aria-label": words.hours })
      for (const inp of [startInput, buyInput, hoursInput]) inp.addEventListener("keydown", e => e.stopPropagation())
      // rAthena drops an auction whose price is not below its Buy Now price, without a word (clif_parse_Auction_register).
      const pricesHint = el("p", { class: "muted small", textContent: words.buyNowAbove })
      const showPrices = () => {
        pricesHint.hidden = startPrice < buyNowPrice
        registerBtn.disabled = !selected || startPrice >= buyNowPrice
      }
      startInput.addEventListener("input", () => { startPrice = Math.max(1, Math.floor(Number(startInput.value)) || 1); showPrices() })
      buyInput.addEventListener("input", () => { buyNowPrice = Math.max(0, Math.floor(Number(buyInput.value)) || 0); showPrices() })
      hoursInput.addEventListener("input", () => { hours = Math.max(1, Math.min(48, Math.floor(Number(hoursInput.value)) || 12)) })

      const rows = [...(selected ? [selected] : []), ...bagItems].map(item => {
        const info = locale.item(item.id)
        const picked = item === selected
        const row = el("div", { class: picked ? "ware active" : "ware", role: "button", tabIndex: 0 },
          icon(assets, info.icon),
          el("div", { style: { minWidth: 0 } },
            el("div", { class: "name", textContent: itemDisplayName(info, item) }),
            item.count > 1 ? el("div", { class: "sub", textContent: `×${item.count}` }) : null),
          el("button", {
            class: picked ? "btn primary" : "btn", type: "button",
            textContent: picked ? words.picked : words.pick,
            onClick: () => (picked ? putBack() : pick(item.index)),
          }))
        row.addEventListener("contextmenu", e => { e.preventDefault(); onInspect?.(info, item) })
        attachTooltip(row, () => itemTooltip(info, item, locale, assets))
        return row
      })

      const form = el("div", { class: "auction-form" },
        el("label", { class: "field" }, el("span", { textContent: words.startPrice }), startInput),
        el("label", { class: "field" }, el("span", { textContent: words.buyNowPrice }), buyInput),
        el("label", { class: "field" }, el("span", { textContent: words.hours }), hoursInput))

      const registerBtn = el("button", {
        class: "btn primary", type: "button", textContent: words.register,
        onClick: () => session.auctionRegister(startPrice, buyNowPrice, hours),
      })
      showPrices()

      content.replaceChildren(
        tabBar,
        el("p", { class: "muted small", textContent: words.pickItem }),
        el("div", { class: "list vending-list" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: words.noItems })])),
        form, pricesHint)
      footer.replaceChildren(
        el("span", { class: "faint", textContent: selected ? itemDisplayName(locale.item(selected.id), selected) : "" }),
        el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() }),
        registerBtn)
      return win.open()
    }

    const controls = tab === "search" ? (() => {
      const catSelect = el("select", { class: "input", "aria-label": words.title },
        ...words.categories.map(c => el("option", { value: String(c.id), textContent: c.label, selected: category === c.id })))
      catSelect.addEventListener("change", () => { category = Number(catSelect.value) })
      const qInput = el("input", { class: "input", type: "search", value: query, placeholder: words.query, "aria-label": words.query, autocomplete: "off" })
      qInput.addEventListener("keydown", e => {
        e.stopPropagation()
        if (e.key === "Enter") { e.preventDefault(); runSearch(1) }
      })
      qInput.addEventListener("input", () => { query = qInput.value })
      return el("div", { class: "search-store-controls" },
        catSelect, qInput,
        el("button", { class: "btn primary", type: "button", textContent: words.search, onClick: () => runSearch(1) }))
    })() : null

    const nowSec = Math.floor(Date.now() / 1000)
    const rows = auction.items.map(entry => {
      const info = locale.item(entry.id)
      const hrs = entry.expires > nowSec ? Math.max(1, Math.ceil((entry.expires - nowSec) / 3600)) : 0
      const meta = [
        words.seller(entry.seller || "—"),
        entry.buyer ? words.buyer(entry.buyer) : words.noBids,
        hrs ? words.hoursLeft(hrs) : "",
      ].filter(Boolean).join(" · ")
      const actions = el("div", { class: "vending-pick" })
      if (tab === "selling") {
        actions.append(
          el("span", { class: "price", textContent: money(entry.price) }),
          entry.buyer
            ? el("button", { class: "btn primary", type: "button", textContent: words.close, onClick: () => session.auctionClose(entry.auctionId) })
            : el("button", { class: "btn danger", type: "button", textContent: words.cancel, onClick: () => session.auctionCancel(entry.auctionId) }))
      } else {
        const bidInput = el("input", { class: "input num", type: "number", min: entry.price + 1, value: entry.price + 1, "aria-label": words.bid })
        bidInput.addEventListener("keydown", e => e.stopPropagation())
        actions.append(
          el("span", { class: "price", textContent: money(entry.price) }),
          bidInput,
          el("button", { class: "btn", type: "button", textContent: words.bid, onClick: () => session.auctionBid(entry.auctionId, Math.floor(Number(bidInput.value)) || entry.price + 1) }),
          entry.buyNow > 0
            ? el("button", { class: "btn primary", type: "button", textContent: `${words.buyNow} (${money(entry.buyNow)})`, onClick: () => session.auctionBid(entry.auctionId, entry.buyNow) })
            : null)
      }
      const row = el("div", { class: "ware" },
        icon(assets, info.icon),
        el("div", { style: { minWidth: 0 } },
          el("div", { class: "name", textContent: `#${entry.auctionId} ${itemDisplayName(info, entry)}` }),
          el("div", { class: "sub", textContent: meta })),
        actions)
      row.addEventListener("contextmenu", e => { e.preventDefault(); onInspect?.(info, entry) })
      attachTooltip(row, () => itemTooltip(info, entry, locale, assets))
      return row
    })

    content.replaceChildren(
      tabBar,
      controls,
      el("div", { class: "list vending-list" }, ...(rows.length ? rows : [el("p", { class: "empty-note", textContent: words.empty })])))

    const pager = tab === "search" && auction.pages > 1 ? el("div", { class: "vending-pick" },
      el("button", { class: "btn", type: "button", textContent: "‹", disabled: page <= 1, onClick: () => runSearch(page - 1) }),
      el("span", { class: "faint", textContent: `${page} / ${auction.pages}` }),
      el("button", { class: "btn", type: "button", textContent: "›", disabled: page >= auction.pages, onClick: () => runSearch(page + 1) })) : null

    footer.replaceChildren(
      pager ?? el("span", { class: "faint", textContent: `${auction.items.length} listing(s)` }),
      el("button", { class: "btn", type: "button", textContent: ui.shop.close, onClick: () => win.close() }))
    win.open()
  }

  state.on("auction", detail => {
    if (detail?.type === "open") {
      tab = "search"
      page = 1
      runSearch(1)
    }
    if (!state.auction) return win.close()
    render()
  })
  return win
}
