// The Party window: forming a party, its members with their health and map, inviting and leaving.
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { bar } from "./hud.mjs"
import { openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

export function createParty({ state, locale, session }) {
  const content = el("div")
  let selfHealth
  const win = createWindow({
    name: "party", title: ui.windows.party, hint: ui.windows.shortcuts.party, x: Math.max(20, innerWidth - 560), y: 230, width: 320,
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
    }, input, el("button", { class: "btn primary", type: "submit", textContent: button }))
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
    win.setTitle(`${ui.windows.party} · ${party.name}`)
    const me = party.members.get(state.accountId)
    const members = [...party.members.values()].sort((a, b) => Number(b.leader) - Number(a.leader) || a.name.localeCompare(b.name))
    selfHealth = undefined
    content.replaceChildren(
      el("div", { class: "party-list" }, ...members.map(member => {
        const health = bar("hp", { thin: true })
        const self = member.accountId === state.accountId
        const hp = self ? state.self.hp : member.hp
        const maxHp = self ? state.self.maxHp : member.maxHp
        if (maxHp) health.set(hp, maxHp)
        if (self) selfHealth = health
        const node = el("div", { class: `member${member.online ? "" : " offline"}` },
          el("div", {},
            el("div", { class: "name" }, member.leader ? el("span", { class: "crown", title: ui.party.leader, textContent: "♛" }) : null, member.name),
            el("div", { class: "sub", textContent: member.online ? ui.party.level(member.level ?? state.self.level, locale.jobName(member.job)) : ui.party.offline })),
          el("div", { class: "map", textContent: member.online ? locale.mapName(member.map) : "" }),
          maxHp ? health.root : null)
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
        el("button", { class: "btn danger wide", type: "button", textContent: ui.party.leave, onClick: () => session.partyLeave() })))
  }

  state.on("party", () => render())
  // Update own health bar in-place so HP/SP regen ticks never wipe the invite input field.
  state.on("self", () => { if (win.isOpen && state.party && selfHealth && state.self.maxHp) selfHealth.set(state.self.hp, state.self.maxHp) })
  return win
}
