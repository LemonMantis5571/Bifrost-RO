// @ts-check
// What a bot hears of its items: the bag, what it wears, trades, shops and what it crafts.
import { nonStackableKinds } from "../../../../client/state.mjs"
import { handleWorldTradeEvent } from "../../companion.mjs"
import { marketEvent, purchaseReceipt } from "../../market.mjs"
import { equipmentResult } from "../../progression.mjs"
import { workshopEvent } from "../../workshop.mjs"
import { partyLeader } from "../chat.mjs"
import { gearPlan } from "../gear.mjs"
import { restocked } from "../statuses.mjs"

/** @typedef {import("../../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
function trade(bot, event, now) {
  handleWorldTradeEvent(bot, event, now, partyLeader(bot))
}

/** @param {Bot} bot */
function crafting(bot, event, now) {
  workshopEvent(bot, event, now);
}

/** @param {Bot} bot */
function shops(bot, event, now) {
  const { crew } = bot
  marketEvent(bot, event, now, crew.quotes, () => gearPlan(bot)?.goals)
}

/** @param {Bot} bot */
function gearWork(bot, event) {
  equipmentResult(bot.inventory, event)
}

/** @type {import("../../bot.mjs").Hears} */
export const belongings = {
  tradeRequest: trade,
  tradeReply: trade,
  tradeItem: trade,
  tradeItemAck: trade,
  tradeLocked: trade,
  tradeCancelled: trade,
  tradeDone: trade,
  makingResult: crafting,
  makableItems: crafting,
  vendingSign: shops,
  vendingSignGone: shops,
  vendingBuyFailed: shops,
  cartInfo: shops,
  cartAdded: shops,
  cartRemoved: shops,
  cartOff: shops,
  vendingSetup: shops,
  vendingOpened: shops,
  vendingResult: shops,
  vendingSold: shops,
  vendingList: shops,
  inventoryStart(bot, event) {
    if (event.inventory === 0) bot.inventory.clear()
    if (event.inventory === 1) bot.marketCart.clear()
  },
  inventoryItems(bot, event) {
    if(event.inventory===1)for(const item of event.items)bot.marketCart.set(item.index,{...item})
    if (event.inventory === 0) {
      for (const item of event.items) bot.inventory.set(item.index, { ...item })
      restocked(bot)
    }
  },
  itemAdded(bot, event, now) {
    workshopEvent(bot, event, now)
    purchaseReceipt(bot, event.item, now)
    // The server sends how many were added: a stackable item joins its stack, as in the player's own
    // inventory (client/state.mjs), which keeps the count and the arrows worn in the ammunition slot.
    const known = bot.inventory.get(event.item.index)
    const stacks = known?.id === event.item.id && !nonStackableKinds.has(event.item.kind)
    bot.inventory.set(event.item.index, stacks ? { ...known, count: known.count + event.item.count } : { ...event.item })
    restocked(bot)
  },
  itemUsed(bot, event) {
    if (event.user === bot.accountId && event.ok) {
      const entry = bot.inventory.get(event.index)
      if (entry) {
        entry.count = event.remaining
        if (entry.count <= 0) bot.inventory.delete(event.index)
      }
    }
  },
  itemRemoved(bot, event) {
    const entry = bot.inventory.get(event.index)
    if (entry) {
      entry.count -= event.count
      if (entry.count <= 0) bot.inventory.delete(event.index)
    }
  },
  smithResult: gearWork,
  itemIdentified: gearWork,
  cardCompounded: gearWork,
  equipResult(bot, event) {
    if (event.ok) {
      const entry = bot.inventory.get(event.index)
      if (entry) entry.equipped = event.location
    }
  },
  unequipResult(bot, event) {
    if (event.ok) {
      const entry = bot.inventory.get(event.index)
      if (entry) entry.equipped = 0
    }
  },
  ammoEquipped(bot, event) {
    for (const item of bot.inventory.values()) {
      if (item.location === 0x8000) item.equipped = item.index === event.index ? 0x8000 : 0
    }
  },
}
