// The Homunculus window (Alt+R), as the original client's, enhanced with built-in behavior toggles
// (Aggressive / Defensive / Passive), automatic feeding at <=25% hunger, and per-skill auto-casting
// without editing Lua AI files.
import { pickHomunculusStep } from "../homunculus-ai.mjs"
import { preferences } from "../preferences.mjs"
import { ui } from "../strings.mjs"
import { el, fill } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { askText } from "./menu.mjs"
import { attackSpeed } from "./status.mjs"
import { createWindow } from "./window.mjs"

const aiStorageKey = "bifrost.homunculus.ai"
const modes = ["aggressive", "defensive", "passive"]
const modeLabels = { aggressive: "Aggressive", defensive: "Defensive", passive: "Passive" }

const intimacyLabel = value => {
  if (value >= 911) return "Loyal"
  if (value >= 751) return "Cordial"
  if (value >= 251) return "Neutral"
  if (value >= 101) return "Shy"
  if (value >= 11) return "Awkward"
  return "Hate with Passion"
}

const meter = (label, value, max, tone) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0
  return el("div", { class: "homun-bar" },
    el("div", { class: "homun-bar-head" },
      el("span", { textContent: label }),
      el("span", { class: "faint", textContent: max > 0 ? `${value.toLocaleString("en-US")} / ${max.toLocaleString("en-US")}` : String(value) })),
    el("div", { class: `homun-track ${tone}` }, el("div", { class: "homun-fill", style: { width: `${pct}%` } })))
}

function loadAiPrefs() {
  try {
    const raw = JSON.parse(preferences.getItem(aiStorageKey) ?? "null")
    return {
      mode: modes.includes(raw?.mode) ? raw.mode : "defensive",
      autoFeed: raw?.autoFeed !== false,
      autoSkills: raw?.autoSkills && typeof raw.autoSkills === "object" ? { ...raw.autoSkills } : {},
    }
  } catch {
    return { mode: "defensive", autoFeed: true, autoSkills: {} }
  }
}

function saveAiPrefs(prefs) {
  try {
    preferences.setItem(aiStorageKey, JSON.stringify(prefs))
  } catch {
    // Storage unavailable; keep live in memory.
  }
}

export { pickHomunculusStep }

