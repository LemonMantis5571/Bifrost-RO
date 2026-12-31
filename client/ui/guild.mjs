// The Guild window (Alt+G), with the tabs of the original client's guild window: Guild Info (the guild, its
// emblem, master, members, level, territory, notice, allies and antagonists), Members (online state, position, and
// for those with the right, a position to give or an expulsion), Positions (names and rights, which the master sets),
// Skills (the guild's skills, which the master raises), Notice (which the master posts) and Expel History (who was
// expelled, and why: ZC_BAN_LIST, clif_guild_expulsionlist). The server answers each
// tab when it is opened (CZ_REQ_GUILD_MENU, clif_parse_GuildRequestInfo in rAthena's clif.cpp). Guild Info also has
// Bifrost's own Guild Storage button for positions with the storage right (rathena/npc/bifrost_storage.txt).
//
// Without a guild it offers to found one: rAthena takes an Emperium from the bag for it (guild_create, guild.cpp).
import { context2d } from "../canvas.mjs"
import { deflateZlib, encodeEmblemBitmap } from "../guild-emblems.mjs"
import { ui } from "../strings.mjs"
import { el, fill } from "./dom.mjs"
import { gameIcon, icon } from "./icons.mjs"
import { askText, openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

// Emperium item ID (required by rAthena guild_create).
const emperiumId = 714

// The rights in a position's mode (e_guild_permission in rAthena's guild.hpp).
const mayInvite = 0x01
const mayExpel = 0x10
// May open the guild's storage: rAthena asks for it from clients of 2014-02-05 on (storage_guild_storageopen).
const mayStore = 0x100
// What CZ_REQ_GUILD_MENU asks for, by tab.
const pages = { info: 0, members: 1, positions: 2, skills: 3, expelled: 4 }

export function createGuild({ state, locale, session, assets, emblems, onWhisper, onNotice }) {
  const art = (name, className = "guild-ico") => gameIcon(assets, locale, name, className)
  const words = ui.guild
  let tab = "info"
  const tabs = el("div", { class: "tabs guild-tabs", role: "tablist" })
  const content = el("div", { class: "guild-page" })
  // Edits in progress, kept while the guild's data changes underneath them.
  // The page on show, and the pages being filled in: such a page stays as it is, also behind another tab, until it is
  // saved. The others are drawn from the server's figures.
  let page
  let drafts = {}
  const win = createWindow({
    name: "guild", title: ui.windows.guild, hint: ui.windows.shortcuts.guild, x: Math.max(20, innerWidth - 820), y: 140, width: 360,
    content: el("div", {}, tabs, content), onOpen: () => { ask(); render() },
  })

  // Asks the server for what the open tab shows. The member list carries the position names; the positions
  // tab needs their rights as well.
  function ask() {
    if (!state.guild) return
    session.guildMenu()
    session.guildPage(pages.info)
    session.guildPage(pages.members)
    if (tab === "positions") session.guildPage(pages.positions)
    if (tab === "skills") session.guildPage(pages.skills)
    if (tab === "expelled") session.guildPage(pages.expelled)
  }

  // The character's own rights. Its position's, when known: a change to a position reaches every member
  // (clif_guild_positionchanged), while ZC_UPDATE_GDID's mode is only sent on arriving.
  const myMode = () => {
    const guild = state.guild
    if (!guild) return 0
    if (guild.master) return mayInvite | mayExpel | mayStore
    const position = guild.members.get(state.characterId)?.position
    return guild.positions.get(position)?.mode ?? guild.mode ?? 0
  }

  function render() {
    if (!win.isOpen) return
    const guild = state.guild
    win.setTitle(guild?.name ? `${ui.windows.guild} · ${guild.name}` : ui.windows.guild)
    tabs.hidden = !guild
    if (!guild) {
      drafts = {}
      page = undefined
      content.replaceChildren(foundGuild())
      return
    }
    tabs.replaceChildren(...Object.entries(words.tabs).map(([key, label]) => el("button", {
      type: "button", role: "tab", class: "guild-tab", "aria-selected": String(tab === key),
      onClick: () => {
        tab = key
        if (pages[key] !== undefined) session.guildPage(pages[key])
        render()
      },
    }, art(key, "guild-ico tab-ico"), el("span", { textContent: label }))))
    if (drafts[tab] && drafts[tab] === page) return
    page = drafts[tab] ?? { info, members, positions, skills, notice, expelled }[tab](guild)
    fill(content, page)
  }

  function foundGuild() {
    const input = el("input", { class: "input", maxLength: 23, placeholder: words.name, "aria-label": words.name, autocomplete: "off", spellcheck: false })
    input.addEventListener("keydown", event => event.stopPropagation())
    let empCount = 0
    for (const item of state.items.values()) {
      if (item.id === emperiumId && !item.equipped) empCount += item.count ?? 1
    }
    const empArt = el("span", { class: "guild-emp-art" }, art("shield", "guild-ico lg"))
    const paintEmp = () => {
      const empInfo = locale?.item(emperiumId)
      if (assets && empInfo?.icon) empArt.replaceChildren(icon(assets, empInfo.icon))
    }
    paintEmp()
    locale?.prepareItems?.([emperiumId]).then(paintEmp).catch(() => {})
    return el("div", { class: "guild-none" },
      el("div", { class: "guild-found-hero" },
        el("span", { class: "guild-found-crest" }, art("shield", "guild-ico hero")),
        el("div", { class: "guild-found-copy" },
          el("strong", { textContent: words.create }),
          el("p", { class: "muted", textContent: words.none }))),
      el("div", { class: `guild-emp-card${empCount > 0 ? " ready" : ""}` },
        empArt,
        el("div", { class: "guild-emp-meta" },
          el("strong", { textContent: "Emperium" }),
          el("span", { class: "guild-emp-status" },
            empCount > 0 ? art("check", "guild-ico tiny") : null,
            empCount > 0 ? ` ${empCount} in bag — ready to found` : " 1× required in bag (consumed on creation)"))),
      el("form", {
        class: "row-form guild-found-form",
        onSubmit: event => {
          event.preventDefault()
          const name = input.value.trim()
          if (name) session.guildCreate(name)
        },
      }, input, el("button", { class: "btn primary small", type: "submit" }, art("positions", "guild-ico tiny"), el("span", { textContent: words.create }))),
      el("p", { class: "guild-found-tip" }, "Tip: you can also type ", el("code", { textContent: "/guild <name>" }), " in chat."))
  }

  const fact = (label, value) => el("div", { class: "fact" }, el("span", { class: "label", textContent: label }), el("span", { class: "value", textContent: value }))

  function emblemOf(guild) {
    const url = emblems?.get(guild.id, guild.emblem)
    return el("span", { class: "guild-emblem" }, url ? el("img", { src: url, alt: "" }) : null)
  }

  // The master picks a picture; it is fitted to 24 by 24 pixels, as the game's emblems are, and sent packed.
  const emblemFile = el("input", { type: "file", accept: "image/*,.bmp", hidden: true })
  emblemFile.addEventListener("change", async () => {
    const file = emblemFile.files?.[0]
    emblemFile.value = ""
    if (!file) return
    try {
      const picture = await createImageBitmap(file)
      const canvas = Object.assign(document.createElement("canvas"), { width: 24, height: 24 })
      const context = context2d(canvas)
      context.imageSmoothingEnabled = picture.width > 48
      context.drawImage(picture, 0, 0, 24, 24)
      const { data } = context.getImageData(0, 0, 24, 24)
      session.guildEmblemUpload(await deflateZlib(encodeEmblemBitmap({ width: 24, height: 24, rgba: data })))
      onNotice(words.emblemSent)
    } catch {
      onNotice(words.emblemUnreadable)
    }
  })

  function info(guild) {
    const total = guild.members.size
    const online = [...guild.members.values()].filter(member => member.online).length
    const share = guild.nextExp > 0 ? Math.min(1, guild.exp / guild.nextExp) : 0
    const relation = kind => {
      const list = guild.relations.filter(entry => entry.relation === kind)
      return el("div", { class: "guild-relations" },
        el("h4", { textContent: kind === 0 ? words.allies : words.antagonists }),
        list.length
          ? el("ul", {}, ...list.map(entry => el("li", {},
            el("span", { textContent: entry.name }),
            guild.master ? el("button", { class: "btn small", type: "button", textContent: words.removeRelation, onClick: () => session.guildRelationDelete(entry.guildId, entry.relation) }) : null)))
          : el("p", { class: "muted", textContent: words.noRelations }))
    }
    return [
      el("div", { class: "guild-head" }, emblemOf(guild),
        el("div", {}, el("h3", { textContent: guild.name }), el("p", { class: "muted", textContent: `${words.level} ${guild.level ?? "?"}` }))),
      el("div", { class: "guild-facts" },
        fact(words.master, guild.masterName ?? ""),
        fact(words.members, words.count(online, total, guild.max ?? total)),
        fact(words.averageLevel, String(guild.averageLevel ?? "")),
        fact(words.territory, guild.territory ?? ""),
        el("div", { class: "fact" }, el("span", { class: "label", textContent: words.exp }),
          el("span", { class: "guild-exp", title: `${guild.exp ?? 0} / ${guild.nextExp ?? 0}` }, el("i", { style: { width: `${Math.round(share * 100)}%` } })))),
      el("div", { class: "guild-notice" }, guild.notice?.subject || guild.notice?.notice
        ? [el("strong", { textContent: guild.notice.subject }), el("p", { textContent: guild.notice.notice })]
        : el("p", { class: "muted", textContent: words.noNotice })),
      relation(0), relation(1),
      el("div", { class: "guild-actions" },
        myMode() & mayStore ? el("button", { class: "btn small", type: "button", textContent: words.storage, title: words.storageHint, onClick: () => session.guildStorageOpen() }) : null,
        guild.master ? el("button", { class: "btn small", type: "button", textContent: words.emblem, title: words.emblemHint, onClick: () => emblemFile.click() }) : null,
        guild.master ? emblemFile : null,
        guild.master
          ? el("button", { class: "btn danger small", type: "button", textContent: words.disband, onClick: disband })
          : el("button", { class: "btn danger small", type: "button", textContent: words.leave, onClick: leave })),
    ]
  }

  async function leave() {
    const guild = state.guild
    const reason = await askText(words.leaveAsk, { placeholder: words.reason, confirm: words.leave })
    if (reason !== undefined && guild) session.guildLeave(guild.id, reason)
  }

  async function disband() {
    const guild = state.guild
    if (!guild) return
    const typed = await askText(words.disbandAsk(guild.name), { placeholder: guild.name, maxLength: 23, required: true, confirm: words.disband })
    if (typed) session.guildBreak(typed)
  }

  async function expel(member) {
    const guild = state.guild
    const reason = await askText(words.expelAsk(member.name), { placeholder: words.reason, confirm: words.expel })
    if (reason !== undefined && guild) session.guildExpel(guild.id, member, reason)
  }

  function members(guild) {
    const ranking = id => guild.positions.get(id)?.ranking ?? id
    const list = [...guild.members.values()].sort((a, b) =>
      Number(b.online) - Number(a.online) || ranking(a.position) - ranking(b.position) || a.name.localeCompare(b.name))
    const canExpel = Boolean(myMode() & mayExpel)
    const canInvite = Boolean(myMode() & mayInvite)
    const positionChoice = member => {
      const choose = el("select", { class: "input small", "aria-label": words.setPosition },
        ...[...guild.positions.values()].filter(position => position.id !== 0 && position.name !== undefined)
          .map(position => el("option", { value: position.id, textContent: position.name, selected: position.id === member.position })))
      choose.addEventListener("change", () => session.guildMemberPositions([{ accountId: member.accountId, charId: member.charId, position: Number(choose.value) }]))
      choose.addEventListener("keydown", event => event.stopPropagation())
      return choose
    }
    const rows = list.map(member => {
      const self = member.charId === state.characterId
      const isMaster = member.position === 0
      const node = el("div", { class: `member${member.online ? "" : " offline"}${self ? " self" : ""}` },
        el("div", { class: "name" }, isMaster ? el("span", { class: "crown", title: words.master, textContent: String.fromCodePoint(0x265b) }) : null, el("span", { textContent: member.name })),
        guild.master && !isMaster ? positionChoice(member) : el("div", { class: "map", textContent: state.guildPositionOf(member) }),
        el("div", { class: "sub", textContent: ui.party.level(member.level, locale.jobName(member.job)) }),
        el("div", { class: "sub state", textContent: member.online ? ui.friends.online : lastSeen(member.lastLogin) }))
      if (!self) {
        node.addEventListener("contextmenu", event => {
          event.preventDefault()
          openMenu(event.clientX, event.clientY, [
            member.online && { label: ui.world.whisper(member.name), action: () => onWhisper(member.name) },
            canExpel && !isMaster && { label: words.expel, danger: true, action: () => expel(member) },
          ], member.name)
        })
      }
      return node
    })
    const input = el("input", { class: "input", maxLength: 23, placeholder: words.inviteName, "aria-label": words.inviteName, autocomplete: "off", spellcheck: false })
    input.addEventListener("keydown", event => event.stopPropagation())
    return [
      el("div", { class: "party-list guild-members" }, ...rows),
      canInvite ? el("form", {
        class: "row-form",
        onSubmit: event => {
          event.preventDefault()
          const name = input.value.trim()
          if (!name) return
          session.guildInvite(name)
          input.value = ""
        },
      }, input, el("button", { class: "btn primary small", type: "submit", textContent: words.invite })) : null,
    ]
  }

  function lastSeen(seconds) {
    if (!seconds) return words.offline
    return words.lastSeen(new Date(seconds * 1000).toLocaleDateString())
  }

  function positions(guild) {
    const list = [...guild.positions.values()].sort((a, b) => a.id - b.id)
    const editable = guild.master
    const rows = list.map(position => {
      const name = el("input", { class: "input small", maxLength: 23, value: position.name ?? "", disabled: !editable, "aria-label": words.positionName })
      const invite = el("input", { type: "checkbox", checked: Boolean(position.mode & mayInvite), disabled: !editable || position.id === 0, "aria-label": words.rightInvite })
      const expelRight = el("input", { type: "checkbox", checked: Boolean(position.mode & mayExpel), disabled: !editable || position.id === 0, "aria-label": words.rightExpel })
      const storeRight = el("input", { type: "checkbox", checked: Boolean(position.mode & mayStore), disabled: !editable || position.id === 0, "aria-label": words.rightStorage })
      const tax = el("input", { class: "input small num", type: "number", min: 0, max: 50, value: position.tax ?? 0, disabled: !editable, "aria-label": words.tax })
      for (const input of [name, invite, expelRight, storeRight, tax]) {
        input.addEventListener("keydown", event => event.stopPropagation())
        input.addEventListener("input", () => { drafts.positions = page })
      }
      return { position, row: el("tr", {}, el("td", { class: "num", textContent: String(position.id + 1) }), el("td", {}, name), el("td", {}, invite), el("td", {}, expelRight), el("td", {}, storeRight), el("td", {}, tax)), name, invite, expelRight, storeRight, tax }
    })
    const save = () => {
      const changed = rows.map(({ position, name, invite, expelRight, storeRight, tax }) => ({
        id: position.id, ranking: position.ranking ?? position.id, name: name.value.trim() || position.name,
        mode: (position.mode & ~(mayInvite | mayExpel | mayStore)) | (invite.checked ? mayInvite : 0) | (expelRight.checked ? mayExpel : 0) | (storeRight.checked ? mayStore : 0),
        tax: Math.max(0, Math.min(50, Math.floor(Number(tax.value) || 0))),
      })).filter(entry => {
        const old = guild.positions.get(entry.id)
        return entry.name !== old.name || entry.mode !== old.mode || entry.tax !== old.tax
      })
      drafts.positions = undefined
      if (changed.length) {
        session.guildPositions(changed)
        onNotice(words.saved)
      }
      render()
    }
    return [
      el("table", { class: "guild-positions" },
        el("thead", {}, el("tr", {}, el("th", { textContent: "#" }), el("th", { textContent: words.positionName }),
          el("th", { textContent: words.rightInvite }), el("th", { textContent: words.rightExpel }), el("th", { textContent: words.rightStorage }), el("th", { textContent: words.tax }))),
        el("tbody", {}, ...rows.map(entry => entry.row))),
      editable
        ? el("div", { class: "guild-actions" }, el("button", { class: "btn primary small", type: "button", textContent: words.save, onClick: save }))
        : el("p", { class: "muted", textContent: words.masterOnly }),
    ]
  }

  function skills(guild) {
    const known = guild.skills
    if (!known) return [el("p", { class: "muted", textContent: "" })]
    return [
      el("p", { class: "guild-points", textContent: words.skillPoints(known.points) }),
      el("ul", { class: "guild-skills" }, ...known.list.map(skill => el("li", {},
        el("span", { class: "name", textContent: locale.skill(skill.id).name }),
        el("span", { class: "level", textContent: ui.hud.level(skill.level) }),
        guild.master && skill.upgradable && known.points > 0
          ? el("button", { class: "btn small", type: "button", textContent: words.learn, onClick: () => { session.addSkillPoint(skill.id); setTimeout(() => session.guildPage(pages.skills), 400) } })
          : null))),
    ]
  }

  // The characters expelled from the guild, newest last, with the reason the one who expelled them gave.
  function expelled(guild) {
    if (!guild.bans.length) return [el("p", { class: "muted", textContent: words.noBans })]
    return [el("ul", { class: "guild-bans" }, ...guild.bans.map(ban => el("li", {},
      el("span", { class: "name", textContent: ban.name }),
      el("span", { class: "reason", textContent: ban.reason || words.noReason }))))]
  }

  function notice(guild) {
    const subject = el("input", { class: "input", maxLength: 59, value: guild.notice?.subject ?? "", disabled: !guild.master, "aria-label": words.noticeSubject, placeholder: words.noticeSubject })
    const body = el("textarea", { class: "input", maxLength: 119, rows: 4, value: guild.notice?.notice ?? "", disabled: !guild.master, "aria-label": words.noticeBody, placeholder: words.noticeBody })
    for (const input of [subject, body]) {
      input.addEventListener("keydown", event => event.stopPropagation())
      input.addEventListener("input", () => { drafts.notice = page })
    }
    return [
      el("label", { class: "field" }, el("span", { textContent: words.noticeSubject }), subject),
      el("label", { class: "field" }, el("span", { textContent: words.noticeBody }), body),
      guild.master
        ? el("div", { class: "guild-actions" }, el("button", {
          class: "btn primary small", type: "button", textContent: words.noticePost,
          onClick: () => {
            drafts.notice = undefined
            session.guildNotice(guild.id, subject.value.trim(), body.value.trim())
          },
        }))
        : el("p", { class: "muted", textContent: words.masterOnly }),
    ]
  }

  state.on("guild", () => render())
  emblems?.onChange(guildId => { if (guildId === state.guild?.id) render() })
  return win
}
