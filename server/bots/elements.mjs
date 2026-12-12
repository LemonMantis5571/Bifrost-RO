// Bifrost bots share the host's Pre-Renewal monster and element tables across all sessions.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { parse } from "yaml"
import { consumables, skills, wear } from "./builds.mjs"
import { parseMobDb } from "./mvps.mjs"
import { equipmentIndex } from "./progression.mjs"

export async function loadCombatData(root, progression = false) {
  const dir = path.join(root, ".bifrost", "rathena", "db", "pre-re")
  try {
    const [monsters, attributes] = await Promise.all(["mob_db.yml", "attr_fix.yml"].map(name => readFile(path.join(dir, name), "utf8")))
    const drops = progression ? new Map() : undefined
    const stats = parseMobDb(monsters, undefined, drops)
    const equipment = progression ? await equipmentIndex(root, drops, stats) : undefined
    return { stats, equipment, rates: damageRates(stats, parse(attributes).Body) }
  } catch (error) {
    // Minimal hosts and test fixtures can lack one of the tables. Keep the usual rotations.
    if (error.code === "ENOENT") return {}
    throw error
  }
}

// attr_fix.yml is keyed first by defence level, then attacking element, then defending
// element. Missing multipliers are 100%. Share a single row for each defence type and level.
export function damageRates(stats, levels) {
  const rows = new Map()
  const rates = new Map()
  for (const [id, mob] of stats) {
    const key = mob.element + mob.elementLevel
    if (!rows.has(key)) {
      const level = levels.find(row => row.Level === mob.elementLevel)
      if (!level) continue
      const row = {}
      for (const [element, targets] of Object.entries(level)) {
        if (element !== "Level") row[element] = targets[mob.element] ?? 100
      }
      rows.set(key, row)
    }
    rates.set(id, rows.get(key))
  }
  return rates
}

// Attack elements from rAthena db/pre-re/skill_db.yml and item_db_etc.yml. Players in a
// battleground or siege can change armour, so a job id never tells us their element.
const elements = new Map([
  [skills.stormGust, "Water"], [skills.meteorStorm, "Fire"], [skills.lordOfVermilion, "Wind"],
  [skills.coldBolt, "Water"], [skills.fireBolt, "Fire"], [skills.lightningBolt, "Wind"],
  [skills.napalmVulcan, "Ghost"], [skills.jupitelThunder, "Wind"],
  [skills.heavensDrive, "Earth"], [skills.earthSpike, "Earth"],
])
const arrows = new Map([
  [consumables.arrow, "Neutral"], [consumables.silverArrow, "Holy"],
  [consumables.fireArrow, "Fire"], [consumables.immaterialArrow, "Ghost"],
])

export const ratesFor = (ctx, target) => target.player ? undefined : ctx.damageRates?.get(target.job)

/** Rank castable spells over the actual pack. Ties preserve the caller's rotation. */
export function bestSpell(ctx, targets, candidates) {
  let best, score = 0
  for (const skill of candidates) {
    const element = elements.get(skill)
    let total = 0
    for (const target of targets) total += ratesFor(ctx, target)?.[element] ?? 100
    if (total > score) {
      score = total
      best = skill
    }
  }
  return best
}

export function hasArrows(inventory) {
  for (const item of inventory.values()) if (item.count > 0 && arrows.has(item.id)) return true
  return false
}

/** Prefer the ordinary stack on ties to conserve special arrows. */
export function arrowFor(inventory, rates, preferred = consumables.arrow) {
  let best, score = 0
  for (const item of inventory.values()) {
    if (!(item.count > 0) || !arrows.has(item.id)) continue
    const value = rates[arrows.get(item.id)] ?? 100
    if (value > score || (value === score && value > 0 && item.id === preferred)) {
      score = value
      best = item
    }
  }
  if (best && !best.equipped) return { type: "equip", index: best.index, location: wear.arrow }
}
