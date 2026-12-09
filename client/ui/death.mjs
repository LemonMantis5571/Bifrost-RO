// Shown while the character lies dead: summarizes what killed them, damage taken, fight duration, and
// damage dealt (highlighting MVPs), then returns them to their save point.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { icon } from "./icons.mjs"
import { createWindow } from "./window.mjs"

const SVG_NS = "http://www.w3.org/2000/svg"
const ICONS = {
  skull: "M8 1.6c-3.1 0-5.4 2.1-5.4 4.9 0 1.6.8 2.9 1.9 3.7v2.1c0 .5.4.9.9.9h5.2c.5 0 .9-.4.9-.9v-2.1c1.1-.8 1.9-2.1 1.9-3.7 0-2.8-2.3-4.9-5.4-4.9ZM5.9 7.8a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Zm4.2 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4ZM6.6 11.7v-1.3h1v1.3h-1Zm1.8 0v-1.3h1v1.3h-1Z",
  sword: "M12.9 2.1 13.9 3.1 7.4 9.6 8.9 11.1 7.9 12.1 6.3 10.5 4.2 12.6 3.2 11.6 5.3 9.5 3.7 7.9 4.7 6.9 6.2 8.4Z",
  clock: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8Zm0 1.5a4.7 4.7 0 1 1 0 9.4 4.7 4.7 0 0 1 0-9.4Zm-.7 1.6v3.5l2.5 1.5.7-1.1-1.9-1.1V4.9H7.3Z",
  shieldHit: "M8 1.7 13 3.5v4c0 3.2-2.1 5.6-5 6.8-2.9-1.2-5-3.6-5-6.8v-4L8 1.7Zm-.4 2.5-1 3.2h1.6L7.3 11l3-4.3H8.6l1-2.5h-2Z",
  spark: "M8 1.3 9.6 5.6 14 7.2 9.6 8.8 8 13.2 6.4 8.8 2 7.2 6.4 5.6 8 1.3Z",
  home: "M8 2.1 2 7.2h1.7v6.1h3.2V9.6h2.2v3.7h3.2V7.2H14L8 2.1Z",
}

function glyph(name, className = "rpg-ico") {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", className)
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("fill", "currentColor")
  path.setAttribute("d", ICONS[name] ?? ICONS.sword)
  svg.append(path)
  return svg
}

function skillArt(assets, locale, skillId, sizeClass = "") {
  const info = skillId > 0 ? locale?.skill(skillId) : null
  if (assets && info?.icon) return el("span", { class: `death-art has-img ${sizeClass}` }, icon(assets, info.icon))
  return el("span", { class: `death-art fallback ${sizeClass}` }, glyph(skillId > 0 ? "spark" : "sword"))
}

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

