// @ts-check
// Production recipes are from the pinned db/pre-re/produce_db.txt (10, 112 and 119).
// A tool or Pharmacy opens the server's list. Only request an item actually offered there.
const iron = { id: 998, skill: 94, tool: 612, needs: [[1002, 1]] }
const knife = { id: 1201, skill: 98, tool: 613, needs: [[998, 1], [909, 10]] }
const potion = { id: 501, skill: 228, needs: [[507, 1]] }

export function workshop(bot) {
  if (!bot.marketConfig?.enabled || bot.plan.career || bot.party || bot.companion?.owner || bot.companion?.pending
    || bot.guildOrder || bot.worldTrade || bot.plan.role === "battleground") return
  if (["Alchemist", "Creator"].includes(bot.job.name)) return potion
  if (["Blacksmith", "Whitesmith"].includes(bot.job.name)) {
    const stock = [...bot.inventory.values()]
    return stock.some(i => i.id === 998 && i.count && !i.favorite) ? knife : iron
  }
}

export function workshopTrip(bot, now) {
  if (bot.map === "prontera" || bot.dead || bot.busyDialog || bot.marketOpen || bot.errand ||
    now < (bot.workshopTripAt ?? 0) || bot.weight >= bot.maxWeight * 0.43) return false
  const order = workshop(bot)
  if (!order) return false
  const bag = [...bot.inventory.values()]
  return order.needs.every(([id,n]) => bag.some(i => i.id === id && i.count >= n && !i.favorite && !i.equipped))
}

export function workshopTick(bot, now) {
  if (bot.crafting && bot.crafting.until <= now) bot.crafting = undefined
  if (bot.crafting && !bot.dead && !bot.party && !bot.guildOrder) return true
  if (bot.map !== "prontera" || bot.dead || bot.busyDialog || bot.marketOpen || bot.errand || bot.sitting ||
    now < bot.enteredMapAt + 3000 || now < (bot.workshopAt ?? 0) || bot.weight >= bot.maxWeight * 0.43) return
  const order = workshop(bot)
  if (!order) return
  const bag = [...bot.inventory.values()]
  const have = (id, n = 1) => bag.find(i => i.id === id && !i.favorite && !i.equipped && i.count >= n)
  bot.workshopAt = now + 60000
  if (bot.deliver && have(bot.deliver) && !bag.some(i => i.id === bot.deliver && (i.favorite || i.equipped))) {
    bot.session.whisper("npc:Bifrost Hall", "deliver")
    bot.deliver = undefined
    bot.workshopAt = now + 4000
    return true
  }
  if (!order.needs.every(([id, n]) => have(id, n))) return
  if (!bot.learnedSkills.has(order.skill) || (order.tool ? !have(order.tool) : ![7144, 7134, 1093].every(id => have(id)))) {
    if (bot.zeny < 25000) return
    bot.session.whisper("npc:Bifrost Hall", "tools")
    bot.workshopAt = now + 5000
    return true
  }
  bot.crafting = { id: order.id, until: now + 8000 }
  if (order.tool) bot.session.use(have(order.tool).index)
  else bot.session.useSkill(order.skill, bot.learnedSkills.get(order.skill), bot.accountId)
  return true
}

export function workshopEvent(bot, event, now) {
  if (!bot.crafting || now > bot.crafting.until) return
  const id = bot.crafting.id
  if (event.type === "makingResult" && !event.ok) {
    bot.crafting = undefined
    return
  }
  if (event.type === "makableItems") {
    if (workshop(bot)?.id === id && event.items.some(item => item.itemId === id)) bot.session.makeItem(id)
    else bot.session.makeItem(0)
    bot.crafting.until = now + 5000
  }
  if (event.type === "itemAdded" && event.item.id === id) {
    bot.crafting = undefined
    bot.workshopAt = now + 2500
    bot.deliver = id
    bot.worldNews.push({ kind: "trade", map: bot.map, text: "crafted " + ({ 998: "Iron", 1201: "a Knife", 501: "a Red Potion" })[id] + "." })
  }
}
