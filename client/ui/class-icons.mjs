// Class figures and roles used by the Field Journal and Party windows.
import { gameIcon, interfaceFolder } from "./icons.mjs"

const JOBS = {
  "Novice": { icon: "star", role: "melee", id: 0 },
  "High Novice": { icon: "star", role: "melee", id: 4001 },
  "Super Novice": { icon: "star", role: "magic", id: 23 },
  "Swordman": { icon: "sword", role: "tank", id: 1 },
  "High Swordman": { icon: "sword", role: "tank", id: 4002 },
  "Knight": { icon: "sword", role: "tank", id: 7 },
  "Lord Knight": { icon: "sword", role: "tank", id: 4008 },
  "Crusader": { icon: "shield", role: "tank", id: 14 },
  "Paladin": { icon: "shield", role: "tank", id: 4015 },
  "Mage": { icon: "staff", role: "magic", id: 2 },
  "High Mage": { icon: "staff", role: "magic", id: 4003 },
  "Wizard": { icon: "staff", role: "magic", id: 9 },
  "High Wizard": { icon: "staff", role: "magic", id: 4010 },
  "Sage": { icon: "book", role: "magic", id: 16 },
  "Professor": { icon: "book", role: "support", id: 4017 },
  "Archer": { icon: "bow", role: "ranged", id: 3 },
  "High Archer": { icon: "bow", role: "ranged", id: 4004 },
  "Hunter": { icon: "bow", role: "ranged", id: 11 },
  "Sniper": { icon: "bow", role: "ranged", id: 4012 },
  "Bard": { icon: "note", role: "support", id: 19 },
  "Clown": { icon: "note", role: "support", id: 4020 },
  "Dancer": { icon: "note", role: "support", id: 20 },
  "Gypsy": { icon: "note", role: "support", id: 4021 },
  "Acolyte": { icon: "cross", role: "support", id: 4 },
  "High Acolyte": { icon: "cross", role: "support", id: 4005 },
  "Priest": { icon: "cross", role: "support", id: 8 },
  "High Priest": { icon: "cross", role: "support", id: 4009 },
  "Monk": { icon: "fist", role: "melee", id: 15 },
  "Champion": { icon: "fist", role: "melee", id: 4016 },
  "Merchant": { icon: "hammer", role: "melee", id: 5 },
  "High Merchant": { icon: "hammer", role: "melee", id: 4006 },
  "Blacksmith": { icon: "hammer", role: "melee", id: 10 },
  "Whitesmith": { icon: "hammer", role: "melee", id: 4011 },
  "Alchemist": { icon: "flask", role: "magic", id: 18 },
  "Creator": { icon: "flask", role: "magic", id: 4019 },
  "Thief": { icon: "daggers", role: "melee", id: 6 },
  "High Thief": { icon: "daggers", role: "melee", id: 4007 },
  "Assassin": { icon: "daggers", role: "melee", id: 12 },
  "Assassin Cross": { icon: "daggers", role: "melee", id: 4013 },
  "Rogue": { icon: "daggers", role: "melee", id: 17 },
  "Stalker": { icon: "daggers", role: "melee", id: 4018 },
  "Taekwon": { icon: "fist", role: "melee", id: 4046 },
  "Star Gladiator": { icon: "moon", role: "melee", id: 4047 },
  "Soul Linker": { icon: "moon", role: "support", id: 4049 },
  "Gunslinger": { icon: "gun", role: "ranged", id: 24 },
  "Ninja": { icon: "daggers", role: "magic", id: 25 },
}

export function jobMeta(jobName, archetype) {
  const entry = JOBS[jobName] ?? { icon: "star", role: archetype ?? "melee", id: 0 }
  return { ...entry, role: archetype ?? entry.role }
}

export function parseLevelBound(value) {
  if (value === "" || value === null || value === undefined) return undefined
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

export function matchesCompanionRole(bot, roleFilter) {
  if (!roleFilter || roleFilter === "all") return true
  if (roleFilter === "recruited") return Boolean(bot.companion)
  const role = jobMeta(bot.job, bot.archetype).role
  if (roleFilter === "dps") return role === "melee" || role === "ranged" || role === "magic"
  return role === roleFilter
}

// The guild filter's value for bots in no guild; any other value is a guild's name.
export const noGuild = "\u0000none"

/**
 * Filters and sorts companion roster entries by role chip, exact job, level range, text query, and sort mode.
 * @param {any[]} bots
 * @param {{ query?: string, role?: string, job?: string, guild?: string, minLevel?: any, maxLevel?: any, sort?: string }} [filters]
 */
export function filterCompanions(bots, { query = "", role = "all", job = "", guild = "", minLevel, maxLevel, sort = "level-desc" } = {}) {
  const text = query.trim().toLowerCase()
  const wantedJob = job.trim().toLowerCase()
  const minLv = parseLevelBound(minLevel)
  const maxLv = parseLevelBound(maxLevel)
  return bots
    .filter(bot => {
      if (!matchesCompanionRole(bot, role)) return false
      if (wantedJob && String(bot.job ?? "").toLowerCase() !== wantedJob) return false
      if (guild && (guild === noGuild ? Boolean(bot.guild) : bot.guild !== guild)) return false
      const lv = Number(bot.level ?? 0)
      if (minLv !== undefined && lv < minLv) return false
      if (maxLv !== undefined && lv > maxLv) return false
      if (text && !`${bot.name} ${bot.job} ${bot.map ?? ""} ${bot.guild ?? ""}`.toLowerCase().includes(text)) return false
      return true
    })
    .sort((a, b) => {
      const partyDiff = Number(Boolean(b.companion)) - Number(Boolean(a.companion))
      if (partyDiff) return partyDiff
      const favDiff = Number(Boolean(b.companion?.favorite)) - Number(Boolean(a.companion?.favorite))
      if (favDiff) return favDiff
      if (sort === "level-desc") return (Number(b.level ?? 0) - Number(a.level ?? 0)) || a.name.localeCompare(b.name)
      if (sort === "level-asc") return (Number(a.level ?? 0) - Number(b.level ?? 0)) || a.name.localeCompare(b.name)
      return a.name.localeCompare(b.name)
    })
}

// The GRF's collectible job figures use these filenames, including the spelling of Assassin Cross.
// Jobs without a figure use a familiar item or skill from their class family.
const figures = {
  4008: "lord_knight", 4009: "high_priest", 4010: "high_wizard", 4011: "white_smith",
  4012: "sniper", 4013: "assasin_cross", 4015: "paladin", 4016: "champion", 4017: "professor",
  4018: "stalker", 4019: "creator", 4020: "clowngypsy", 4021: "clowngypsy",
}

export function classIcon(assets, locale, jobName, size = 16) {
  const meta = jobMeta(jobName)
  const figure = figures[meta.id]
  const path = figure ? `data/texture/${interfaceFolder}/item/${figure}_figure.bmp` : undefined
  const canvas = gameIcon(assets, locale, meta.icon, "class-icon", path)
  canvas.style.width = canvas.style.height = `${size}px`
  return canvas
}