export function createDeathWindow({ state, session, locale, assets }) {
  const recapBox = el("div", { class: "death-recap" })
  const tokenLabel = el("span")
  const tokenArt = el("span", { class: "death-btn-art" }, glyph("spark"))
  const tokenButton = el("button", {
    type: "button", class: "btn revive-token wide", hidden: true,
    onClick: () => {
      tokenButton.disabled = true
      session.autoRevive()
      // Re-enable quickly in case the map forbids Token of Siegfried (notoken mapflag).
      setTimeout(() => { tokenButton.disabled = false }, 1500)
    },
  }, tokenArt, tokenLabel)
  const respawnArt = el("span", { class: "death-btn-art" }, glyph("home"))
  const button = el("button", {
    type: "button", class: "btn primary wide",
    onClick: () => {
      button.disabled = true
      session.respawn()
      // If the request is lost the button comes back, so the player is never stuck on the ground.
      setTimeout(() => { button.disabled = false }, 4000)
    },
  }, respawnArt, el("span", { textContent: ui.death.respawn }))
  const actions = el("div", { class: "death-actions" }, tokenButton, button)
  const win = createWindow({
    name: "death", title: ui.death.title, x: Math.max(20, Math.round(innerWidth / 2 - 198)), y: 110, width: 396,
    content: el("div", { class: "death-window" }, recapBox, actions),
    canClose: () => !state.self.dead,
  })
  win.closeButton.hidden = true

  function updateTokenButton() {
    const count = tokenCount(state)
    tokenButton.hidden = count <= 0
    if (count > 0) {
      tokenLabel.textContent = ui.death.reviveToken(count)
      const tokInfo = locale?.item(7621)
      if (assets && tokInfo?.icon) tokenArt.replaceChildren(icon(assets, tokInfo.icon))
    }
    const bwing = locale?.item(602)
    if (assets && bwing?.icon) respawnArt.replaceChildren(icon(assets, bwing.icon))
  }

  let lastLoggedAt = 0

  function renderRecap() {
    const recap = state.deathRecap
    if (!recap || (!recap.killer && !recap.totalDealt && !recap.totalTaken)) {
      recapBox.replaceChildren(el("p", { class: "death-cause", textContent: ui.death.message }))
      return
    }
    const parts = []
    if (recap.killer) {
      const k = recap.killer
      const killerName = mobLabel(locale, k.sourceName, k.sourceJob)
      const tags = [
        k.mvp ? el("span", { class: "death-tag mvp", textContent: "MVP" }) : null,
        k.critical ? el("span", { class: "death-tag crit", textContent: "CRIT" }) : null,
        k.hits > 1 ? el("span", { class: "death-tag", textContent: `${k.hits} hits` }) : null,
      ].filter(Boolean)
      parts.push(el("div", { class: "death-banner" },
        el("div", { class: "death-banner-crest" },
          skillArt(assets, locale, k.skill, "lg"),
          el("span", { class: "death-skull-pin" }, glyph("skull"))),
        el("div", { class: "death-banner-left" },
          el("span", { class: "death-kicker", textContent: k.mvp ? "MVP FATAL BLOW" : "FATAL BLOW" }),
          el("div", { class: "death-killer-row" },
            el("strong", { class: "death-killer", textContent: killerName }),
            ...tags),
          el("span", { class: "death-skill", textContent: skillLabel(locale, k.skill) })),
        el("div", { class: "death-fatal-dmg" },
          el("strong", { textContent: `-${fmtNum(k.damage)}` }),
          el("span", { textContent: "damage" }))))
    } else {
      parts.push(el("p", { class: "death-cause", textContent: ui.death.message }))
    }

    const statCard = (label, value, sub, iconNode, tone = "") => el("div", { class: `death-stat${tone ? ` ${tone}` : ""}` },
      el("div", { class: "death-stat-head" }, iconNode, el("span", { class: "death-stat-label", textContent: label })),
      el("strong", { class: "death-stat-value", textContent: value }),
      sub ? el("span", { class: "death-stat-sub", title: sub, textContent: sub }) : null)

    const cards = [
      statCard("Fight", formatDuration(recap.durationMs), `${recap.hitsTaken} hit${recap.hitsTaken === 1 ? "" : "s"} endured`, el("span", { class: "death-stat-ico" }, glyph("clock"))),
      statCard("Damage Taken", fmtNum(recap.totalTaken), recap.durationMs > 1000 ? `${fmtNum(recap.totalTaken / (recap.durationMs / 1000))}/s` : "burst", el("span", { class: "death-stat-ico" }, glyph("shieldHit")), "taken"),
    ]
    const top = recap.targets[0]
    if (top) {
      const maxHp = top.maxHp || locale?.entity(top.job)?.hp || 0
      const share = maxHp > 0 ? ` · ${Math.min(100, (top.damage / maxHp) * 100).toFixed(1)}% HP` : ""
      const targetName = `${mobLabel(locale, top.name, top.job)}${top.mvp ? " (MVP)" : ""}`
      cards.push(statCard("Damage Dealt", fmtNum(top.damage), `${targetName}${share}`, el("span", { class: "death-stat-ico" }, glyph("sword")), "dealt"))
    }
    const best = recap.biggestHit
    if (best?.damage > 0) {
      cards.push(statCard("Best Hit", fmtNum(best.damage), best.skill > 0 ? skillLabel(locale, best.skill) : "Basic Attack", skillArt(assets, locale, best.skill, "sm"), "best"))
    }
    parts.push(el("div", { class: "death-stats" }, ...cards))

    // The last hits taken, with real skill icons, proportional damage bars, and the lethal blow highlighted.
    if (recap.recentTaken.length) {
      const lastIdx = recap.recentTaken.length - 1
      const maxHit = Math.max(1, ...recap.recentTaken.map(h => h.damage || 0))
      const rows = recap.recentTaken.map((h, idx) => {
        const isLast = idx === lastIdx
        const share = Math.max(6, Math.round(((h.damage || 0) / maxHit) * 100))
        const source = mobLabel(locale, h.sourceName, h.sourceJob)
        return el("div", { class: `death-hit-row${isLast ? " last" : ""}`, style: { "--hit-share": `${share}%` } },
          el("span", { class: "death-hit-when" }, isLast ? glyph("skull", "rpg-ico tiny") : null, isLast ? "KILL" : `-${(h.agoMs / 1000).toFixed(1)}s`),
          skillArt(assets, locale, h.skill, "xs"),
          el("span", { class: "death-hit-src" },
            el("b", { textContent: source }),
            h.mvp ? el("span", { class: "death-tag mvp", textContent: "MVP" }) : null,
            el("span", { class: "death-hit-skill", textContent: skillLabel(locale, h.skill) })),
          el("span", { class: "death-hit-amt", textContent: `-${fmtNum(h.damage)}` }))
      })
      parts.push(el("div", { class: "death-hits" },
        el("div", { class: "death-hits-head" },
          el("span", {}, glyph("shieldHit", "rpg-ico tiny"), " Last hits taken"),
          el("span", { textContent: `${recap.recentTaken.length} recent` })),
        el("div", { class: "death-hits-list" }, ...rows)))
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