export function createHomunculus({ state, session, locale, assets, onCastSkill }) {
  const body = el("div", { class: "homun-window" })
  const prefs = loadAiPrefs()
  let lastFeedAt = 0
  let lastSkillAt = 0
  let lastAttackAt = 0
  let lastTargetId = 0

  const win = createWindow({
    name: "homunculus", title: ui.windows.homunculus, hint: ui.windows.shortcuts.homunculus,
    x: Math.max(20, innerWidth - 400), y: 120, width: 356, content: body,
    onOpen: () => render(),
  })
  // The host's copy of the player's settings arrives a little after the game begins.
  preferences.onRestore(() => {
    Object.assign(prefs, loadAiPrefs())
    if (win.isOpen) render()
  })

  // The food the last meal failed for: while the bag holds none, it is not asked for again.
  let missingFood
  const outOfFood = () => missingFood !== undefined && ![...state.items.values()].some(item => item.id === missingFood)
  state.on("homunculus", detail => { if (detail?.type === "fed") missingFood = detail.success ? undefined : detail.itemId })

  // Lightweight client-side AI loop (replaces manual Lua USER_AI files).
  setInterval(() => {
    const h = state.homunculus
    if (!h || !state.map || state.self.dead) return
    const now = Date.now()
    const step = pickHomunculusStep({
      homunculus: h, selfPos: state.position, entities: state.entities,
      prefs: { ...prefs, autoFeed: prefs.autoFeed && !outOfFood() }, now, lastFeedAt, lastSkillAt, lastTargetId, lastAttackAt,
    })
    if (!step) return
    try {
      if (step.type === "feed") {
        lastFeedAt = now
        session.homunFeed()
      } else if (step.type === "follow") {
        lastTargetId = 0
        session.homunFollow(step.gid)
      } else if (step.type === "skill") {
        lastSkillAt = now
        session.useSkill(step.skillId, step.level, step.targetId)
      } else if (step.type === "attack") {
        lastTargetId = step.targetId
        lastAttackAt = now
        session.homunAttack(step.gid, step.targetId, true)
      }
    } catch {
      // Between maps or disconnected; wait for next tick.
    }
  }, 950)

  function render() {
    if (!win.isOpen) return
    const h = state.homunculus
    if (!h) {
      body.replaceChildren(el("p", { class: "empty-note", textContent: ui.homunculus.none }))
      return
    }
    const statusText = h.vaporized ? "Vaporized" : h.alive === false ? "Dead" : "Active"
    const header = el("div", { class: "homun-head" },
      el("div", { class: "homun-name", textContent: `${h.name || "Homunculus"} (Lv. ${h.level ?? 1})` }),
      el("span", { class: `homun-badge ${statusText.toLowerCase()}`, textContent: statusText }))

    const bars = el("div", { class: "homun-bars" },
      meter("HP", h.hp ?? 0, h.maxHp ?? 0, "hp"),
      meter("SP", h.sp ?? 0, h.maxSp ?? 0, "sp"),
      meter("Hunger", h.hunger ?? 0, 100, (h.hunger ?? 100) <= 25 ? "warn" : "hunger"),
      meter(`Intimacy (${intimacyLabel(h.intimacy ?? 0)})`, h.intimacy ?? 0, 1000, "intimacy"),
      h.nextExp > 0 ? meter("EXP", h.exp ?? 0, h.nextExp, "exp") : null)

    const aiBar = el("div", { class: "homun-ai" },
      el("div", { class: "homun-ai-modes" }, ...modes.map(mode => el("button", {
        type: "button",
        class: `btn small${prefs.mode === mode ? " primary" : ""}`,
        textContent: modeLabels[mode],
        onClick: () => {
          prefs.mode = mode
          saveAiPrefs(prefs)
          render()
        },
      }))),
      el("label", { class: "homun-autofeed" },
        el("input", {
          type: "checkbox", checked: prefs.autoFeed,
          onChange: event => {
            prefs.autoFeed = event.target.checked
            saveAiPrefs(prefs)
          },
        }),
        el("span", { textContent: "Auto-feed at \u226425%" })))

    const statPairs = [
      ["ATK", h.atk], ["MATK", h.matk], ["HIT", h.hit], ["CRIT", h.crit],
      ["DEF", h.def], ["MDEF", h.mdef], ["FLEE", h.flee], ["ASPD", h.aspd === undefined ? undefined : attackSpeed(h.aspd)],
    ].filter(([, v]) => v !== undefined)
    const stats = statPairs.length
      ? el("div", { class: "homun-stats" }, ...statPairs.map(([k, v]) => el("div", { class: "homun-stat" },
        el("span", { class: "faint", textContent: k }), el("strong", { textContent: String(v) }))))
      : null

    const actions = el("div", { class: "homun-actions" },
      el("button", {
        type: "button", class: "btn small primary", textContent: ui.homunculus.feed,
        disabled: Boolean(h.vaporized),
        onClick: () => { lastFeedAt = Date.now(); session.homunFeed() },
      }),
      el("button", {
        type: "button", class: "btn small", textContent: ui.homunculus.follow,
        disabled: !h.gid || Boolean(h.vaporized),
        onClick: () => { if (h.gid) session.homunFollow(h.gid) },
      }),
      !h.renamed ? el("button", {
        type: "button", class: "btn small", textContent: ui.homunculus.rename,
        onClick: async () => {
          const next = await askText(ui.homunculus.renamePrompt, { maxLength: 23, required: true })
          if (next) session.homunRename(next)
        },
      }) : null,
      el("button", {
        type: "button", class: "btn small danger", textContent: ui.homunculus.remove,
        onClick: async () => {
          const confirm = await askText(ui.homunculus.removeConfirm, { placeholder: "DELETE", maxLength: 10, required: true })
          if (confirm?.toUpperCase() === "DELETE") session.homunDelete()
        },
      }))

    const skills = h.skills ?? []
    const skillHeader = el("div", { class: "homun-skill-head" },
      el("span", { textContent: ui.homunculus.skills }),
      h.skillPoints > 0 ? el("span", { class: "homun-sp-pts", textContent: `${h.skillPoints} SP pts` }) : null)
    const skillList = el("div", { class: "homun-skills" },
      ...(skills.length ? skills.map(sk => {
        const info = locale?.skill(sk.id)
        const title = info?.name || sk.name || `Skill ${sk.id}`
        const passive = sk.kind === 0
        return el("div", { class: "homun-skill-row" },
          el("div", { class: "homun-skill-info" },
            assets && info?.icon ? icon(assets, info.icon) : null,
            el("span", { textContent: `${title} Lv.${sk.level}` }),
            !passive && sk.sp ? el("span", { class: "faint", textContent: `${sk.sp} SP` }) : null),
          el("div", { class: "homun-skill-btns" },
            !passive && sk.level > 0 ? el("label", { class: "homun-auto-tag", title: "Auto-cast during combat" },
              el("input", {
                type: "checkbox", checked: Boolean(prefs.autoSkills[sk.id]),
                onChange: event => {
                  prefs.autoSkills[sk.id] = event.target.checked
                  saveAiPrefs(prefs)
                },
              }),
              el("span", { textContent: "Auto" })) : null,
            sk.upgradable && (h.skillPoints ?? 0) > 0 ? el("button", {
              type: "button", class: "btn small", textContent: "+",
              title: "Raise skill level",
              onClick: () => session.addSkillPoint(sk.id),
            }) : null,
            !passive && sk.level > 0 && !h.vaporized ? el("button", {
              type: "button", class: "btn small primary", textContent: "Use",
              onClick: () => onCastSkill?.(sk),
            }) : null))
      }) : [el("p", { class: "empty-note", textContent: ui.homunculus.noSkills })]))

    fill(body, header, bars, aiBar, stats, actions, skillHeader, skillList)
  }

  state.on("homunculus", render)
  return win
}
