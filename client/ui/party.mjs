// The Party window, laid out like the game's own: one compact line for each member (the leader first, marked
// with a crown) with their job and level, the map they are on and a thin health bar; inviting and leaving
// sit small at the foot. Its second tab is the friends list, as in the original client's party window: who is
// online, a whisper or a removal from the right-click menu, and a friend added by name (rAthena's
// clif_parse_FriendsListAdd; the other player is asked).
import { shortMap } from "../i18n.mjs"
import { statusBadgesFor } from "../state.mjs"
import { ui } from "../strings.mjs"
import { classIcon, jobMeta } from "./class-icons.mjs"
import { el } from "./dom.mjs"
import { bar } from "./hud.mjs"
import { openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

const SVG_NS = "http://www.w3.org/2000/svg"
const PARTY_ICONS = {
  exp: "M8 1.5 9.9 5.5 14.2 6.1 11.1 9.1 11.8 13.4 8 11.4 4.2 13.4 4.9 9.1 1.8 6.1 6.1 5.5 8 1.5Z",
  loot: "M5.5 2.2h5l-.8 2.1h-3.4l-.8-2.1ZM4 5.3h8c1.1 0 2 .9 2 2v4.3c0 1.4-1.1 2.4-2.5 2.4h-7C3.1 14 2 13 2 11.6V7.3c0-1.1.9-2 2-2Zm3.3 2.5v2.7h1.4V7.8H7.3Z",
  split: "M3 3h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm2.3 2.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm5.4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM8 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm-2.7 1.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm5.4 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z",
  pin: "M8 1.7a4.3 4.3 0 0 0-4.3 4.3c0 3 4.3 8.3 4.3 8.3s4.3-5.3 4.3-8.3A4.3 4.3 0 0 0 8 1.7Zm0 5.8a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2Z",
  skull: "M8 1.6c-3.1 0-5.4 2.1-5.4 4.9 0 1.6.8 2.9 1.9 3.7v2.1c0 .5.4.9.9.9h5.2c.5 0 .9-.4.9-.9v-2.1c1.1-.8 1.9-2.1 1.9-3.7 0-2.8-2.3-4.9-5.4-4.9ZM5.9 7.8a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Zm4.2 0a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Z",
  board: "M3 2.2h10a1 1 0 0 1 1 1v9.6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Zm1.8 2.6v1.4h6.4V4.8H4.8Zm0 2.8V9h6.4V7.6H4.8Zm0 2.8v1.4h4.2v-1.4H4.8Z",
  leave: "M3 2.2h5.2v1.6H4.6v8.4h3.6v1.6H3a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Zm6.6 2.6L14 8l-4.4 3.2V9.1H6.3V6.9h3.3V4.8Z",
  invite: "M6.5 2.5a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2ZM2.2 13c0-2.1 1.9-3.6 4.3-3.6s4.3 1.5 4.3 3.6v.8H2.2V13Zm9.3-6.5V4.4h1.4v2.1H15v1.4h-2.1V10h-1.4V7.9H9.4V6.5h2.1Z",
}

function pGlyph(name, className = "party-ico") {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", className)
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("fill", "currentColor")
  path.setAttribute("d", PARTY_ICONS[name] ?? PARTY_ICONS.exp)
  svg.append(path)
  return svg
}

export function createParty({ state, locale, session, onWhisper, onNotice, onBooking, onSelectMember }) {
  const content = el("div")
  let memberBars = new Map()
  let lastStructureKey = ""
  // "party" or "friends".
  let view = "party"
  const viewTabs = el("div", { class: "tabs party-tabs", role: "tablist" }, ...[["party", ui.party.tab], ["friends", ui.friends.tab]].map(([key, label]) => el("button", {
    type: "button", role: "tab", class: "party-tab", textContent: label, "aria-selected": String(key === view), dataset: { view: key },
    onClick: () => {
      view = key
      for (const button of viewTabs.children) button.setAttribute("aria-selected", String(button.dataset.view === view))
      lastStructureKey = ""
      render(true)
    },
  })))
  const win = createWindow({
    name: "party", title: ui.windows.party, hint: ui.windows.shortcuts.party, x: Math.max(20, innerWidth - 500), y: 230, width: 250,
    content: el("div", {}, viewTabs, content), onOpen: () => render(true),
  })

  function renderFriends() {
    const friends = [...state.friends.values()].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    const online = friends.filter(entry => entry.online).length
    win.setTitle(`${ui.friends.tab} (${online}/${friends.length})`)
    content.replaceChildren(
      friends.length
        ? el("div", { class: "party-list friends-list" }, ...friends.map(entry => {
          const node = el("div", { class: `member${entry.online ? "" : " offline"}` },
            el("div", { class: "name" }, el("span", { textContent: entry.name })),
            el("div", { class: "map", textContent: entry.online ? ui.friends.online : ui.friends.offline }))
          node.addEventListener("contextmenu", event => {
            event.preventDefault()
            openMenu(event.clientX, event.clientY, [
              entry.online && { label: ui.friends.whisper, action: () => onWhisper?.(entry.name) },
              { label: ui.friends.remove, danger: true, action: () => session.friendRemove(entry.accountId, entry.charId) },
            ], entry.name)
          })
          if (entry.online) node.addEventListener("dblclick", () => onWhisper?.(entry.name))
          return node
        }))
        : el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.friends.none }),
      form(ui.friends.addName, ui.friends.add, name => {
        session.friendAdd(name)
        onNotice?.(ui.friends.asked(name))
      }, ui.friends.addName))
  }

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
        const pct = Math.max(0, Math.min(100, Math.round(share * 100)))
        const level = share > 0.5 ? "high" : share > 0.25 ? "mid" : "low"
        bars.health.root.dataset.level = level
        if (bars.hpPct) {
          bars.hpPct.replaceChildren(
            ...(hp <= 0 ? [pGlyph("skull", "party-ico tiny"), " DEAD"] : [`${pct}%`]))
          bars.hpPct.dataset.level = hp <= 0 ? "dead" : level
        }
        bars.node?.classList.toggle("dead", hp <= 0)
      } else {
        bars.health.root.hidden = true
        if (bars.hpPct) bars.hpPct.textContent = ""
        bars.node?.classList.remove("dead")
      }
      if (maxSp > 0) {
        bars.mana.root.hidden = false
        bars.mana.set(sp, maxSp)
        bars.mana.root.title = `${sp} / ${maxSp} SP`
      } else {
        bars.mana.root.hidden = true
      }
      if (bars.badges) {
        const list = statusBadgesFor(state.entityStates.get(accountId))
        bars.badges.replaceChildren(...list.map(b => el("span", { class: `status-pill ${b.tone}`, title: b.label, textContent: b.code })))
      }
    }
  }

  function render(force = false) {
    if (!win.isOpen) return
    if (view === "friends") return renderFriends()
    const party = state.party
    if (!party) {
      memberBars = new Map()
      if (!force && lastStructureKey === "none") return
      lastStructureKey = "none"
      content.replaceChildren(
        el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.party.none }),
        el("label", { class: "field" }, el("span", { textContent: ui.party.name })),
        form(ui.party.name, ui.party.create, name => session.partyCreate(name), ui.party.name),
        onBooking ? el("p", { class: "muted small" }, ui.booking.lookHint, " ",
          el("button", { class: "btn small", type: "button", textContent: ui.windows.booking, onClick: () => onBooking() })) : null)
      win.setTitle(ui.windows.party)
      return
    }
    const me = party.members.get(state.accountId)
    const opts = party.options ?? { expShare: false, itemPickup: false, itemShare: false }
    const members = [...party.members.values()].sort((a, b) => Number(b.leader) - Number(a.leader) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
    const structureKey = `${party.name}|${state.map ?? ""}|${Number(Boolean(me?.leader))}|${Number(opts.expShare)}${Number(opts.itemPickup)}${Number(opts.itemShare)}|` + members.map(m => `${m.accountId}:${m.name}:${m.leader}:${m.online}:${m.map}:${m.job}:${m.level ?? ""}`).join(",")
    if (!force && structureKey === lastStructureKey) {
      updateVitalsInPlace(party)
      return
    }
    lastStructureKey = structureKey
    const online = members.filter(member => member.online).length
    win.setTitle(`${ui.windows.party} · ${party.name} (${online}/${members.length})`)
    memberBars = new Map()
    const optBtn = (ico, label, value, active, title, onClick) => el("button", {
      type: "button", class: `party-opt${active ? " active" : ""}`, disabled: !me?.leader,
      title: me?.leader ? `${title}: click to toggle` : `${title} (leader only)`,
      onClick,
    }, pGlyph(ico, "party-ico opt-ico"), el("span", { class: "party-opt-txt" },
      el("span", { class: "party-opt-k", textContent: label }),
      el("strong", { class: "party-opt-v", textContent: value })))
    const optionRow = el("div", { class: "party-options" },
      optBtn("exp", ui.party.expShare, opts.expShare ? "Even" : "Each", opts.expShare, ui.party.expShare,
        () => session.partyOption({ ...opts, expShare: !opts.expShare })),
      optBtn("loot", "Loot", opts.itemPickup ? "Shared" : "Each", opts.itemPickup, ui.party.itemPickup,
        () => session.partyOption({ ...opts, itemPickup: !opts.itemPickup })),
      optBtn("split", "Split", opts.itemShare ? "Random" : "Indiv.", opts.itemShare, ui.party.itemSplit,
        () => session.partyOption({ ...opts, itemShare: !opts.itemShare })))
    content.replaceChildren(
      optionRow,
      el("div", { class: "party-list" }, ...members.map(member => {
        const health = bar("hp", { thin: true })
        const mana = bar("sp", { thin: true })
        const self = member.accountId === state.accountId
        const sameMap = Boolean(member.online && state.map && member.map === state.map)
        const hp = self ? state.self.hp : member.hp
        const maxHp = self ? state.self.maxHp : member.maxHp
        const sp = self ? state.self.sp : member.sp
        const maxSp = self ? state.self.maxSp : member.maxSp
        const hpPct = el("span", { class: "member-hp-pct" })
        const dead = Boolean(member.online && maxHp > 0 && hp <= 0)
        health.root.hidden = !(member.online && maxHp > 0)
        mana.root.hidden = !(member.online && maxSp > 0)
        if (member.online && maxHp > 0) {
          health.set(hp, maxHp)
          health.root.title = `${hp} / ${maxHp} HP`
          const share = hp / maxHp
          const level = share > 0.5 ? "high" : share > 0.25 ? "mid" : "low"
          health.root.dataset.level = level
          hpPct.replaceChildren(...(hp <= 0 ? [pGlyph("skull", "party-ico tiny"), " DEAD"] : [`${Math.max(0, Math.min(100, Math.round(share * 100)))}%`]))
          hpPct.dataset.level = hp <= 0 ? "dead" : level
        }
        if (member.online && maxSp > 0) {
          mana.set(sp, maxSp)
          mana.root.title = `${sp} / ${maxSp} SP`
        }
        const badges = el("span", { class: "member-badges" },
          ...statusBadgesFor(state.entityStates.get(member.accountId)).map(b => el("span", { class: `status-pill ${b.tone}`, title: b.label, textContent: b.code })))
        const jobLabel = locale.jobName(member.job)
        const role = jobMeta(jobLabel).role
        const emblem = member.online ? el("span", { class: `member-class role-${role}`, title: jobLabel }, classIcon(jobLabel)) : null
        const mapLabel = member.online ? shortMap(locale.mapName(member.map)) : ui.party.offline
        const node = el("div", { class: `member${member.online ? "" : " offline"}${self ? " self" : ""}${sameMap ? " same-map" : member.online ? " other-map" : ""}${dead ? " dead" : ""}` },
          el("div", { class: "name" }, emblem, member.leader ? el("span", { class: "crown", title: ui.party.leader, textContent: "♛" }) : null, el("span", { textContent: member.name }), badges),
          el("div", { class: "map", title: member.online ? locale.mapName(member.map) : "" },
            member.online ? pGlyph("pin", "party-ico map-pin") : null,
            el("span", { textContent: mapLabel })),
          el("div", { class: "sub" },
            el("span", { textContent: member.online ? ui.party.level(member.level ?? state.self.level, jobLabel) : "" }),
            hpPct),
          member.online ? health.root : null,
          member.online ? mana.root : null)
        memberBars.set(member.accountId, { health, mana, badges, hpPct, node })
        if (member.online) {
          node.addEventListener("click", () => {
            if (!document.documentElement.dataset.aiming) return
            onSelectMember?.(member.accountId)
          })
        }
        if (me?.leader && !self) {
          node.addEventListener("contextmenu", event => {
            event.preventDefault()
            const actions = []
            if (member.online) {
              actions.push({ label: ui.party.delegateLeader, action: () => session.partyDelegateLeader(member.accountId) })
            }
            actions.push({ label: ui.party.expel, danger: true, action: () => session.partyExpel(member.accountId, member.name) })
            openMenu(event.clientX, event.clientY, actions, member.name)
          })
          node.title = `${ui.party.delegateLeader} / ${ui.party.expel}`
        }
        return node
      })),
      el("div", { class: "party-actions" },
        form(ui.party.inviteName, ui.party.invite, name => session.partyInvite(name), ui.party.inviteName),
        el("div", { class: "party-foot-row" },
          onBooking ? el("button", { class: "btn small", type: "button", onClick: () => onBooking() }, pGlyph("board", "party-ico btn-ico"), el("span", { textContent: ui.windows.booking })) : null,
          el("button", { class: "btn danger small leave", type: "button", onClick: () => session.partyLeave() }, pGlyph("leave", "party-ico btn-ico"), el("span", { textContent: ui.party.leave })))))
  }

  state.on("party", () => { if (view === "party") render() })
  state.on("friends", () => { if (view === "friends") render() })
  // Update own HP/SP bars in-place so regen ticks never wipe the invite input field.
  state.on("self", () => {
    if (!win.isOpen || !state.party || view !== "party") return
    updateVitalsInPlace(state.party)
  })
  state.on("entityStates", () => {
    if (!win.isOpen || !state.party || view !== "party") return
    updateVitalsInPlace(state.party)
  })
  return win
}
