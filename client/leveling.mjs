// Bifrost's leveling help, which a host turns on in the admin page: the "Where to Level" guide and Rested EXP.
//
// Bifrost's own server script (rathena/npc/bifrost_leveling.txt) answers a whisper of "status" to
// "npc:BifrostLeveling", and tells again after every kill while a character is rested, in a line the client
// reads and does not show in chat:
//
//   bifrost:leveling guide=<0|1> rested=<pool>/<cap>     rested=off when the host has Rested EXP off
//
// The guide's data (leveling.json, server/locale/leveling.mjs) lists every field and dungeon with its monsters;
// rankSpots picks the places that suit a character's level.

export const levelingQuestion = { to: "npc:BifrostLeveling", text: "status" }
const prefix = "bifrost:leveling"

/** `{ guide, rested }` from a `bifrost:leveling` line (rested: { pool, cap } or undefined), or undefined. */
export function parseLeveling(text) {
  const words = String(text).trim().split(/ +/)
  if (words[0] !== prefix) return undefined
  const fields = Object.fromEntries(words.slice(1).map(word => word.split("=")))
  const rested = /^(\d+)\/(\d+)$/.exec(fields.rested ?? "")
  return {
    guide: fields.guide === "1",
    rested: rested ? { pool: Number(rested[1]), cap: Number(rested[2]) } : undefined,
  }
}

// The Pre-Renewal attribute table (rAthena db/pre-re/attr_fix.yml): the element that hurts each element most at
// level 1. Neutral, Poison and Ghost have no single answer a new player can act on, so they get no tip.
const weakTo = Object.freeze({
  Water: "Wind", Earth: "Fire", Fire: "Water", Wind: "Earth", Holy: "Shadow", Dark: "Holy", Undead: "Holy",
})

/** The element as the game's English client names it (rAthena's "Dark" is "Shadow" there). */
export const elementName = element => (element === "Dark" ? "Shadow" : element)

/** The element that hurts monsters of `element` most, or undefined. */
export const weaknessOf = element => weakTo[element]

/** The race as the game's English client writes it. */
export const raceName = race => ({ Demihuman: "Demi-Human", Demon: "Demon", Brute: "Brute" })[race] ?? race

// Places players have levelled at for as long as the game has run, given a little more weight than the numbers
// alone would: Porings, the Payon and Orc caves, Byalan, the Clock Tower, Glast Heim, the Sphinx, the Abbey.
const classics = new Set([
  "prt_fild08", "pay_fild01", "pay_dun00", "pay_dun01", "anthell01", "orcsdun01", "iz_dun01", "iz_dun02", "moc_fild16",
  "pay_dun02", "gef_fild06", "mjolnir_02", "c_tower1", "c_tower2", "alde_dun02", "gl_knt01", "gl_church", "gl_prison",
  "in_sphinx4", "abbey02", "ein_dun01", "ra_san03", "thor_v01",
])

/**
 * The monster levels a character of `level` should hunt: some above it, and further below the higher it is.
 * Pre-Renewal gives a kill's full EXP whatever the levels (no level-gap penalty), and few monsters outside the
 * bosses are above level 90, so a level 99 hunts what a level 85 does.
 */
export function targetLevels(level) {
  const below = level < 30 ? 5 : level < 60 ? 8 : 15
  return { from: Math.max(1, level - below), to: level + (level < 20 ? 4 : 7) }
}

/**
 * The places that suit a character of `level`, best first. A place is worth more for each monster of the right
 * level it holds and for how much EXP that monster gives for the health it takes to bring down; a place where
 * most monsters are of other levels counts for less, and one where stronger monsters attack on sight is marked
 * dangerous and pushed down, and a long way from Prontera counts against a place too: a new player is better
 * off two maps from town than eight. `kind` keeps only fields or only dungeons.
 * @param {any} data
 * @param {number} level
 * @param {{ kind?: string, limit?: number, band?: { from: number, to: number } }} [options]
 */
export function rankSpots(data, level, { kind, limit = 10, band = targetLevels(level) } = {}) {
  const ranked = []
  for (const spot of data?.spots ?? []) {
    if (kind && spot.kind !== kind) continue
    let total = 0
    let fitting = 0
    let worth = 0
    let threats = 0
    const targets = []
    for (const [id, count] of spot.monsters) {
      const monster = data.monsters[id]
      if (!monster) continue
      total += count
      if (monster.aggressive && monster.level >= level + 4) threats += count
      if (monster.level < band.from || monster.level > band.to) continue
      fitting += count
      // A monster that falls in a hit or two is as slow to farm as its attack speed allows, not as its health
      // says: below a floor that grows with the character's level, health counts as the floor.
      worth += count * (monster.baseExp / Math.max(monster.hp, level * 40, 1))
      targets.push({ id, count, ...monster })
    }
    if (!fitting) continue
    const dangerous = threats / total > 0.15
    let score = worth * Math.sqrt(fitting / total)
    if (dangerous) score *= 0.5
    if (classics.has(spot.map)) score *= 1.3
    score /= 1 + Math.max(0, (spot.route?.length ?? 0) - 1) * 0.2
    targets.sort((a, b) => b.count - a.count)
    ranked.push({ ...spot, score, targets, dangerous, passive: targets.every(monster => !monster.aggressive) })
  }
  ranked.sort((a, b) => b.score - a.score)
  // Too few places for so high a level: look ten levels further down, as long as there is further down.
  if (ranked.length < 3 && band.from > 1) return rankSpots(data, level, { kind, limit, band: { from: Math.max(1, band.from - 10), to: band.to } })
  return ranked.slice(0, limit)
}

/** The element most of a place's target monsters share, and what hurts it; undefined when there is no tip. */
export function elementTip(spot) {
  const counts = new Map()
  let total = 0
  for (const monster of spot.targets) {
    counts.set(monster.element, (counts.get(monster.element) ?? 0) + monster.count)
    total += monster.count
  }
  const [element, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
  const weakness = weaknessOf(element)
  return weakness && count / total >= 0.5 ? { element: elementName(element), weakness } : undefined
}

/**
 * The way from Prontera as the guide words it: a run of maps of the same name (three Geffen Fields in a row) is
 * one step with a count, [{ by, name, count }].
 */
export function routeSteps(route, nameOf) {
  const steps = []
  for (const hop of route ?? []) {
    const name = nameOf(hop.to)
    const last = steps.at(-1)
    if (last && hop.by === "walk" && last.by === "walk" && last.name === name) last.count++
    else steps.push({ by: hop.by, name, count: 1 })
  }
  return steps
}

/** Rested EXP as the bar shows it: the share of the level the rested EXP reaches past the current EXP. */
export function restedShare(baseExp, nextBaseExp, pool) {
  if (!(nextBaseExp > 0) || !(pool > 0)) return 0
  return Math.max(0, Math.min(1, (baseExp + pool) / nextBaseExp) - Math.min(1, baseExp / nextBaseExp))
}
