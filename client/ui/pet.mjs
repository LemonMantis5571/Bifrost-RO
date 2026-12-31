// The pet window (Alt+J), as the original client's Pet Info: the pet's name and level, how full and how
// fond of its owner it is, its accessory, and the pet menu (feed, performance, return to the egg, take off
// the accessory, rename). rAthena keeps the pet; every button is a CZ_COMMAND_PET (client/protocol.mjs).
import { ui } from "../strings.mjs"
import { el } from "./dom.mjs"
import { ask, askText } from "./menu.mjs"
import { createWindow } from "./window.mjs"

const meter = (label, value, max, tone) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0
  return el("div", { class: "homun-bar" },
    el("div", { class: "homun-bar-head" },
      el("span", { textContent: label }),
      el("span", { class: "faint", textContent: `${value} / ${max}` })),
    el("div", { class: `homun-track ${tone}` }, el("div", { class: "homun-fill", style: { width: `${pct}%` } })))
}

export function createPet({ state, session, locale }) {
  const body = el("div", { class: "homun-window" })
  const win = createWindow({
    name: "pet", title: ui.windows.pet, hint: ui.windows.shortcuts.pet,
    x: Math.max(20, innerWidth - 380), y: 160, width: 320, content: body,
    // The server's figures change while the window is shut, so it asks for them afresh.
    onOpen: () => {
      if (state.pet) session.petStatus()
      render()
    },
  })

  // The accessory whose name has been fetched: items load by the thousand, and nothing else may have needed this one.
  let named
  function render() {
    if (!win.isOpen) return
    const pet = state.pet
    if (pet?.accessory && pet.accessory !== named) {
      named = pet.accessory
      locale?.prepareItems([named]).then(render).catch(() => {})
    }
    if (!pet?.name) {
      body.replaceChildren(el("p", { class: "empty-note", textContent: ui.pet.none }))
      return
    }
    const hunger = pet.hunger ?? 0
    const intimacy = pet.intimacy ?? 0
    const accessory = pet.accessory ? locale?.item(pet.accessory)?.name : undefined
    const header = el("div", { class: "homun-head" },
      el("div", { class: "homun-name", textContent: pet.name }),
      el("span", { class: "faint", textContent: ui.pet.level(pet.level ?? 1) }))
    const bars = el("div", { class: "homun-bars" },
      meter(`${ui.pet.hunger} (${ui.pet.hungerLevel(hunger)})`, hunger, 100, hunger <= 25 ? "warn" : "hunger"),
      meter(`${ui.pet.intimacy} (${ui.pet.intimacyLevel(intimacy)})`, intimacy, 1000, "intimacy"))
    const worn = el("div", { class: "homun-stat" },
      el("span", { class: "faint", textContent: ui.pet.accessory }), el("strong", { textContent: accessory ?? ui.pet.noAccessory }))
    const button = (label, action, extra = "") => el("button", { type: "button", class: `btn small${extra}`, textContent: label, onClick: action })
    const actions = el("div", { class: "homun-actions" },
      button(ui.pet.feed, () => session.petFeed(), " primary"),
      button(ui.pet.perform, () => session.petPerform()),
      pet.accessory ? button(ui.pet.unequip, () => session.petUnequip()) : null,
      !pet.renamed ? button(ui.pet.rename, async () => {
        const name = await askText(ui.pet.renamePrompt, { maxLength: 23, required: true })
        if (name) session.petRename(name)
      }) : null,
      button(ui.pet.returnEgg, () => ask(ui.pet.returnConfirm, {
        accept: ui.dialog.ok, decline: ui.dialog.cancel, onAccept: () => session.petReturn(),
      })))
    body.replaceChildren(header, bars, worn, actions)
  }

  state.on("pet", render)
  return win
}
