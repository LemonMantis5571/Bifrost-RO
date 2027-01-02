// The Party window, laid out like the game's own: one compact line for each member (the leader first, marked
// with a crown) with their job and level, the map they are on and a thin health bar; inviting and leaving
// sit small at the foot. Its second tab is the friends list, as in the original client's party window: who is
// online, a whisper or a removal from the right-click menu, and a friend added by name (rAthena's
// clif_parse_FriendsListAdd; the other player is asked).
import { shortMap } from "../i18n.mjs"
import { statusBadgesFor } from "../state.mjs"
import { ui } from "../strings.mjs"
import { classIcon, jobMeta } from "./class-icons.mjs"
import { gameIcon } from "./icons.mjs"
import { el, fill, keepFocus } from "./dom.mjs"
import { bar } from "./hud.mjs"
import { openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

export function createParty({ state, locale, session, assets, onWhisper, onNotice, onBooking, onSelectMember, toggles, onFollow = (..._) => {}, inSight = (..._) => false }) {
  const art = (name, className = "party-ico") => gameIcon(assets, locale, name, className)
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

  const form = (label, button, onSubmit) => {
    const input = el("input", { class: "input", maxLength: 23, placeholder: label, "aria-label": label, autocomplete: "off", spellcheck: false })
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
  // Each form is made once: drawn anew with every member who changes map or friend who signs in, it would lose the
  // name that is being typed.
  const foundForm = form(ui.party.name, ui.party.create, name => session.partyCreate(name))
  const inviteForm = form(ui.party.inviteName, ui.party.invite, name => session.partyInvite(name))
  const friendForm = form(ui.friends.addName, ui.friends.add, name => {
    session.friendAdd(name)
    onNotice?.(ui.friends.asked(name))
  })

  // The original client's choice to take no invitations. The server keeps it, so the box shows what the server says.
  const refuseBox = el("input", { type: "checkbox", onChange: () => session.partyRefuse(refuseBox.checked) })
  const refuse = el("label", { class: "check party-refuse" }, refuseBox, el("span", { textContent: ui.party.refuse }))
  state.on("partyRefuse", () => { refuseBox.checked = state.refusesParty })

  // Whose whispers open a window of their own (client/ui/whispers.mjs), in the original client's words.
  const whisperBoxes = Object.keys(ui.whispers.options).map(name => {
    const box = el("input", { type: "checkbox", onChange: () => toggles.flip(name) })
    toggles?.watch(all => { box.checked = all[name] })
    return el("label", { class: "check" }, box, el("span", { textContent: ui.whispers.options[name] }))
  })
  const whisperOptions = el("div", { class: "whisper-options" }, ...whisperBoxes)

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
      friendForm, whisperOptions)
  }

  // A member who fell has 0 HP. Out of sight the server tells that much and no more (ZC_GROUP_ISALIVE), so someone
  // whose full health was never sent is marked too, without a bar; one's own 0 of 0 is a health still on its way.
  const fallen = (hp, maxHp, self) => hp <= 0 && (maxHp > 0 || !self)
  const fallenMark = () => [art("skull", "party-ico tiny"), " DEAD"]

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
            ...(hp <= 0 ? fallenMark() : [`${pct}%`]))
          bars.hpPct.dataset.level = hp <= 0 ? "dead" : level
        }
        bars.node?.classList.toggle("dead", hp <= 0)
      } else {
        const dead = fallen(hp, maxHp, self)
        bars.health.root.hidden = true
        if (bars.hpPct) {
          bars.hpPct.replaceChildren(...(dead ? fallenMark() : []))
          if (dead) bars.hpPct.dataset.level = "dead"
        }
        bars.node?.classList.toggle("dead", dead)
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
    keepFocus(content, () => draw(force))
  }
  function draw(force) {
    if (!win.isOpen) return
    if (view === "friends") return renderFriends()
    const party = state.party
    if (!party) {
      memberBars = new Map()
      if (!force && lastStructureKey === "none") return
      lastStructureKey = "none"
      fill(content,
        el("p", { class: "muted", style: { marginTop: "0" }, textContent: ui.party.none }),
        el("label", { class: "field" }, el("span", { textContent: ui.party.name })),
        foundForm,
        refuse,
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
    }, art(ico, "party-ico opt-ico"), el("span", { class: "party-opt-txt" },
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
        const dead = Boolean(member.online && fallen(hp, maxHp, self))
        health.root.hidden = !(member.online && maxHp > 0)
        mana.root.hidden = !(member.online && maxSp > 0)
        if (member.online && maxHp > 0) {
          health.set(hp, maxHp)
          health.root.title = `${hp} / ${maxHp} HP`
          const share = hp / maxHp
          const level = share > 0.5 ? "high" : share > 0.25 ? "mid" : "low"
          health.root.dataset.level = level
          hpPct.replaceChildren(...(dead ? fallenMark() : [`${Math.max(0, Math.min(100, Math.round(share * 100)))}%`]))
          hpPct.dataset.level = dead ? "dead" : level
        } else if (dead) {
          hpPct.replaceChildren(...fallenMark())
          hpPct.dataset.level = "dead"
        }
        if (member.online && maxSp > 0) {
          mana.set(sp, maxSp)
          mana.root.title = `${sp} / ${maxSp} SP`
        }
        const badges = el("span", { class: "member-badges" },
          ...statusBadgesFor(state.entityStates.get(member.accountId)).map(b => el("span", { class: `status-pill ${b.tone}`, title: b.label, textContent: b.code })))
        const jobLabel = locale.jobName(member.job)
        const role = jobMeta(jobLabel).role
        const emblem = member.online ? el("span", { class: `member-class role-${role}`, title: jobLabel }, classIcon(assets, locale, jobLabel)) : null
        const mapLabel = member.online ? shortMap(locale.mapName(member.map)) : ui.party.offline
        const node = el("div", { class: `member${member.online ? "" : " offline"}${self ? " self" : ""}${sameMap ? " same-map" : member.online ? " other-map" : ""}${dead ? " dead" : ""}` },
          el("div", { class: "name" }, emblem, member.leader ? el("span", { class: "crown", title: ui.party.leader }, art("crown")) : null, el("span", { textContent: member.name }), badges),
          el("div", { class: "map", title: member.online ? locale.mapName(member.map) : "" },
            member.online ? art("pin", "party-ico map-pin") : null,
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
        if (!self) {
          node.addEventListener("contextmenu", event => {
            event.preventDefault()
            openMenu(event.clientX, event.clientY, [
              member.online && { label: ui.world.whisper(member.name), action: () => onWhisper?.(member.name) },
              inSight(member.accountId) && { label: ui.world.followPlayer(member.name), action: () => onFollow(member.accountId) },
              me?.leader && member.online && { label: ui.party.delegateLeader, action: () => session.partyDelegateLeader(member.accountId) },
              me?.leader && { label: ui.party.expel, danger: true, action: () => session.partyExpel(member.accountId, member.name) },
            ], member.name)
          })
          if (me?.leader) node.title = `${ui.party.delegateLeader} / ${ui.party.expel}`
        }
        return node
      })),
      el("div", { class: "party-actions" },
        inviteForm,
        el("div", { class: "party-foot-row" },
          onBooking ? el("button", { class: "btn small", type: "button", onClick: () => onBooking() }, art("board", "party-ico btn-ico"), el("span", { textContent: ui.windows.booking })) : null,
          el("button", { class: "btn danger small leave", type: "button", onClick: () => session.partyLeave() }, art("leave", "party-ico btn-ico"), el("span", { textContent: ui.party.leave })))))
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
