// The Party window, laid out like the game's own: one compact line for each member (the leader first, marked
// with a crown) with their job and level, the map they are on and a thin health bar; inviting and leaving
// sit small at the foot.
import { shortMap } from "../i18n.mjs"
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { bar } from "./hud.mjs"
import { openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

export function createParty({ state, locale, session }) {
  const content = el("div")
  let memberBars = new Map()
  let lastStructureKey = ""
  const win = createWindow({
    name: "party", title: ui.windows.party, hint: ui.windows.shortcuts.party, x: Math.max(20, innerWidth - 500), y: 230, width: 250,
    content, onOpen: () => render(true),
  })

  const form = (label, button, onSubmit, placeholder) => {
    const input = el("input", { class: "input", maxLength: 23, placeholder, "aria-label": label, autocomplete: "off", spellcheck: false })
    input.addEventListener("keydown", event => event.stopPropagation())
    return el("form", {
      class: "row-form",
      onSubmit: event => {
        event.preventDefault()
        const value = input.value.trim()
        if (!value) return
        onSubmit(value)
        input.value = ""
      },
    }, input, el("button", { class: "btn primary small", type: "submit", textContent: button }))
  }

  function updateVitalsInPlace(party) {
    for (const [accountId, bars] of memberBars) {
      const self = accountId === state.accountId
      const member = party.members.get(accountId)
      if (!member?.online) continue
      const hp = self ? state.self.hp : member.hp
      const maxHp = self ? state.self.maxHp : member.maxHp
      const sp = self ? state.self.sp : member.sp
      const maxSp = self ? state.self.maxSp : member.maxSp
      if (maxHp > 0) {
        bars.health.root.hidden = false
        bars.health.set(hp, maxHp)
        bars.health.root.title = `${hp} / ${maxHp} HP`
        const share = hp / maxHp
        bars.health.root.dataset.level = share > 0.5 ? "high" : share > 0.25 ? "mid" : "low"
      } else {
        bars.health.root.hidden = true
      }
      if (maxSp > 0) {
        bars.mana.root.hidden = false
        bars.mana.set(sp, maxSp)
        bars.mana.root.title = `${sp} / ${maxSp} SP`
      } else {
        bars.mana.root.hidden = true
      }
    }
  }

  function render(force = false) {
    if (!win.isOpen) return
    const party = state.party
    if (!party) {
      memberBars = new Map()
      if (!force && lastStructureKey === "none") return
      lastStructureKey = "none"
      content.replaceChildren(
        el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.party.none }),
        el("label", { class: "field" }, el("span", { textContent: ui.party.name })),
        form(ui.party.name, ui.party.create, name => session.partyCreate(name), ui.party.name))
      win.setTitle(ui.windows.party)
      return
    }
    const me = party.members.get(state.accountId)
    const members = [...party.members.values()].sort((a, b) => Number(b.leader) - Number(a.leader) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    const structureKey = `${party.name}|${Number(Boolean(me?.leader))}|` + members.map(m => `${m.accountId}:${m.name}:${m.leader}:${m.online}:${m.map}:${m.job}:${m.level ?? ""}`).join(",")
    if (!force && structureKey === lastStructureKey) {
      updateVitalsInPlace(party)
      return
    }
    lastStructureKey = structureKey
    const online = members.filter(member => member.online).length
    win.setTitle(`${ui.windows.party} · ${party.name} (${online}/${members.length})`)
    memberBars = new Map()
    content.replaceChildren(
      el("div", { class: "party-list" }, ...members.map(member => {
        const health = bar("hp", { thin: true })
        const mana = bar("sp", { thin: true })
        const self = member.accountId === state.accountId
        const hp = self ? state.self.hp : member.hp
        const maxHp = self ? state.self.maxHp : member.maxHp
        const sp = self ? state.self.sp : member.sp
        const maxSp = self ? state.self.maxSp : member.maxSp
        health.root.hidden = !(member.online && maxHp > 0)
        mana.root.hidden = !(member.online && maxSp > 0)
        if (member.online && maxHp > 0) {
          health.set(hp, maxHp)
          health.root.title = `${hp} / ${maxHp} HP`
          health.root.dataset.level = hp / maxHp > 0.5 ? "high" : hp / maxHp > 0.25 ? "mid" : "low"
        }
        if (member.online && maxSp > 0) {
          mana.set(sp, maxSp)
          mana.root.title = `${sp} / ${maxSp} SP`
        }
        memberBars.set(member.accountId, { health, mana })
        const node = el("div", { class: `member${member.online ? "" : " offline"}${self ? " self" : ""}` },
          el("div", { class: "name" }, member.leader ? el("span", { class: "crown", title: ui.party.leader, textContent: "♛" }) : null, el("span", { textContent: member.name })),
          el("div", { class: "map", title: member.online ? locale.mapName(member.map) : "", textContent: member.online ? shortMap(locale.mapName(member.map)) : ui.party.offline }),
          el("div", { class: "sub", textContent: member.online ? ui.party.level(member.level ?? state.self.level, locale.jobName(member.job)) : "" }),
          member.online ? health.root : null,
          member.online ? mana.root : null)
        if (me?.leader && !self) {
          node.addEventListener("contextmenu", event => {
            event.preventDefault()
            openMenu(event.clientX, event.clientY, [{ label: ui.party.expel, danger: true, action: () => session.partyExpel(member.accountId, member.name) }], member.name)
          })
          node.title = ui.party.expel
        }
        return node
      })),
      el("div", { class: "party-actions" },
        form(ui.party.inviteName, ui.party.invite, name => session.partyInvite(name), ui.party.inviteName),
        el("button", { class: "btn danger small leave", type: "button", textContent: ui.party.leave, onClick: () => session.partyLeave() })))
  }

  state.on("party", () => render())
  // Update own HP/SP bars in-place so regen ticks never wipe the invite input field.
  state.on("self", () => {
    if (!win.isOpen || !state.party) return
    updateVitalsInPlace(state.party)
  })
  return win
}
