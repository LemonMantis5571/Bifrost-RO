// The mercenary window (Alt+Y), as the original client's: the hired mercenary's health, figures, loyalty,
// kills and how long its contract has left, and its skills. The original client steers a mercenary with AI
// scripts; Bifrost does it here with the homunculus's behaviour modes (client/homunculus-ai.mjs), which the
// player picks in the window. rAthena keeps the mercenary; this only reads it and sends commands.
import { pickHomunculusStep } from "../homunculus-ai.mjs"
import { preferences } from "../preferences.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { ask } from "./menu.mjs"
import { attackSpeed } from "./status.mjs"
import { createWindow } from "./window.mjs"

const aiStorageKey = "bifrost.mercenary.ai"
const modes = ["aggressive", "defensive", "passive"]

const meter = (label, value, max, tone) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0
  return el("div", { class: "homun-bar" },
    el("div", { class: "homun-bar-head" },
      el("span", { textContent: label }),
      el("span", { class: "faint", textContent: `${value.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}` })),
    el("div", { class: `homun-track ${tone}` }, el("div", { class: "homun-fill", style: { width: `${pct}%` } })))
}

function loadPrefs() {
  try {
    const raw = JSON.parse(preferences.getItem(aiStorageKey) ?? "null")
    return {
      mode: modes.includes(raw?.mode) ? raw.mode : "defensive",
      autoSkills: raw?.autoSkills && typeof raw.autoSkills === "object" ? { ...raw.autoSkills } : {},
    }
  } catch {
    return { mode: "defensive", autoSkills: {} }
  }
}

export function createMercenary({ state, session, locale, assets, onCastSkill }) {
  const body = el("div", { class: "homun-window" })
  const prefs = loadPrefs()
  const save = () => {
    try { preferences.setItem(aiStorageKey, JSON.stringify(prefs)) } catch { /* kept in memory */ }
  }
  const steps = { lastSkillAt: 0, lastAttackAt: 0, lastTargetId: 0 }

  const win = createWindow({
    name: "mercenary", title: ui.windows.mercenary, hint: ui.windows.shortcuts.mercenary,
    x: Math.max(20, innerWidth - 400), y: 140, width: 356, content: body,
    onOpen: () => render(),
  })
  // The host's copy of the player's settings arrives a little after the game begins.
  preferences.onRestore(() => {
    Object.assign(prefs, loadPrefs())
    if (win.isOpen) render()
  })

  // A mercenary waits for orders as a homunculus does: the chosen mode gives them, about once a second.
  setInterval(() => {
    const mercenary = state.mercenary
    if (!mercenary?.gid || !state.map || state.self.dead) return
    const now = Date.now()
    const step = pickHomunculusStep({
      homunculus: { ...mercenary, alive: mercenary.hp > 0 }, selfPos: state.position, entities: state.entities,
      prefs: { mode: prefs.mode, autoFeed: false, autoSkills: prefs.autoSkills }, now, ...steps,
    })
    try {
      if (step?.type === "follow") {
        steps.lastTargetId = 0
        session.homunFollow(step.gid)
      } else if (step?.type === "skill") {
        steps.lastSkillAt = now
        session.useSkill(step.skillId, step.level, step.targetId)
      } else if (step?.type === "attack") {
        steps.lastTargetId = step.targetId
        steps.lastAttackAt = now
        session.homunAttack(step.gid, step.targetId, true)
      }
    } catch {
      // Between maps or signed out: the next tick tries again.
    }
  }, 950)
  // The contract's minutes count down while the window is open.
  setInterval(() => { if (win.isOpen && state.mercenary) render() }, 30000)

  function render() {
    if (!win.isOpen) return
    const m = state.mercenary
    if (!m?.name) {
      body.replaceChildren(el("p", { class: "empty-note", textContent: ui.mercenary.none }))
      return
    }
    const header = el("div", { class: "homun-head" },
      el("div", { class: "homun-name", textContent: `${m.name} (Lv. ${m.level ?? 1})` }),
      el("span", { class: "faint", textContent: ui.mercenary.contractLeft((m.expires ?? 0) - Date.now() / 1000) }))
    const bars = el("div", { class: "homun-bars" },
      meter("HP", m.hp ?? 0, m.maxHp ?? 0, "hp"),
      meter("SP", m.sp ?? 0, m.maxSp ?? 0, "sp"))
    const figures = [
      ["ATK", m.atk], ["MATK", m.matk], ["HIT", m.hit], ["CRIT", m.crit], ["DEF", m.def], ["MDEF", m.mdef], ["FLEE", m.flee], ["ASPD", m.aspd === undefined ? undefined : attackSpeed(m.aspd)],
      [ui.mercenary.loyalty, m.faith], [ui.mercenary.kills, m.kills], [ui.mercenary.calls, m.calls],
    ].filter(([, value]) => value !== undefined)
    const stats = el("div", { class: "homun-stats" }, ...figures.map(([label, value]) => el("div", { class: "homun-stat" },
      el("span", { class: "faint", textContent: label }), el("strong", { textContent: String(value) }))))
    const behaviour = el("div", { class: "homun-ai" },
      el("div", { class: "homun-ai-modes" }, ...modes.map(mode => el("button", {
        type: "button", class: `btn small${prefs.mode === mode ? " primary" : ""}`, textContent: ui.mercenary.modes[mode],
        onClick: () => { prefs.mode = mode; save(); render() },
      }))))
    const actions = el("div", { class: "homun-actions" },
      el("button", { type: "button", class: "btn small", textContent: ui.mercenary.follow, onClick: () => session.homunFollow(m.gid) }),
      el("button", {
        type: "button", class: "btn small danger", textContent: ui.mercenary.dismiss,
        onClick: () => ask(ui.mercenary.dismissConfirm(m.name), { accept: ui.dialog.ok, decline: ui.dialog.cancel, onAccept: () => session.mercDismiss() }),
      }))
    const skills = (m.skills ?? []).filter(skill => skill.level > 0)
    const skillList = el("div", { class: "homun-skills" }, ...(skills.length ? skills.map(skill => {
      const info = locale?.skill(skill.id)
      const passive = skill.kind === 0
      return el("div", { class: "homun-skill-row" },
        el("div", { class: "homun-skill-info" },
          assets && info?.icon ? icon(assets, info.icon) : null,
          el("span", { textContent: `${info?.name || skill.name} Lv.${skill.level}` }),
          !passive && skill.sp ? el("span", { class: "faint", textContent: `${skill.sp} SP` }) : null),
        passive ? null : el("div", { class: "homun-skill-btns" },
          el("label", { class: "homun-auto-tag", title: ui.mercenary.autoCast },
            el("input", { type: "checkbox", checked: Boolean(prefs.autoSkills[skill.id]), onChange: event => { prefs.autoSkills[skill.id] = event.target.checked; save() } }),
            el("span", { textContent: "Auto" })),
          el("button", { type: "button", class: "btn small primary", textContent: ui.mercenary.use, onClick: () => onCastSkill?.(skill) })))
    }) : [el("p", { class: "empty-note", textContent: ui.mercenary.noSkills })]))
    body.replaceChildren(header, bars, stats, behaviour, actions, el("div", { class: "homun-skill-head" }, el("span", { textContent: ui.mercenary.skills })), skillList)
  }

  state.on("mercenary", render)
  return win
}
