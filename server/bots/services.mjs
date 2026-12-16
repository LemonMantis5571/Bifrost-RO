// Bifrost bots buy supplies, sell drops and visit Kafras through ordinary rAthena dialogs.
import { sellable, shoppingList, storable, supplyLimits } from "./errands.mjs"
import { questItems } from "./quests.mjs"

const between = (low, high, random) => low + random() * (high - low)

/**
 * At a Tool Dealer: sells the loot, then buys Butterfly Wings and potions, with the NPC shop packets a
 * player's client sends (click, ZC_SELECT_DEALTYPE, sell or buy list, the deal).
 */
export async function shop(bot, npc, vendor, questItem, hooks) {
  const open = async sell => {
    const choice = bot.until(event => event.type === "shopChoice", "the Tool Dealer", 6000)
    bot.session.talkToNpc(npc.id)
    await choice
    const list = bot.until(event => event.type === (sell ? "shopSell" : "shopBuy"), "the shop's list", 6000)
    bot.session.shopDeal(npc.id, sell)
    return list
  }
  const deal = async (send, items) => {
    const done = bot.until(event => event.type === "shopResult", "the deal", 6000).catch(() => undefined)
    send(items)
    await done
    bot.session.shopClose()
  }
  const loot = vendor ? [] : sellable(bot.inventory, hooks.keep(), questItems(bot.questLog))
  if (loot.length) {
    const offer = await open(true)
    const takes = new Set(offer.items.map(item => item.index))
    const sale = loot.filter(item => takes.has(item.index)).map(({ index, amount }) => ({ index, amount }))
    if (sale.length) {
      const before = bot.zeny
      await deal(items => bot.session.shopSell(items), sale)
      if (bot.life && bot.zeny > before) bot.life.earnings = (bot.life.earnings ?? 0) + bot.zeny - before
    } else bot.session.shopClose()
    await hooks.pause(between(800, 1600, bot.random))
  }
  const goods = await open(false)
  if (questItem) {
    const offer = goods.items.find(item => item.id === questItem)
    if (offer && offer.price <= bot.zeny && !bot.companion?.owner && !bot.companion?.pending) {
      await deal(items => bot.session.shopBuy(items), [{ id: questItem, amount: 1 }])
    } else bot.session.shopClose()
    return
  }
  const order = shoppingList(goods.items, bot.inventory, {
    zeny: bot.zeny, weight: bot.weight, maxWeight: bot.maxWeight,
    job: bot.companion?.owner ? undefined : bot.job,
    needsLens: hooks.gearPlan()?.needsLens,
  })
  if (order.length) await deal(items => bot.session.shopBuy(items), order)
  else bot.session.shopClose()
}

/**
 * At a Kafra: saves the respawn point here, or opens storage and puts in the cards and any supplies beyond twice
 * what the bot restocks to (errands.mjs storable; npc/kafras/functions_kafras.txt).
 */
export async function kafra(bot, npc, step, hooks) {
  if (step === "save") {
    const result = await hooks.talk(npc.id, [/^Save$/])
    if (/has been saved/i.test(result.text)) {
      bot.plan.saveMap = bot.map
      hooks.saveSoon()
    }
    return
  }
  const opened = bot.until(event => event.type === "storageCount", "the storage", 9000).catch(() => undefined)
  const result = await hooks.talk(npc.id, [/^Use Storage$/])
  if (!result.ok || !(await opened)) return
  const limits = bot.companion?.owner || bot.companion?.pending ? undefined : supplyLimits(bot.job)
  for (const item of storable(bot.inventory, hooks.keep(), limits)) {
    bot.session.storagePut(item.index, item.amount)
    await hooks.pause(between(300, 700, bot.random))
  }
  await hooks.pause(between(1500, 3500, bot.random))
  bot.session.storageClose()
}
