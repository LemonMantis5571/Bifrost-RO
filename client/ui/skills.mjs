// The Skill Tree window: every skill of the job in its place on a grid, as the game lays the tree out,
// with a tab for each job the character has been. The layout comes from the English skill tables; levels
// and the "can raise" flags come from the server, so what is shown is always what the game will accept.
//
// A cell shows the skill's picture, its level and its name. Hold the pointer on it to read about it; click
// it to see all of it beside the grid.
//
// Skill points are planned before they are spent (client/skill-plan.mjs): "+" on a skill marks a level,
// "−" takes the last one back, and nothing goes to the server until Apply. "+" on a skill that still
// needs others marks the levels of those first, when there are points enough for all of it. A spent point stays spent, so
// the window never spends one on a single click.
//
// A tab whose skills the server has not opened yet says how many more points have to be spent first
// (client/skill-gates.mjs), where the server tells: Bifrost's own does.
//
// A learned skill is used with a double-click (or Use). It goes onto the skill bar by dragging, by the
// button beside its description, or by pressing a slot's key while the pointer is on the skill.
import { pointsOwed, pointsSpent } from "../skill-gates.mjs"
import { gridPlaces } from "../skill-grid.mjs"
import { planFor, plannedLevels, unplan } from "../skill-plan.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { startDrag } from "./drag.mjs"
import { icon } from "./icons.mjs"
import { attachTooltip, hideTooltip } from "./tooltip.mjs"
import { createWindow } from "./window.mjs"

// How many lines of a skill's description the pointer shows; the rest is read beside the grid.
const tooltipLines = 7
// How long to wait between the points of a plan when it is applied, so that the server takes them in order.
const applyEveryMs = 40
// How long the window waits after the character's points change before it asks the server about the tabs.
const askAfterMs = 250
// The tab the locale makes for skills that are in no job's tree; it is never closed.
const otherTab = "Other"
// The Novice's Basic Skill, which the first nine points go to.
const basicSkill = 1

