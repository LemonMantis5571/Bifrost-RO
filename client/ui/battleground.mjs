// The Battlegrounds window (the original client's "Battle" button): the battlegrounds this character can queue
// for, the queue it waits in, and the call to enter when a match is ready. In a battleground a small scoreboard
// shows how the two sides stand. The queue itself is rAthena's (feature.bgqueue, packets 0x08d7 to 0x090e).
import { battlegroundNamed, battlegrounds, isBattlegroundMap, levelAllows, sides } from "../battlegrounds.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { ask } from "./menu.mjs"
import { createWindow } from "./window.mjs"

// rAthena withdraws the call after 20 seconds (bg_on_ready_expire); answer a little before that.
const admissionSeconds = 18

export function createBattleground({ state, session, onNotice = () => {} }) {
  const status = el("p", { class: "bg-status", "aria-live": "polite" })
  const list = el("div", { class: "bg-list" })
  const leave = el("button", {
    type: "button", class: "btn wide", textContent: ui.battleground.leave, hidden: true,
    onClick: () => { if (state.battleground.queue?.name) session.battlegroundLeave(state.battleground.queue.name) },
  })
  const win = createWindow({
    name: "battleground", title: ui.windows.battleground, hint: ui.windows.shortcuts.battleground,
    x: Math.max(20, innerWidth - 560), y: 160, width: 300,
    content: el("div", { class: "bg-window" }, el("p", { class: "bg-intro", textContent: ui.battleground.intro }), list, status, leave),
    onOpen: render,
  })

  const scoreboard = el("div", { class: "bg-score panel", role: "status", "aria-label": ui.battleground.scoreLabel, hidden: true })

  function render() {
    const { queue } = state.battleground
    const inBattle = isBattlegroundMap(state.map)
    list.replaceChildren(...battlegrounds.map(bg => {
      const allowed = levelAllows(bg, state.self.level)
      const queuedHere = queue?.name === bg.name && queue.status !== "refused"
      const join = el("button", {
        type: "button", class: "btn primary small", textContent: ui.battleground.join,
        disabled: !allowed || inBattle || Boolean(queue && queue.status !== "refused"),
        title: !allowed ? ui.battleground.wrongLevel : inBattle ? ui.battleground.inBattle : "",
        onClick: () => session.battlegroundJoin(bg.name),
      })
      return el("div", { class: `bg-row${queuedHere ? " queued" : ""}${allowed ? "" : " locked"}` },
        el("div", { class: "bg-name" },
          el("strong", { textContent: bg.name.replace(/\($/, "") }),
          el("span", { class: "bg-meta", textContent: `${ui.battleground.levels(bg.minLevel, bg.maxLevel)} · ${ui.battleground.teams(bg.teamSize)}` })),
        join)
    }))
    if (!queue) status.textContent = inBattle ? ui.battleground.inBattle : ""
    else if (queue.status === "refused") status.textContent = ui.battleground.refused[queue.reason] ?? ui.battleground.refusedOther
    else if (queue.status === "accepted") status.textContent = ui.battleground.entering(queue.name)
    else status.textContent = ui.battleground.waiting(queue.name, queue.waiting ?? 1)
    leave.hidden = !queue || queue.status === "refused" || queue.status === "accepted"
    renderScore()
  }

  function renderScore() {
    const { score, camp } = state.battleground
    scoreboard.hidden = !score || !camp
    if (score) scoreboard.textContent = ui.battleground.score(sides.lion, score.lion, sides.eagle, score.eagle)
  }

  // The call to enter: a card that declines by itself shortly before the server gives up on this player.
  let card
  function admit(event) {
    card?.dismiss()
    const name = event.name
    card = ask(ui.battleground.ready(battlegroundNamed(name)?.name.replace(/\($/, "") ?? name), {
      accept: ui.battleground.enter, decline: ui.battleground.decline, seconds: admissionSeconds,
      onAccept: () => { card = undefined; session.battlegroundAnswer(true, name, event.lobby) },
      onDecline: () => { card = undefined; session.battlegroundAnswer(false, name, event.lobby) },
    })
  }

  state.on("battleground", event => {
    if (event?.type === "battlegroundReady") admit(event)
    if (event?.type === "battlegroundQueueEnded" || event?.type === "battlegroundCancelled") {
      card?.dismiss()
      card = undefined
    }
    if (event?.type === "battlegroundApplied" && event.result !== "accepted") {
      onNotice(ui.battleground.refused[event.result] ?? ui.battleground.refusedOther)
    }
    if (win.isOpen) render()
    else renderScore()
  })
  state.on("self", () => { if (win.isOpen) render() })

  return Object.assign(win, { scoreboard })
}
