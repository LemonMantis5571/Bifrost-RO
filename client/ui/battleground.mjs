// The Battlegrounds window (the original client's "Battle" button): the battlegrounds this character can queue
// for, the queue it waits in, and the call to enter when a match is ready. In a battleground a small scoreboard
// shows how the two sides stand. The queue itself is rAthena's (feature.bgqueue, packets 0x08d7 to 0x090e).
// Below the queues, players pick the gear of the host's battleground bots (Bifrost's own, battleground-mode.mjs).
import { askBotMode, botModeView, chooseBotMode } from "../battleground-mode.mjs"
import { battlegroundNamed, battlegrounds, isBattlegroundMap, levelAllows, sides } from "../battlegrounds.mjs"
import { battlegroundQueueKinds } from "../protocol.mjs"
import { statusBadgesFor } from "../state.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { ask } from "./menu.mjs"
import { createWindow } from "./window.mjs"

// rAthena withdraws the call after 20 seconds (bg_on_ready_expire); answer a little before that.
const admissionSeconds = 18

export function createBattleground({ state, session, invite, onNotice = (..._) => {}, spectating = false }) {
  let applying
  let applicationTimer
  let appliedRoster
  const partyRoster = () => [...(state.party?.members.keys() ?? [])].sort((a, b) => a - b).join(":")
  const status = el("p", { class: "bg-status", "aria-live": "polite" })
  const list = el("div", { class: "bg-list" })
  const leave = el("button", {
    type: "button", class: "btn wide", textContent: ui.battleground.leave, hidden: true,
    onClick: () => { if (state.battleground.queue?.name) session.battlegroundLeave(state.battleground.queue.name) },
  })
  const tierButtons = el("div", { class: "bg-tiers", role: "radiogroup", "aria-label": ui.battleground.bots.label })
  const botNote = el("p", { class: "bg-bots-note" })
  const botStatus = el("p", { class: "bg-bots-status", "aria-live": "polite" })
  const bots = el("div", { class: "bg-bots" },
    el("div", { class: "bg-bots-head" }, el("strong", { textContent: ui.battleground.bots.title }), tierButtons), botNote, botStatus)
  const win = createWindow({
    name: "battleground", title: ui.windows.battleground, hint: ui.windows.shortcuts.battleground,
    x: Math.max(20, innerWidth - 560), y: 160, width: 300,
    content: el("div", { class: "bg-window" }, el("p", { class: "bg-intro", textContent: ui.battleground.intro }), list, status, leave, bots),
    onOpen: () => {
      render()
      askBotMode(invite).then(showMode)
    },
  })

  let mode
  function showMode(answer) {
    mode = answer
    const view = botModeView(mode)
    tierButtons.replaceChildren(...view.options.map(option => el("button", {
      type: "button", role: "radio", "aria-checked": String(option.chosen), title: option.note, disabled: view.disabled,
      class: `btn small${option.chosen ? " primary" : ""}${option.pending ? " pending" : ""}`, textContent: option.name,
      onClick: () => chooseBotMode(invite, option.tier).then(showMode),
    })))
    botNote.textContent = view.note
    botStatus.textContent = view.status
  }
  showMode(undefined)
  // A new tier waits for the bots' matches to end; while the window is open, ask now and then until it has.
  setInterval(() => {
    if (win.isOpen && mode?.pending) askBotMode(invite).then(showMode)
  }, 5000)

  const scoreText = el("div", { class: "bg-score-line" })
  const teamStrip = el("div", { class: "bg-team-strip" })
  const scoreboard = el("div", { class: "bg-score panel", role: "status", "aria-label": ui.battleground.scoreLabel, hidden: true }, scoreText, teamStrip)

  function render() {
    const { queue } = state.battleground
    const inBattle = isBattlegroundMap(state.map)
    list.replaceChildren(...battlegrounds.map(bg => {
      const allowed = levelAllows(bg, state.self.level)
      const queuedHere = queue?.name === bg.name && queue.status !== "refused"
      const inParty = Boolean(state.party)
      const partyLeader = state.party?.members.get(state.accountId)?.leader
      const join = el("button", {
        type: "button", class: "btn primary small", textContent: inParty ? ui.battleground.joinParty : ui.battleground.join,
        disabled: spectating || Boolean(applying) || !allowed || inBattle || (inParty && !partyLeader) || Boolean(queue && queue.status !== "refused"),
        title: !allowed ? ui.battleground.wrongLevel : inBattle ? ui.battleground.inBattle : inParty ? ui.battleground.partyQueue : "",
        onClick: () => {
          if (applying) return
          applying = bg.name
          appliedRoster = partyRoster()
          render()
          applicationTimer = setTimeout(() => { applying = undefined; render() }, 8000)
          session.battlegroundJoin(bg.name, inParty ? battlegroundQueueKinds.party : battlegroundQueueKinds.solo)
        },
      })
      return el("div", { class: `bg-row${queuedHere ? " queued" : ""}${allowed ? "" : " locked"}` },
        el("div", { class: "bg-name" },
          el("strong", { textContent: bg.name.replace(/\($/, "") }),
          el("span", { class: "bg-meta", textContent: `${ui.battleground.levels(bg.minLevel, bg.maxLevel)} · ${ui.battleground.teams(bg.teamSize)}` })),
        // Watching opens a spectator link in its own tab, so the player's own game stays as it is.
        el("div", { class: "bg-actions" },
          el("a", {
            class: "btn small", href: `/#invite=${invite}&watch=${bg.map}`, target: "_blank", rel: "noopener",
            textContent: ui.spectate.watch, title: ui.spectate.watchTitle(bg.name.replace(/\($/, "")),
          }),
          join))
    }))
    if (applying) status.textContent = ui.battleground.applying
    else if (!queue) status.textContent = inBattle ? ui.battleground.inBattle : ""
    else if (queue.status === "refused") status.textContent = ui.battleground.refused[queue.reason] ?? ui.battleground.refusedOther
    else if (queue.status === "accepted") status.textContent = ui.battleground.entering(queue.name)
    else status.textContent = ui.battleground.waiting(queue.name, queue.waiting ?? 1)
    if (!applying && queue?.status === "waiting" && appliedRoster !== undefined && appliedRoster !== partyRoster()) {
      status.textContent += ` ${ui.battleground.partyChanged}`
    }
    leave.hidden = !queue || queue.status === "refused" || queue.status === "accepted" || queue.status === "ready"
    renderScore()
  }

  function renderScore() {
    const { score, camp, team } = state.battleground
    // A spectator has no team of their own and still sees the score.
    scoreboard.hidden = (!score && !camp) || (!camp && !spectating)
    scoreText.textContent = score ? ui.battleground.score(sides.lion, score.lion, sides.eagle, score.eagle) : ""
    if (!camp || !team?.size) {
      teamStrip.replaceChildren()
      teamStrip.hidden = true
      return
    }
    teamStrip.hidden = false
    const mates = [...team.values()].filter(m => m.id !== state.accountId && (m.name || m.maxHp > 0))
    teamStrip.replaceChildren(...mates.map(m => {
      const pct = m.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((m.hp / m.maxHp) * 100))) : 100
      const badges = statusBadgesFor(state.entityStates.get(m.id))
      return el("div", { class: `bg-mate${m.maxHp > 0 && m.hp <= 0 ? " dead" : ""}` },
        el("div", { class: "bg-mate-head" },
          el("span", { class: "bg-mate-name", textContent: m.name || `#${m.id}` }),
          ...badges.map(b => el("span", { class: `status-pill ${b.tone}`, title: b.label, textContent: b.code }))),
        el("div", { class: "bg-mate-hp" }, el("div", { class: "bg-mate-hp-fill", style: { width: `${pct}%` } })))
    }))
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

  state.on("entityStates", renderScore)
  state.on("battleground", event => {
    if (event?.type === "battlegroundApplied" && event.result === "accepted" && !applying) appliedRoster = partyRoster()
    if (event?.type === "battlegroundQueueEnded" || (event?.type === "battlegroundCancelled" && event.ok)) appliedRoster = undefined
    if (["battlegroundApplied", "battlegroundQueue", "battlegroundReady", "battlegroundQueueEnded"].includes(event?.type)) {
      clearTimeout(applicationTimer)
      applying = undefined
    }
    if (event?.type === "battlegroundReady") admit(event)
    if (event?.type === "battlegroundQueueEnded" || event?.type === "battlegroundCancelled") {
      card?.dismiss()
      card = undefined
    }
    if (event?.type === "battlegroundApplied" && !["accepted", "duplicate"].includes(event.result)) {
      onNotice(ui.battleground.refused[event.result] ?? ui.battleground.refusedOther)
    }
    if (win.isOpen) render()
    else renderScore()
  })
  state.on("self", () => { if (win.isOpen) render() })
  state.on("party", () => { if (win.isOpen) render() })

  return Object.assign(win, { scoreboard })
}
