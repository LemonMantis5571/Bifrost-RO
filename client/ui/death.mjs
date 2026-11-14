// Shown while the character lies dead: the only way on is back to the save point.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

export function createDeathWindow({ state, session }) {
  const button = el("button", {
    type: "button", class: "btn primary wide", textContent: ui.death.respawn,
    onClick: () => {
      button.disabled = true
      session.respawn()
      // If the request is lost the button comes back, so the player is never stuck on the ground.
      setTimeout(() => { button.disabled = false }, 4000)
    },
  })
  const win = createWindow({
    name: "death", title: ui.death.title, x: Math.max(20, Math.round(innerWidth / 2 - 150)), y: 140, width: 300,
    content: el("div", { class: "death-window" }, el("p", { textContent: ui.death.message }), button),
    canClose: () => !state.self.dead,
  })
  win.closeButton.hidden = true
  state.on("self", () => {
    if (state.self.dead) {
      if (!win.isOpen) button.disabled = false
      win.open()
    } else {
      win.close()
    }
  })
  return win
}
