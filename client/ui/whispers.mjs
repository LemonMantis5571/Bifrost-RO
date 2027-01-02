// A window for each private chat, as the original client's 1:1 chat: what two players whispered to each other, and a
// line to answer in. Several can be open at once. The whispers themselves are the chat's (GameState.chat), so a window
// opened late still shows what was said before. On a phone, where the keyboard leaves no room for a window, the chat
// box takes the answer.
import { itemLinkParts, showItemLinks } from "../item-links.mjs"
import { ui } from "../strings.mjs"
import { createTypedLines } from "../typed-lines.mjs"
import { lineParts } from "./card-window.mjs"
import { el } from "./dom.mjs"
import { createWindow } from "./window.mjs"

const linesKept = 100

/**
 * @param {object} parts
 * @param {any} parts.state
 * @param {any} parts.locale
 * @param {(name: string, text: string) => void} parts.onSend
 * @param {(name: string) => void} parts.inChat answers from the chat box instead
 * @param {(friend: boolean) => boolean} [parts.opens] whether a whisper from a friend, or from anybody else, opens its window
 * @param {() => void} [parts.onAlarm] a whisper opened its window
 * @param {(...card: any[]) => void} [parts.onItemLink]
 */
export function createWhispers({ state, locale, onSend, inChat, opens = (..._) => false, onAlarm = () => {}, onItemLink = (..._) => {} }) {
  const phone = matchMedia("(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)")
  // The windows live in this one element, which takes no room itself. One that was closed is used for the next partner.
  const root = el("div", { class: "whispers" })
  /** @type {{ win: ReturnType<typeof createWindow>, partner: string, log: any, input: any, typed: ReturnType<typeof createTypedLines> }[]} */
  const slots = []
  const words = ui.whispers
  const same = (a, b) => a.toLowerCase() === b.toLowerCase()
  const isFriend = name => [...state.friends.values()].some(friend => same(friend.name, name))
  const showing = partner => slots.find(slot => slot.win.isOpen && same(slot.partner, partner))

  function createSlot() {
    const number = slots.length
    const log = el("div", { class: "whisper-log", role: "log", "aria-live": "polite" })
    const input = el("input", { class: "input", maxLength: 150, placeholder: words.say, "aria-label": words.say, autocomplete: "off", spellcheck: false })
    const slot = { win: undefined, partner: "", log, input, typed: createTypedLines() }
    input.addEventListener("keydown", event => {
      event.stopPropagation()
      if (event.key === "Escape") slot.win.close()
      const before = slot.typed.take(event.key, input.value)
      if (before === undefined) return
      event.preventDefault()
      input.value = before
    })
    const form = el("form", {
      class: "row-form",
      onSubmit: event => {
        event.preventDefault()
        const text = input.value.trim()
        if (!text) return
        input.value = ""
        slot.typed.add(text)
        onSend(slot.partner, text)
      },
    }, input, el("button", { class: "btn primary small", type: "submit", textContent: ui.hud.chatSend }))
    // Under the map, away from the character, and each a little lower and to the left of the one before, until the player
    // moves them.
    slot.win = createWindow({
      name: `whisper${number + 1}`, title: "", x: Math.max(8, innerWidth - 284 - number * 24), y: 250 + number * 24, width: 270,
      content: el("div", { class: "whisper-window" }, log, form),
    })
    root.append(slot.win.root)
    slots.push(slot)
    return slot
  }

  function line(entry) {
    const node = el("p", { class: entry.from ? "theirs" : "mine" })
    const who = `${entry.from ?? state.self.name}: `
    showItemLinks(entry.text, locale, () => node.replaceChildren(who, ...lineParts(itemLinkParts(entry.text, locale), onItemLink)))
    return node
  }

  function add(slot, node) {
    const { log } = slot
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 24
    log.append(node)
    while (log.childElementCount > linesKept) log.firstElementChild.remove()
    if (stick) log.scrollTop = log.scrollHeight
  }

  /** The window of the chat with `partner`, opened with what was said so far. */
  function show(partner) {
    const slot = showing(partner) ?? slots.find(other => !other.win.isOpen) ?? createSlot()
    if (!slot.win.isOpen) {
      slot.partner = partner
      slot.input.value = ""
      slot.typed = createTypedLines()
      slot.win.setTitle(words.title(partner))
      const said = state.chat.filter(entry => entry.channel === "whisper" && same(entry.from ?? entry.to, partner))
      slot.log.replaceChildren(...said.slice(-linesKept).map(line))
    }
    slot.win.open()
    slot.log.scrollTop = slot.log.scrollHeight
    return slot
  }

  state.on("chat", entry => {
    if (entry?.channel !== "whisper") return
    const slot = showing(entry.from ?? entry.to)
    if (slot) add(slot, line(entry))
    // The window comes up beside what the player is doing: the keys stay where they were.
    else if (entry.from && !phone.matches && opens(isFriend(entry.from))) {
      show(entry.from)
      onAlarm()
    }
  })

  return {
    root,
    get isOpen() { return slots.some(slot => slot.win.isOpen) },
    /** Opens the chat with a player and puts the cursor in it. */
    open(partner) {
      if (!partner) return
      if (phone.matches) inChat(partner)
      else show(partner).input.focus()
    },
    /** Says something about the chat with a player in its window, if it is open: why a whisper did not arrive. */
    note(partner, text) {
      const slot = showing(partner)
      if (slot) add(slot, el("p", { class: "note", textContent: text }))
    },
    close() {
      for (const slot of slots) slot.win.close()
    },
  }
}
