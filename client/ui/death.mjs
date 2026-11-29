// Shown while the character lies dead: summarizes what killed them, damage taken, fight duration, and
// damage dealt (highlighting MVPs), then returns them to their save point.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const fmtNum = n => Math.round(n || 0).toLocaleString("en-US")

export function formatDuration(ms) {
  if (!(ms > 0)) return "<1s"
  if (ms < 10000) return `${(ms / 1000).toFixed(1)}s`
  const secs = Math.round(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  const rem = secs % 60
  return rem ? `${mins}m ${rem}s` : `${mins}m`
}

const skillLabel = (locale, skillId) => (skillId > 0 ? (locale?.skill(skillId)?.name ?? `Skill #${skillId}`) : "Basic Attack")
const mobLabel = (locale, name, job) => (name && !/^(Enemy|Target) #\d+$/.test(name) ? name : (locale?.entity(job)?.name ?? name))

// rAthena IG_TOKEN_OF_SIEGFRIED item IDs (Token_Of_Siegfried, F_Token_Of_Siegfried, E_Token_Of_Siegfried).
export const reviveTokenIds = new Set([7621, 6293, 6316])

export function tokenCount(state) {
  let total = 0
  for (const item of state.items?.values?.() ?? []) {
    if (reviveTokenIds.has(item.id)) total += item.count ?? 1
  }
  return total
}

export function createDeathWindow({ state, session, locale }) {
  const recapBox = el("div", { class: "death-recap" })
  const tokenButton = el("button", {
    type: "button", class: "btn revive-token wide", hidden: true,
    onClick: () => {
      tokenButton.disabled = true
      session.autoRevive()
      // Re-enable quickly in case the map forbids Token of Siegfried (notoken mapflag).
      setTimeout(() => { tokenButton.disabled = false }, 1500)
    },
  })
  const button = el("button", {
    type: "button", class: "btn primary wide", textContent: ui.death.respawn,
    onClick: () => {
      button.disabled = true
      session.respawn()
      // If the request is lost the button comes back, so the player is never stuck on the ground.
      setTimeout(() => { button.disabled = false }, 4000)
    },
  })
  const actions = el("div", { class: "death-actions" }, tokenButton, button)
  const win = createWindow({
    name: "death", title: ui.death.title, x: Math.max(20, Math.round(innerWidth / 2 - 180)), y: 110, width: 360,
    content: el("div", { class: "death-window" }, recapBox, actions),
    canClose: () => !state.self.dead,
  })
  win.closeButton.hidden = true

  function updateTokenButton() {
    const count = tokenCount(state)
    tokenButton.hidden = count <= 0
    if (count > 0) tokenButton.textContent = ui.death.reviveToken(count)
  }

  let lastLoggedAt = 0

  function renderRecap() {
    const recap = state.deathRecap
    if (!recap || (!recap.killer && !recap.totalDealt && !recap.totalTaken)) {
      recapBox.replaceChildren(el("p", { class: "death-cause", textContent: ui.death.message }))
      return
    }
    // Plain lines in the window's own look, as the game writes its messages: who killed the character
    // and with what, a few figures, and the last hits taken.
    const parts = []
    const who = (name, mvp) => `${name}${mvp ? " (MVP)" : ""}`
    if (recap.killer) {
      const k = recap.killer
      const extra = [k.critical ? "critical" : "", k.hits > 1 ? `${k.hits} hits` : ""].filter(Boolean).join(", ")
      parts.push(el("p", { class: "death-cause" },
        "Killed by ", el("b", { textContent: who(mobLabel(locale, k.sourceName, k.sourceJob), k.mvp) }),
        ` with ${skillLabel(locale, k.skill)} for ${fmtNum(k.damage)} damage${extra ? ` (${extra})` : ""}.`))
    } else {
      parts.push(el("p", { class: "death-cause", textContent: ui.death.message }))
    }

    const facts = [["Fight", formatDuration(recap.durationMs)], ["Damage taken", `${fmtNum(recap.totalTaken)} in ${recap.hitsTaken} hit${recap.hitsTaken === 1 ? "" : "s"}`]]
    const top = recap.targets[0]
    if (top) {
      const maxHp = top.maxHp || locale?.entity(top.job)?.hp || 0
      const share = maxHp > 0 ? ` (${Math.min(100, (top.damage / maxHp) * 100).toFixed(1)}% of its HP)` : ""
      facts.push(["Damage dealt", `${fmtNum(top.damage)} to ${who(mobLabel(locale, top.name, top.job), top.mvp)}${share}`])
    }
    const best = recap.biggestHit
    if (best?.damage > 0) facts.push(["Best hit", `${fmtNum(best.damage)}${best.skill > 0 ? ` with ${skillLabel(locale, best.skill)}` : ""}`])
    parts.push(el("table", { class: "death-facts" },
      el("tbody", {}, ...facts.map(([label, value]) => el("tr", {}, el("th", { textContent: label }), el("td", { textContent: value }))))))

    // The last hits taken, the one that killed last.
    if (recap.recentTaken.length) {
      const lastIdx = recap.recentTaken.length - 1
      const rows = recap.recentTaken.map((h, idx) => el("tr", { class: idx === lastIdx ? "last" : "" },
        el("td", { class: "when", textContent: idx === lastIdx ? "Last" : `${(h.agoMs / 1000).toFixed(1)}s before` }),
        el("td", { textContent: `${who(mobLabel(locale, h.sourceName, h.sourceJob), h.mvp)}, ${skillLabel(locale, h.skill)}` }),
        el("td", { class: "amount", textContent: fmtNum(h.damage) })))
      parts.push(el("div", { class: "death-hits" },
        el("p", { textContent: "Last hits taken" }),
        el("table", {}, el("tbody", {}, ...rows))))
    }

    recapBox.replaceChildren(...parts)

    // Also log a concise summary into System chat once per death so it remains readable after respawning.
    if (recap.at && recap.at !== lastLoggedAt) {
      lastLoggedAt = recap.at
      const bits = []
      if (recap.killer) {
        const killerName = mobLabel(locale, recap.killer.sourceName, recap.killer.sourceJob)
        bits.push(`Killed by ${killerName} (${skillLabel(locale, recap.killer.skill)}: ${fmtNum(recap.killer.damage)} dmg)`)
      }
      bits.push(`Fight: ${formatDuration(recap.durationMs)}, Taken: ${fmtNum(recap.totalTaken)}`)
      const top = recap.targets[0]
      if (top) {
        const name = mobLabel(locale, top.name, top.job)
        const maxHp = top.maxHp || locale?.entity(top.job)?.hp || 0
        const share = maxHp > 0 ? ` (${Math.min(100, (top.damage / maxHp) * 100).toFixed(1)}% HP)` : ""
        bits.push(`Dealt to ${top.mvp ? "[MVP] " : ""}${name}: ${fmtNum(top.damage)}${share}`)
      }
      state.addChat({ channel: "system", text: `[Death Recap] ${bits.join(" | ")}` })
    }
  }

  state.on("self", () => {
    if (state.self.dead) {
      if (!win.isOpen) {
        button.disabled = false
        tokenButton.disabled = false
      }
      updateTokenButton()
      renderRecap()
      win.open()
    } else {
      win.close()
    }
  })
  state.on("inventory", () => {
    if (state.self.dead) updateTokenButton()
  })
  return win
}
