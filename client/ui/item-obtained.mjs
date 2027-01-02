// What the character just got, shown with its picture at the top of the screen for five seconds, as the original
// client does on every ZC_ITEM_PICKUP_ACK (its UINotifyItemObtainWnd). One item at a time: the next takes its place.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"

const shownMs = 5000

export function createItemObtained({ assets }) {
  const root = el("div", { class: "item-obtained panel", role: "status", hidden: true })
  let timer
  function hide() {
    clearTimeout(timer)
    root.hidden = true
  }
  return {
    root,
    hide,
    /** @param {{ name: string, count: number, picture: string | undefined }} item its picture is a path in the install */
    show({ name, count, picture }) {
      root.replaceChildren(icon(assets, picture, "item-obtained-icon"), el("span", { textContent: ui.combat.obtained(name, count) }))
      root.hidden = false
      clearTimeout(timer)
      timer = setTimeout(hide, shownMs)
    },
  }
}
