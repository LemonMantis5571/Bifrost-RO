// NPC conversation window: dialogue text, Next / Close, menus and prompts.
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"
import { coloured, el, stripColours } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createNpcWindow({ state, session }) {
  const name = el("div", { class: "npc-name" })
  const text = el("div", { class: "npc-text" })
  const actions = el("div", { class: "npc-actions" })
  const menu = el("div", { class: "npc-menu" })
  const win = createWindow({
    name: "npc", title: ui.windows.npc, x: 300, y: 120, width: 380,
    content: el("div", { class: "npc-window" }, name, text, menu, actions),
    onClose: () => {
      const npc = state.npc
      if (npc && !npc.closed) session.npcCancel(npc.id)
      state.npc = undefined
    },
  })

  function render() {
    const npc = state.npc
    if (!npc) return win.close()
    const label = state.entities.get(npc.id)?.name
    name.textContent = label ? GameState.displayName(label) : ""
    text.replaceChildren(...npc.lines.map(line => el("p", {}, coloured(line))))
    menu.replaceChildren()
    actions.replaceChildren()
    if (npc.menu) {
      npc.menu.forEach((option, index) => menu.append(el("button", {
        type: "button", onClick: () => { npc.menu = undefined; session.npcSelect(npc.id, index + 1) },
      }, coloured(option))))
      // Most scripts end their menu with their own Cancel entry; only add one when they do not.
      if (!/^cancel$/i.test(stripColours(npc.menu.at(-1)).trim())) {
        menu.append(el("button", { type: "button", onClick: () => { session.npcSelect(npc.id, 255); win.close() } }, ui.npc.cancel))
      }
    } else if (npc.input) {
      const input = el("input", { type: npc.input === "number" ? "number" : "text", "aria-label": npc.input === "number" ? ui.npc.number : ui.npc.text })
      actions.append(input, el("button", { type: "button", textContent: ui.npc.submit, onClick: () => { session.npcInput(npc.id, npc.input, input.value); npc.input = undefined } }))
    } else if (npc.closed) {
      actions.append(el("button", { type: "button", textContent: ui.npc.close, onClick: () => win.close() }))
    } else if (npc.waiting) {
      actions.append(el("button", { type: "button", textContent: ui.npc.next, onClick: () => { npc.waiting = false; session.npcContinue(npc.id) } }))
    }
    win.open()
  }

  state.on("npc", render)
  return Object.assign(win, { plainText: () => stripColours(state.npc?.lines.join(" ") ?? "") })
}
