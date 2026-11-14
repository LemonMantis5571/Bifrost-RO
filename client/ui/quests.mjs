// Quest Log window: active quests with their English titles, summaries and hunting progress.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createQuests({ state, locale }) {
  const list = el("div", { class: "quest-list" })
  const win = createWindow({
    name: "quests", title: ui.windows.quests, hint: ui.windows.shortcuts.quests, x: 560, y: 110, width: 380, content: list, onOpen: () => render(),
  })

  function render() {
    if (!win.isOpen) return
    const quests = [...state.quests.values()]
    list.replaceChildren(...(quests.length ? quests.map(entry) : [el("p", { class: "empty-note", textContent: ui.quests.empty })]))
  }

  function entry(quest) {
    const info = locale.quest(quest.id)
    return el("section", { class: "quest", dataset: { quest: quest.id } },
      el("div", { class: "state", textContent: quest.active ? ui.quests.active : ui.quests.inactive }),
      el("h3", { textContent: info.title }),
      ...(info.summary ?? []).map(line => el("p", { textContent: line })),
      ...quest.objectives.map(objective => el("p", { class: "objective", textContent: ui.quests.progress(objective.monster, objective.count, objective.max) })))
  }

  state.on("quests", render)
  return win
}
