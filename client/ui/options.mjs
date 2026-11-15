// The Options window. Sound: how loud everything, the music and the effects are, and a switch for
// silence. Display: how the world is drawn. The settings live in the audio engine and in the display
// store, which remember them between visits.
import { smoothings, themes } from "../display.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const kinds = ["master", "music", "effects"]
const switches = ["sharp", "shadows", "glow", "hd"]

export function createOptions({ audio, display }) {
  // ---- sound ----
  const rows = {}
  for (const kind of kinds) {
    const value = el("span", { class: "sound-value" })
    const slider = el("input", { type: "range", min: 0, max: 100, step: 1, "aria-label": ui.sound[kind] })
    slider.addEventListener("input", () => audio.set(kind, Number(slider.value) / 100))
    rows[kind] = { slider, value, root: el("label", { class: "sound-row" }, el("span", { textContent: ui.sound[kind] }), slider, value) }
  }
  const mute = el("input", { type: "checkbox" })
  mute.addEventListener("change", () => audio.set("muted", mute.checked))
  const sound = el("div", { class: "sound-window" },
    ...kinds.map(kind => rows[kind].root),
    el("label", { class: "option-switch" }, mute, el("span", { textContent: ui.sound.mute })))

  function renderSound() {
    const volumes = audio.volumes
    for (const kind of kinds) {
      const percent = Math.round(volumes[kind] * 100)
      // A slider that is being dragged already shows its own value.
      if (document.activeElement !== rows[kind].slider) rows[kind].slider.value = String(percent)
      rows[kind].value.textContent = `${percent}%`
    }
    mute.checked = volumes.muted
    sound.classList.toggle("muted", volumes.muted)
  }
  audio.onChange(renderSound)
  renderSound()

  // ---- display ----
  const boxes = {}
  for (const key of switches) {
    const box = el("input", { type: "checkbox" })
    box.addEventListener("change", () => display.set(key, box.checked))
    boxes[key] = box
  }
  const smooth = el("select", { "aria-label": ui.display.smooth },
    ...smoothings.map(times => el("option", { value: String(times), textContent: ui.display.smoothChoices[times] })))
  smooth.addEventListener("change", () => display.set("smooth", Number(smooth.value)))
  const theme = el("select", { "aria-label": ui.display.theme },
    ...themes.map(name => el("option", { value: name, textContent: ui.display.themes[name] })))
  theme.addEventListener("change", () => display.set("theme", theme.value))
  const flip = key => el("label", { class: "option-switch" }, boxes[key], el("span", { textContent: ui.display[key] }))
  const shown = el("div", { class: "display-options" },
    el("label", { class: "option-choice" }, el("span", { textContent: ui.display.theme }), theme),
    flip("sharp"),
    el("label", { class: "option-choice" }, el("span", { textContent: ui.display.smooth }), smooth),
    flip("shadows"),
    flip("glow"),
    flip("hd"),
    el("p", { class: "option-note", textContent: ui.display.hdNote }))

  function renderDisplay() {
    const settings = display.settings
    for (const key of switches) boxes[key].checked = settings[key]
    smooth.value = String(settings.smooth)
    theme.value = settings.theme
  }
  display.onChange(renderDisplay)
  renderDisplay()

  const content = el("div", { class: "options-window" },
    el("h4", { textContent: ui.options.sound }), sound,
    el("h4", { textContent: ui.options.display }), shown)

  return createWindow({
    name: "options", title: ui.windows.options, x: 70, y: 200, width: 300, content, hint: ui.windows.shortcuts.options,
  })
}
