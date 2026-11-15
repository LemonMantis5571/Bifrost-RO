// The NPC conversation window: what the NPC says a page at a time, Next / Close, a list to choose from
// and prompts for a number or some text.
//
// The speaker's name is the window's title. Scripts write it as the first line of every page
// ("[Kafra Employee]"); that line is left out, and a line naming somebody else is shown as a speaker.
// A long list scrolls inside the window. The keyboard works throughout: Enter or Space for Next and
// Close, the arrow keys and Enter (or a digit) to choose from a list.
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"
import { coloured, el, stripColours } from "./dom.mjs"
import { createWindow } from "./window.mjs"

// "[Name]" on a line of its own: who is speaking.
const speakerOf = line => /^\s*\[([^\]]{1,40})\]\s*$/.exec(stripColours(line))?.[1].trim()
const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0

export function createNpcWindow({ state, session }) {
  const text = el("div", { class: "npc-text scroll" })
  const menu = el("div", { class: "npc-menu scroll", role: "listbox" })
  const actions = el("div", { class: "npc-actions" })
  // The list that has been answered and waits for the server: it stays in view, switched off.
  let answered
  // The page whose Next has been pressed, until the server sends the page after it.
  let turned
  let marked = 0

  // Tells the server the conversation is over. Even after the script has said "close", the server keeps
  // the player busy until the client answers with its close packet, so every way of ending sends it.
  const finish = () => {
    const npc = state.npc
    if (npc) session.npcCancel(npc.id)
    state.npc = undefined
    answered = undefined
  }

  const win = createWindow({
    name: "npc", title: ui.windows.npc, x: Math.max(20, Math.round(innerWidth / 2 - 220)), y: Math.max(80, innerHeight - 470), width: 440,
    content: el("div", { class: "npc-window" }, text, menu, actions),
    // Closing at a "Next" pause would make the server carry on with the script and open the window again, so
    // the conversation has to be read to its end (a list or a prompt can still be cancelled).
    canClose: () => !state.npc || state.npc.closed || !state.npc.waiting,
    onClose: finish,
  })

  const choose = (npc, index) => {
    if (answered === npc.menu) return
    answered = npc.menu
    session.npcSelect(npc.id, index + 1)
    render()
  }
  const cancel = npc => {
    session.npcSelect(npc.id, 255)
    win.close()
  }
  // The page stays "waiting" until the server sends what follows: the game state turns the page when the
  // next words arrive (see GameState's npcSay), so the new page does not pile up under the old one.
  const next = npc => {
    if (turned === npc.lines) return
    turned = npc.lines
    session.npcContinue(npc.id)
    render()
  }

  function mark(index) {
    const rows = [...menu.children]
    if (!rows.length) return
    marked = (index + rows.length) % rows.length
    rows.forEach((row, at) => row.setAttribute("aria-selected", String(at === marked)))
    rows[marked].scrollIntoView({ block: "nearest" })
  }

  function render() {
    const npc = state.npc
    if (!npc) {
      answered = undefined
      return win.close()
    }
    // A script that ends without anything left to read (it warped the player, opened a shop) needs no
    // window with a lone Close button.
    if (npc.closed && !npc.lines.length && !npc.input) {
      if (win.isOpen) win.close()
      else finish()
      return
    }
    // The window is named after whoever speaks: the name the script gives ("[Prontera Guide]"), which
    // stands for the pages after it as well, or else the name over the NPC's head.
    const known = state.entities.get(npc.id)?.name
    const speakers = npc.lines.map(speakerOf)
    npc.speaker = speakers.find(Boolean) ?? npc.speaker
    const title = npc.speaker ?? (known ? GameState.displayName(known) : ui.windows.npc)
    win.setTitle(title)
    text.replaceChildren(...npc.lines.map((line, index) => {
      const speaker = speakers[index]
      if (speaker) return same(speaker, title) ? null : el("p", { class: "speaker", textContent: speaker })
      return line.trim() ? el("p", {}, coloured(line)) : el("p", { class: "gap" })
    }).filter(Boolean))
    text.hidden = !text.childElementCount
    text.scrollTop = text.scrollHeight

    menu.replaceChildren()
    actions.replaceChildren()
    const waitingForServer = npc.menu && answered === npc.menu
    if (npc.menu) {
      npc.menu.forEach((option, index) => menu.append(el("button", {
        type: "button", role: "option", disabled: waitingForServer, onClick: () => choose(npc, index),
        onPointerenter: () => { if (!waitingForServer) mark(index) },
      }, index < 9 ? el("span", { class: "digit", textContent: String(index + 1) }) : el("span", { class: "digit" }), el("span", {}, coloured(option)))))
      menu.classList.toggle("answered", Boolean(waitingForServer))
      if (!waitingForServer) {
        mark(Math.min(marked, npc.menu.length - 1))
        // Most scripts end their list with their own Cancel; only add one when they do not.
        if (!/^cancel$/i.test(stripColours(npc.menu.at(-1)).trim())) {
          actions.append(el("button", { class: "btn small", type: "button", textContent: ui.npc.cancel, onClick: () => cancel(npc) }))
        }
      }
    } else if (npc.input) {
      const numeric = npc.input === "number"
      const input = el("input", { class: "input", type: numeric ? "number" : "text", placeholder: numeric ? ui.npc.number : ui.npc.text, "aria-label": numeric ? ui.npc.number : ui.npc.text })
      const submit = () => { session.npcInput(npc.id, npc.input, input.value); npc.input = undefined; render() }
      input.addEventListener("keydown", event => { event.stopPropagation(); if (event.key === "Enter") submit() })
      actions.append(input, el("button", { class: "btn small primary", type: "button", textContent: ui.npc.submit, onClick: submit }))
      queueMicrotask(() => input.focus())
    } else if (npc.closed) {
      actions.append(el("button", { class: "btn small primary", type: "button", textContent: ui.npc.close, onClick: () => win.close() }))
    } else if (npc.waiting) {
      actions.append(el("button", { class: "btn small primary", type: "button", textContent: ui.npc.next, disabled: turned === npc.lines, onClick: () => next(npc) }))
    }
    menu.hidden = !npc.menu
    actions.hidden = !actions.childElementCount
    win.closeButton.disabled = Boolean(npc.waiting && !npc.closed)
    win.open()
  }

  // The keyboard, while a conversation is open and nothing is being typed anywhere.
  addEventListener("keydown", event => {
    const npc = state.npc
    if (!npc || !win.isOpen || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return
    const handled = () => { event.preventDefault(); event.stopPropagation() }
    if (npc.menu && answered !== npc.menu) {
      if (event.key === "ArrowDown") { handled(); mark(marked + 1) }
      else if (event.key === "ArrowUp") { handled(); mark(marked - 1) }
      else if (event.key === "Enter" || event.key === " ") { handled(); choose(npc, marked) }
      else if (/^[1-9]$/.test(event.key) && Number(event.key) <= npc.menu.length) { handled(); choose(npc, Number(event.key) - 1) }
    } else if (!npc.menu && !npc.input && (event.key === "Enter" || event.key === " ")) {
      if (npc.closed) { handled(); win.close() }
      else if (npc.waiting) { handled(); next(npc) }
    }
  }, true)

  state.on("npc", render)
  return Object.assign(win, { plainText: () => stripColours(state.npc?.lines.join(" ") ?? "") })
}
