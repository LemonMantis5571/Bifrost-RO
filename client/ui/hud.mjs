// The always-visible interface: the character card, the window buttons, the map and the chat.
import { parseWhisper } from "../chat-commands.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { menuIcon } from "./icons.mjs"
import { createMinimap } from "./minimap.mjs"
import { createStatuses } from "./statuses.mjs"

const percent = (value, max) => (max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0)

function bar(kind, { thin = false } = {}) {
  const fill = el("div", { class: "fill" })
  const value = thin ? null : el("div", { class: "value" })
  const root = el("div", { class: `bar ${kind}${thin ? " thin" : ""}`, role: "meter", "aria-valuemin": 0 }, fill, value)
  return {
    root,
    set(current, max, text) {
      const share = percent(current, max)
      fill.style.width = `${share}%`
      root.setAttribute("aria-valuenow", String(Math.round(share)))
      if (value) value.textContent = text ?? `${current.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}`
      root.classList.toggle("low", kind === "hp" && max > 0 && share < 25)
    },
  }
}

export { bar }

export function createHud(root, { state, locale, assets, windows, scene, onChat, onPartyChat, onWhisper, onWalk }) {
  // ---- the character card ----
  const name = el("span", { class: "name" })
  const level = el("span", { class: "level" })
  // The job's name and its level apart, and each level again beside its experience: the original look
  // shows the levels there, as the game does, and the other looks show them by the name.
  const jobName = el("span", { class: "job-name" })
  const jobLevel = el("span", { class: "job-level" })
  const job = el("div", { class: "job" }, jobName, jobLevel)
  const baseLv = el("b", { class: "lv" })
  const jobLv = el("b", { class: "lv" })
  const hp = bar("hp")
  const sp = bar("sp")
  const baseExp = bar("exp", { thin: true })
  const jobExp = bar("job", { thin: true })
  const basePct = el("span", { class: "pct" })
  const jobPct = el("span", { class: "pct" })
  const weight = el("span")
  const zeny = el("span", { class: "zeny" })
  const card = el("section", { class: "character-card-hud panel", "aria-label": "Character" },
    el("div", { class: "who" }, name, level), job,
    el("div", { class: "meter-row" }, el("span", { textContent: ui.hud.hp }), hp.root),
    el("div", { class: "meter-row" }, el("span", { textContent: ui.hud.sp }), sp.root),
    el("div", { class: "exp-rows" },
      el("div", { class: "exp-row" }, el("span", {}, ui.hud.baseExp, baseLv), baseExp.root, basePct),
      el("div", { class: "exp-row" }, el("span", {}, ui.hud.jobExp, jobLv), jobExp.root, jobPct)),
    el("div", { class: "purse" }, weight, zeny))

  // ---- the window buttons ----
  const dockButtons = {}
  const dockEntries = [
    ["status", ui.windows.status, "Stat"], ["equipment", ui.windows.equipment, "Equip"], ["inventory", ui.windows.inventory, "Items"],
    ["skills", ui.windows.skills, "Skills"], ["quests", ui.windows.quests, "Quest"], ["party", ui.windows.party, ""],
    ["options", ui.windows.options, ""],
  ]
  // The game has no text-free button picture for these two, so they get a sign of their own.
  const glyphs = { party: String.fromCodePoint(0x25c6), options: String.fromCodePoint(0x2699) }
  const dock = el("nav", { class: "dock panel", "aria-label": ui.windows.menu },
    ...dockEntries.map(([key, label, fallback]) => {
      const shortcut = ui.windows.shortcuts[key]
      const content = glyphs[key] ? [el("span", { class: `${key}-glyph`, textContent: glyphs[key], "aria-hidden": "true" })] : menuIcon(assets, key, fallback)
      const button = el("button", {
        type: "button", "aria-label": label, title: `${label} (${shortcut})`, "aria-pressed": "false",
        onClick: () => windows[key]?.toggle(),
      }, ...content)
      dockButtons[key] = button
      return button
    }))
  // The key of each window, said when the pointer rests on its button.
  function setShortcuts(bindings) {
    for (const [key, label] of dockEntries) {
      dockButtons[key].title = bindings[key] ? `${label} (${bindings[key]})` : label
    }
  }
  // The buttons show which windows are open.
  setInterval(() => {
    for (const [key, button] of Object.entries(dockButtons)) button.setAttribute("aria-pressed", String(Boolean(windows[key]?.isOpen)))
  }, 300)

  // ---- the map ----
  const minimap = createMinimap({ state, locale, scene, onWalk })
  // Status effects sit right under the map, wherever its lower edge is.
  const statuses = createStatuses({ state, locale, assets })
  const placeStatuses = () => { statuses.root.style.top = `${minimap.root.offsetTop + minimap.root.offsetHeight + 8}px` }

  // ---- chat ----
  let channel = "say"
  let tab = "all"
  // Who whispers go to while the whisper channel is chosen.
  let whisperTo = ""
  const visible = entry => tab === "all" || (tab === "party" || tab === "whisper" ? entry.channel === tab : entry.channel === "system" || entry.channel === "broadcast")
  const log = el("div", { class: "chat-log", role: "log", "aria-live": "polite" })
  const tabs = el("div", { class: "tabs", role: "tablist" }, ...Object.entries(ui.hud.chatTabs).map(([key, label]) => el("button", {
    type: "button", role: "tab", textContent: label, "aria-selected": String(key === tab), dataset: { tab: key },
    onClick: () => {
      tab = key
      for (const button of tabs.children) button.setAttribute("aria-selected", String(button.dataset.tab === tab))
      if (key === "party" && state.party) setChannel("party")
      if (key === "whisper" && (whisperTo || state.whisperPartner)) setChannel("whisper")
      redraw()
    },
  })))
  const input = el("input", { type: "text", maxLength: 150, placeholder: ui.hud.chatPlaceholder, autocomplete: "off", "aria-label": ui.hud.chatPlaceholder })
  const channelButton = el("button", { type: "button", class: "channel", title: ui.hud.channelHint, onClick: () => nextChannel() })
  function setChannel(value) {
    if (value === "whisper") whisperTo ||= state.whisperPartner
    channel = value === "party" && state.party ? "party" : value === "whisper" && whisperTo ? "whisper" : "say"
    channelButton.textContent = ui.hud.channels[channel]
    channelButton.classList.toggle("party", channel === "party")
    channelButton.classList.toggle("whisper", channel === "whisper")
    input.placeholder = channel === "party" ? ui.hud.partyPlaceholder : channel === "whisper" ? ui.hud.whisperPlaceholder(whisperTo) : ui.hud.chatPlaceholder
  }
  // Say, then the party if there is one, then the last whisper partner if there is one.
  function nextChannel() {
    const order = ["say", state.party && "party", (whisperTo || state.whisperPartner) && "whisper"].filter(Boolean)
    setChannel(order[(order.indexOf(channel) + 1) % order.length])
  }
  function whisperWith(name) {
    whisperTo = name
    setChannel("whisper")
  }
  setChannel("say")
  const chat = el("section", { class: "chat panel", "aria-label": "Chat" }, tabs, log,
    el("form", {
      class: "chat-form",
      onSubmit: event => {
        event.preventDefault()
        const text = input.value.trim()
        const typed = parseWhisper(text)
        // "/w Name message" whispers whatever the channel, and "%message" goes to the party, as in the
        // original game.
        if (typed) {
          whisperWith(typed.to)
          if (typed.text) onWhisper(typed.to, typed.text)
        } else if (/^[/]w(hisper)?\b/i.test(text)) {
          state.addChat({ channel: "system", text: ui.chat.whisperHelp })
        } else if (text.startsWith("%") && state.party) onPartyChat(text.slice(1).trim())
        else if (text && channel === "whisper") onWhisper(whisperTo, text)
        else if (text && channel === "party") onPartyChat(text)
        else if (text) onChat(text)
        input.value = ""
        input.blur()
      },
    }, channelButton, input, el("button", { class: "btn small", type: "submit", textContent: ui.hud.chatSend })))
  input.addEventListener("keydown", event => {
    event.stopPropagation()
    if (event.key === "Escape") input.blur()
    if (event.key === "Tab") {
      event.preventDefault()
      nextChannel()
    }
  })

  const line = entry => {
    const node = el("p", { class: entry.channel })
    if (entry.channel === "whisper") {
      // Clicking a whisper answers it.
      const partner = entry.from ?? entry.to
      node.textContent = `${entry.from ? ui.chat.whisperFrom(entry.from) : ui.chat.whisperTo(entry.to)}: ${entry.text}`
      node.addEventListener("click", () => {
        whisperWith(partner)
        input.focus()
      })
      return node
    }
    node.textContent = entry.channel === "broadcast" ? `${ui.chat.broadcast}: ${entry.text}` : entry.channel === "party" ? `[${ui.chat.party}] ${entry.text}` : entry.text
    return node
  }
  function redraw() {
    log.replaceChildren(...state.chat.filter(visible).slice(-200).map(line))
    log.scrollTop = log.scrollHeight
  }
  function addLine(entry) {
    if (!visible(entry)) return
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 24
    log.append(line(entry))
    while (log.childElementCount > 200) log.firstElementChild.remove()
    if (stick) log.scrollTop = log.scrollHeight
  }

  // ---- the target: the monster being fought, or else the one under the pointer ----
  const targetName = el("span", { class: "name" })
  const targetLevel = el("span", { class: "level" })
  const targetHp = bar("hp")
  const target = el("section", { class: "target-frame", hidden: true, "aria-label": ui.hud.target },
    el("div", { class: "who" }, targetName, targetLevel), targetHp.root)
  function renderTarget() {
    const focus = scene.focus
    target.hidden = !focus
    if (!focus) return
    targetName.textContent = focus.name
    targetLevel.textContent = focus.level ? ui.hud.level(focus.level) : ""
    target.classList.toggle("fought", focus.fought)
    targetHp.root.hidden = !(focus.maxHp > 0)
    if (focus.maxHp > 0) targetHp.set(focus.hp, focus.maxHp)
  }

  const hint = el("p", { class: "hint", role: "status", hidden: true })
  const hud = el("div", { id: "hud", hidden: true }, card, dock, minimap.root, statuses.root, target, hint, chat)
  root.append(hud)
  setInterval(() => { if (!hud.hidden) renderTarget() }, 120)

  function renderSelf() {
    const { self } = state
    name.textContent = self.name
    level.textContent = ui.hud.level(self.level)
    jobName.textContent = locale.jobName(self.job)
    jobLevel.textContent = ` · ${ui.hud.jobLevel(self.jobLevel)}`
    baseLv.textContent = ` ${ui.hud.level(self.level)}`
    jobLv.textContent = ` ${ui.hud.level(self.jobLevel)}`
    hp.set(self.hp, self.maxHp)
    sp.set(self.sp, self.maxSp)
    baseExp.set(self.baseExp, self.nextBaseExp)
    jobExp.set(self.jobExp, self.nextJobExp)
    basePct.textContent = self.nextBaseExp ? `${percent(self.baseExp, self.nextBaseExp).toFixed(1)}%` : ""
    jobPct.textContent = self.nextJobExp ? `${percent(self.jobExp, self.nextJobExp).toFixed(1)}%` : ""
    const carried = Math.floor(self.weight / 10)
    const limit = Math.floor(self.maxWeight / 10)
    weight.textContent = `${ui.hud.weight} ${carried} / ${limit}`
    weight.classList.toggle("heavy", limit > 0 && carried >= limit / 2)
    weight.title = limit > 0 && carried >= limit / 2 ? ui.hud.overweight : ""
    zeny.textContent = ui.inventory.zeny(self.zeny.toLocaleString("en-US"))
  }

  state.on("self", renderSelf)
  state.on("chat", entry => entry && addLine(entry))
  state.on("party", () => { if (!state.party && channel === "party") setChannel("say") })

  return {
    root: hud,
    focusChat: () => input.focus(),
    // Chooses the whisper channel for one player and puts the cursor in the chat box.
    whisperTo(name) {
      whisperWith(name)
      input.focus()
    },
    show() {
      hud.hidden = false
      redraw()
      renderSelf()
      minimap.render()
      placeStatuses()
    },
    hide() { hud.hidden = true },
    renderLocation: () => minimap.render(),
    renderSelf,
    setShortcuts,
    setHint(text) {
      hint.textContent = text
      hint.hidden = !text
    },
    get chatFocused() { return document.activeElement === input },
  }
}