export function createSkills({ state, locale, assets, session, onUse = (..._) => {}, onShortcut, onAskGates = (..._) => {} }) {
  let selected
  let tab = 0
  // The levels marked and not yet applied: skill ids in the order they were marked.
  let plan = []
  let applying = false
  // Where each skill of a plan being applied ends up.
  let goals = new Map()
  // The skill the pointer is on, for the skill bar's keys.
  let pointed
  // The skills the server would list once they have what they need: those on an open tab whose base and
  // job level the character has. Worked out each time the window is drawn.
  let withinReach = new Set()
  // What the window was last drawn for; the character's health changing is no reason to draw it again.
  let drawnFor
  const points = el("span", { class: "skill-points" })
  const reset = el("button", { class: "btn small", type: "button", textContent: ui.skills.reset, onClick: () => { plan = []; render() } })
  const apply = el("button", { class: "btn small primary", type: "button", textContent: ui.skills.apply, onClick: () => applyPlan() })
  const planBar = el("div", { class: "skill-plan" }, reset, apply)
  const tabs = el("div", { class: "tabs", role: "tablist" })
  // What still has to be spent before the tab in view opens.
  const note = el("p", { class: "skill-note" })
  note.hidden = true
  const grid = el("div", { class: "skill-grid scroll", role: "grid" })
  const info = el("div", { class: "skill-info scroll", "aria-live": "polite" })
  const win = createWindow({
    name: "skills", title: ui.windows.skills, hint: ui.windows.shortcuts.skills, x: 240, y: 60, width: 780, onOpen: () => render(),
    // The grid on the left, tall enough for a whole tree; what is read about a skill on the right.
    // The note and the body make one panel, which the Original look frames as the game's list.
    content: el("div", { class: "skill-window" }, tabs, el("div", { class: "skill-panel" }, note, el("div", { class: "skill-body" }, grid, info))),
    footer: el("div", { class: "skill-foot" }, points, el("span", { class: "faint skill-hint", textContent: ui.skills.useHint }), planBar),
  })

  // The server is asked about the tabs again whenever the job or the points change while the window is open.
  let askedFor
  let askTimer
  function askGates(now) {
    if (now === askedFor) return
    askedFor = now
    clearTimeout(askTimer)
    askTimer = setTimeout(onAskGates, askAfterMs)
  }

  // What to say above the grid: about a tab that is not open yet, or about the Novice's nine points.
  function noteFor({ groups, closed, firstClosed, next, still }) {
    if (closed[tab]) {
      if (tab !== firstClosed) return ui.skills.opensAfter(groups[tab - 1].name)
      if (!next || next.opens === "first") return ui.skills.opensLater
      return still > 0 ? ui.skills.owed(still, plan.length) : ui.skills.owedPlanned
    }
    if (next?.opens === "first" && tab === 0) return still > 0 ? ui.skills.owedBasic(still, locale.skill(basicSkill).name) : ui.skills.owedPlanned
    return ""
  }

  // A skill as the server has it now, and as the tree has it.
  // How many levels each skill still has before it. While a plan is applied, what the server has given counts no more.
  const levelsAhead = () => (applying ? new Map([...goals].map(([id, goal]) => [id, Math.max(0, goal - nowOf(id).level)])) : plannedLevels(plan))
  const nowOf = id => {
    const known = state.skills.get(id)
    return { level: known?.level ?? 0, upgradable: Boolean(known?.upgradable) }
  }
  const tree = () => locale.skillTree(state.self.job, [...state.skills.keys()])
  const skillOf = id => {
    for (const group of tree()) {
      const entry = group.skills.find(skill => skill.id === id)
      if (entry) return { id, max: entry.maxLevel ?? locale.skill(id).maxLevel ?? 1, requires: entry.requires ?? [] }
    }
    return { id, max: locale.skill(id).maxLevel ?? 1, requires: [] }
  }

  const entriesFor = (group, counts) => group.skills.map(entry => {
    const known = state.skills.get(entry.id)
    const data = locale.skill(entry.id)
    return {
      ...entry, data, level: known?.level ?? 0, sp: known?.sp, upgradable: known?.upgradable ?? false, available: Boolean(known),
      max: entry.maxLevel ?? data.maxLevel ?? 1, planned: counts.get(entry.id) ?? 0,
    }
  })

  // A learned skill that is not passive can be used; the server's skill list says how it is aimed.
  const usable = entry => {
    const known = state.skills.get(entry.id)
    return Boolean(known?.level && known.kind)
  }
  // What one more "+" on a skill adds to the plan: the level, after the levels of what it needs first.
  // Undefined when the level cannot be had.
  const stepFor = entry => (applying ? undefined
    : planFor({ id: entry.id, max: entry.max, requires: entry.requires ?? [] }, plan, state.self.skillPoints, nowOf, skillOf, id => withinReach.has(id)))
  const raisable = entry => stepFor(entry) !== undefined
  const plusHint = entry => {
    const step = stepFor(entry)
    return step && step.length > 1 ? ui.skills.raiseWith(step.length - 1) : ui.skills.raise
  }

  function use(entry) {
    const known = state.skills.get(entry.id)
    if (usable(entry)) onUse({ id: entry.id, level: known.level, kind: known.kind, range: known.range, name: entry.data.name })
  }

  function mark(entry) {
    const step = stepFor(entry)
    if (!step) return
    plan = [...plan, ...step]
    render()
  }
  function unmark(entry) {
    if (applying) return
    plan = unplan(plan, entry.id, skillOf, nowOf)
    render()
  }

  // Sends the plan to the server, a point at a time in the order it was made. What the server makes of
  // each comes back as the skill list, which draws the window again.
  async function applyPlan() {
    if (applying || !plan.length) return
    applying = true
    const sending = plan
    // The levels planned and the server's own rise together would count twice, so what is shown while the points go
    // out is where the plan leads.
    goals = new Map([...plannedLevels(plan)].map(([id, count]) => [id, nowOf(id).level + count]))
    render()
    for (const id of sending) {
      session.addSkillPoint(id)
      await new Promise(resolve => setTimeout(resolve, applyEveryMs))
    }
    plan = []
    applying = false
    goals = new Map()
    render()
  }

  // What a skill needs first, each with whether the character has it, counting what is planned.
  const needs = (entry, counts) => (entry.requires ?? []).map(need => ({
    text: `${locale.skill(need.id).name} ${need.level}`, met: nowOf(need.id).level + (counts.get(need.id) ?? 0) >= need.level,
  }))
  const needsLine = (entry, counts) => {
    const list = needs(entry, counts)
    if (!list.length) return null
    return el("p", { class: "skill-needs" }, `${ui.skills.requires}: `,
      ...list.flatMap((need, index) => [index ? ", " : "", el("span", { class: need.met ? "met" : "unmet", textContent: need.text })]))
  }
  const facts = entry => [
    entry.planned ? ui.skills.planned(entry.level, entry.level + entry.planned, entry.max) : !entry.available ? ui.skills.locked : ui.skills.level(entry.level, entry.max),
    entry.sp ? ui.skills.sp(entry.sp) : "",
  ].filter(Boolean).join(" · ")

  function tip(entry, counts) {
    const lines = (entry.data.description ?? []).filter(line => line.trim())
    return el("div", {},
      el("h4", { textContent: entry.data.name }),
      el("p", { class: "muted", textContent: facts(entry) }),
      needsLine(entry, counts),
      ...lines.slice(0, tooltipLines).map(line => el("p", { textContent: line })),
      lines.length > tooltipLines ? el("p", { class: "muted", textContent: ui.skills.more }) : null)
  }

  function cell(entry, place, counts) {
    const reachable = entry.level > 0 || entry.planned > 0 || raisable(entry)
    const node = el("div", {
      class: `skill-cell${(entry.available || entry.planned) && reachable ? "" : " locked"}${entry.level ? " learned" : ""}${entry.planned ? " planned" : ""}${entry.id === selected ? " selected" : ""}`,
      role: "gridcell", tabIndex: 0, dataset: { skill: entry.id }, draggable: usable(entry),
      "aria-label": `${entry.data.name}, ${facts(entry)}`,
      style: { gridColumn: String(place.column), gridRow: String(place.row) },
    },
    el("div", { class: "skill-icon" }, icon(assets, entry.data.icon, "icon big"),
      el("span", { class: "skill-level", textContent: entry.available || entry.planned ? `${entry.level + entry.planned}/${entry.max}` : "" })),
    el("div", { class: "skill-name", textContent: entry.data.name }),
    el("span", { class: "skill-lv", textContent: entry.available || entry.planned ? `Lv : ${entry.level + entry.planned}` : "" }),
    el("span", { class: "skill-kind", textContent: entry.data.kind === "Passive" ? "Passive" : (entry.sp ? `${entry.sp} SP` : "") }),
    raisable(entry) ? el("button", {
      class: "skill-plus", type: "button", textContent: "+", title: plusHint(entry), "aria-label": `${plusHint(entry)}: ${entry.data.name}`,
      onClick: event => { event.stopPropagation(); mark(entry) },
      onDblclick: event => event.stopPropagation(),
    }) : null,
    entry.planned && !applying ? el("button", {
      class: "skill-minus", type: "button", textContent: "−", title: ui.skills.lower, "aria-label": `${ui.skills.lower}: ${entry.data.name}`,
      onClick: event => { event.stopPropagation(); unmark(entry) },
      onDblclick: event => event.stopPropagation(),
    }) : null)
    node.addEventListener("click", () => select(entry))
    node.addEventListener("dblclick", () => use(entry))
    node.addEventListener("keydown", event => {
      if (event.key !== "Enter") return
      event.preventDefault()
      event.stopPropagation()
      if (selected === entry.id) use(entry)
      else select(entry)
    })
    node.addEventListener("dragstart", event => {
      const known = state.skills.get(entry.id)
      if (!usable(entry)) return event.preventDefault()
      hideTooltip()
      startDrag(event, { kind: "skill", id: entry.id, level: known.level })
    })
    node.addEventListener("pointerenter", () => { pointed = entry.id })
    node.addEventListener("pointerleave", () => { if (pointed === entry.id) pointed = undefined })
    attachTooltip(node, () => tip(entry, counts))
    return node
  }

  // Marks a skill and shows all of it beside the grid, without drawing the grid again (a double-click is
  // two clicks on the same cell).
  function select(entry) {
    selected = entry.id
    for (const node of grid.children) node.classList?.toggle("selected", node.dataset.skill === String(entry.id))
    renderInfo(entry, levelsAhead())
  }

  function renderInfo(entry, counts) {
    if (!entry) {
      info.replaceChildren(el("p", { class: "muted", textContent: ui.skills.selectHint }))
      return
    }
    const { data } = entry
    // The game's own description usually lists "Skill Form" and "Max Level" itself; show each fact once.
    const stated = label => (data.description ?? []).some(line => new RegExp(`^${label} ?:`, "i").test(line.trim()))
    const extra = [stated("Max Level") ? "" : ui.skills.maxLevel(entry.max), stated("Skill Form") ? "" : data.kind ?? ""].filter(Boolean)
    const known = state.skills.get(entry.id)
    info.replaceChildren(...[
      el("div", { class: "skill-info-head" },
        icon(assets, data.icon, "icon big"),
        el("div", {}, el("h3", { textContent: data.name }), el("p", { class: "muted", textContent: [facts(entry), ...extra].join(" · ") })),
        el("div", { class: "skill-info-actions" },
          usable(entry) ? el("button", { type: "button", class: "btn small primary", textContent: ui.skills.use, onClick: () => use(entry) }) : null,
          usable(entry) && onShortcut ? el("button", {
            type: "button", class: "btn small", textContent: ui.skills.toBar, title: ui.skills.toBarHint,
            onClick: () => onShortcut({ id: entry.id, level: known.level, name: data.name }),
          }) : null,
          raisable(entry) ? el("button", { type: "button", class: "btn small", textContent: ui.skills.raiseShort, onClick: () => mark(entry) }) : null)),
      needsLine(entry, counts),
      ...(data.description ?? []).map(line => el("p", { textContent: line })),
    ].filter(Boolean))
  }

  function render() {
    if (!win.isOpen) return
    hideTooltip()
    // A plan made for another job, or for points that are no longer there, is let go.
    if (plan.length > state.self.skillPoints) plan = plan.slice(0, state.self.skillPoints)
    const counts = levelsAhead()
    const groups = tree()
    tab = Math.min(tab, Math.max(0, groups.length - 1))
    // A tab none of whose skills the server lists is closed: the points of the jobs before it come first.
    const closed = groups.map(group => group.name !== otherTab && !group.skills.some(skill => state.skills.has(skill.id)))
    const firstClosed = closed.indexOf(true)
    const spent = pointsSpent(state.skills.values(), id => locale.skill(id).free)
    const gates = state.skillGates?.job === state.self.job ? state.skillGates.steps : undefined
    const next = gates ? pointsOwed(gates, spent) : undefined
    // What the plan leaves of it: every planned point is on an open tab.
    const still = next ? Math.max(0, next.owed - plan.length) : 0
    withinReach = new Set()
    groups.forEach((group, index) => {
      if (closed[index]) return
      for (const skill of group.skills) {
        const levels = (skill.baseLevel ?? 0) <= state.self.level && (skill.jobLevel ?? 0) <= state.self.jobLevel
        if (levels && !locale.skill(skill.id).free) withinReach.add(skill.id)
      }
    })
    tabs.replaceChildren(...groups.map((group, index) => {
      const marked = group.skills.reduce((sum, skill) => sum + (counts.get(skill.id) ?? 0), 0)
      // The number belongs on the tab that the next gate opens.
      const owed = index === firstClosed && next && next.opens !== "first" ? String(still) : ""
      return el("button", {
        type: "button", role: "tab", class: closed[index] ? "closed" : "", "aria-selected": String(index === tab), onClick: () => { tab = index; render() },
      }, group.name, marked ? el("span", { class: "tab-count", textContent: `+${marked}` }) : null,
      closed[index] ? el("span", { class: "tab-lock", title: ui.skills.tabClosed }, el("i", { class: "lock" }), owed) : null)
    }))
    tabs.hidden = groups.length < 2
    note.textContent = noteFor({ groups, closed, firstClosed, next, still })
    note.hidden = !note.textContent
    askGates(`${state.self.job}:${state.self.skillPoints}:${spent}`)
    const entries = groups[tab] ? entriesFor(groups[tab], counts) : []
    const places = gridPlaces(entries)
    grid.replaceChildren(...(entries.length ? entries.map((entry, index) => cell(entry, places[index], counts)) : [el("p", { class: "empty-note", textContent: ui.skills.empty })]))
    renderInfo(entries.find(entry => entry.id === selected), counts)
    const left = state.self.skillPoints - plan.length
    points.textContent = plan.length ? ui.skills.pointsPlanned(left, plan.length) : ui.skills.pointsLeft(state.self.skillPoints)
    points.classList.toggle("some", state.self.skillPoints > 0)
    planBar.hidden = !plan.length
    reset.disabled = applying
    apply.disabled = applying
    apply.textContent = applying ? ui.skills.applying : ui.skills.apply
    win.root.classList.toggle("planning", plan.length > 0)
    drawnFor = `${state.self.job}:${state.self.skillPoints}`
  }

  state.on("skills", render)
  state.on("self", () => {
    const now = `${state.self.job}:${state.self.skillPoints}`
    if (now !== drawnFor) {
      // Another job has another tree: a plan made for the old one means nothing in it.
      if (drawnFor && now.split(":")[0] !== drawnFor.split(":")[0]) plan = []
      render()
    }
  })
  return Object.assign(win, {
    // The learned, usable skill the pointer is on while the window is open: { id, level, name }, or undefined.
    pointedSkill() {
      if (!win.isOpen || pointed === undefined) return undefined
      const known = state.skills.get(pointed)
      return known?.level && known.kind ? { id: pointed, level: known.level, name: locale.skill(pointed).name } : undefined
    },
  })
}
