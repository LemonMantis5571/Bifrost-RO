// Quest Log window: the character's quests in two lists, active and on hold, as the server keeps them, with their
// English titles, summaries, hunting counts that move as monsters fall (ZC_UPDATE_MISSION_HUNT_EX) and the time
// left for a quest with a limit. Each quest can be put on hold or taken up again (CZ_ACTIVE_QUEST), and shown in
// Bifrost's quest list beside the map (ui/quest-tracker.mjs).
//
// The Night look lists the quests of the chosen list in one scrolling window. The Original look (ui/skin.mjs)
// shows one quest at a time on the game's quest window, with Previous and Next in the foot, as the game does for
// a quest that is opened from its list. Both are built here and style.css shows one of them.
import { questTimeLine } from "../quest-tracking.mjs"
import { ui } from "../strings.mjs"
import { gameIcon } from "./icons.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createQuests({ state, locale, session, tracking, assets }) {
  const art = (name, className = "quest-ico") => gameIcon(assets, locale, name, className)
  const words = ui.quests
  // Which list is open: the active quests, or those on hold.
  let showing = "active"
  const tabs = el("div", { class: "tabs quest-tabs", role: "tablist" })
  const list = el("div", { class: "quest-list" })
  const sheet = el("div", { class: "quest-sheet" })
  const place = el("span", { class: "quest-place" })
  const previous = el("button", { class: "btn small", type: "button", textContent: words.previous, onClick: () => step(-1) })
  const next = el("button", { class: "btn small", type: "button", textContent: words.next, onClick: () => step(1) })
  const sheetTrack = el("button", { class: "btn small", type: "button", onClick: () => toggleTrack(shown) })
  const sheetHold = el("button", { class: "btn small", type: "button", onClick: () => toggleHold(shown) })
  // The quest on the sheet. It stays where it is while the list changes under it, unless it is gone.
  let shown
  const win = createWindow({
    name: "quests", title: ui.windows.quests, hint: ui.windows.shortcuts.quests, x: 560, y: 110, width: 380, onOpen: () => render(),
    content: el("div", {}, tabs, list, sheet),
    footer: el("div", { class: "quest-pager" }, previous, place, next, sheetTrack, sheetHold),
  })

  const inList = quest => (showing === "active" ? quest.active : !quest.active)

  function render() {
    if (!win.isOpen) return
    const all = [...state.quests.values()]
    const active = all.filter(quest => quest.active).length
    tabs.replaceChildren(
      tab("active", words.activeTab(active)),
      tab("hold", words.holdTab(all.length - active)))
    const quests = all.filter(inList)
    const empty = showing === "active" ? words.emptyActive : words.emptyHold
    list.replaceChildren(...(quests.length ? quests.map(entry) : [el("p", { class: "empty-note", textContent: all.length ? empty : words.empty })]))
    renderSheet(quests, empty)
  }

  function tab(key, label) {
    return el("button", {
      type: "button", role: "tab", class: "quest-tab", "aria-selected": String(showing === key),
      onClick: () => {
        showing = key
        shown = undefined
        render()
      },
    }, art(key === "active" ? "scroll" : "hold", "quest-ico tab-ico"), el("span", { textContent: label }))
  }

  // A hunt's line: the monster, how many are down, how many the quest asks for, and a thin bar between.
  function huntRow(hunt) {
    const share = hunt.max > 0 ? Math.min(1, hunt.count / hunt.max) : 0
    return el("div", { class: `quest-hunt-row${hunt.max > 0 && hunt.count >= hunt.max ? " done" : ""}` },
      art("sword", "quest-ico tiny"),
      el("span", { class: "monster", textContent: hunt.monster }),
      el("span", { class: "gauge" }, el("i", { style: { width: `${Math.round(share * 100)}%` } })),
      el("span", { class: "count", textContent: hunt.max > 0 ? `${hunt.count} / ${hunt.max}` : String(hunt.count) }))
  }

  function entry(quest) {
    const info = locale.quest(quest.id)
    const time = questTimeLine(quest, words)
    const isHunt = (quest.objectives?.length ?? 0) > 0
    const isTimed = Boolean(quest.expires || time)
    const isExpired = Boolean(quest.expires && Date.now() >= quest.expires * 1000)
    const isTracked = Boolean(tracking?.has(quest.id))
    const crestKind = isHunt ? "sword" : isTimed ? "clock" : "scroll"
    const crestTone = isExpired ? "expired" : isHunt ? "hunt" : isTimed ? "timed" : "story"
    return el("section", { class: `quest${isTracked ? " tracked" : ""}${isExpired ? " expired" : ""}`, dataset: { quest: quest.id } },
      el("div", { class: "quest-head" },
        el("span", { class: `quest-crest tone-${crestTone}` }, art(crestKind, "quest-ico")),
        el("h3", { textContent: info.title }),
        time ? el("span", { class: `time${isExpired ? " expired" : ""}` }, art("clock", "quest-ico tiny"), el("span", { textContent: time })) : null),
      info.brief ? el("p", { class: "brief", textContent: info.brief }) : null,
      ...(info.summary ?? []).map(line => el("p", { class: "quest-desc", textContent: line })),
      ...(quest.objectives ?? []).map(huntRow),
      el("div", { class: "quest-actions" },
        tracking && quest.active ? el("button", {
          class: `btn small${isTracked ? " primary" : ""}`, type: "button", onClick: () => toggleTrack(quest.id),
        }, art("eye", "quest-ico tiny"), el("span", { textContent: isTracked ? words.untrack : words.track })) : null,
        el("button", {
          class: "btn small", type: "button", onClick: () => toggleHold(quest.id),
        }, art(quest.active ? "pause" : "play", "quest-ico tiny"), el("span", { textContent: quest.active ? words.hold : words.resume }))))
  }

  function toggleTrack(id) {
    if (id === undefined || !tracking) return
    tracking.set(id, !tracking.has(id))
  }

  function toggleHold(id) {
    const quest = state.quests.get(id)
    if (!quest) return
    session.questActive(id, !quest.active)
  }

  // What the game's picture holds: the title, the summary, the objective, and a row for each monster to hunt
  // (its name, how many are down, how many the quest asks for). A quest without a hunt leaves the row empty.
  function renderSheet(quests, empty) {
    const index = Math.max(0, quests.findIndex(quest => quest.id === shown))
    const quest = quests[index]
    shown = quest?.id
    previous.disabled = next.disabled = quests.length < 2
    place.textContent = quest ? words.place(index + 1, quests.length) : ""
    sheetTrack.hidden = !quest || !quest.active || !tracking
    sheetHold.hidden = !quest
    if (quest) {
      sheetTrack.textContent = tracking?.has(quest.id) ? words.untrack : words.track
      sheetHold.textContent = quest.active ? words.hold : words.resume
    }
    delete sheet.dataset.quest
    if (!quest) {
      sheet.replaceChildren(page({ title: "", stamp: "", summary: [empty], goal: [], hunts: [] }))
      return
    }
    const info = locale.quest(quest.id)
    const goal = info.objectives?.length
      ? info.objectives.map(objective => objective.text).filter(Boolean)
      : quest.objectives.map(objective => ui.quests.defeat(objective.monster, objective.max))
    const time = questTimeLine(quest, words)
    sheet.replaceChildren(page({
      title: info.title, stamp: quest.active ? words.active : words.inactive, summary: [...(time ? [time] : []), ...(info.summary ?? [])], goal, hunts: quest.objectives,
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
    const ids = [...state.quests.values()].filter(inList).map(quest => quest.id)
    if (ids.length < 2) return
    shown = ids[(Math.max(0, ids.indexOf(shown)) + direction + ids.length) % ids.length]
    render()
  }

  state.on("quests", render)
  tracking?.onChange(render)
  // A quest with a time limit counts down while the window is open.
  setInterval(() => { if (win.isOpen && [...state.quests.values()].some(quest => quest.expires)) render() }, 30000)

  return Object.assign(win, {
    // Opens the window on one quest, in whichever list holds it.
    show(id) {
      const quest = state.quests.get(id)
      if (quest) showing = quest.active ? "active" : "hold"
      shown = id
      win.open()
      render()
      list.querySelector(`[data-quest="${id}"]`)?.scrollIntoView({ block: "nearest" })
    },
  })
}
