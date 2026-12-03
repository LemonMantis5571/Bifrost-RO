// Bifrost's quest list beside the map: the quests the player chose to keep on screen (client/quest-tracking.mjs),
// each with its hunting counts as they move, so a hunt can be followed without opening the Quest Log. Newer
// original clients show such a list; this one is Bifrost's own, drawn in the look the player chose.
import { preferences as localStorage } from "../preferences.mjs"
import { questTimeLine } from "../quest-tracking.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

const foldKey = "bifrost.questTracker"

export function createQuestTracker({ state, locale, tracking, onOpen }) {
  const words = ui.quests
  const folded = () => { try { return localStorage.getItem(foldKey) === "closed" } catch { return false } }
  const list = el("ol", { class: "quest-tracker-list" })
  const fold = el("button", {
    type: "button", class: "quest-tracker-head", "aria-expanded": String(!folded()),
    onClick: () => {
      const open = list.hidden
      list.hidden = !open
      fold.setAttribute("aria-expanded", String(open))
      fold.title = open ? words.trackerHide : words.trackerShow
      try { localStorage.setItem(foldKey, open ? "open" : "closed") } catch { /* private mode */ }
    },
  })
  const root = el("section", { class: "quest-tracker panel", "aria-label": words.tracker, hidden: true }, fold, list)
  list.hidden = folded()
  fold.title = list.hidden ? words.trackerShow : words.trackerHide

  localStorage.onRestore(() => {
    list.hidden = folded()
    fold.setAttribute("aria-expanded", String(!list.hidden))
    fold.title = list.hidden ? words.trackerShow : words.trackerHide
    render()
  })

  function render() {
    const quests = [...state.quests.values()].filter(quest => quest.active && tracking.has(quest.id))
    root.hidden = quests.length === 0
    fold.textContent = `${words.tracker} (${quests.length})`
    list.replaceChildren(...quests.map(quest => {
      const info = locale.quest(quest.id)
      const time = questTimeLine(quest, words)
      const hunts = quest.objectives ?? []
      return el("li", { class: "quest-tracker-entry", dataset: { quest: quest.id } },
        el("button", { type: "button", class: "title", title: words.trackerOpen, textContent: info.title, onClick: () => onOpen(quest.id) }),
        time ? el("span", { class: "time", textContent: time }) : null,
        ...(hunts.length
          ? hunts.map(hunt => el("span", { class: `hunt${hunt.max > 0 && hunt.count >= hunt.max ? " done" : ""}` },
            el("span", { class: "monster", textContent: hunt.monster }),
            el("span", { class: "count", textContent: hunt.max > 0 ? `${hunt.count} / ${hunt.max}` : String(hunt.count) })))
          : [el("span", { class: "brief", textContent: info.brief || info.summary?.[0] || "" })]))
    }))
  }

  state.on("quests", render)
  tracking.onChange(render)
  setInterval(() => { if (!root.hidden && [...state.quests.values()].some(quest => quest.expires && tracking.has(quest.id))) render() }, 30000)
  render()
  return { root, render }
}
