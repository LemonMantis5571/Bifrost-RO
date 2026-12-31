// The Options window, in three parts. Sound: how loud everything, the music and the effects are, and a
// switch for silence. Display: how the world and the windows look. Keys: which key does what. The
// settings live in the audio engine, the display store and the key store, which remember them between
// visits.
import { effectModes, smoothings, themes } from "../display.mjs"
import { bindable, defaultKeys, keyOf } from "../keys.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const kinds = ["master", "music", "effects"]
const switches = ["sharp", "shadows", "glow", "weather", "shake", "hd"]
const parts = ["sound", "display", "keys"]

// `skins` resolves to the install's interface skins ({ name } each); the Skin choice shows only when there are some.
export function createOptions({ audio, display, keys, skins = Promise.resolve([]) }) {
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
  const effectsMode = el("select", { "aria-label": ui.display.effects },
    ...effectModes.map(mode => el("option", { value: mode, textContent: ui.display.effectChoices[mode] })))
  effectsMode.addEventListener("change", () => display.set("effects", effectsMode.value))
  const theme = el("select", { "aria-label": ui.display.theme },
    ...themes.map(name => el("option", { value: name, textContent: ui.display.themes[name] })))
  theme.addEventListener("change", () => display.set("theme", theme.value))
  const skin = el("select", { "aria-label": ui.display.skin }, el("option", { value: "", textContent: ui.display.skinDefault }))
  skin.addEventListener("change", () => display.set("skin", skin.value))
  const skinChoice = el("label", { class: "option-choice", hidden: true }, el("span", { textContent: ui.display.skin }), skin)
  const skinNote = el("p", { class: "option-note", hidden: true, textContent: ui.display.skinNote })
  skins.then(list => {
    if (!list.length) return
    skin.append(...list.map(({ name }) => el("option", { value: name, textContent: name })))
    skinChoice.hidden = false
    skinNote.hidden = false
    renderDisplay()
  }).catch(() => {})
  const flip = key => el("label", { class: "option-switch" }, boxes[key], el("span", { textContent: ui.display[key] }))
  const shown = el("div", { class: "display-options" },
    el("label", { class: "option-choice" }, el("span", { textContent: ui.display.theme }), theme),
    skinChoice,
    skinNote,
    flip("sharp"),
    el("label", { class: "option-choice" }, el("span", { textContent: ui.display.smooth }), smooth),
    flip("shadows"),
    flip("glow"),
    flip("weather"),
    flip("shake"),
    el("label", { class: "option-choice" }, el("span", { textContent: ui.display.effects }), effectsMode),
    flip("hd"),
    el("p", { class: "option-note", textContent: ui.display.hdNote }))

  function renderDisplay() {
    const settings = display.settings
    for (const key of switches) boxes[key].checked = settings[key]
    smooth.value = String(settings.smooth)
    effectsMode.value = settings.effects ?? "full"
    theme.value = settings.theme
    // A skin the install no longer has shows as the game's own.
    skin.value = [...skin.options].some(option => option.value === settings.skin) ? settings.skin : ""
    skin.disabled = settings.theme === "night"
  }
  display.onChange(renderDisplay)
  renderDisplay()

  // ---- keys ----
  // Click an action and press the key for it. While an action waits for its key, the key goes to nothing
  // else: the page says so (data-binding), and the listener below takes it first.
  let listening
  const keyButtons = {}
  const keyNote = el("p", { class: "option-note", textContent: ui.keys.hint })
  const keyList = el("div", { class: "key-list scroll" }, ...Object.keys(defaultKeys).map(action => {
    const button = el("button", { class: "key-button", type: "button", onClick: () => listen(listening === action ? undefined : action) })
    keyButtons[action] = button
    return el("div", { class: "key-row" }, el("span", { textContent: ui.keys.actions[action] }), button)
  }))
  const resetKeys = el("button", {
    class: "btn small", type: "button", textContent: ui.keys.reset,
    onClick: () => { listen(undefined); keys.reset(); keyNote.textContent = ui.keys.hint },
  })
  const keyPart = el("div", { class: "key-options" }, keyNote, keyList, el("div", { class: "key-foot" }, resetKeys))

  function renderKeys() {
    for (const [action, button] of Object.entries(keyButtons)) {
      const waiting = listening === action
      button.textContent = waiting ? ui.keys.press : keys.get(action) || ui.keys.none
      button.classList.toggle("waiting", waiting)
      button.classList.toggle("unset", !waiting && !keys.get(action))
    }
  }
  function listen(action) {
    listening = action
    if (action) document.documentElement.dataset.binding = "true"
    else delete document.documentElement.dataset.binding
    renderKeys()
  }
  addEventListener("keydown", event => {
    if (!listening) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === "Escape") return listen(undefined)
    if (event.key === "Backspace" || event.key === "Delete") {
      keys.set(listening, "")
      keyNote.textContent = ui.keys.hint
      return listen(undefined)
    }
    const key = keyOf(event)
    if (!key) return // a modifier on its own: the key itself is still to come
    if (!bindable(key)) {
      keyNote.textContent = ui.keys.reserved(key)
      return
    }
    const loser = keys.set(listening, key)
    keyNote.textContent = loser ? ui.keys.taken(key, ui.keys.actions[loser]) : ui.keys.hint
    listen(undefined)
  }, true)
  keys.onChange(renderKeys)
  renderKeys()

  // ---- the window ----
  const panes = { sound, display: shown, keys: keyPart }
  let part = "sound"
  const tabs = el("div", { class: "tabs", role: "tablist" }, ...parts.map(name => el("button", {
    type: "button", role: "tab", textContent: ui.options[name], dataset: { part: name }, onClick: () => show(name),
  })))
  const content = el("div", { class: "options-window" }, tabs, ...parts.map(name => panes[name]))
  function show(name) {
    part = name
    if (name !== "keys") listen(undefined)
    for (const tab of tabs.children) tab.setAttribute("aria-selected", String(tab.dataset.part === part))
    for (const other of parts) panes[other].hidden = other !== part
  }
  show(part)

  return createWindow({
    name: "options", title: ui.windows.options, x: 70, y: 200, width: 320, content, hint: ui.windows.shortcuts.options,
    onClose: () => listen(undefined),
  })
}
