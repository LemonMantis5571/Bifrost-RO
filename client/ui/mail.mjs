// The Mail window (/mail), the original client's mailbox (RODEX) as rAthena runs it (mail.cpp): the inbox, a mail
// read with its Zeny and items to take, and a mail to write to a character by name with Zeny and up to five items
// from the bag. A mail keeps its Zeny and items until they are taken, and cannot be deleted before that. Writing
// begins with CZ_REQ_OPEN_WRITE_MAIL, which rAthena needs before anything is attached, and ends when it is sent or
// given up.
import { itemDisplayName } from "../item-links.mjs"
import { mailCost, mailItemLimit, mailTextLength, mailTitleLength } from "../mail.mjs"
import { ui } from "../strings.mjs"
import { el, keepFocus } from "./dom.mjs"
import { readDrag } from "./drag.mjs"
import { itemSlot } from "./inventory.mjs"
import { openMenu } from "./menu.mjs"
import { createWindow } from "./window.mjs"

const days = seconds => Math.max(0, Math.ceil(seconds / 86400))
const cardIds = item => (item.cards ?? []).filter(id => id > 0 && id !== 254 && id !== 255)

export function createMail({ state, locale, assets, session, onAttach, onInspect }) {
  const words = ui.mail
  let tab = "inbox"
  // What is typed on the Write tab, kept while the window redraws.
  const draft = { receiver: "", title: "", text: "", zeny: "" }
  const tabs = el("div", { class: "tabs mail-tabs", role: "tablist" })
  const content = el("div", { class: "mail-page" })
  let drawing
  const win = createWindow({
    name: "mail", title: ui.windows.mail, x: Math.max(20, Math.round(innerWidth / 2 - 230)), y: 100, width: 460, content: el("div", {}, tabs, content),
    onOpen: () => {
      session.mailOpen()
      render()
    },
    onClose: () => {
      stopWriting()
      session.mailClose()
      // Opened again, the window starts with the inbox; what was typed waits on the Write tab.
      tab = "inbox"
    },
  })

  function stopWriting() {
    if (!state.mail.writing) return
    session.mailCancel()
    state.stopWritingMail()
  }

  function choose(next) {
    if (next === tab) return
    if (tab === "write") stopWriting()
    tab = next
    // rAthena takes attachments only once a mail is being written; the receiver is named when it is sent.
    if (tab === "write") session.mailWrite("")
    render()
  }

  async function render() {
    if (!win.isOpen) return
    const token = (drawing = Symbol())
    tabs.replaceChildren(...Object.entries(words.tabs).map(([key, label]) => el("button", {
      type: "button", role: "tab", textContent: key === "inbox" && state.mail.unread ? `${label} •` : label, "aria-selected": String(tab === key), onClick: () => choose(key),
    })))
    const page = tab === "inbox" ? await inbox() : await write()
    if (token === drawing) keepFocus(content, () => content.replaceChildren(...page.filter(Boolean)))
  }

  async function inbox() {
    const { mails, reading } = state.mail
    await locale.prepareItems(reading?.items.flatMap(item => [item.id, ...cardIds(item)]) ?? [])
    const list = mails.length
      ? el("ul", { class: "mail-list" }, ...mails.map(mail => el("li", {
        class: `${mail.read ? "" : "unread"}${reading?.id === mail.id ? " open" : ""}`, role: "button", tabIndex: 0,
        onClick: () => session.mailRead(mail.id, mail.inbox),
        onKeydown: event => { if (event.key === "Enter") session.mailRead(mail.id, mail.inbox) },
      },
      el("span", { class: "title", textContent: mail.title }),
      el("span", { class: "from", textContent: mail.from }),
      el("span", { class: "marks", textContent: [mail.zeny ? words.hasZeny : "", mail.items ? words.hasItems : ""].filter(Boolean).join(" ") }),
      el("span", { class: "left", textContent: words.daysLeft(days(mail.expires)) }))))
      : el("p", { class: "empty-note", textContent: words.empty })
    const listed = mails.find(mail => mail.id === reading?.id)
    const open = reading && el("article", { class: "mail-read" },
      el("header", {}, el("strong", { textContent: listed?.title ?? "" }), el("span", { class: "muted", textContent: listed ? words.from(listed.from) : "" })),
      el("p", { class: "mail-text", textContent: reading.text }),
      reading.zeny > 0 ? el("div", { class: "mail-take" }, el("span", { textContent: ui.shop.price(reading.zeny) }),
        el("button", { class: "btn small", type: "button", textContent: words.takeZeny, onClick: () => session.mailTakeZeny(reading.id, reading.inbox) })) : null,
      reading.items.length ? el("div", { class: "mail-take" },
        el("div", { class: "item-grid mail-items" }, ...reading.items.map((item, slot) => itemSlot({ item: { ...item, index: slot }, info: locale.item(item.id), assets, locale, onInspect }))),
        el("button", { class: "btn small", type: "button", textContent: words.takeItems, onClick: () => session.mailTakeItems(reading.id, reading.inbox) })) : null,
      el("div", { class: "actions" }, el("button", {
        class: "btn danger small", type: "button", textContent: words.delete, disabled: reading.zeny > 0 || reading.items.length > 0,
        title: reading.zeny > 0 || reading.items.length > 0 ? words.takeFirst : "", onClick: () => session.mailDelete(reading.id, reading.inbox),
      })))
    return [
      el("div", { class: "mail-tools" }, el("span", { class: "faint", textContent: words.count(mails.length) }),
        el("button", { class: "btn small", type: "button", textContent: words.refresh, onClick: () => session.mailRefresh() })),
      list, open,
    ]
  }

  async function write() {
    const writing = state.mail.writing
    if (!writing) return [el("p", { class: "muted", textContent: words.opening })]
    const items = [...writing.items.values()]
    await locale.prepareItems(items.flatMap(item => [item.id, ...cardIds(item)]))
    const field = (input, label) => {
      input.addEventListener("keydown", event => event.stopPropagation())
      return el("label", { class: "field" }, el("span", { textContent: label }), input)
    }
    const receiver = el("input", { name: "receiver", class: "input", maxLength: 23, value: draft.receiver, placeholder: words.receiver, autocomplete: "off", spellcheck: false })
    const title = el("input", { name: "title", class: "input", maxLength: mailTitleLength, value: draft.title, placeholder: words.title, autocomplete: "off" })
    const text = el("textarea", { name: "text", class: "input", maxLength: mailTextLength, rows: 5, value: draft.text, placeholder: words.text })
    const zeny = el("input", { name: "zeny", class: "input num", type: "number", min: 0, max: state.self.zeny, value: draft.zeny, placeholder: "0" })
    const checked = writing.receiver && writing.receiver.name.toLowerCase() === draft.receiver.trim().toLowerCase()
    const who = el("span", { class: "mail-who", textContent: checked ? words.receiverFound(writing.receiver.level, locale.jobName(writing.receiver.job)) : "" })
    const send = el("button", { class: "btn primary", type: "button", textContent: words.send })
    const cost = el("span", { class: "mail-cost" })
    const amountOf = () => Math.max(0, Math.floor(Number(draft.zeny)) || 0)
    const affordable = () => mailCost(amountOf(), writing.items.size) <= state.self.zeny
    const canSend = () => Boolean(draft.receiver.trim() && draft.title.trim()) && affordable()
    const showCost = () => {
      cost.textContent = words.cost(ui.shop.price(mailCost(amountOf(), writing.items.size)))
      cost.classList.toggle("short", !affordable())
    }
    const keep = () => {
      draft.receiver = receiver.value
      draft.title = title.value
      draft.text = text.value
      draft.zeny = zeny.value
      send.disabled = !canSend()
      showCost()
    }
    for (const input of [receiver, title, text, zeny]) input.addEventListener("input", keep)
    receiver.addEventListener("change", () => { if (receiver.value.trim()) session.mailCheckName(receiver.value.trim()) })
    send.disabled = !canSend()
    showCost()
    send.addEventListener("click", () => {
      keep()
      const amount = amountOf()
      session.mailSend(state.self.name, {
        receiver: draft.receiver.trim(), title: draft.title.trim(), text: draft.text, zeny: amount,
        receiverId: checked ? writing.receiver.charId : 0,
      })
    })
    const attached = el("div", { class: "item-grid mail-items mail-drop" },
      ...items.map(item => {
        const info = locale.item(item.id)
        const detach = () => session.mailDetach(item.index, item.count)
        return itemSlot({
          item, info, assets, locale, onInspect, onActivate: detach,
          onTouchMenu: (_, x, y) => openMenu(x, y, [
            { label: ui.inventory.inspect, action: () => onInspect?.(info, item) },
            { label: words.detach, action: detach },
          ], itemDisplayName(info, item)),
        })
      }),
      items.length ? null : el("p", { class: "empty-note", style: { gridColumn: "1 / -1" }, textContent: words.dropHere }))
    return [
      el("div", { class: "mail-receiver" }, field(receiver, words.receiver), who),
      field(title, words.title),
      field(text, words.text),
      el("div", { class: "mail-zeny" }, field(zeny, words.zeny), cost),
      el("h4", { textContent: words.attached(writing.items.size, mailItemLimit) }),
      attached,
      el("div", { class: "actions" }, el("span", { class: "faint", textContent: words.detachHint }), send),
    ]
  }

  // An item dragged over from the bag is attached to the mail being written.
  win.root.addEventListener("dragover", event => {
    if (tab === "write" && state.mail.writing && readDrag(event)?.kind === "item") event.preventDefault()
  })
  win.root.addEventListener("drop", event => {
    const payload = readDrag(event)
    if (tab !== "write" || payload?.kind !== "item") return
    event.preventDefault()
    onAttach(payload.index)
  })

  state.on("mail", detail => {
    if (detail?.type === "sent") {
      // rAthena holds the character as writing (no walking, trading or next mail) until it is told that writing ended,
      // also after the mail is sent (clif_parse_Mail_cancelwrite).
      session.mailCancel()
      Object.assign(draft, { receiver: "", title: "", text: "", zeny: "" })
      tab = "inbox"
    }
    if (detail?.type === "writeRefused") tab = "inbox"
    render()
  })
  // Whether the postage can be paid changes with the purse.
  let zeny = state.self.zeny
  state.on("self", () => {
    if (state.self.zeny === zeny) return
    zeny = state.self.zeny
    if (win.isOpen && tab === "write") render()
  })

  // Whether a mail is being written, so the bag's menu can offer to attach an item. A getter, not a copied value
  // (Object.assign would read it once).
  Object.defineProperty(win, "writing", { get: () => win.isOpen && tab === "write" && Boolean(state.mail.writing) })
  return win
}
