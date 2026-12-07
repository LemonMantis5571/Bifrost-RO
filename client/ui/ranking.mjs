// The Ranking window, as the original client's: the top ten Blacksmiths, Alchemists, Taekwon Kids and player
// killers by the fame points rAthena keeps, and the character's own points. /blacksmith, /alchemist, /taekwon
// and /pk open it on their ranking, and its tabs ask for the others. rAthena names each place by character
// number only (ZC_ACK_RANKING2), so the names are asked for one by one and filled in as they come.
import { rankings } from "../protocol.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createRanking({ session }) {
  const names = new Map() // character number -> name, undefined while it is being asked for
  const lists = new Map() // ranking -> { ranks, own }
  let shown = rankings[0]
  const tabs = el("div", { class: "tabs", role: "tablist" })
  const list = el("ol", { class: "rank-list" })
  const own = el("p", { class: "faint rank-own" })
  const win = createWindow({
    name: "ranking", title: ui.windows.ranking, x: Math.max(20, Math.round(innerWidth / 2 - 160)), y: 120, width: 320,
    content: el("div", { class: "rank-window" }, tabs, list, own),
    // Rankings change while the window is shut, so it asks again.
    onOpen: () => {
      session.requestRanking(shown)
      render()
    },
  })

  function render() {
    if (!win.isOpen) return
    tabs.replaceChildren(...rankings.map(kind => el("button", {
      type: "button", role: "tab", textContent: ui.ranking.tabs[kind], "aria-selected": String(kind === shown),
      onClick: () => show(kind),
    })))
    const ranking = lists.get(shown)
    if (!ranking) {
      list.replaceChildren(el("li", { class: "empty-note", textContent: ui.ranking.asking }))
      own.textContent = ""
      return
    }
    list.replaceChildren(...(ranking.ranks.length
      ? ranking.ranks.map(({ charId, points }, n) => el("li", { class: "rank-row" },
        el("span", { class: "rank-place", textContent: `${n + 1}.` }),
        el("span", { class: "rank-name", textContent: names.get(charId) ?? ui.ranking.unknownName }),
        el("span", { class: "rank-points", textContent: ui.ranking.points(points) })))
      : [el("li", { class: "empty-note", textContent: ui.ranking.empty })]))
    // rAthena sends the character's own points only to the job the ranking is for, and 0 to everyone else.
    own.textContent = ranking.own > 0 ? ui.ranking.own(ranking.own) : ""
  }

  // Opens the window on a ranking, or turns to it when the window is open.
  function show(kind) {
    shown = rankings.includes(kind) ? kind : rankings[0]
    if (!win.isOpen) return win.open()
    session.requestRanking(shown)
    render()
  }

  // The ranking and name answers (client/map-events.mjs).
  function handle(event) {
    if (event.type === "ranking") {
      const kind = rankings[event.ranking]
      if (!kind) return
      lists.set(kind, { ranks: event.ranks, own: event.own })
      for (const { charId } of event.ranks) {
        if (names.has(charId)) continue
        names.set(charId, undefined)
        session.requestCharacterName(charId)
      }
      render()
    } else if (event.type === "characterName" && names.has(event.charId)) {
      names.set(event.charId, event.name)
      render()
    }
  }

  return Object.assign(win, { show, handle })
}
