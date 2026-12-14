// Bifrost merchants quote actual stock. Payment and delivery are rAthena vending transactions.
import path from "node:path"
import { readdir } from "node:fs/promises"
import { readJson } from "./store.mjs"

export async function loadMarketPrices(root) {
  const folder = path.join(root, ".bifrost", "locale", "en", "items"), prices = {}
  for (const file of await readdir(folder).catch(() => [])) if (/^\d+\.json$/.test(file)) {
    const items = await readJson(path.join(folder, file), {})
    for (const item of Object.values(items)) prices[item.id] = { buy: item.price ?? 0, sell: item.sell ?? 0, weight: item.weight ?? 0 }
  }
  return prices
}

// The last observed quote from each shop expires even if the customer left the map before it closed.
export function marketBook() {
  const shops = new Map()
  return {
    observe(owner, map, items, now) {
      shops.delete(owner)
      if (items.length) shops.set(owner, { map, items, until: now + 120000 })
      if (shops.size > 256) shops.delete(shops.keys().next().value)
    },
    prices(map, owner, now) {
      const best = new Map()
      for (const [id, shop] of shops) {
        if (now >= shop.until) { shops.delete(id); continue }
        if (shop.map !== map || id === owner) continue
        for (const item of shop.items) if (item.price > 0 && !item.damaged && item.count !== 0)
          best.set(item.id, Math.min(best.get(item.id) ?? Infinity, item.price))
      }
      return best
    },
  }
}

export function marketPurchase(offers, { prices, zeny, spent = 0, inventory = new Map(), maxWeight = 0, weight = 0,
  goals = [], materials = [], competing = new Map() }) {
  const needs = new Map([[501, 20], [502, 20], [503, 10], [504, 5], [505, 3], [1750, 100], [717, 2], [601, 3], [602, 1], ...materials])
  for (const item of inventory.values()) if (needs.has(item.id)) needs.set(item.id, Math.max(0, needs.get(item.id) - item.count))
  const candidates = []
  for (const item of offers) {
    const price = prices[item.id]
    if (!price || item.damaged || item.identified === false || !(item.price > 0 && item.count > 0)
      || item.price > competing.get(item.id)) continue
    const upgrade = goals.includes(item.id)
    const need = needs.get(item.id) ?? 0
    const budget = upgrade ? Math.min(100000 - spent, Math.floor(zeny * 0.1), zeny - 20000)
      : Math.min(10000 - spent, Math.floor(zeny * 0.02), 5000)
    const ceiling = upgrade ? Math.max(5000, price.buy) : need ? price.buy * 1.2 : price.sell * 0.8
    if (item.price > ceiling) continue
    const room = maxWeight > 0 ? Math.floor((maxWeight * 0.45 - weight) / Math.max(1, price.weight)) : 1
    const amount = Math.min(item.count, upgrade ? 1 : need || 1, Math.floor(budget / item.price), room)
    if (amount > 0) candidates.push({ item, amount, rank: upgrade ? 2 : need ? 1 : 0 })
  }
  const best = candidates.sort((a, b) => b.rank - a.rank || a.item.price - b.item.price)[0]
  if (best) return { index: best.item.index, amount: best.amount, cost: best.amount * best.item.price, id: best.item.id }
}

export function marketStock(items, prices, competing = new Map()) {
  const stock = []
  for (const item of items) {
    const ref = prices[item.id]
    if (!ref?.buy || item.favorite || item.damaged || item.identified === false || item.equipped || item.cards?.some(Boolean)) continue
    const floor = (ref.sell ?? 0) + 1
    const ask = Math.ceil(ref.buy * 0.75)
    const price = Math.max(floor, Math.min(ask, (competing.get(item.id) ?? Infinity) - 1))
    if (price <= ref.buy) stock.push({ ...item, price })
  }
  return stock.slice(0, 10)
}
