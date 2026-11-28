// Quest Log window: active quests with their English titles, summaries and hunting progress.
//
// The classic and night looks list every quest in one scrolling window. The Original look (ui/skin.mjs) shows
// one quest at a time on the game's quest window, with Previous and Next in the foot, as the game does for a
// quest that is opened from its list. Both are built here and style.css shows one of them.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createQuests({ state, locale }) {
  const list = el("div", { class: "quest-list" })
  const sheet = el("div", { class: "quest-sheet" })
  const place = el("span", { class: "quest-place" })
  const previous = el("button", { class: "btn small", type: "button", textContent: ui.quests.previous, onClick: () => step(-1) })
  const next = el("button", { class: "btn small", type: "button", textContent: ui.quests.next, onClick: () => step(1) })
  // The quest on the sheet. It stays where it is while the list changes under it, unless it is gone.
  let shown
  const win = createWindow({
    name: "quests", title: ui.windows.quests, hint: ui.windows.shortcuts.quests, x: 560, y: 110, width: 380, onOpen: () => render(),
    content: el("div", {}, list, sheet),
    footer: el("div", { class: "quest-pager" }, previous, place, next),
  })

  function render() {
    if (!win.isOpen) return
    const quests = [...state.quests.values()]
    list.replaceChildren(...(quests.length ? quests.map(entry) : [el("p", { class: "empty-note", textContent: ui.quests.empty })]))
    renderSheet(quests)
  }

  function entry(quest) {
    const info = locale.quest(quest.id)
    return el("section", { class: "quest", dataset: { quest: quest.id } },
      el("div", { class: "state", textContent: quest.active ? ui.quests.active : ui.quests.inactive }),
      el("h3", { textContent: info.title }),
      ...(info.summary ?? []).map(line => el("p", { textContent: line })),
      ...quest.objectives.map(objective => el("p", { class: "objective", textContent: ui.quests.progress(objective.monster, objective.count, objective.max) })))
  }

  // What the game's picture holds: the title, the summary, the objective, and a row for each monster to hunt
  // (its name, how many are down, how many the quest asks for). A quest without a hunt leaves the row empty.
  function renderSheet(quests) {
    const index = Math.max(0, quests.findIndex(quest => quest.id === shown))
    const quest = quests[index]
    shown = quest?.id
    previous.disabled = next.disabled = quests.length < 2
    place.textContent = quest ? ui.quests.place(index + 1, quests.length) : ""
    delete sheet.dataset.quest
    if (!quest) {
      sheet.replaceChildren(page({ title: "", stamp: "", summary: [ui.quests.empty], goal: [], hunts: [] }))
      return
    }
    const info = locale.quest(quest.id)
    const goal = info.objectives?.length
      ? info.objectives.map(objective => objective.text).filter(Boolean)
      : quest.objectives.map(objective => ui.quests.defeat(objective.monster, objective.max))
    sheet.replaceChildren(page({
      title: info.title, stamp: quest.active ? ui.quests.active : ui.quests.inactive, summary: info.summary ?? [], goal, hunts: quest.objectives,
    }))
    sheet.dataset.quest = quest.id
  }

  function page({ title, stamp, summary, goal, hunts }) {
    return el("div", { class: "quest-page" },
      el("div", { class: "quest-top" },
        el("div", { class: "quest-stamp", textContent: stamp }),
        el("h3", { class: "quest-name" }, el("span", { textContent: title })),
        el("div", { class: "quest-text" }, ...summary.map(line => el("p", { textContent: line }))),
        el("div", { class: "quest-goal" }, ...goal.map(line => el("p", { textContent: line })))),
      ...(hunts.length ? hunts : [undefined]).map(hunt => el("div", { class: "quest-hunt" },
        el("span", { class: "monster", textContent: hunt?.monster ?? "" }),
        el("span", { class: "kill", textContent: hunt ? String(hunt.count) : "" }),
        el("span", { class: "limit", textContent: hunt ? String(hunt.max) : "" }))),
      el("div", { class: "quest-end" }))
  }

  function step(direction) {
    const ids = [...state.quests.keys()]
    if (ids.length < 2) return
    shown = ids[(Math.max(0, ids.indexOf(shown)) + direction + ids.length) % ids.length]
    render()
  }

  state.on("quests", render)
  return win
}
