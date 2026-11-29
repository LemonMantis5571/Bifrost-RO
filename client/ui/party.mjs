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
  let selfHealth
  const win = createWindow({
    name: "party", title: ui.windows.party, hint: ui.windows.shortcuts.party, x: Math.max(20, innerWidth - 500), y: 230, width: 250,
    content, onOpen: () => render(),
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

  function render() {
    if (!win.isOpen) return
    const party = state.party
    if (!party) {
      selfHealth = undefined
      content.replaceChildren(
        el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.party.none }),
        el("label", { class: "field" }, el("span", { textContent: ui.party.name })),
        form(ui.party.name, ui.party.create, name => session.partyCreate(name), ui.party.name))
      win.setTitle(ui.windows.party)
      return
    }
    const me = party.members.get(state.accountId)
    const members = [...party.members.values()].sort((a, b) => Number(b.leader) - Number(a.leader) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    const online = members.filter(member => member.online).length
    win.setTitle(`${ui.windows.party} · ${party.name} (${online}/${members.length})`)
    selfHealth = undefined
    content.replaceChildren(
      el("div", { class: "party-list" }, ...members.map(member => {
        const health = bar("hp", { thin: true })
        const self = member.accountId === state.accountId
        const hp = self ? state.self.hp : member.hp
        const maxHp = self ? state.self.maxHp : member.maxHp
        if (maxHp) health.set(hp, maxHp)
        if (self) selfHealth = health
        const node = el("div", { class: `member${member.online ? "" : " offline"}${self ? " self" : ""}` },
          el("div", { class: "name" }, member.leader ? el("span", { class: "crown", title: ui.party.leader, textContent: "♛" }) : null, el("span", { textContent: member.name })),
          el("div", { class: "map", title: member.online ? locale.mapName(member.map) : "", textContent: member.online ? shortMap(locale.mapName(member.map)) : ui.party.offline }),
          el("div", { class: "sub", textContent: member.online ? ui.party.level(member.level ?? state.self.level, locale.jobName(member.job)) : "" }),
          member.online && maxHp ? health.root : null)
        if (member.online && maxHp) {
          health.root.title = `${hp} / ${maxHp} HP`
          health.root.dataset.level = hp / maxHp > 0.5 ? "high" : hp / maxHp > 0.25 ? "mid" : "low"
        }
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
  // Update own health bar in-place so HP/SP regen ticks never wipe the invite input field.
  state.on("self", () => {
    if (!win.isOpen || !state.party || !selfHealth || !state.self.maxHp) return
    selfHealth.set(state.self.hp, state.self.maxHp)
    const share = state.self.hp / state.self.maxHp
    selfHealth.root.dataset.level = share > 0.5 ? "high" : share > 0.25 ? "mid" : "low"
  })
  return win
}
