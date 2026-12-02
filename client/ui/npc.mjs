// The NPC conversation window: who speaks, what they say a page at a time, the choices they offer, and
// prompts for a number or some text.
//
// The speaker is drawn beside their words and named in the title. Scripts write the name as the first
// line of every page ("[Kafra Employee]"); that line is left out, and a line naming somebody else is
// shown as a speaker.
//
// A script's choices arrive as a plain list. They are shown as buttons, in columns when there are many,
// with the way out ("Cancel", "Nothing, thank you") apart from them at the bottom, and a box to type in
// when the list is long (every town of the world): see npc-menu.mjs. The keyboard works throughout:
// Enter or Space for Next and Close, the arrow keys and Enter (or a digit) to choose.
import { imageToCanvas } from "../assets.mjs"
import { filterChoices, layOut, moveMark } from "../npc-menu.mjs"
import { drawCreature } from "../render/portrait.mjs"
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"
import { coloured, el, stripColours } from "./dom.mjs"
import { interfaceFolder } from "./icons.mjs"
import { createWindow } from "./window.mjs"

// "[Name]" on a line of its own: who is speaking.
const speakerOf = line => /^\s*\[([^\]]{1,40})\]\s*$/.exec(stripColours(line))?.[1].trim()
const same = (a, b) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0

