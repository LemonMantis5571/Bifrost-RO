// The signs over people's heads: chat rooms, shops and buying stores, a click on one of them, and what the chat says of
// the player's own.
import { ui } from "../strings.mjs"
import { itemDisplayName } from "../ui/inventory.mjs"
import { askText } from "../ui/menu.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "locale" | "state" | "scene" | "windows" | "tell" | "session">} parts */
export function showSigns({ locale, state, scene, windows, tell, session }) {
  // Chat rooms: what happened to this character, and the rooms' signs over their owners (client/ui/chatroom.mjs).
  const roomSigns = new Set()
  state.on("chatRoom", detail => {
    if (detail?.type === "createFailed") tell(ui.chatRoom.createFailed[detail.result] ?? ui.chatRoom.createFailed[1])
    else if (detail?.type === "refused") tell(ui.chatRoom.refused[detail.result] ?? ui.chatRoom.refused[0])
    else if (detail?.type === "kicked") tell(ui.chatRoom.kicked)
    else if (detail?.type === "left") tell(ui.chatRoom.left)
    // The server tells a room's members nothing more of its sign (clif_dispchat sends to AREA_WOSC), so the sign of the
    // room this character is in is drawn from the room itself, over whoever owns it now.
    const own = state.chatRoom
    const signs = new Map([...state.chatRooms.values()].filter(room => room.kind !== 3 && room.id !== own?.id).map(room => [room.owner, room]))
    if (own) {
      const owner = own.members.find(member => member.owner)?.name
      const ownerId = owner === state.self.name ? state.accountId : [...state.entities.values()].find(entity => entity.kind === 0 && entity.name === owner)?.id
      if (ownerId !== undefined) signs.set(ownerId, { ...own, users: own.members.length })
    }
    for (const id of roomSigns) if (!signs.has(id)) scene.setSign(id, undefined)
    roomSigns.clear()
    for (const [id, room] of signs) {
      roomSigns.add(id)
      scene.setSign(id, { kind: "room", closed: room.kind === 0, text: ui.chatRoom.sign(room.title, room.users, room.limit) })
    }
  })
  // Vending: the shops' signs over their owners, the merchant's own among them, and what happened to its shop.
  const shopSigns = new Set()
  state.on("vending", detail => {
    if (detail?.type === "failed") tell(ui.vending.failed)
    else if (detail?.type === "buyFailed") tell(ui.vending.buyFailed[detail.result] ?? ui.vending.buyFailed[6])
    else if (detail?.type === "sold") {
      locale.prepareItems([detail.item.id]).then(() => tell(ui.vending.sold(itemDisplayName(locale.item(detail.item.id), detail.item), detail.amount, ui.shop.price(detail.zeny))))
      // The original client closes a shop that has sold everything (rAthena does it only for autotraders).
      if (detail.soldOut) {
        session.vendingClose()
        state.stopVending()
        tell(ui.vending.soldOut)
      }
    }
    const signs = new Map(state.shops)
    if (state.vending?.phase === "open") signs.set(state.accountId, state.vending.title)
    for (const id of shopSigns) if (!signs.has(id)) scene.setSign(id, undefined)
    shopSigns.clear()
    for (const [id, title] of signs) {
      shopSigns.add(id)
      scene.setSign(id, { kind: "shop", text: title })
    }
  })
  // Buying stores: signs over owners and chat feedback.
  const buyingSigns = new Set()
  state.on("buying", detail => {
    if (detail?.type === "failed") tell(ui.buying.failed)
    else if (detail?.type === "sellFailed") tell(ui.buying.sellFailed[detail.result] ?? ui.buying.sellFailed[1])
    else if (detail?.type === "sold") tell(ui.buying.soldNotice(detail.amount, ui.shop.price(detail.zeny)))
    else if (detail?.type === "bought") {
      locale.prepareItems([detail.id]).then(() => tell(ui.buying.boughtNotice(locale.item(detail.id).name, detail.amount, ui.shop.price(detail.zeny))))
    } else if (detail?.type === "closed") tell(ui.buying.closed)
    const signs = new Map(state.buyingShops)
    if (state.buying?.phase === "open") signs.set(state.accountId, state.buying.title)
    for (const id of buyingSigns) if (!signs.has(id)) scene.setSign(id, undefined)
    buyingSigns.clear()
    for (const [id, title] of signs) {
      buyingSigns.add(id)
      scene.setSign(id, { kind: "buying", text: title })
    }
  })
  // A click on a sign over someone: the merchant's own shop, another's shop, or into a chat room (with its password
  // when it has one).
  scene.onSign = async id => {
    if (id === state.accountId && state.vending?.phase === "open") return windows.vending.open()
    if (id === state.accountId && state.buying?.phase === "open") return windows.buying.open()
    if (state.shops.has(id)) return session.vendingBrowse(id)
    if (state.buyingShops.has(id)) return session.buyingStoreBrowse(id)
    const room = state.chatRooms.get(id)
    if (!room || id === state.accountId || state.chatRoom) return
    if (room.kind !== 0) return session.chatRoomJoin(room.id, "")
    const password = await askText(ui.chatRoom.askPassword(room.title), { maxLength: 8, required: true, confirm: ui.chatRoom.join })
    if (password) session.chatRoomJoin(room.id, password)
  }
}
