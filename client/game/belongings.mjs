// What happens to the character's items: found, won, bought, sold, identified, damaged, or with a card put into them.
import { uiSounds } from "../sounds.mjs"
import { ui } from "../strings.mjs"
import { announcement } from "../ui/card-window.mjs"
import { itemDisplayName } from "../ui/inventory.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "audio" | "game" | "windows" | "tell" | "nameOf" | "obtained">} parts */
export function createBelongings({ locale, state, audio, game, windows, tell, nameOf, obtained }) {
  return {
    equipDamaged(event) {
      const worn = [...state.items.values()].find(item => item.equipped & event.location)
      if (!worn) {
        tell(ui.notices.equipDamagedSome)
        return
      }
      locale.prepareItems([worn.id]).catch(() => {}).then(() => tell(ui.notices.equipDamaged(nameOf(worn.id))))
    },
    itemRepaired(event) {
      tell(event.ok ? ui.notices.repaired : ui.notices.repairFailed)
    },
    rentalTime(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => tell(ui.notices.rentalTime(nameOf(event.itemId), event.seconds)))
    },
    rentalEnded(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => tell(ui.notices.rentalEnded(nameOf(event.itemId))))
    },
    mvpItem(event) {
      locale.prepareItems([event.itemId]).catch(() => {}).then(() => tell(ui.notices.mvpItem(nameOf(event.itemId))))
    },
    mvpNoItem() {
      tell(ui.notices.mvpNoItem)
    },
    itemAdded({ item }) {
      if (game.tidying) return // items only pass through the bag on their way between storages
      locale.prepareItems([item.id]).then(() => {
        const info = locale.item(item.id)
        const name = itemDisplayName(info, item)
        tell(ui.combat.obtained(name, item.count))
        obtained.show({ name, count: item.count, picture: info.icon })
      })
    },
    // Not from the server: the character has left the game.
    leftGame() {
      obtained.hide()
    },
    partyPickUp({ accountId, item }) {
      const member = state.party?.members.get(accountId)
      if (member) locale.prepareItems([item.id]).catch(() => {}).then(() => tell(ui.party.pickedUp(member.name, itemDisplayName(locale.item(item.id), item))))
    },
    // Bifrost's card-drop announcement: someone online got a card, and its name in the line is a link.
    itemAnnounce(event) {
      locale.prepareItems([event.itemId, event.box].filter(Boolean)).catch(() => {})
        .then(() => state.addChat(announcement(event, id => locale.item(id).name)))
    },
    cardCompounded(event) {
      if (!event.ok) {
        tell(ui.inventory.compoundFailed)
        return
      }
      const equip = state.items.get(event.equipIndex)
      const cardId = equip?.cards?.filter(id => id > 0).at(-1)
      const ids = [equip?.id, cardId].filter(Boolean)
      locale.prepareItems(ids).then(() => {
        const cardName = cardId ? locale.item(cardId).name : "Card"
        const equipName = equip ? itemDisplayName(locale.item(equip.id), equip) : "equipment"
        tell(ui.inventory.compoundSuccess(cardName, equipName))
      })
      audio.play(uiSounds.equip, { volume: 0.9 })
    },
    itemIdentified(event) {
      if (!event.ok) {
        tell(ui.inventory.identifyFailed)
        return
      }
      const item = state.items.get(event.index)
      if (item) {
        locale.prepareItems([item.id]).then(() => tell(ui.inventory.identified(itemDisplayName(locale.item(item.id), item))))
      }
      audio.play(uiSounds.equip, { volume: 0.7 })
    },
    shopResult(event) {
      if (event.action === "buy") tell(ui.shop.buyResults[event.result] ?? ui.shop.buyFailed)
      else tell(event.result === 0 ? ui.shop.sold : ui.shop.sellFailed)
      if (event.action === "sell" && event.result === 0) windows.shop.close()
      else windows.shop.renew()
    },
    guildStorageLog(event) {
      windows.storage.showLog(event.entries)
    },
  }
}
