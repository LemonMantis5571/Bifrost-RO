// Skills: names and numbers come from rAthena (db/pre-re/skill_db.yml, skill_tree.yml); the flavour text
// comes from the English client table data/skilldesctable.txt when it has an entry, and every skill also
// gets generated lines (cost, cast time, range, ...) that describe what this server really does.
import { jobRows } from "./jobs-data.mjs"
import { describeLevels, listOf, perLevel, plainText, seconds, stripColors, titleCase } from "./util.mjs"

const iconFolder = "유저인터페이스/item/"

const targetNames = { attack: "Enemy", ground: "Ground", self: "Self", support: "Ally", trap: "Trap" }

const weaponNames = {
  Fist: "Bare Fist", Dagger: "Dagger", "1hSword": "One-handed Sword", "2hSword": "Two-handed Sword",
  "1hSpear": "One-handed Spear", "2hSpear": "Two-handed Spear", "1hAxe": "One-handed Axe", "2hAxe": "Two-handed Axe",
  Mace: "Mace", "2hMace": "Two-handed Mace", Staff: "Staff", "2hStaff": "Two-handed Staff", Bow: "Bow",
  Knuckle: "Knuckle", Musical: "Musical Instrument", Whip: "Whip", Book: "Book", Katar: "Katar",
  Revolver: "Revolver", Rifle: "Rifle", Gatling: "Gatling Gun", Shotgun: "Shotgun", Grenade: "Grenade Launcher",
  Huuma: "Fuuma Shuriken",
}

const stateNames = {
  Cart: "Pushcart equipped", Riding: "Riding a Peco Peco", Falcon: "Falcon", Mado: "Mado Gear equipped",
  Wug: "Warg", Ridingwug: "Riding a Warg", Ridingdragon: "Riding a Dragon", Shield: "Shield equipped",
  Water: "Standing in water", Recover_Weight_Rate: "Weight below 50%", Move_Enable: "Able to move",
  Elementalspirit: "Elemental Spirit summoned", Elementalspirit2: "Elemental Spirit summoned",
  Moonstance: "Lunar Stance", Starstance: "Stellar Stance", Universestance: "Universal Stance", Sunstance: "Solar Stance",
  Explosionspirits: "Explosion Spirits active", Hiding: "Hiding", Cloaking: "Cloaking", Sit: "Sitting", Dancing: "Performing",
}

const ammoNames = {
  Arrow: "Arrow", Dagger: "Throwing Dagger", Bullet: "Bullet", Shell: "Shell", Grenade: "Grenade",
  Shuriken: "Shuriken", Kunai: "Kunai", Cannonball: "Cannon Ball", Throwweapon: "Throwing Weapon",
}

/** Display text for rAthena's TargetType, element and similar enumerations. */
const elementName = value => (value === "Weapon" ? "The weapon's element" : value === "Endowed" ? "The endowed element" : value === "Random" ? "Random" : titleCase(value))

/**
 * Reads data/skilldesctable.txt: blocks of `AEGIS_NAME#`, a display name line, description lines, then a
 * lone `#`. Text is hard wrapped for the old 25 column window and carries `^RRGGBB` colour codes. The
 * result unwraps it into plain lines.
 */
export function parseSkillDescriptions(text) {
  const result = new Map()
  const lines = text.split(/\r?\n/)
  let current = null
  for (const line of lines) {
    const header = /^([A-Za-z0-9_]+)#\s*$/.exec(line)
    if (!current && header) {
      current = { aegis: header[1], raw: [] }
      continue
    }
    if (current && line.trim() === "#") {
      if (current.raw.length) result.set(current.aegis.toUpperCase(), unwrapDescription(current.raw))
      current = null
      continue
    }
    if (current) current.raw.push(line)
  }
  return result
}

