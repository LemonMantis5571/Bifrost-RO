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

export function createDeathWindow({ state, session, locale }) {
  const recapBox = el("div", { class: "death-recap" })
  const button = el("button", {
    type: "button", class: "btn primary wide", textContent: ui.death.respawn,
    onClick: () => {
      button.disabled = true
      session.respawn()
      // If the request is lost the button comes back, so the player is never stuck on the ground.
      setTimeout(() => { button.disabled = false }, 4000)
    },
  })
  const win = createWindow({
    name: "death", title: ui.death.title, x: Math.max(20, Math.round(innerWidth / 2 - 210)), y: 110, width: 420,
    content: el("div", { class: "death-window" }, recapBox, button),
    canClose: () => !state.self.dead,
  })
  win.closeButton.hidden = true

  let lastLoggedAt = 0

  function renderRecap() {
    const recap = state.deathRecap
    if (!recap || (!recap.killer && !recap.totalDealt && !recap.totalTaken)) {
      recapBox.replaceChildren(el("p", { class: "death-fallback", textContent: ui.death.message }))
      return
    }
    const parts = []
    if (recap.killer) {
      const k = recap.killer
      const killerName = mobLabel(locale, k.sourceName, k.sourceJob)
      const move = skillLabel(locale, k.skill)
      const extra = [k.critical ? "CRIT" : "", k.hits > 1 ? `${k.hits} hits` : ""].filter(Boolean).join(", ")
      parts.push(el("div", { class: "death-killer" },
        el("div", { class: "death-killer-head" },
          el("span", { class: "death-tag", textContent: "KILLED BY" }),
          k.mvp ? el("span", { class: "mvp-pill", textContent: "MVP" }) : null,
          el("strong", { textContent: killerName })),
        el("div", { class: "death-killer-blow" },
          el("span", { textContent: move }),
          el("strong", { textContent: `-${fmtNum(k.damage)} HP${extra ? ` (${extra})` : ""}` }))))
    } else {
      parts.push(el("p", { class: "death-fallback", textContent: ui.death.message }))
    }

    // 3-card summary: Fight Duration, Damage Taken, Damage Dealt.
    const best = recap.biggestHit
    parts.push(el("div", { class: "death-stats" },
      el("div", { class: "death-stat" },
        el("span", { class: "k", textContent: "Fight Time" }),
        el("strong", { textContent: formatDuration(recap.durationMs) })),
      el("div", { class: "death-stat taken" },
        el("span", { class: "k", textContent: "Damage Taken" }),
        el("strong", { textContent: fmtNum(recap.totalTaken) }),
        el("small", { textContent: `${recap.hitsTaken} hit${recap.hitsTaken === 1 ? "" : "s"}` })),
      el("div", { class: "death-stat dealt" },
        el("span", { class: "k", textContent: "Damage Dealt" }),
        el("strong", { textContent: fmtNum(recap.totalDealt) }),
        el("small", { textContent: best ? `Best: ${fmtNum(best.damage)}` : `${recap.hitsDealt} hits` }))))

    // Damage dealt by target (MVPs pinned first with % of Boss HP dealt!).
    if (recap.targets.length) {
      const rows = recap.targets.slice(0, 4).map(t => {
        const name = mobLabel(locale, t.name, t.job)
        const maxHp = t.maxHp || locale?.entity(t.job)?.hp || 0
        const share = maxHp > 0 ? ` (${Math.min(100, (t.damage / maxHp) * 100).toFixed(1)}% HP)` : ""
        const topMove = t.maxSkill > 0 ? skillLabel(locale, t.maxSkill) : ""
        const detail = t.maxHit > 0 ? `Best ${fmtNum(t.maxHit)}${topMove ? ` · ${topMove}` : ""}` : `${t.hits} hits`
        return el("div", { class: `death-row${t.mvp ? " is-mvp" : ""}` },
          el("span", { class: "who" }, t.mvp ? el("span", { class: "mvp-pill", textContent: "MVP" }) : null, el("span", { textContent: name })),
          el("span", { class: "amt" }, el("strong", { textContent: `${fmtNum(t.damage)}${share}` }), el("small", { textContent: detail })))
      })
      parts.push(el("div", { class: "death-section" },
        el("h5", { textContent: "Damage Dealt" }),
        ...rows))
    }

    // Final incoming hits timeline (newest / lethal hit at bottom).
    if (recap.recentTaken.length) {
      const lastIdx = recap.recentTaken.length - 1
      const rows = recap.recentTaken.map((h, idx) => {
        const lethal = idx === lastIdx
        const when = lethal ? "LETHAL" : `-${(h.agoMs / 1000).toFixed(1)}s`
        const srcName = mobLabel(locale, h.sourceName, h.sourceJob)
        return el("div", { class: `death-row hit${lethal ? " lethal" : ""}` },
          el("span", { class: "when", textContent: when }),
          el("span", { class: "who" },
            h.mvp ? el("span", { class: "mvp-pill", textContent: "MVP" }) : null,
            el("span", { textContent: `${srcName} · ${skillLabel(locale, h.skill)}` })),
          el("strong", { class: "dmg-neg", textContent: `-${fmtNum(h.damage)}` }))
      })
      parts.push(el("div", { class: "death-section" },
        el("h5", { textContent: "Final Hits Taken" }),
        ...rows))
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
      if (!win.isOpen) button.disabled = false
      renderRecap()
      win.open()
    } else {
      win.close()
    }
  })
  return win
}
