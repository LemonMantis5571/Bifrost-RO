// Crisp SVG class emblems, role categories, and fallback job IDs for Pre-Renewal Ragnarok Online classes.
const SVG_NS = "http://www.w3.org/2000/svg"

// Compact 16x16 vector silhouettes per class family, rendered in currentColor so theme palettes style them cleanly.
const SHAPES = {
  sword: "M12.8 2.2 13.8 3.2 7.4 9.6 8.8 11 7.8 12 6.2 10.4 4.1 12.5 3.1 11.5 5.2 9.4 3.6 7.8 4.6 6.8 6 8.2Z",
  shield: "M8 1.8 13 3.6v4c0 3.3-2.1 5.6-5 6.8-2.9-1.2-5-3.5-5-6.8v-4L8 1.8Zm0 2.1L5 5v2.6c0 2.2 1.3 3.8 3 4.7 1.7-.9 3-2.5 3-4.7V5L8 3.9Z",
  cross: "M6.5 2h3v4.5H14v3H9.5V14h-3V9.5H2v-3h4.5V2Z",
  fist: "M4.5 6.5V4.5a1 1 0 0 1 2 0V6h.5V3.8a1 1 0 0 1 2 0V6h.5V4.2a1 1 0 0 1 2 0V6.5h.3a1 1 0 0 1 1 1v2.6c0 2.1-1.6 3.7-3.8 3.7H7.2c-2 0-3.7-1.6-3.7-3.6V7.5a1 1 0 0 1 1-1Z",
  bow: "M10.5 2c2.2 1.7 3.5 4 3.5 6s-1.3 4.3-3.5 6l-1.1-1.1c1.7-1.3 2.8-3.1 2.8-4.9S11.1 4.4 9.4 3.1L10.5 2ZM9.8 3.4l-6.6 9.2 1.1.8 6.6-9.2-1.1-.8ZM2.5 8.5l8-4.2-.8 2.7 2.8 1-8 4.2.8-2.7-2.8-1Z",
  note: "M11.5 2.2v7.6a2.3 2.3 0 1 1-1.4-2.1V5.3L6.2 6.4v5a2.3 2.3 0 1 1-1.4-2.1V4.2l6.7-2Z",
  staff: "M8 1.6 9.4 4.4 12.4 5 10.1 7.1 10.7 10 8 8.5 5.3 10 5.9 7.1 3.6 5 6.6 4.4 8 1.6ZM7.2 9.4h1.6V14.5H7.2V9.4Z",
  book: "M3 3h4.2c1.1 0 1.8.4 2.3 1 .5-.6 1.2-1 2.3-1H13v9.8H9.8c-.9 0-1.5.3-1.8.8-.3-.5-.9-.8-1.8-.8H3V3Zm1.4 1.4v7h1.8c.7 0 1.3.2 1.8.6V5c-.4-.4-1-.6-1.8-.6H4.4Zm7.2 0H9.8c-.8 0-1.4.2-1.8.6v7c.5-.4 1.1-.6 1.8-.6h1.8v-7Z",
  daggers: "M3.2 2.4 8.5 7.7 7.1 9.1 1.8 3.8l1.4-1.4Zm9.6 0 1.4 1.4-8.8 8.8-1.4-1.4 8.8-8.8Zm-3.6 6.7 4.4 4.4-1.4 1.4-4.4-4.4 1.4-1.4Z",
  hammer: "M4.5 2.8h6.2l2.3 2.3-1.8 1.8-1-.9-1.4 1.4 4.2 4.2-1.5 1.5-4.2-4.2-2.6 2.6-1.5-1.5 2.6-2.6-2-2 1.7-1.7-.9-.9Z",
  flask: "M6 2h4v1.4H9.2v2.4l3.6 5.6A1.8 1.8 0 0 1 11.3 14H4.7a1.8 1.8 0 0 1-1.5-2.6l3.6-5.6V3.4H6V2Zm1.4 4.3-2.5 3.9h6.2l-2.5-3.9H7.4Z",
  star: "M8 1.8 9.8 5.6 14 6.2 11 9.1 11.7 13.3 8 11.3 4.3 13.3 5 9.1 2 6.2 6.2 5.6 8 1.8Z",
  moon: "M10.8 2.5a5.8 5.8 0 1 0 2.7 10.4 4.8 4.8 0 0 1-5.8-7.4 4.7 4.7 0 0 1 3.1-3Z",
  gun: "M2.5 5.2h9.8l1.2 1.2v1.8h-3.2l-.7 1.3H7.4L6.3 13H4l1.1-4.3H2.5V5.2Z",
}

// Job metadata: icon silhouette, role tone for color coding, and Pre-Renewal rAthena numeric job id.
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

/** Filters and sorts companion roster entries by role chip, exact job, level range, text query, and sort mode. */
export function filterCompanions(bots, { query = "", role = "all", job = "", minLevel, maxLevel, sort = "level-desc" } = {}) {
  const text = query.trim().toLowerCase()
  const wantedJob = job.trim().toLowerCase()
  const minLv = parseLevelBound(minLevel)
  const maxLv = parseLevelBound(maxLevel)
  return bots
    .filter(bot => {
      if (!matchesCompanionRole(bot, role)) return false
      if (wantedJob && String(bot.job ?? "").toLowerCase() !== wantedJob) return false
      const lv = Number(bot.level ?? 0)
      if (minLv !== undefined && lv < minLv) return false
      if (maxLv !== undefined && lv > maxLv) return false
      if (text && !`${bot.name} ${bot.job} ${bot.map ?? ""}`.toLowerCase().includes(text)) return false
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

/** Creates an inline SVG class emblem element for a job name. */
export function classIcon(jobName, { size = 14 } = {}) {
  const meta = jobMeta(jobName)
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("width", String(size))
  svg.setAttribute("height", String(size))
  svg.setAttribute("aria-hidden", "true")
  svg.classList.add("class-icon", `role-${meta.role}`)
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("fill", "currentColor")
  path.setAttribute("d", SHAPES[meta.icon] ?? SHAPES.star)
  svg.append(path)
  return svg
}
