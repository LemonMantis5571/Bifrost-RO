// The lists the server offers a choice from: what to craft, refine, repair or hatch, which spell to cast by itself, which
// place to save, and what became of it.
import { nothingChosen } from "../protocol.mjs"
import { ui } from "../strings.mjs"
import { ask, chooseOption } from "../ui/menu.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "windows" | "requests" | "tell" | "nameOf" | "session">} parts */
export function createChoices({ locale, state, windows, requests, tell, nameOf, session }) {
  // MC_CHANGECART, and the base level each cart needs to be above, from rAthena's clif_parse_ChangeCart
  // (Pre-Renewal: carts 1 to 5).
  const changeCartSkill = 154
  const cartLevels = [0, 40, 65, 80, 90]
  // Change Cart: rAthena only shows the skill; the original client then offers the carts the character's base
  // level allows, and rAthena's clif_parse_ChangeCart checks the same levels.
  function changeCartChoice(event) {
    if (event.skill !== changeCartSkill || event.source !== state.accountId || !event.ok) return
    const carts = cartLevels.map((level, n) => ({ label: ui.choose.cartStyle(n + 1, level), value: n + 1, level }))
      .filter(cart => (state.self.level ?? 1) > cart.level)
    chooseOption(ui.choose.cart, carts).then(type => { if (type !== undefined) session.changeCart(type) })
  }

  function chooseWeapon(event) {
    if (!event.items.length) {
      if (event.type === "refineList") tell(ui.choose.noRefine)
      return
    }
    const label = item => `${item.refine ? `+${item.refine} ` : ""}${nameOf(item.id)}`
    locale.prepareItems(event.items.map(item => item.id)).catch(() => {}).then(() =>
      chooseOption(event.type === "refineList" ? ui.choose.refine : ui.choose.repair, event.items.map((item, n) => ({ label: label(item), value: n }))))
      .then(n => {
        const item = event.items[n] ?? { index: nothingChosen.index, id: nothingChosen.item }
        if (event.type === "refineList") session.refineWeapon(item.index)
        else session.repairItem(item)
      })
  }

  return {
    refineList: chooseWeapon,
    repairList: chooseWeapon,
    skillEffect: changeCartChoice,
    arrowMaterials(event) {
      windows.crafting.openArrowMaterials(event.items)
    },
    makableItems(event) {
      windows.crafting.openRecipes(event.items)
    },
    cookingList(event) {
      windows.crafting.openDishes(event.kind, event.items)
    },
    makingResult(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => {
        const itemName = nameOf(event.itemId)
        tell(event.ok ? ui.crafting.ok(itemName) : ui.crafting.fail(itemName))
      })
    },
    petEggs(event) {
      // A Pet Incubator was used: the eggs to choose from, as the original client's egg list.
      const eggs = event.indexes.map(index => state.items.get(index)).filter(Boolean)
      if (!eggs.length) {
        tell(ui.pet.noEggs)
        return
      }
      locale.prepareItems(eggs.map(egg => egg.id)).catch(() => {}).then(() =>
        chooseOption(ui.pet.chooseEgg, eggs.map(egg => ({ label: nameOf(egg.id), value: egg.index }))))
        .then(index => { if (index !== undefined) session.hatchEgg(index) })
    },
    autoSpellList(event) {
      if (event.skills.length) {
        chooseOption(ui.choose.autoSpell, event.skills.map(id => ({ label: locale.skill(id)?.name ?? `#${id}`, value: id })))
          .then(id => { if (id !== undefined) session.selectAutoSpell(id) })
      }
    },
    refineResult(event) {
      const line = ui.choose.refineResult[event.result]
      if (line) locale.prepareItems([event.itemId]).catch(() => {}).then(() => tell(line(nameOf(event.itemId))))
    },
    starPlaceAsk(event) {
      const map = locale.mapName(state.map) || state.map
      requests.push(ask(ui.choose.savePlace(ui.choose.stars[event.star] ?? "", map), {
        accept: ui.dialog.ok, decline: ui.dialog.cancel, onAccept: () => session.saveStarPlace(event.star),
      }))
    },
    starSkill(event) {
      const star = ui.choose.stars[event.star] ?? ""
      const map = () => { const name = event.name.replace(/\.gat$/i, ""); return locale.mapName(name) || name }
      const line = {
        0: () => ui.choose.placeSaved(star, map()), 1: () => ui.choose.place(star, map()),
        10: () => ui.choose.targetSaved(star, event.name), 11: () => ui.choose.target(star, event.name),
        20: () => ui.choose.mission(event.name, event.star), 30: () => ui.choose.starsReset,
      }[event.result]
      if (line) tell(line())
    },
  }
}
