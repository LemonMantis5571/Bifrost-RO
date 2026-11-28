// Trading with another player: both offers side by side. Items come from the inventory (drag them in or
// double-click them); Zeny is typed in. Each side clicks Ready, then either can complete the trade.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { readDrag } from "./drag.mjs"
import { itemSlot } from "./inventory.mjs"
import { createWindow } from "./window.mjs"

export function createTrade({ state, locale, assets, session, onOffer, onInspect }) {
  const theirs = el("div", { class: "side" })
  const mine = el("div", { class: "side" })
  const note = el("p", { class: "trade-note", textContent: ui.trade.hint })
  const lock = el("button", { class: "btn", type: "button", textContent: ui.trade.lock, onClick: () => session.tradeLock() })
  const commit = el("button", { class: "btn primary", type: "button", textContent: ui.trade.commit, onClick: () => { commit.disabled = true; session.tradeCommit() } })
  const cancel = el("button", { class: "btn danger", type: "button", textContent: ui.trade.cancel, onClick: () => win.close() })
  const win = createWindow({
    name: "trade", title: ui.windows.trade, x: Math.max(20, Math.round(innerWidth / 2 - 285)), y: 140, width: 570,
    content: el("div", {}, el("div", { class: "trade" }, theirs, mine), note),
    footer: el("div", { style: { display: "flex", width: "100%", justifyContent: "flex-end", gap: "8px" } }, cancel, lock, commit),
    onClose: () => {
      if (state.trade) {
        session.tradeCancel()
        state.dropTrade()
      }
    },
  })

  mine.addEventListener("dragover", event => {
    if (readDrag(event)?.kind !== "item" || state.trade?.mine.locked) return
    event.preventDefault()
    mine.classList.add("drop-target")
  })
  mine.addEventListener("dragleave", () => mine.classList.remove("drop-target"))
  mine.addEventListener("drop", event => {
    mine.classList.remove("drop-target")
    const dragged = readDrag(event)
    if (dragged?.kind !== "item") return
    event.preventDefault()
    const item = state.items.get(dragged.index)
    if (item) onOffer(item)
  })

  async function offer(side, title, { editable }) {
    const ids = side.items.flatMap(item => [item.id, ...(item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)])
    await locale.prepareItems(ids)
    const zeny = editable && !side.locked
      ? el("input", { class: "input num", type: "number", min: 0, max: state.self.zeny, value: side.zeny || "", placeholder: "0", "aria-label": ui.trade.offerZeny })
      : el("strong", { textContent: side.zeny.toLocaleString("en-US") })
    if (editable && !side.locked) {
      zeny.addEventListener("keydown", event => event.stopPropagation())
      zeny.addEventListener("change", () => {
        const amount = Math.max(0, Math.min(state.self.zeny, Math.floor(Number(zeny.value)) || 0))
        state.offerToTrade(0, amount)
        session.tradeAdd(0, amount)
      })
    }
    return [
      el("h4", {}, el("span", { textContent: title }), side.locked ? el("span", { class: "ready", textContent: `✓ ${ui.trade.locked}` }) : null),
      el("div", { class: "offer" }, ...side.items.map(item => itemSlot({ item, info: locale.item(item.id), assets, locale, onInspect }))),
      el("div", { class: "zeny-line" }, el("span", { textContent: ui.trade.zeny }), zeny),
    ]
  }

  async function render() {
    const trade = state.trade
    if (!trade || trade.phase === "incoming") return win.close()
    // The other player's name is in the title bar, where the game puts it.
    win.setTitle(`${ui.windows.trade}: ${trade.partner.name}`)
    if (trade.phase === "waiting") {
      theirs.replaceChildren(el("p", { class: "muted", textContent: ui.trade.waiting(trade.partner.name) }))
      mine.replaceChildren()
      // A trade that was locked before this one ended leaves its green frame behind otherwise.
      theirs.classList.remove("locked")
      mine.classList.remove("locked")
      for (const button of [lock, commit]) button.disabled = true
      note.hidden = true
      return win.open()
    }
    note.hidden = false
    const [theirOffer, myOffer] = await Promise.all([
      offer(trade.theirs, ui.trade.with(trade.partner.name, trade.partner.level), { editable: false }),
      offer(trade.mine, ui.trade.you, { editable: true }),
    ])
    // The trade may have ended while the item names loaded.
    if (state.trade !== trade) return
    theirs.replaceChildren(...theirOffer)
    mine.replaceChildren(...myOffer)
    theirs.classList.toggle("locked", trade.theirs.locked)
    mine.classList.toggle("locked", trade.mine.locked)
    lock.disabled = trade.mine.locked
    commit.disabled = !(trade.mine.locked && trade.theirs.locked)
    win.open()
  }

  state.on("trade", () => render())
  return win
}
