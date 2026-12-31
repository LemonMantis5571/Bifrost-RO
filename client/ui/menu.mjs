// Small pieces of interface shared by the windows: a right-click menu, a "how many?" dialog and the
// request cards that ask the player to accept or decline (a trade, a party invitation).
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"

let menu
// Cancels the questions on show, the newest last.
const questions = []

// While one of these is open, Esc is its answer and not a window's: window.mjs leaves the key alone by this flag.
function claimEscape() {
  const { dataset } = document.documentElement
  if (menu || questions.length) dataset.modal = "menu"
  else if (dataset.modal === "menu") delete dataset.modal
}

export function closeMenu() {
  if (!menu) return
  menu.remove()
  menu = undefined
  claimEscape()
}

// Shows a question over the game. Esc cancels it wherever the cursor is, as a press beside it does; what this returns
// takes it away.
function showQuestion(form, cancel) {
  const backdrop = el("div", { class: "modal-backdrop", onPointerdown: event => { if (event.target === backdrop) cancel() } }, form)
  form.addEventListener("keydown", event => event.stopPropagation())
  document.body.append(backdrop)
  questions.push(cancel)
  claimEscape()
  return () => {
    backdrop.remove()
    questions.splice(questions.indexOf(cancel), 1)
    claimEscape()
  }
}

if (typeof addEventListener === "function") {
  addEventListener("pointerdown", event => {
    if (menu && !menu.contains(event.target)) closeMenu()
  }, true)
  addEventListener("keydown", event => {
    if (event.key !== "Escape" || (!menu && !questions.length)) return
    if (menu) closeMenu()
    else questions.at(-1)()
    event.stopImmediatePropagation()
  }, true)
  addEventListener("blur", closeMenu)
}

// `entries`: [{ label, action, danger? }] (falsy entries are skipped). Opens at the pointer.
export function openMenu(x, y, entries, title) {
  closeMenu()
  const items = entries.filter(Boolean)
  if (!items.length) return
  menu = el("div", { class: "context-menu", role: "menu", onContextmenu: event => event.preventDefault() },
    title ? el("div", { class: "title", textContent: title }) : null,
    ...items.map(entry => el("button", {
      type: "button", role: "menuitem", class: entry.danger ? "danger" : "", textContent: entry.label,
      onClick: () => { closeMenu(); entry.action() },
    })))
  document.body.append(menu)
  claimEscape()
  const { width, height } = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`
  menu.querySelector("button")?.focus()
}

// Asks for a number between 1 and `max`; resolves to it, or undefined when cancelled.
export function askAmount(question, max, { initial = max } = {}) {
  if (max <= 1) return Promise.resolve(max >= 1 ? 1 : undefined)
  return new Promise(resolve => {
    const number = el("input", { class: "input num", type: "number", min: 1, max, value: Math.min(max, initial), "aria-label": question })
    const slider = el("input", { type: "range", min: 1, max, value: Math.min(max, initial), "aria-hidden": "true", tabIndex: -1 })
    const all = el("button", { class: "btn small", type: "button", textContent: `${ui.dialog.all} (${max})`, onClick: () => { number.value = max; slider.value = max } })
    number.addEventListener("input", () => { slider.value = number.value })
    slider.addEventListener("input", () => { number.value = slider.value })
    const finish = value => {
      remove()
      resolve(value)
    }
    const form = el("form", {
      class: "dialog panel", role: "dialog", "aria-label": question,
      onSubmit: event => {
        event.preventDefault()
        const value = Math.floor(Number(number.value))
        finish(Number.isFinite(value) && value >= 1 ? Math.min(max, value) : undefined)
      },
    },
    el("h3", { textContent: question }),
    el("div", { class: "amount" }, number, all, slider),
    el("div", { class: "actions" },
      el("button", { class: "btn", type: "button", textContent: ui.dialog.cancel, onClick: () => finish(undefined) }),
      el("button", { class: "btn primary", type: "submit", textContent: ui.dialog.ok })))
    const remove = showQuestion(form, () => finish(undefined))
    number.select()
    number.focus()
  })
}

// Asks for a line of text; resolves to it (possibly empty), or undefined when cancelled. `required` refuses an
// empty answer.
export function askText(question, { placeholder = "", maxLength = 39, required = false, confirm = ui.dialog.ok } = {}) {
  return new Promise(resolve => {
    const input = el("input", { class: "input", type: "text", maxLength, placeholder, autocomplete: "off", spellcheck: false, "aria-label": question })
    const finish = value => {
      remove()
      resolve(value)
    }
    const form = el("form", {
      class: "dialog panel", role: "dialog", "aria-label": question,
      onSubmit: event => {
        event.preventDefault()
        const value = input.value.trim()
        if (required && !value) return input.focus()
        finish(value)
      },
    },
    el("h3", { textContent: question }),
    input,
    el("div", { class: "actions" },
      el("button", { class: "btn", type: "button", textContent: ui.dialog.cancel, onClick: () => finish(undefined) }),
      el("button", { class: "btn primary", type: "submit", textContent: confirm })))
    const remove = showQuestion(form, () => finish(undefined))
    input.focus()
  })
}

export function chooseOption(title, options) {
  return new Promise(resolve => {
    const choose = el("select", { "aria-label": title }, ...options.map(({ label, value }) =>
      el("option", { textContent: label, value })))
    const finish = value => { remove(); resolve(value) }
    const form = el("form", {
      class: "dialog panel", role: "dialog", "aria-label": title,
      onSubmit: event => { event.preventDefault(); finish(Number(choose.value)) },
    }, el("h3", { textContent: title }), choose,
    el("div", { class: "actions" },
      el("button", { class: "btn", type: "button", textContent: ui.dialog.cancel, onClick: () => finish(undefined) }),
      el("button", { class: "btn primary", type: "submit", textContent: ui.dialog.ok })))
    const remove = showQuestion(form, () => finish(undefined))
    choose.focus()
  })
}

// Request cards stacked under the top of the screen. A card answers "decline" by itself after `seconds`.
const notices = el("div", { class: "notices", role: "region", "aria-live": "polite" })
document.addEventListener("DOMContentLoaded", () => document.body.append(notices))
if (document.body) document.body.append(notices)

/**
 * A question with two answers that waits at the edge of the screen; it leaves by itself after `seconds`.
 * @param {string} text
 * @param {{ accept: string, decline: string, onAccept: () => void, onDecline?: () => void, seconds?: number }} answers
 */
export function ask(text, { accept, decline, onAccept, onDecline, seconds = 30 }) {
  let settled = false
  const finish = accepted => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    card.remove()
    ;(accepted ? onAccept : onDecline)?.()
  }
  const card = el("div", { class: "notice panel", role: "alertdialog", "aria-label": text },
    el("p", { textContent: text }),
    el("div", { class: "actions" },
      el("button", { class: "btn", type: "button", textContent: decline, onClick: () => finish(false) }),
      el("button", { class: "btn primary", type: "button", textContent: accept, onClick: () => finish(true) })),
    el("div", { class: "timer", style: { animationDuration: `${seconds}s` } }))
  const timer = setTimeout(() => finish(false), seconds * 1000)
  notices.append(card)
  return { dismiss: () => { settled = true; clearTimeout(timer); card.remove() } }
}
