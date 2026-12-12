// Independent Bifrost bots pursue their class build with actual drops and rAthena inventory actions.
import { readdir } from "node:fs/promises"
import path from "node:path"
import { readJson } from "../world/store.mjs"
import { buildInventory, cards, jobOf, levelOf, wear } from "./builds.mjs"

export const elunium = 985
export const magnifier = 611
const slots = [wear.armor, wear.accLeft, wear.accRight]

// Join the host's English item shards to the ordinary drops in pre-re/mob_db.yml.
// The leveling atlas excludes scripted encounters and supplies spawn counts per map.
export async function equipmentIndex(root, drops, stats) {
  const dir = path.join(root, ".bifrost", "locale", "en")
  const items = new Map()
  const ids = new Map()
  const sources = new Map()
  const { spots } = await readJson(path.join(dir, "leveling.json"), { spots: [] })
  if (spots.length) {
    for (const file of await readdir(path.join(dir, "items")).catch(() => [])) {
      if (!/^\d+\.json$/.test(file)) continue
      const entries = await readJson(path.join(dir, "items", file), {})
      for (const { id, aegis, name, slots, requiredLevel } of Object.values(entries)) {
        ids.set(aegis, id)
        items.set(id, { name, slots, requiredLevel })
      }
    }
  }
  for (const { map, monsters } of spots) {
    for (const [mob, count] of monsters) {
      const monster = stats.get(mob)
      if (!monster || monster.mvpExp) continue
      for (const drop of drops.get(mob) ?? []) {
        const id = ids.get(drop.Item)
        if (!id || !drop.Rate) continue
        if (!sources.has(id)) sources.set(id, [])
        sources.get(id).push({ map, mob, level: monster.level, yield: drop.Rate * count })
      }
    }
  }
  return { items, sources }
}

export function chooseGearHunt(goals, sources, level, cost, random = Math.random) {
  const choices = []
  for (const id of new Set(goals)) {
    let best
    for (const source of sources.get(id) ?? []) {
      if (source.level > level) continue
      const distance = cost(source.map)
      if (!Number.isFinite(distance)) continue
      const score = source.yield / (1 + distance)
      if (!best || score > best.score) best = { id, map: source.map, mob: source.mob, score }
    }
    if (best) choices.push(best)
  }
  // Roll between goals, so a common ore drop never crowds out a rare card.
  return choices[Math.floor(random() * choices.length)]
}

export function independent(bot) {
  return !bot.companion?.owner && !bot.companion?.pending && !bot.party && !bot.guildOrder
    && !bot.marketOpen && !bot.dead
}

const available = item => item.count > 0 && !item.favorite && !item.damaged
const carded = item => item?.cards?.some(Boolean)

// A level-up changes which pieces can be worn. Only replace plain stand-ins, never
// sacrifice a card or a higher refine for an untested drop.
export function equipmentPlan(plan, inventory, items) {
  const job = jobOf(plan.job)
  const bag = [...inventory.values()]
  const spare = id => bag.find(item => item.id === id && !item.equipped && available(item))
  const goals = []
  // Keep a drop for the bot's final build even if it cannot wear it until a later level.
  const keep = new Set([magnifier, job.armor?.id, job.accLeft?.id, job.accRight?.id].filter(Boolean))
  const result = { goals, keep }
  for (const [id, , mask, , plannedCard] of buildInventory(plan, job)) {
    if (!slots.includes(mask) || !items.has(id)) continue
    const worn = bag.find(item => item.equipped === mask)
    const statCard = job.stats[0] > job.stats[4] ? cards.mantis : cards.zerom
    const preferred = plannedCard || (mask !== wear.armor ? statCard : undefined)
    keep.add(id)
    if (worn && !available(worn)) continue
    if (worn && (worn.refine || carded(worn))) keep.add(worn.id)
    // For a carded Clip, finish its replacement in the bag first. Otherwise the
    // bot can lose its casting protection between finding a Glove and a Phen Card.
    const upgradeClip = worn?.id === 2607 && (id === 2621 || id === 2624) && worn.cards?.[0] === preferred
    if (worn?.id !== id && !worn?.refine && (!carded(worn) || upgradeClip) && (items.get(id).requiredLevel ?? 0) <= levelOf(plan)) {
      const piece = spare(id)
      if (!piece) goals.push(id)
      else if (!piece.identified) {
        const lens = spare(magnifier)
        if (lens) result.action ??= { type: "identify", piece, lens }
        else result.needsLens = true
      } else if (upgradeClip && !carded(piece)) {
        keep.add(preferred)
        const card = spare(preferred)
        if (card) result.action ??= { type: "compound", piece, card, mask: 0 }
        else goals.push(preferred)
      } else if (!upgradeClip || piece.cards?.[0] === preferred) {
        result.action ??= { type: "equip", piece, mask }
      }
    }
    if (!worn || !worn.identified) continue
    if (mask === wear.armor && worn.refine < 4) {
      keep.add(elunium)
      if (spare(elunium)) result.refine = worn
      else goals.push(elunium)
    }
    if (!items.get(worn.id)?.slots || carded(worn) || !preferred) continue
    // Agav lives behind the Rachel Sanctuary quest. Pupa is a defensive alternative (+700 HP).
    const fallback = preferred === cards.agav ? 4003 : undefined
    if (fallback) keep.add(fallback)
    keep.add(preferred)
    const card = spare(preferred) ?? (fallback && spare(fallback))
    if (card) result.action ??= { type: "compound", piece: worn, card, mask }
    else goals.push(fallback ?? preferred)
  }
  return result
}

