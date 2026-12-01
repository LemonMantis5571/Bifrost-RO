// The always-visible interface: the character card, the window buttons, the map and the chat.
import { globalChannels, parseChannel, parseWhisper } from "../chat-commands.mjs"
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

export function createHud(root, { state, locale, assets, windows, scene, onChat, onPartyChat, onChannelChat, onWhisper, onWalk, onSlash, onProgressDone, onTargetClick }) {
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
  // The Original look writes the gauges' shares beside them and the purse in two lines, as the game's
  // Basic Information window does; the other looks show neither.
  const hpShare = el("span", { class: "share" })
  const spShare = el("span", { class: "share" })
  const weightLine = el("span", { class: "line weight-line" })
  const zenyLine = el("span", { class: "line zeny-line-text" })
  // Classic Pre-RE V0 BasicInfo controls: left blue dot, minimize button (toggles 280x120 <-> 280x34
  // basewin_mini.bmp), and compact 3-line summary shown while minimized.
  const miniName = el("div", { class: "mini-line mini-name" })
  const miniMeta = el("div", { class: "mini-line mini-meta" })
  const miniVitals = el("div", { class: "mini-line mini-vitals" })
  const miniView = el("div", { class: "card-mini-view" }, miniName, miniMeta, miniVitals)
  const cardMiniState = () => { try { return localStorage.getItem("bifrost.hud.mini") === "true" } catch { return false } }
  const cardMiniBtn = el("button", {
    class: "card-mini-btn", type: "button", "aria-label": "Minimize", title: "Minimize",
    onClick: () => {
      const next = !card.classList.contains("minimized")
      card.classList.toggle("minimized", next)
      dock.classList.toggle("hud-minimized", next)
      cardMiniBtn.setAttribute("aria-pressed", String(next))
      try { localStorage.setItem("bifrost.hud.mini", String(next)) } catch { /* private mode */ }
    },
  })
  const card = el("section", { class: `character-card-hud panel${cardMiniState() ? " minimized" : ""}`, "aria-label": ui.hud.card },
    el("span", { class: "card-dot", "aria-hidden": "true" }), cardMiniBtn, miniView,
    el("div", { class: "who" }, name, level), job,
    el("div", { class: "meter-row" }, el("span", { textContent: ui.hud.hp }), hp.root, hpShare),
    el("div", { class: "meter-row" }, el("span", { textContent: ui.hud.sp }), sp.root, spShare),
    el("div", { class: "exp-rows" },
      el("div", { class: "exp-row" }, el("span", {}, ui.hud.baseExp, baseLv), baseExp.root, basePct),
      el("div", { class: "exp-row" }, el("span", {}, ui.hud.jobExp, jobLv), jobExp.root, jobPct)),
    el("div", { class: "purse" }, weight, zeny, weightLine, zenyLine))

  // ---- the window buttons ----
  const dockButtons = {}
  const dockEntries = [
    ["status", ui.windows.status, "Stat"], ["equipment", ui.windows.equipment, "Equip"], ["inventory", ui.windows.inventory, "Items"],
    ["skills", ui.windows.skills, "Skills"], ["quests", ui.windows.quests, "Quest"], ["party", ui.windows.party, ""],
    ["battleground", ui.windows.battleground, "Battle"], ["options", ui.windows.options, ""],
  ]
  // Fallback glyphs if a game installation lacks the original party/option menu bitmaps.
  const glyphs = { party: String.fromCodePoint(0x25c6), options: String.fromCodePoint(0x2699) }
  // The Original look shows the buttons in a panel under the character's window, which a bar between them
  // opens and closes, as the game does. The other looks keep the buttons in a column and have no bar.
  const menuState = () => { try { return localStorage.getItem("bifrost.menu") !== "closed" } catch { return true } }
  const menuToggle = el("button", {
    class: "dock-toggle", type: "button", "aria-expanded": String(menuState()),
    "aria-label": menuState() ? ui.hud.menuClose : ui.hud.menuOpen, title: menuState() ? ui.hud.menuClose : ui.hud.menuOpen,
    onClick: () => {
      const open = dock.dataset.open !== "true"
      dock.dataset.open = String(open)
      menuToggle.setAttribute("aria-expanded", String(open))
      menuToggle.setAttribute("aria-label", open ? ui.hud.menuClose : ui.hud.menuOpen)
      menuToggle.title = open ? ui.hud.menuClose : ui.hud.menuOpen
      try { localStorage.setItem("bifrost.menu", open ? "open" : "closed") } catch { /* private mode */ }
    },
  })
  const dock = el("nav", { class: `dock panel${cardMiniState() ? " hud-minimized" : ""}`, "aria-label": ui.windows.menu, dataset: { open: String(menuState()) } },
    menuToggle,
    el("div", { class: "dock-grid" }, ...dockEntries.map(([key, label, fallback]) => {
      const shortcut = ui.windows.shortcuts[key]
      const content = glyphs[key]
        ? menuIcon(assets, key, glyphs[key], `${key}-glyph`)
        : menuIcon(assets, key, fallback)
      const button = el("button", {
        type: "button", "aria-label": label, title: `${label} (${shortcut})`, "aria-pressed": "false",
        onClick: () => windows[key]?.toggle(),
      }, ...content.filter(Boolean))
      dockButtons[key] = button
      return button
    })))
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
  const placeStatuses = () => {
    const h = minimap.root.offsetHeight
    if (h >= 30) statuses.root.style.top = `${minimap.root.offsetTop + h + 8}px`
    else statuses.root.style.top = ""
  }
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(placeStatuses).observe(minimap.root)

  // ---- chat ----
  let channel = "say"
  let tab = "all"
  // Who whispers go to while the whisper channel is chosen.
  let whisperTo = ""
  const globalByKey = new Map(globalChannels.map(entry => [entry.key, entry]))
  const channelKeys = ["general", "trade", "lfg", "bg", "party", "whisper"]
  const visible = entry => {
    if (tab === "all") return true
    if (tab === "system") return entry.channel === "system" || entry.channel === "broadcast"
    return entry.channel === tab
  }
  const log = el("div", { class: "chat-log", role: "log", "aria-live": "polite" })
  const tabs = el("div", { class: "tabs", role: "tablist" }, ...Object.entries(ui.hud.chatTabs).map(([key, label]) => el("button", {
    type: "button", role: "tab", textContent: label, "aria-selected": String(key === tab), dataset: { tab: key },
    onClick: () => {
      tab = key
      for (const button of tabs.children) button.setAttribute("aria-selected", String(button.dataset.tab === tab))
      if (globalByKey.has(key)) setChannel(key)
      else if (key === "party" && state.party) setChannel("party")
      else if (key === "whisper" && (whisperTo || state.whisperPartner)) setChannel("whisper")
      redraw()
    },
  })))
  const input = el("input", { type: "text", maxLength: 150, placeholder: ui.hud.chatPlaceholder, autocomplete: "off", "aria-label": ui.hud.chatPlaceholder })
  const channelButton = el("button", { type: "button", class: "channel", title: ui.hud.channelHint, onClick: () => nextChannel() })
  function setChannel(value) {
    if (value === "whisper") whisperTo ||= state.whisperPartner
    if (globalByKey.has(value)) channel = value
    else channel = value === "party" && state.party ? "party" : value === "whisper" && whisperTo ? "whisper" : "say"
    channelButton.textContent = ui.hud.channels[channel]
    for (const key of channelKeys) channelButton.classList.toggle(key, channel === key)
    input.placeholder = ui.hud.channelPlaceholders?.[channel]
      ?? (channel === "party" ? ui.hud.partyPlaceholder : channel === "whisper" ? ui.hud.whisperPlaceholder(whisperTo) : ui.hud.chatPlaceholder)
  }
  // Say, global channels, then party and whisper partner if present.
  function nextChannel() {
    const order = ["say", "general", "trade", "lfg", "bg", state.party && "party", (whisperTo || state.whisperPartner) && "whisper"].filter(Boolean)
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
        const typedChannel = parseChannel(text)
        // "/w Name message" whispers, "#trade message" / "#g message" posts to a global channel,
        // and "%message" goes to the party, whatever the active channel.
        if (typed) {
          whisperWith(typed.to)
          if (typed.text) onWhisper(typed.to, typed.text)
        } else if (/^[/]w(hisper)?\b/i.test(text)) {
          state.addChat({ channel: "system", text: ui.chat.whisperHelp })
        } else if (typedChannel) {
          setChannel(typedChannel.channel)
          if (typedChannel.text) onChannelChat?.(typedChannel.target, typedChannel.text)
        } else if (text.startsWith("/") && onSlash?.(text)) {
          // Handled as a local/protocol slash command (/sit, /stand, /memo, /where, /clear).
        } else if (text.startsWith("%") && state.party) onPartyChat(text.slice(1).trim())
        else if (text && globalByKey.has(channel)) onChannelChat?.(globalByKey.get(channel).target, text)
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
  const targetBadge = el("span", { class: "mvp-badge", textContent: "MVP", hidden: true })
  const targetName = el("span", { class: "name" })
  const targetLevel = el("span", { class: "level" })
  const targetHp = bar("hp")
  const targetDmg = el("div", { class: "target-dmg", hidden: true })
  let focusId
  const target = el("section", {
    class: "target-frame", hidden: true, "aria-label": ui.hud.target,
    onClick: () => { if (focusId !== undefined) onTargetClick?.(focusId) },
  },
    el("div", { class: "who" }, el("span", { class: "title-wrap" }, targetBadge, targetName), targetLevel), targetHp.root, targetDmg)
  function renderTarget() {
    const focus = scene.focus
    focusId = focus?.id
    target.hidden = !focus
    if (!focus) return
    targetBadge.hidden = !focus.mvp
    targetName.textContent = focus.name
    targetLevel.textContent = focus.level ? ui.hud.level(focus.level) : ""
    target.classList.toggle("fought", focus.fought)
    target.classList.toggle("mvp", Boolean(focus.mvp))
    target.title = focus.mvp ? "Click to target or cast aimed skill on this MVP" : ""
    targetHp.root.hidden = !(focus.maxHp > 0)
    if (focus.maxHp > 0) {
      const pct = percent(focus.hp, focus.maxHp)
      const label = focus.mvp
        ? `${focus.hp.toLocaleString("en-US")} / ${focus.maxHp.toLocaleString("en-US")} (${pct.toFixed(1)}%)`
        : undefined
      targetHp.set(focus.hp, focus.maxHp, label)
    }
    const dealt = state.dealtTo(focus.id)
    if (focus.mvp && dealt > 0) {
      const share = focus.maxHp > 0 ? ` (${Math.min(100, (dealt / focus.maxHp) * 100).toFixed(1)}% HP)` : ""
      targetDmg.textContent = `Your Damage: ${dealt.toLocaleString("en-US")}${share}`
      targetDmg.hidden = false
    } else {
      targetDmg.hidden = true
    }
  }

  // ---- Official kRO Quest Progress Bar (0x02f0 / 0x02f1 / 0x02f2) & Instance Timer Pill (0x02cb-0x02ce) ----
  const progFill = el("div", { class: "quest-progress-fill" })
  const progLabel = el("span", { class: "quest-progress-label" })
  const progBox = el("div", { class: "quest-progress panel", hidden: true },
    el("div", { class: "quest-progress-track" }, progFill), progLabel)
  let progTimer
  function renderProgress() {
    clearTimeout(progTimer)
    const prog = state.progress
    if (!prog) {
      progBox.hidden = true
      return
    }
    const elapsed = Date.now() - prog.start
    const left = Math.max(0, prog.duration - elapsed)
    if (left <= 0) {
      progBox.hidden = true
      return
    }
    progBox.hidden = false
    progFill.style.transition = "none"
    progFill.style.width = `${Math.min(100, (elapsed / prog.duration) * 100)}%`
    progFill.style.background = prog.color && prog.color !== "#000000" ? prog.color : ""
    void progFill.offsetWidth
    progFill.style.transition = `width ${left}ms linear`
    progFill.style.width = "100%"
    progLabel.textContent = `${(left / 1000).toFixed(1)}s`
    progTimer = setTimeout(() => {
      if (state.progress === prog) {
        state.progress = undefined
        progBox.hidden = true
        onProgressDone?.()
      }
    }, left)
  }

  const instPill = el("div", { class: "instance-pill panel", hidden: true })
  function renderInstance() {
    const inst = state.instance
    if (!inst) { instPill.hidden = true; return }
    if (inst.queue > 0) {
      instPill.hidden = false
      instPill.textContent = `${inst.name} · Queue #${inst.queue}`
      return
    }
    const remSec = Math.max(0, Math.floor(((inst.destroyAt || 0) - Date.now()) / 1000))
    if (remSec <= 0) { instPill.hidden = true; return }
    const h = Math.floor(remSec / 3600)
    const m = Math.floor((remSec % 3600) / 60)
    const s = remSec % 60
    const clock = h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}:${String(s).padStart(2, "0")}`
    instPill.hidden = false
    instPill.textContent = `${inst.name} · ${clock}`
  }

  const hint = el("p", { class: "hint", role: "status", hidden: true })
  const hud = el("div", { id: "hud", hidden: true }, card, dock, minimap.root, statuses.root, target, instPill, progBox, hint, chat)
  root.append(hud)
  setInterval(() => {
    if (!hud.hidden) {
      renderTarget()
      renderInstance()
      if (state.progress && !progBox.hidden) {
        const left = Math.max(0, state.progress.duration - (Date.now() - state.progress.start))
        progLabel.textContent = `${(left / 1000).toFixed(1)}s`
      }
    }
  }, 120)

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
    weightLine.textContent = ui.hud.weightLine(carried, limit)
    weightLine.classList.toggle("heavy", limit > 0 && carried >= limit / 2)
    zenyLine.textContent = ui.hud.zenyLine(self.zeny.toLocaleString("en-US"))
    miniName.textContent = self.name
    miniMeta.textContent = `Lv.${self.level} / ${locale.jobName(self.job)} / Lv.${self.jobLevel}${self.nextBaseExp ? ` / Exp.${Math.floor(percent(self.baseExp, self.nextBaseExp))}%` : ""}`
    miniVitals.textContent = `HP. ${self.hp.toLocaleString("en-US")} / ${self.maxHp.toLocaleString("en-US")} | SP. ${self.sp.toLocaleString("en-US")} / ${self.maxSp.toLocaleString("en-US")}`
    hpShare.textContent = self.maxHp > 0 ? `${Math.floor(percent(self.hp, self.maxHp))}%` : ""
    spShare.textContent = self.maxSp > 0 ? `${Math.floor(percent(self.sp, self.maxSp))}%` : ""
  }

  state.on("self", renderSelf)
  state.on("chat", entry => entry && addLine(entry))
  state.on("party", () => { if (!state.party && channel === "party") setChannel("say") })
  state.on("progress", renderProgress)
  state.on("instance", renderInstance)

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
    clearChat() {
      state.chat.length = 0
      log.replaceChildren()
    },
    setShortcuts,
    setHint(text) {
      hint.textContent = text
      hint.hidden = !text
    },
    get chatFocused() { return document.activeElement === input },
  }
}
