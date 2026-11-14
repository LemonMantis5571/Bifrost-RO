// The Sound window: how loud everything, the music and the effects are, and a switch for silence.
// The settings live in the audio engine, which remembers them between visits.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const kinds = ["master", "music", "effects"]

export function createSound({ audio }) {
  const rows = {}
  for (const kind of kinds) {
    const value = el("span", { class: "sound-value" })
    const slider = el("input", { type: "range", min: 0, max: 100, step: 1, "aria-label": ui.sound[kind] })
    slider.addEventListener("input", () => audio.set(kind, Number(slider.value) / 100))
    rows[kind] = { slider, value, root: el("label", { class: "sound-row" }, el("span", { textContent: ui.sound[kind] }), slider, value) }
  }
  const mute = el("input", { type: "checkbox" })
  mute.addEventListener("change", () => audio.set("muted", mute.checked))
  const content = el("div", { class: "sound-window" },
    ...kinds.map(kind => rows[kind].root),
    el("label", { class: "sound-mute" }, mute, el("span", { textContent: ui.sound.mute })))

  function render() {
    const volumes = audio.volumes
    for (const kind of kinds) {
      const percent = Math.round(volumes[kind] * 100)
      // A slider that is being dragged already shows its own value.
      if (document.activeElement !== rows[kind].slider) rows[kind].slider.value = String(percent)
      rows[kind].value.textContent = `${percent}%`
    }
    mute.checked = volumes.muted
    content.classList.toggle("muted", volumes.muted)
  }
  audio.onChange(render)
  render()

  return createWindow({
    name: "sound", title: ui.windows.sound, x: 70, y: 250, width: 290, content, hint: ui.windows.shortcuts.sound,
  })
}