// The server's card result consumes one card, as in client/state.mjs. A rejected
// operation must leave the inventory untouched.
export function equipmentResult(inventory, event) {
  if (!event.ok) return
  if (event.type === "smithResult") {
    const item = inventory.get(event.index)
    if (item) item.refine = event.refine
    return
  }
  if (event.type === "itemIdentified") {
    const item = inventory.get(event.index)
    if (item) item.identified = true
    return
  }
  const card = inventory.get(event.cardIndex)
  const piece = inventory.get(event.equipIndex)
  if (!card || !piece) return
  const sockets = [...(piece.cards ?? [])]
  while (sockets.length < 4) sockets.push(0)
  const free = sockets.indexOf(0)
  if (free >= 0) sockets[free] = card.id
  piece.cards = sockets
  if (--card.count <= 0) inventory.delete(card.index)
}

export async function applyEquipment(bot, { type, piece, lens, card, mask }, allowed) {
  const { session, inventory } = bot
  const present = item => inventory.get(item.index) === item && available(item)
  const request = (name, send, matches = () => true) => {
    const reply = bot.until(event => event.type === name && matches(event), name, 3500).catch(() => undefined)
    send()
    return reply
  }
  const sameIndex = event => event.index === piece.index
  const equip = () => request("equipResult", () => session.equip(piece.index, mask), sameIndex)
  if (!allowed() || !present(piece)) return false
  if (type === "equip") return (await equip())?.ok
  if (type === "identify") {
    if (!present(lens)) return false
    const list = await request("identifyList", () => session.use(lens.index))
    if (!list?.indices.includes(piece.index) || !allowed() || !present(piece)) return false
    return (await request("itemIdentified", () => session.identifyItem(piece.index), sameIndex))?.ok
  }
  if (type !== "compound" || !present(card) || piece.equipped !== mask || carded(piece)) return false
  try {
    if (mask) {
      const removed = await request("unequipResult", () => session.unequip(piece.index), sameIndex)
      if (!removed?.ok || !present(card) || !allowed()) return false
    }
    const list = await request("cardTargets", () => session.cardTargets(card.index))
    if (!list?.indices.includes(piece.index) || !allowed() || !present(piece) || !present(card) || carded(piece)) return false
    const result = await request("cardCompounded", () => session.cardCompound(card.index, piece.index),
      event => event.equipIndex === piece.index && event.cardIndex === card.index)
    return result?.ok
  } finally {
    // Restore the original slot even when the server declines the card.
    const current = inventory.get(piece.index)
    if (mask && current?.id === piece.id && !current.equipped && !bot.dead && !bot.companion?.owner && !bot.companion?.pending
      && ![...inventory.values()].some(item => item.equipped === mask)) await equip()
  }
}

// rAthena npc/merchants/refine.txt caps normal armour's safe range at +4.
// Require the live quote as well, so a host with different rates cannot break a bot's gear.
export async function refineArmor(bot, piece, allowed) {
  const { session } = bot
  const wait = type => bot.until(event => event.type === type && event.index === piece.index, type, 3500).catch(() => undefined)
  try {
    if (!allowed() || piece.equipped !== wear.armor || !(piece.refine < 4)) return
    const quote = wait("smithMaterials")
    session.smithSelect(piece.index)
    const offer = (await quote)?.materials.find(entry => entry.id === elunium)
    if (offer?.chance !== 100 || offer.price < 0 || offer.price > bot.zeny || !allowed() || piece.refine >= 4) return
    const result = wait("smithResult")
    session.smithRefine(piece.index, elunium)
    await result
  } finally {
    session.smithClose()
  }
}
