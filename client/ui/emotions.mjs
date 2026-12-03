// The Emotions window (Alt+M, /emotion): every emotion a player can show, drawn from the game's emotion sprite
// with its command under it, as the original client's emotion list (Alt+L there) shows them; and the ten chat
// shortcuts of Alt+1 to Alt+0, which the original client sets in its own Alt+M window. Clicking a face shows it;
// a shortcut line is sent as if typed when its key is pressed (client/main.mjs).
import { preferences } from "../preferences.mjs"
import { emotionList, macroCount, readMacros, saveMacros } from "../emotions.mjs"
import { drawSpriteFrame } from "../render/portrait.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

// data/sprite/<effect folder>/emotion, the folder's Korean name spelled with code points (client text is English).
const emotionSprite = `${String.fromCodePoint(0xc774, 0xd329, 0xd2b8)}/emotion`

export function createEmotions({ assets, keys, onEmote }) {
  const words = ui.emotions
  let macros = readMacros()
  let drawn = false
  const grid = el("div", { class: "emotion-grid", role: "list" })
  const lines = el("div", { class: "macro-lines" })
  const content = el("div", { class: "emotions-window" },
    el("p", { class: "muted small", textContent: words.hint }), grid,
    el("h4", { textContent: words.shortcuts }), el("p", { class: "muted small", textContent: words.shortcutsHint }), lines)
  const win = createWindow({
    name: "emotions", title: ui.windows.emotions, hint: ui.windows.shortcuts.emotions, x: Math.max(20, innerWidth - 700), y: 120, width: 380, content,
    onOpen: () => {
      if (!drawn) drawFaces()
      drawLines()
    },
  })

  // The faces are drawn once, the first time the window opens.
  function drawFaces() {
    drawn = true
    grid.replaceChildren(...emotionList.map(({ id, action, command }) => {
      const canvas = el("canvas", { width: 40, height: 40, "aria-hidden": "true" })
      drawSpriteFrame(canvas, { assets, sprite: emotionSprite, action }).catch(() => {})
      return el("button", { type: "button", class: "emotion", title: command, "aria-label": command, role: "listitem", onClick: () => onEmote(id) },
        canvas, el("span", { textContent: command }))
    }))
  }

  function drawLines() {
    lines.replaceChildren(...Array.from({ length: macroCount }, (_, slot) => {
      const input = el("input", { class: "input small", maxLength: 200, value: macros[slot], "aria-label": words.slot(keyOf(slot)), placeholder: words.empty, autocomplete: "off", spellcheck: false })
      input.addEventListener("keydown", event => event.stopPropagation())
      input.addEventListener("change", () => {
        macros = macros.map((line, at) => (at === slot ? input.value.trim() : line))
        saveMacros(macros)
      })
      return el("label", { class: "macro-line" }, el("span", { class: "key", textContent: keyOf(slot) || words.noKey }), input)
    }))
  }

  preferences.onRestore(() => { macros = readMacros(); if (win.isOpen) drawLines() })
  const keyOf = slot => keys.get(`macro${slot + 1}`)
  keys.onChange(() => { if (win.isOpen) drawLines() })

  return Object.assign(win, {
    // The line of chat shortcut `slot` (0 for Alt+1), as last saved.
    macro: slot => macros[slot] ?? "",
  })
}