function unwrapDescription(rawLines) {
  const [nameLine, ...body] = rawLines
  const logical = []
  let open = null
  let lastClosed = null
  const finished = entry => /[.!?:)"']$/.test(stripColors(entry.text).trim())
  for (const raw of body) {
    const text = raw.replace(/\s+$/, "")
    if (!text.trim()) continue
    if (/^[\s_=-]+$/.test(stripColors(text))) {
      // A rule of underscores separates paragraphs.
      open = null
      lastClosed = null
      continue
    }
    const startsLabel = /^\s*(\[Lv ?\d+\]|[A-Z][A-Za-z' ]{1,30}:)/.test(stripColors(text))
    const startsColour = /^\^(?!000000)[0-9a-fA-F]{6}/.test(text)
    if (!open && !startsLabel && lastClosed && !finished(lastClosed)) {
      // A sentence that was closed early ("Enables the use of" / "Basic Interface Skills.") continues.
      open = lastClosed
      open.text += ` ${text.trim()}`
    } else if (!open || startsLabel) {
      open = { text: text.trim() }
      logical.push(open)
    } else {
      const glue = startsColour && !/[.:!?]$/.test(stripColors(open.text)) ? ". " : " "
      open.text += glue + text.trim()
    }
    if (/\^000000\s*$/.test(text)) {
      lastClosed = open
      open = null
    }
  }
  const lines = logical
    .map(entry => plainText(stripColors(entry.text)).replace(/''/g, '"').replace(/\s+/g, " ").trim())
    .map(line => line.replace(/^\[Lv ?(\d+)\]:?\s*/, "Lv. $1: ").replace(/^Description:\s*/i, ""))
    .filter(line => line && !/^[_\-=\s]+$/.test(line))
  return { name: plainText(nameLine ?? "").trim(), lines }
}

function levelsOf(skill, field, key) {
  return perLevel(skill[field], skill.MaxLevel, key)
}

const cells = count => `${count} ${count === 1 ? "cell" : "cells"}`
const article = word => (/^[aeiou]/i.test(word) ? "an" : "a")

function rangeText(skill) {
  const levels = levelsOf(skill, "Range", "Size")
  if (!levels) return null
  const values = [...levels.values()]
  if (values.every(value => value === 0)) return null
  // Negative ranges follow the equipped weapon in rAthena.
  return describeLevels(levels, value => (value < 0 ? "Weapon range" : cells(value)))
}

/** The kind of a skill as the UI groups it: passive, offensive or supportive. */
export function skillKind(skill) {
  const target = (skill.TargetType ?? "Passive").toLowerCase()
  const damage = skill.DamageFlags ?? {}
  if (target === "passive") return "passive"
  if (damage.NoDamage) return "supportive"
  if (target === "attack" || target === "ground" || target === "trap") return "offensive"
  // Self and ally skills only deal damage when the database says they hit an area.
  return damage.Splash || damage.SplashSplit ? "offensive" : "supportive"
}

/** rAthena's Description is the English name; a few skills only carry their identifier there. */
export function skillDisplayName(entry) {
  const text = plainText(String(entry.Description ?? "")).trim()
  // A few descriptions, the mercenary skills' among them, join their words with underscores (Double_Strafe).
  if (text && !/^[A-Z0-9_]+$/.test(text)) return text.replaceAll("_", " ")
  return titleCase(String(entry.Name).replace(/^[A-Z]{2,4}_/, ""))
}

function costLine(label, levels, unit = "") {
  if (!levels) return null
  if ([...levels.values()].every(value => !value)) return null
  const text = describeLevels(levels, value => `${value}${unit}`)
  return text ? `${label}: ${text}` : null
}

function itemCosts(requires, itemNames, maxLevel) {
  const raw = requires?.ItemCost
  if (!raw) return null
  const entries = Array.isArray(raw) ? raw : [raw]
  const byLevel = new Map()
  const names = []
  for (const entry of entries) {
    const label = itemNames.get(entry.Item) ?? titleCase(String(entry.Item ?? ""))
    const amount = entry.Amount ?? 1
    if (entry.Level) byLevel.set(Number(entry.Level), `${amount} x ${label}`)
    else names.push(`${amount} x ${label}`)
  }
  if (byLevel.size) {
    const levels = new Map()
    for (let level = 1; level <= maxLevel; level++) levels.set(level, byLevel.get(level) ?? names.join(", ") ?? "None")
    return `Item Cost: ${describeLevels(levels)}`
  }
  return names.length ? `Item Cost: ${names.join(", ")}` : null
}

/** Lines describing what the server does for the skill, derived from skill_db.yml. */
export function describeMechanics(skill, { itemNames, requirements, hasLabel }) {
  const lines = []
  const target = (skill.TargetType ?? "Passive").toLowerCase()
  const flags = skill.Flags ?? {}
  const damage = skill.DamageFlags ?? {}
  const passive = target === "passive"
  const req = skill.Requires ?? {}
  const kind = skillKind(skill)

  lines.push(`Max Level: ${skill.MaxLevel}`)
  if (!hasLabel("form")) lines.push(`Skill Form: ${kind === "passive" ? "Passive" : kind === "supportive" ? "Supportive" : "Offensive"}`)
  if (!passive && !hasLabel("target") && targetNames[target]) lines.push(`Target: ${targetNames[target]}`)
  if (!passive && skill.Type && skill.Type !== "None" && !hasLabel("type")) {
    lines.push(`Damage Type: ${skill.Type === "Weapon" ? "Physical" : skill.Type === "Magic" ? "Magical" : "Miscellaneous"}`)
  }
  if (skill.Element && !hasLabel("property")) {
    const elements = perLevel(skill.Element, skill.MaxLevel, "Element")
    if (elements && !(new Set(elements.values()).size === 1 && elements.get(1) === "Neutral" && damage.NoDamage)) {
      lines.push(`Element: ${describeLevels(elements, elementName)}`)
    }
  }
  const range = rangeText(skill)
  if (range) lines.push(`Range: ${range}`)
  const area = levelsOf(skill, "SplashArea", "Area")
  if (area && [...area.values()].some(value => value > 0)) {
    lines.push(`Area of Effect: ${describeLevels(area, value => `${value * 2 + 1}x${value * 2 + 1} cells`)}`)
  }
  const hits = levelsOf(skill, "HitCount", "Count")
  if (hits && [...hits.values()].some(value => value > 1)) lines.push(`Hits: ${describeLevels(hits)}`)
  const knockback = levelsOf(skill, "Knockback", "Amount")
  if (knockback && [...knockback.values()].some(value => value > 0)) lines.push(`Knockback: ${describeLevels(knockback, cells)}`)

  const sp = costLine("SP Cost", perLevel(req.SpCost, skill.MaxLevel, "Amount"))
  if (sp) lines.push(sp)
  const hp = costLine("HP Cost", perLevel(req.HpCost, skill.MaxLevel, "Amount"))
  if (hp) lines.push(hp)
  const hpRate = costLine("HP Cost", perLevel(req.HpRateCost, skill.MaxLevel, "Amount"), "% of HP")
  if (hpRate) lines.push(hpRate)
  const spRate = costLine("SP Cost", perLevel(req.SpRateCost, skill.MaxLevel, "Amount"), "% of SP")
  if (spRate) lines.push(spRate)
  const zeny = costLine("Zeny Cost", perLevel(req.ZenyCost, skill.MaxLevel, "Amount"))
  if (zeny) lines.push(zeny)
  const spheres = costLine("Spirit Spheres", perLevel(req.SpiritSphereCost, skill.MaxLevel, "Amount"))
  if (spheres) lines.push(spheres)
  const ap = costLine("AP Cost", perLevel(req.ApCost, skill.MaxLevel, "Amount"))
  if (ap) lines.push(ap)
  const item = itemCosts(req, itemNames, skill.MaxLevel)
  if (item) lines.push(item)
  if (req.Ammo) {
    const kinds = Object.keys(req.Ammo).filter(key => req.Ammo[key]).map(key => ammoNames[key] ?? titleCase(key))
    const amount = perLevel(req.AmmoAmount, skill.MaxLevel, "Amount")
    if (kinds.length) lines.push(`Ammunition: ${amount ? `${describeLevels(amount)} x ` : ""}${listOf(kinds)}`)
  }

  const cast = levelsOf(skill, "CastTime", "Time")
  const fixed = levelsOf(skill, "FixedCastTime", "Time")
  const hasFixed = Boolean(fixed && [...fixed.values()].some(Boolean))
  if (cast && [...cast.values()].some(Boolean)) lines.push(`${hasFixed ? "Variable " : ""}Cast Time: ${describeLevels(cast, seconds)}`)
  if (hasFixed) lines.push(`Fixed Cast Time: ${describeLevels(fixed, seconds)}`)
  const delay = levelsOf(skill, "AfterCastActDelay", "Time")
  if (delay && [...delay.values()].some(Boolean)) lines.push(`After-cast Delay: ${describeLevels(delay, seconds)}`)
  const walk = levelsOf(skill, "AfterCastWalkDelay", "Time")
  if (walk && [...walk.values()].some(Boolean)) lines.push(`After-cast Walk Delay: ${describeLevels(walk, seconds)}`)
  const cooldown = levelsOf(skill, "Cooldown", "Time")
  if (cooldown && [...cooldown.values()].some(Boolean)) lines.push(`Cooldown: ${describeLevels(cooldown, seconds)}`)
  const duration = levelsOf(skill, "Duration1", "Time")
  if (duration && [...duration.values()].some(Boolean)) lines.push(`Duration: ${describeLevels(duration, seconds)}`)
  const active = levelsOf(skill, "ActiveInstance", "Max")
  if (active && [...active.values()].some(Boolean)) lines.push(`Maximum Active: ${describeLevels(active)}`)

  if (req.Weapon) {
    const weapons = Object.keys(req.Weapon).filter(key => req.Weapon[key])
    if (weapons.length && weapons.length < 18) lines.push(`Weapon: ${listOf(weapons.map(key => weaponNames[key] ?? titleCase(key)))}`)
  }
  if (req.State) lines.push(`Requires: ${stateNames[req.State] ?? titleCase(req.State)}`)
  if (req.Equipment) {
    const gear = Object.keys(req.Equipment).map(key => itemNames.get(key) ?? titleCase(key))
    if (gear.length) lines.push(`Requires equipment: ${listOf(gear)}`)
  }
  if (flags.Toggleable) lines.push("This skill can be toggled on and off.")
  if (flags.PartyOnly) lines.push("Affects party members only.")
  if (flags.GuildOnly) lines.push("Affects guild members only.")
  if (flags.IsQuest) lines.push("Learned through a quest.")
  for (const need of requirements) lines.push(`Requires ${need.name} Lv. ${need.level}`)
  return lines
}

const labelPatterns = { form: /Skill Form:/i, target: /(^|\s)Target:/i, property: /Property:/i, type: /^Type:/i }

/**
 * Builds skills.json content.
 * @returns {Promise<{ skills: any, byAegis: Map<string, any>, idByAegis: Map<string, number>, nameByAegis: Map<string, string> }>}
 */
export async function buildSkills({ database, skillTree, descriptions, itemNames, assets, log }) {
  const skills = {}
  const byAegis = new Map()
  const idByAegis = new Map(database.map(entry => [entry.Name, entry.Id]))
  const nameByAegis = new Map(database.map(entry => [entry.Name, skillDisplayName(entry)]))

  // The prerequisite text prefers the job that shows the skill first, which is the lowest job id.
  const prerequisiteByAegis = new Map()
  for (const job of skillTree.order) {
    for (const [aegis, node] of job.skills) {
      if (prerequisiteByAegis.has(aegis)) continue
      prerequisiteByAegis.set(aegis, [...node.requires].map(([name, level]) => ({ name: nameByAegis.get(name) ?? titleCase(name), level })))
    }
  }

  let withClientText = 0
  let withIcon = 0
  let noIconChecked = 0
  for (const entry of database) {
    const aegis = entry.Name
    const display = nameByAegis.get(aegis)
    const target = (entry.TargetType ?? "Passive").toLowerCase()
    const kind = skillKind(entry)

    const client = descriptions.get(aegis.toUpperCase())
    const text = client?.lines ?? []
    const joined = text.join("\n")
    const hasLabel = name => labelPatterns[name].test(joined)
    const details = describeMechanics(entry, { itemNames, requirements: prerequisiteByAegis.get(aegis) ?? [], hasLabel })
    if (client) withClientText++
    const intro = client ? [] : [generatedIntro(entry, display, kind)]
    const description = [...text, ...(text.length ? [""] : []), ...intro, ...details].map(line => plainText(line))

    let icon = `${iconFolder}${aegis.toLowerCase()}.bmp`
    noIconChecked++
    if (assets && !assets.hasAsset(`data/texture/${icon}`)) icon = null
    else withIcon++

    const record = {
      id: entry.Id,
      aegis,
      name: display,
      maxLevel: entry.MaxLevel,
      kind,
      target,
      description,
      icon,
    }
    // A skill that a quest gives costs no skill point, and the server leaves it out when it counts them.
    if (entry.Flags?.IsQuest || (entry.Flags?.IsWedding && !entry.Flags?.IsSpirit)) record.free = true
    // A physical skill (Type: Weapon in rAthena's skill_db) lands with the weapon, so the client plays the weapon's
    // hit sound for it as for a plain blow (client/render/scene.mjs).
    if (entry.Type === "Weapon") record.physical = true
    const area = skillArea(entry)
    if (area !== undefined) record.area = area
    skills[String(entry.Id)] = record
    byAegis.set(aegis, record)
  }
  log?.(`Skills: ${database.length} entries, ${withClientText} with client text, ${withIcon}/${noIconChecked} with icons`)
  return { skills, byAegis, idByAegis, nameByAegis }
}

// How far a skill reaches from the spot it is used on, in cells, in every direction: one number when it
// is the same at every level, otherwise a list with one for each level. Undefined for a skill that
// reaches the spot alone.
//
// The server's table gives it in two ways. A skill that strikes around a point has a splash area. A skill
// that lays something on the ground lays its pieces out in a square (its layout) and each piece reaches
// a little further (its range); a layout below zero is a shape of its own, a wall or a line, and is not
// counted.
export function skillArea(entry) {
  const byLevel = (value, key) => {
    if (value === undefined || value === null) return () => 0
    if (typeof value === "number") return () => value
    const levels = new Map(value.map(item => [item.Level, item[key]]))
    return level => levels.get(level) ?? 0
  }
  const splash = byLevel(entry.SplashArea, "Area")
  const layout = byLevel(entry.Unit?.Layout, "Size")
  const range = byLevel(entry.Unit?.Range, "Size")
  const reach = []
  for (let level = 1; level <= (entry.MaxLevel ?? 1); level++) {
    const laid = layout(level) < 0 ? 0 : layout(level) + Math.max(0, range(level))
    reach.push(Math.max(0, splash(level), laid))
  }
  if (reach.every(cells => cells === 0)) return undefined
  return reach.every(cells => cells === reach[0]) ? reach[0] : reach
}

function generatedIntro(skill, name, kind) {
  const target = (skill.TargetType ?? "Passive").toLowerCase()
  const type = skill.Type === "Magic" ? "magic" : skill.Type === "Weapon" ? "physical" : "utility"
  if (kind === "passive") return `${name} is a passive skill that works as soon as it is learned.`
  const aim = target === "attack" ? "targets an enemy" : target === "ground" ? "is cast on a spot on the ground" : target === "self" ? "is used on the caster" : target === "support" ? "is used on a character" : "is placed on the ground as a trap"
  const word = kind === "offensive" ? "offensive" : "supportive"
  return `${name} is ${article(word)} ${word} ${type} skill that ${aim}.`
}

/**
 * Resolves rAthena's skill_tree.yml into one flat skill list per job.
 * Inheritance copies the skills listed in the Tree of each named job (excluding those marked Exclude),
 * then the job's own entries add to or override them; MaxLevel 0 removes a skill.
 */
export function resolveSkillTree(body, idByAegis, nameByAegis) {
  const own = new Map(body.map(job => [job.Job, job]))
  const jobIds = new Map(jobRows.filter(row => row[1]).map(row => [row[1], row[0]]))
  const jobNames = new Map(jobRows.filter(row => row[1]).map(row => [row[1], row[2]]))
  const resolved = new Map()
  const order = []

  for (const job of body) {
    const skills = new Map()
    for (const parentName of Object.keys(job.Inherit ?? {})) {
      if (!job.Inherit[parentName]) continue
      for (const node of own.get(parentName)?.Tree ?? []) {
        if (node.Exclude || !(node.MaxLevel > 0)) continue
        skills.set(node.Name, { aegis: node.Name, maxLevel: node.MaxLevel, requires: new Map(), baseLevel: node.BaseLevel ?? 0, jobLevel: node.JobLevel ?? 0, from: parentName })
        for (const need of node.Requires ?? []) if (need.Level > 0) skills.get(node.Name).requires.set(need.Name, need.Level)
      }
    }
    for (const node of job.Tree ?? []) {
      const existing = skills.get(node.Name)
      if (node.MaxLevel === 0) {
        skills.delete(node.Name)
        continue
      }
      const target = existing ?? { aegis: node.Name, maxLevel: node.MaxLevel ?? 0, requires: new Map(), baseLevel: 0, jobLevel: 0, from: null }
      if (node.MaxLevel !== undefined) target.maxLevel = node.MaxLevel
      if (node.BaseLevel !== undefined) target.baseLevel = node.BaseLevel
      if (node.JobLevel !== undefined) target.jobLevel = node.JobLevel
      for (const need of node.Requires ?? []) {
        if (need.Level > 0) target.requires.set(need.Name, need.Level)
        else target.requires.delete(need.Name)
      }
      target.from = null
      skills.set(node.Name, target)
    }
    const entry = { key: job.Job, id: jobIds.get(job.Job), name: jobNames.get(job.Job) ?? titleCase(job.Job), skills }
    resolved.set(job.Job, entry)
    order.push(entry)
  }
  order.sort((a, b) => (a.id ?? 1e9) - (b.id ?? 1e9))
  return { order, resolved, idByAegis, nameByAegis }
}

/** skilltree.json: per job id, the skills the job can learn. */
export function buildSkillTreeJson(tree, { slots }) {
  const jobs = {}
  for (const job of tree.order) {
    if (job.id === undefined) continue
    const list = []
    for (const [aegis, node] of job.skills) {
      const id = tree.idByAegis.get(aegis)
      if (id === undefined) continue
      const entry = {
        id,
        aegis,
        maxLevel: node.maxLevel,
        requires: [...node.requires].map(([name, level]) => ({ id: tree.idByAegis.get(name), aegis: name, level })).filter(need => need.id !== undefined),
      }
      if (node.baseLevel) entry.baseLevel = node.baseLevel
      if (node.jobLevel) entry.jobLevel = node.jobLevel
      if (node.from) entry.inheritedFrom = node.from
      const slot = slots?.get(job.id)?.get(aegis)
      if (slot !== undefined) entry.slot = slot
      list.push(entry)
    }
    jobs[String(job.id)] = { id: job.id, key: job.key, name: job.name, skills: list }
  }
  return jobs
}
