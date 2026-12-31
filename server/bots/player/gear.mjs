// @ts-check
// How a bot comes by better equipment (../progression.mjs): what it puts on, what it hunts for, and its visits to the
// refiner.
import { levelOf } from "../builds.mjs"
import { findItem, visibleMonsters } from "../combat.mjs"
import { potionCount, toolDealers } from "../errands.mjs"
import { applyEquipment, chooseGearHunt, equipmentPlan, independent, refineArmor } from "../progression.mjs"
import { between } from "../random.mjs"
import { worldCostsFrom } from "../travel.mjs"
import { workshop } from "../workshop.mjs"
import { combatContext, talkTo } from "./actions.mjs"
import { defendOnTheWay, endErrand } from "./errands.mjs"
import { blocked, travelStep, visibleWarper } from "./travelling.mjs"
import { huntField, questNews } from "./questing.mjs"

/** @typedef {import("../bot.mjs").Bot} Bot */

/** @param {Bot} bot */
export function gearPlan(bot) {
  if (bot.plan.career || !bot.crew.combatData.equipment || !independent(bot) || bot.busyDialog) return
  return equipmentPlan(bot.plan, bot.inventory, bot.crew.combatData.equipment.items)
}

/** @param {Bot} bot */
export async function upgradeEquipment(bot, now) {
  bot.nextUpgradeAt = now + between(20000, 40000, bot.random)
  const action = gearPlan(bot)?.action
  if (!action || visibleMonsters(combatContext(bot, now, bot.position), 14).length) return false
  if (bot.sitting) {
    bot.session.sit(false)
    bot.nextUpgradeAt = now + 600
    return true
  }
  const ok = await applyEquipment(bot, action, () => !bot.crew.stopping && independent(bot) && !bot.errand)
  if (ok) {
    const name = id => bot.crew.combatData.equipment.items.get(id)?.name
    if (action.card) questNews(bot, `put ${name(action.card.id)} in ${name(action.piece.id)}.`)
    else if (action.type === "equip") questNews(bot, `equipped ${name(action.piece.id)}.`)
    // Finish identification, card insertion and equipping on successive solo ticks before taking a trip.
    bot.nextUpgradeAt = now + 600
  }
  return true
}

/** @param {Bot} bot */
export function startGearTrip(bot, now) {
  const { crew } = bot
  if (bot.plan.career || !crew.combatData.equipment || bot.busyDialog || !independent(bot) || bot.plan.role === "buffer" || now < (bot.nextGearAt ?? 0)
    || bot.weight >= bot.maxWeight * 0.42 || potionCount(bot.inventory) < 15) return false
  const plan = gearPlan(bot)
  if (!plan || plan.action) return false
  const { goals, refine, needsLens } = plan
  if (refine ? bot.zeny >= 2000 : needsLens && bot.zeny >= 40) {
    // rAthena npc/merchants/refine.txt puts Hollgrehenn in a different room of prt_in from the Tool Dealer.
    const smith = { map: "prt_in", door: { x: 179, y: 184 }, x: 63, y: 60, namePattern: /^Hollgrehenn/i }
    const vendor = refine ? smith : toolDealers.prontera
    bot.errand = { kind: "town", town: "prontera", vendor, refine, needsLens, steps: ["shop"], since: now, tries: 0, stuck: 0 }
    bot.nextGearAt = now + 10 * 60000
    return true
  }
  const production = workshop(bot)
  const materials = production?.needs.filter(([id, n]) => (findItem(bot.inventory, id)?.count ?? 0) < n)
  if (materials?.length) goals.push(...materials.map(([id]) => id))
  if (!goals.length || crew.population.count("gear") >= Math.max(1, Math.floor(crew.bots.length / 20)) || bot.random() >= 0.3) return false
  bot.nextGearAt = now + between(10 * 60000, 20 * 60000, bot.random)
  const cost = worldCostsFrom(crew.travelGraph, bot.map, { maxCost: 8, ...blocked(bot), visibleWarper: visibleWarper(bot) })
  const target = chooseGearHunt(goals, crew.combatData.equipment.sources, levelOf(bot.plan), map => {
    const distance = cost(map)
    if (distance === undefined) return
    return distance + (crew.population.activeOnMap("gear", map) ? 4 : 0)
  }, bot.random)
  if (!target || bot.spared.has(target.mob)) return false
  target.needed = materials?.find(([id]) => id === target.id)?.[1] ?? 1
  bot.errand = { kind: "gear", target, since: now, stage: "hunt", quarry: new Set([target.mob]), stuck: 0 }
  return true
}

/** @param {Bot} bot */
export async function gearHuntTick(bot, now) {
  const { target, since } = bot.errand
  if (!independent(bot)) return endErrand(bot)
  if ((findItem(bot.inventory, target.id)?.count ?? 0) >= target.needed) {
    questNews(bot, `found ${bot.crew.combatData.equipment.items.get(target.id).name}.`)
    bot.nextUpgradeAt = now
    bot.nextGearAt = now
    return endErrand(bot)
  }
  if (now - since >= 6 * 60000 || bot.weight >= bot.maxWeight * 0.45 || potionCount(bot.inventory) < 10) return endErrand(bot)
  if (bot.map !== target.map) {
    if (defendOnTheWay(bot, now)) return bot.pause(600)
    if (await travelStep(bot, target.map, now)) return bot.pause(800)
    return endErrand(bot)
  }
  return huntField(bot, now, bot.position)
}

/** @param {Bot} bot */
export async function refineOwnArmor(bot, npc, original) {
  // Map changes refresh the inventory. Check the slot again at the counter.
  const piece = gearPlan(bot)?.refine
  if (!piece || piece.id !== original.id || piece.index !== original.index || bot.zeny < 2000) return
  const before = piece.refine
  await refineArmor(matchers => talkTo(bot, npc.id, matchers), piece,
    () => !bot.crew.stopping && independent(bot) && bot.zeny >= 2000 && gearPlan(bot)?.refine === piece)
  const after = bot.inventory.get(piece.index)
  if (after?.id === piece.id && after.refine === before + 1) {
    questNews(bot, `refined ${bot.crew.combatData.equipment.items.get(piece.id).name} to +${after.refine}.`)
  }
}
