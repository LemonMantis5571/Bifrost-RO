// Bifrost bot shops use the same cart and vending packets as other players.
import { marketPurchase, marketStock } from "../world/economy.mjs"
import { remember } from "../world/life.mjs"
import { skills, townZones } from "./builds.mjs"
import { pickVendingSpot } from "./cities.mjs"
import { sellable } from "./errands.mjs"
import { distance } from "./navigation.mjs"
import { independent } from "./progression.mjs"
import { questItems } from "./quests.mjs"
import { workshop } from "./workshop.mjs"

const towns = new Set(townZones.map(zone => zone.map))
export const merchants = new Set(["Blacksmith", "Whitesmith", "Alchemist", "Creator", "Merchant"])
const available = bot => bot.marketConfig?.enabled && independent(bot) && !bot.worldTrade && !bot.errand && !bot.busyDialog

export function purchaseReceipt(bot, item, now) {
  const receipt = bot.pendingPurchase
  if (receipt?.id !== item.id || receipt.until < now || receipt.amount !== item.count) return
  bot.marketSpent += receipt.cost
  bot.pendingPurchase = undefined
  if (bot.life) remember(bot.life, { kind: "trade", who: receipt.from, map: bot.map }, now)
  bot.nextUpgradeAt = now
}

export function marketEvent(bot, event, now, quotes, goals) {
  switch (event.type) {
    case "vendingSign": bot.marketShops.set(event.owner, event.title); break
    case "vendingSignGone": bot.marketShops.delete(event.owner); break
    case "vendingBuyFailed": bot.pendingPurchase = undefined; break
    case "cartInfo":
      bot.marketHasCart = true
      bot.marketCartAsked = 0
      break
    case "cartAdded": {
      const known = bot.marketCart.get(event.item.index)
      bot.marketCart.set(event.item.index, { ...event.item, count: (known?.count ?? 0) + event.item.count })
      break
    }
    case "cartOff":
      bot.marketHasCart = false
      bot.marketCart.clear()
      break
    case "vendingSetup": {
      if (!available(bot)) return bot.session.vendingCancel()
      const items = [...bot.marketCart.values()].filter(item => bot.marketStockIds.has(item.id))
      const stock = marketStock(items, bot.marketPrices, quotes.prices(bot.map, bot.accountId, now)).slice(0, event.slots)
      if (!stock.length) return bot.session.vendingCancel()
      bot.listings = stock
      bot.session.vendingOpen(bot.plan.name + "'s finds", stock.map(item => ({
        index: item.index, amount: Math.min(item.count, 30000), price: item.price,
      })))
      break
    }
    case "vendingOpened":
      bot.marketOpen = true
      bot.marketUntil = now + 120000
      quotes.observe(bot.accountId, bot.map, bot.listings ?? [], now)
      break
    case "vendingResult":
      if (event.result !== 0) bot.marketOpen = false
      break
    case "cartRemoved":
    case "vendingSold": {
      if (event.type === "vendingSold") {
        quotes.observe(bot.accountId, bot.map, [], now)
        if (bot.life) bot.life.earnings = (bot.life.earnings ?? 0) + event.zeny
      }
      const item = bot.marketCart.get(event.index)
      if (item && (item.count -= event.amount) <= 0) bot.marketCart.delete(event.index)
      break
    }
    case "vendingList": {
      if (bot.marketBrowsing !== event.owner) break
      bot.marketBrowsing = undefined
      if (!available(bot)) break
      quotes.observe(event.owner, bot.map, event.items, now)
      const buy = marketPurchase(event.items, {
        prices: bot.marketPrices, zeny: bot.zeny, spent: bot.marketSpent, inventory: bot.inventory,
        maxWeight: bot.maxWeight, weight: bot.weight, goals: goals(),
        materials: workshop(bot)?.needs, competing: quotes.prices(bot.map, event.owner, now),
      })
      if (!buy) break
      bot.pendingPurchase = { ...buy, until: now + 8000, from: bot.units.get(event.owner)?.name }
      bot.session.vendingBuy(event.owner, event.shopId, [{ index: buy.index, amount: buy.amount }])
      break
    }
  }
}

export function marketTick(bot, now, hooks) {
  if (bot.marketOpen) {
    if (bot.marketConfig?.enabled && !bot.party && now < bot.marketUntil && bot.marketCart.size) return true
    bot.session.vendingClose()
    bot.marketOpen = false
    bot.marketNext = now + 300000
  }
  if (!available(bot) || !towns.has(bot.map)) return false
  if (now < bot.marketNext) return now < bot.marketSetupUntil
  const rate = bot.marketConfig.customersPerHour ?? 3
  bot.marketNext = now + Math.max(30000, 3600000 / Math.max(1, rate)) * (0.7 + bot.random() * 0.6)
  const day = Math.floor(now / 86400000)
  if (day !== bot.marketDay) {
    bot.marketDay = day
    bot.marketSpent = 0
  }
  if (merchants.has(bot.job.name)) {
    const items = sellable(bot.inventory, hooks.keep(), questItems(bot.questLog))
      .map(row => ({ ...bot.inventory.get(row.index), ...row }))
    const loot = marketStock(items, bot.marketPrices)
    if (loot.length || [...bot.marketCart.values()].some(item => bot.marketStockIds.has(item.id))) {
      if (!bot.marketHasCart) {
        // A cart that does not come after a few requests is not waited for: the bot gets on with its day.
        if (++bot.marketCartAsked > 3) {
          bot.marketCartAsked = 0
          bot.marketNext = now + 300000
          return false
        }
        bot.session.whisper("npc:BifrostBotWorld", "cart")
        bot.marketSetupUntil = bot.marketNext = now + 5000
        return true
      }
      // rAthena rejects vending next to NPCs. Keep the approach to the Hall clear.
      const occupied = hooks.occupied()
      const nearNpc = [...bot.units.values()].some(unit => unit.kind === 6 && unit.position && distance(bot.position, unit.position) < 5)
      if (nearNpc || occupied.some(pos => distance(bot.position, pos) < 3)) {
        const spot = pickVendingSpot(bot.map, bot.walkGrid ?? bot.grid, occupied, bot.random)
        if (spot && distance(bot.position, spot) > 2) {
          hooks.walk(spot)
          bot.marketSetupUntil = bot.marketNext = now + 4500
          return true
        }
      }
      for (const item of loot) {
        bot.marketStockIds.add(item.id)
        bot.session.cartPut(item.index, Math.min(30000, item.amount))
      }
      // The cast goes out in a second and a half, and the server asks for the shop's goods right after it.
      bot.marketSetupUntil = now + 4000
      const later = hooks.later ?? setTimeout
      later(() => {
        if (!hooks.stopped() && available(bot) && bot.marketHasCart) bot.session.useSkill(skills.vending, 10, bot.accountId)
      }, 1500)
      return true
    }
  }
  if (!(rate > 0)) return false
  const vendors = [...bot.marketShops.keys()].filter(id => id !== bot.accountId && bot.units.get(id)?.position)
  const vendor = vendors[Math.floor(bot.random() * vendors.length)]
  if (!vendor) return false
  const position = bot.units.get(vendor).position
  if (distance(bot.position, position) > 2) {
    hooks.walk(position)
    bot.marketNext = now + 5000
  } else {
    bot.marketBrowsing = vendor
    bot.session.vendingBrowse(vendor)
  }
  return true
}