export function createNpcWindow({ state, session, locale, assets }) {
  const portrait = el("canvas", { class: "npc-portrait", width: 96, height: 128, "aria-hidden": "true" })
  const text = el("div", { class: "npc-text scroll" })
  const talk = el("div", { class: "npc-talk" }, portrait, text)
  const filter = el("input", { class: "input npc-filter", type: "search", placeholder: ui.npc.filter, "aria-label": ui.npc.filter })
  const menu = el("div", { class: "npc-menu scroll", role: "listbox" })
  const actions = el("div", { class: "npc-actions" })
  // The list that has been answered and waits for the server: it stays in view, switched off.
  let answered
  // The list currently rendered (by reference), so consecutive menus reset filter and selection cleanly.
  let lastMenu
  // The page whose Next has been pressed, until the server sends the page after it.
  let turned
  let marked = 0
  // Whose picture the canvas holds, by the NPC's id.
  let drawn
  let cancelledMenu = false

  // NPC Cutin illustration overlay (ZC_SHOW_IMAGE2 / 0x01b3), drawn behind the dialog just like Ragexe.
  const cutinLayer = el("div", { class: "npc-cutin", hidden: true, "aria-hidden": "true" })
  const uiContainer = typeof document !== "undefined" ? document.getElementById("ui") : null
  uiContainer?.append(cutinLayer)
  let cutinToken = 0

  async function renderCutin() {
    const token = ++cutinToken
    const info = state.cutin
    if (!info?.name || info.position === 255 || !assets) {
      cutinLayer.hidden = true
      cutinLayer.replaceChildren()
      return
    }
    const base = info.name.replace(/\\/g, "/").replace(/\.(bmp|png|tga)$/i, "")
    let image
    for (const ext of ["bmp", "png"]) {
      try {
        image = await assets.image(`data/texture/${interfaceFolder}/illust/${base}.${ext}`)
        if (image) break
      } catch { /* try next */ }
    }
    if (token !== cutinToken) return
    if (!image) {
      cutinLayer.hidden = true
      cutinLayer.replaceChildren()
      return
    }
    const canvas = imageToCanvas(image)
    canvas.className = "npc-cutin-image"
    const pos = info.position === 0 ? "left" : info.position === 2 ? "right" : info.position === 3 || info.position === 4 ? "modal" : "center"
    cutinLayer.dataset.pos = pos
    cutinLayer.replaceChildren(canvas)
    cutinLayer.hidden = false
  }

  // Tells the server the conversation is over. Even after the script has said "close", the server keeps
  // the player busy until the client answers with its close packet, so every way of ending sends it.
  const finish = () => {
    const npc = state.npc
    if (npc && !cancelledMenu) session.npcCancel(npc.id)
    cancelledMenu = false
    state.npc = undefined
    if (state.cutin) {
      state.cutin = undefined
      renderCutin()
    }
    answered = undefined
    turned = undefined
    lastMenu = undefined
  }

  const win = createWindow({
    name: "npc", title: ui.windows.npc, x: Math.max(20, Math.round(innerWidth / 2 - 250)), y: Math.max(80, innerHeight - 520), width: 500,
    content: el("div", { class: "npc-window" }, talk, filter, menu, actions),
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
    if (answered === npc.menu) return
    answered = npc.menu
    cancelledMenu = true
    session.npcSelect(npc.id, 255)
    win.close()
  }
  // The page stays "waiting" until the server sends what follows: tracked by the server's `npcNext` page
  // counter so consecutive `next -> input -> next` pauses can never lock the Next button.
  const next = npc => {
    if (turned === npc.page) return
    turned = npc.page
    session.npcContinue(npc.id)
    render()
  }

  const buttons = () => [...menu.querySelectorAll("button")]
  function mark(index) {
    const rows = buttons()
    if (!rows.length) return
    marked = Math.max(0, Math.min(rows.length - 1, index))
    rows.forEach((row, at) => row.setAttribute("aria-selected", String(at === marked)))
    rows[marked].scrollIntoView({ block: "nearest" })
  }

  // The speaker's picture: the NPC's own sprite, standing and facing the reader.
  function showSpeaker(npc) {
    if (drawn === npc.id) return
    drawn = npc.id
    portrait.hidden = true
    const sprite = locale?.entity(state.entities.get(npc.id)?.job)?.sprite
    if (!sprite || !assets) return
    drawCreature(portrait, { assets, sprite }).then(shown => {
      if (drawn === npc.id) portrait.hidden = !shown
    }).catch(() => {})
  }

  // The choices as buttons. Typing in the box above them leaves the ones that match.
  function showChoices(npc, waitingForServer) {
    const { choices, out, columns, filter: wantsFilter } = layOut(npc.menu)
    filter.hidden = !wantsFilter || waitingForServer
    const shown = wantsFilter ? filterChoices(choices, filter.value) : choices
    menu.style.setProperty("--columns", String(columns))
    menu.dataset.columns = String(columns)
    menu.replaceChildren(...shown.map((choice, at) => el("button", {
      type: "button", role: "option", disabled: waitingForServer, onClick: () => choose(npc, choice.index),
      onPointerenter: () => { if (!waitingForServer) mark(at) },
    },
    // The first nine can be picked by their digit while nothing is typed in the box.
    el("span", { class: "digit", textContent: !wantsFilter && at < 9 ? String(at + 1) : "" }),
    el("span", { class: "label", textContent: choice.label }))))
    if (!shown.length) menu.append(el("p", { class: "empty-note", textContent: ui.npc.noMatch }))
    menu.classList.toggle("answered", Boolean(waitingForServer))
    if (waitingForServer) return
    mark(Math.min(marked, shown.length - 1))
    // The way out stands apart: the script's own when it has one, otherwise Cancel.
    actions.append(out
      ? el("button", { class: "btn small", type: "button", textContent: out.label, onClick: () => choose(npc, out.index) })
      : el("button", { class: "btn small", type: "button", textContent: ui.npc.cancel, onClick: () => cancel(npc) }))
  }

  function render() {
    const npc = state.npc
    if (!npc) {
      answered = undefined
      drawn = undefined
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
    showSpeaker(npc)
    text.replaceChildren(...npc.lines.map((line, index) => {
      const speaker = speakers[index]
      if (speaker) return same(speaker, title) ? null : el("p", { class: "speaker", textContent: speaker })
      return line.trim() ? el("p", {}, coloured(line)) : el("p", { class: "gap" })
    }).filter(Boolean))
    talk.classList.toggle("silent", !text.childElementCount)
    text.scrollTop = text.scrollHeight

    menu.replaceChildren()
    actions.replaceChildren()
    filter.hidden = true
    const waitingForServer = Boolean(npc.menu && answered === npc.menu)
    if (npc.menu) {
      if (lastMenu !== npc.menu) {
        // A new list starts with nothing typed and its first choice marked.
        filter.value = ""
        lastMenu = npc.menu
        marked = 0
      }
      showChoices(npc, waitingForServer)
    } else if (npc.input) {
      const numeric = npc.input === "number"
      const input = el("input", { class: "input", type: numeric ? "number" : "text", placeholder: numeric ? ui.npc.number : ui.npc.text, "aria-label": numeric ? ui.npc.number : ui.npc.text })
      const submit = () => {
        session.npcInput(npc.id, npc.input, input.value)
        npc.input = undefined
        npc.turnOnNextSay = true
        turned = undefined
        render()
      }
      input.addEventListener("keydown", event => {
        event.stopPropagation()
        if (event.key === "Enter") submit()
        else if (event.key === "Escape") { event.preventDefault(); win.close() }
      })
      actions.append(
        input,
        el("button", { class: "btn small", type: "button", textContent: ui.npc.cancel, onClick: () => win.close() }),
        el("button", { class: "btn small primary", type: "button", textContent: ui.npc.submit, onClick: submit }),
      )
      queueMicrotask(() => input.focus())
    } else if (npc.closed) {
      actions.append(el("button", { class: "btn small primary", type: "button", textContent: ui.npc.close, onClick: () => win.close() }))
    } else if (npc.waiting) {
      actions.append(el("button", { class: "btn small primary", type: "button", textContent: ui.npc.next, disabled: turned === npc.page, onClick: () => next(npc) }))
    }
    menu.hidden = !npc.menu
    actions.hidden = !actions.childElementCount
    win.closeButton.disabled = Boolean(npc.waiting && !npc.closed)
    win.open()
    if (npc.menu && !filter.hidden && document.activeElement !== filter) queueMicrotask(() => filter.focus())
  }

  // Typing in the box narrows the list; its arrow keys and Enter still move and choose.
  filter.addEventListener("input", () => {
    marked = 0
    if (state.npc?.menu) render()
  })
  filter.addEventListener("keydown", event => {
    const npc = state.npc
    if (!npc?.menu || answered === npc.menu) return
    event.stopPropagation()
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      mark(moveMark(marked, event.key, buttons().length, Number(menu.dataset.columns) || 1))
    } else if (event.key === "Enter") {
      event.preventDefault()
      buttons()[marked]?.click()
    } else if (event.key === "Escape") {
      event.preventDefault()
      if (filter.value) { filter.value = ""; render() } else cancel(npc)
    }
  })

  // The keyboard, while a conversation is open and nothing is being typed anywhere.
  addEventListener("keydown", event => {
    const npc = state.npc
    if (event.repeat || !npc || !win.isOpen || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return
    const handled = () => { event.preventDefault(); event.stopPropagation() }
    if (npc.menu && answered !== npc.menu) {
      const rows = buttons()
      if (event.key.startsWith("Arrow")) { handled(); mark(moveMark(marked, event.key, rows.length, Number(menu.dataset.columns) || 1)) }
      else if (event.key === "Enter" || event.key === " ") { handled(); rows[marked]?.click() }
      else if (/^[1-9]$/.test(event.key) && rows[Number(event.key) - 1]?.querySelector(".digit").textContent) { handled(); rows[Number(event.key) - 1].click() }
    } else if (!npc.menu && !npc.input && (event.key === "Enter" || event.key === " ")) {
      if (npc.closed) { handled(); win.close() }
      else if (npc.waiting) { handled(); next(npc) }
    }
  }, true)

  state.on("npc", render)
  state.on("cutin", renderCutin)
  return Object.assign(win, { plainText: () => stripColours(state.npc?.lines.join(" ") ?? "") })
}
