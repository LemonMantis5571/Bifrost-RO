// The always-visible interface: character vitals, location, chat and the window buttons.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

const percent = (value, max) => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0)

function meter(kind, label) {
  const fill = el("div", { class: "fill" })
  const value = el("div", { class: "value" })
  return {
    root: el("div", { class: `meter ${kind}` }, el("span", { textContent: label }), el("div", { class: "bar" }, fill, value)),
    set(current, max, text) {
      fill.style.width = `${percent(current, max)}%`
      value.textContent = text ?? `${current} / ${max}`
    },
  }
}

export function createHud(root, { state, locale, onChat, windows }) {
  const name = el("span")
  const level = el("span")
  const job = el("div", { class: "sub" })
  const hp = meter("hp", ui.hud.hp)
  const sp = meter("sp", ui.hud.sp)
  const baseExp = meter("exp", "Exp")
  const zeny = el("span")
  const weight = el("span")
  const basic = el("section", { class: "basic-info", "aria-label": "Character" },
    el("div", { class: "who" }, name, level), job, hp.root, sp.root, baseExp.root,
    el("div", { class: "money" }, zeny, weight))

  const map = el("div", { class: "map" })
  const coords = el("div", { class: "coords" })
  const where = el("section", { class: "where", "aria-label": "Location" }, map, coords)

  const log = el("div", { class: "chat-log", role: "log", "aria-live": "polite" })
  const input = el("input", { type: "text", maxLength: 150, placeholder: ui.hud.chatPlaceholder, autocomplete: "off", "aria-label": ui.hud.chatPlaceholder })
  const chat = el("section", { class: "chat", "aria-label": "Chat" }, log,
    el("form", {
      onSubmit: event => {
        event.preventDefault()
        const text = input.value.trim()
        if (text) onChat(text)
        input.value = ""
        input.blur()
      },
    }, input, el("button", { type: "submit", textContent: ui.hud.chatSend })))
  input.addEventListener("keydown", event => {
    event.stopPropagation()
    if (event.key === "Escape") input.blur()
  })

  const buttons = [
    ["inventory", "Alt+E", ui.windows.inventory],
    ["equipment", "Alt+Q", ui.windows.equipment],
    ["status", "Alt+A", ui.windows.status],
    ["skills", "Alt+S", ui.windows.skills],
    ["quests", "Alt+U", ui.windows.quests],
  ].map(([key, shortcut, label]) => el("button", { type: "button", onClick: () => windows[key]?.toggle() }, label, el("kbd", { textContent: shortcut })))
  const menu = el("nav", { class: "menu-bar", "aria-label": ui.windows.menu }, ...buttons)
  const hint = el("p", { class: "hint", textContent: ui.hud.walkHint })

  const hud = el("div", { id: "hud", hidden: true }, basic, where, chat, menu, hint)
  root.append(hud)

  function renderSelf() {
    const { self } = state
    name.textContent = self.name
    level.textContent = ui.hud.level(self.level)
    job.textContent = `${locale.jobName(self.job)} · ${ui.hud.jobLevel(self.jobLevel)}`
    hp.set(self.hp, self.maxHp)
    sp.set(self.sp, self.maxSp)
    baseExp.set(self.baseExp, self.nextBaseExp, self.nextBaseExp ? `${(percent(self.baseExp, self.nextBaseExp)).toFixed(1)}%` : "")
    zeny.textContent = `${ui.hud.zeny}: ${self.zeny.toLocaleString("en-US")}`
    weight.textContent = `${ui.hud.weight}: ${Math.floor(self.weight / 10)} / ${Math.floor(self.maxWeight / 10)}`
  }

  function renderLocation() {
    map.textContent = locale.mapName(state.map)
    coords.textContent = `${state.map} (${state.position.x}, ${state.position.y})`
  }

  function addLine(entry) {
    const line = el("p", { class: entry.channel })
    line.textContent = entry.channel === "broadcast" ? `${ui.chat.broadcast}: ${entry.text}` : entry.text
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 24
    log.append(line)
    while (log.childElementCount > 200) log.firstElementChild.remove()
    if (stick) log.scrollTop = log.scrollHeight
  }

  state.on("self", renderSelf)
  state.on("chat", entry => entry && addLine(entry))

  return {
    root: hud,
    focusChat: () => input.focus(),
    show() {
      hud.hidden = false
      log.replaceChildren(...state.chat.map(entry => {
        const line = el("p", { class: entry.channel })
        line.textContent = entry.text
        return line
      }))
      renderSelf()
      renderLocation()
    },
    hide() { hud.hidden = true },
    renderLocation,
    renderSelf,
    get chatFocused() { return document.activeElement === input },
  }
}

