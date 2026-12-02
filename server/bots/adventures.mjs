// Bifrost bots' first chapters of native Pre-Renewal stories. Requirements and menu wording come from
// npc/quests/quests_moscovia.txt and quests_lighthalzen.txt at RATHENA_REF. The server owns all progress;
// bots only talk, travel and gather actual drops. The later ship minigame and laboratory puzzle stay native.

export const adventures = Object.freeze([
  { key: "moscovia", title: "The Moving Island: repairing Ibanoff's ship", map: "moscovia", minLevel: 50 },
  { key: "biolab", title: "Regenschirm: Fishbone's favor", map: "lighthalzen", minLevel: 60 },
])

export function parseAdventureProgress(text) {
  const match = /^bifrost:adventure (\d+) (\d+) (\d+)$/.exec(String(text).trim())
  return match ? { moscovia: Number(match[1]), biolab: Number(match[2]), laboratoryAccess: Boolean(Number(match[3]) & 512) } : undefined
}

const count = (inventory, item) => [...inventory.values()].reduce((sum, stack) => sum + (stack.id === item ? stack.count : 0), 0)
// Protect these drops from selling even if the bot pauses its story to restock.
export const adventureItems = new Set([909, 7167, 7317, 7325, 7312])

const ibanoff = { type: "talk", map: "moscovia", x: 135, y: 49, npc: "Mr. Ibanoff#npc" }
const fishbone = { type: "talk", map: "lighthalzen", x: 341, y: 224, npc: "Fishbone" }

/** One real next action for the bot's current chapter; complete refers to this chapter, not the whole quest. */
export function adventureStep(key, progress, inventory) {
  if (!progress) return { type: "query" }
  if (key === "biolab") {
    if (progress.laboratoryAccess || progress.biolab >= 6) return { type: "complete" }
    if (progress.biolab < 5) return { ...fishbone, menus: [/^Okay[.]$/] }
    if (count(inventory, 909) < 20) return {
      type: "gather", map: "prt_fild08", x: 170, y: 200, mob: 1002, item: 909, needed: 20, name: "Jellopy",
    }
    return { ...fishbone, menus: [/^Here you go!$/] }
  }
  if (key !== "moscovia") return { type: "complete" }
  if (progress.moscovia >= 4) return { type: "complete" }
  if (progress.moscovia === 0) return {
    type: "talk", map: "moscovia", x: 171, y: 71, npc: "Berbayeff#npc",
    menus: [/^(Do you have a problem[?]|Tell me[.]|The island doesn't appear anymore[?])$/],
  }
  if (progress.moscovia === 1) return { ...ibanoff, menus: [/^(Tell me an adventure story[.]|Interesting[.] Keep talking[.])$/] }
  if (progress.moscovia === 2) return { ...ibanoff, menus: [/^Lend me your ship[.]$/] }
  // Pre-Renewal mob_db: Zipper Bears drop Strange Steel Pieces; Metalings drop the other three.
  for (const [item, needed, name, mob, map, x, y] of [
    [7167, 10, "Strange Steel Piece", 1417, "gon_dun01", 150, 150],
    [7317, 10, "Rusty Screw", 1613, "lhz_fild01", 200, 200],
    [7325, 5, "Flexible Tube", 1613, "lhz_fild01", 200, 200],
    [7312, 10, "Jubilee", 1613, "lhz_fild01", 200, 200],
  ]) if (count(inventory, item) < needed) return { type: "gather", map, x, y, item, needed, name, mob }
  return { ...ibanoff, menus: [] }
}

/** Nearby unfinished chapters, keeping bot choices within their level and actual routes. */
export function chooseAdventure({ level, progress, cost, random = Math.random }) {
  const near = adventures.filter(story => level >= story.minLevel && adventureStep(story.key, progress, new Map()).type !== "complete")
    .map(story => ({ story, cost: cost(story.map) }))
    .filter(entry => entry.cost !== undefined && entry.cost <= 6)
    .sort((a, b) => a.cost - b.cost).slice(0, 2)
  return near.length ? near[Math.floor(random() * near.length)].story : undefined
}

// Public comments follow an observed native milestone, never a timer pretending a quest was completed.
export function adventureLine(key, stage) {
  return ({
    moscovia: {
      1: "Berbayeff says an island moves out at sea. I want to see it for myself.",
      2: "Ibanoff has traveled all over Rune-Midgarts. Maybe he will lend me his ship.",
      3: "Ibanoff's ship needs repairs. I will have to find the materials first.",
    },
    biolab: { 5: "Fishbone finally agreed to help. He wants twenty Jellopy for the favor." },
  })[key]?.[stage]
}
