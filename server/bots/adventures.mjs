// @ts-check
// Bifrost bots' native Pre-Renewal story & dungeon-access quests. Requirements, coordinates, indoor doors,
// keypad inputs, and menu wording come directly from rAthena's official quest scripts at RATHENA_REF:
//   - npc/quests/quests_lighthalzen.txt & npc/warps/dungeons/lhz_dun.txt (Bio Lab / Regenschirm Cube Room)
//   - npc/quests/quests_moscovia.txt (The Moving Island)
//   - npc/quests/quests_prontera.txt (Prontera Culvert Campaign)
//   - npc/quests/quests_alberta.txt (Turtle Island Expedition)
//   - npc/quests/quests_ayothaya.txt (Ayothaya Ancient Shrine / Holy Threads)
//   - npc/quests/quests_amatsu.txt (Amatsu Dungeon / Feudal Lord's Permit)
//   - npc/quests/mrsmile.txt (Smile Assistance Mask Quest)
// The server owns all quest variables and rewards; bots only travel, talk, input real puzzle answers, and gather drops.

import { abyssStep, brasilisStep, expeditionItems, voyageStep } from "./expeditions.mjs"

export const adventures = Object.freeze([
  { key: "culvert", title: "Prontera Culvert Campaign", map: "prontera", minLevel: 15 },
  { key: "mrsmile", title: "Smile Assistance: crafting Mr. Smile", map: "prontera", minLevel: 10 },
  { key: "ayothaya", title: "Ayothaya Ancient Shrine: Holy Threads", map: "ayothaya", minLevel: 45 },
  { key: "brasilis", title: "The Ghost of the Brasilis Museum", map: "brasilis", minLevel: 40 },
  { key: "abyss", title: "Abyss Lake Expedition", map: "hu_fild05", minLevel: 80 },
  { key: "turtle", title: "Turtle Island Expedition", map: "alberta", minLevel: 50 },
  { key: "moscovia", title: "The Moving Island", map: "moscovia", minLevel: 50 },
  { key: "amatsu", title: "Amatsu Dungeon: the Feudal Lord's Permit", map: "amatsu", minLevel: 55 },
  { key: "biolab", title: "Regenschirm: Bio Lab Cube Room", map: "lighthalzen", minLevel: 60 },
])

/**
 * Parses BifrostAdventure's read-only status line (rathena/npc/bifrost_adventure.txt).
 * Supports both the legacy 3-number line and the 10-number line before Brasilis and the map server clock were added.
 */
export function parseAdventureProgress(text) {
  const match = /^bifrost:adventure (\d+) (\d+) (\d+)(?: (\d+) (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)(?: (\d+) (\d+))?)?$/.exec(String(text).trim())
  if (!match) return undefined
  const misc = Number(match[3])
  return {
    moscovia: Number(match[1]),
    biolab: Number(match[2]),
    laboratoryAccess: Boolean(misc & 512),
    culvertAccess: Boolean(misc & 8),
    turtleAccess: Number(match[9] ?? 0) > 0 || Boolean(misc & 65536),
    lhzSecret01: Number(match[4] ?? 0),
    lhzSecret02: Number(match[5] ?? 0),
    lhzSecret03: Number(match[6] ?? 0),
    ayothaya: Number(match[7] ?? 0),
    amatsu: Number(match[8] ?? 0),
    turtle: Number(match[9] ?? 0),
    umbala: Number(match[10] ?? 0),
    brasilis: match[11] === undefined ? undefined : Number(match[11]),
    hour: match[12] === undefined ? undefined : Number(match[12]),
  }
}

const count = (inventory, item) => [...inventory.values()].reduce((sum, stack) => sum + (stack.id === item ? stack.count : 0), 0)

// Protect all native quest drops and dungeon access passes from being sold at a Tool Dealer.
export const adventureItems = new Set([
  ...expeditionItems,
  909,  // Jellopy (Fishbone / Mr. Smile)
  914,  // Fluff (Mr. Smile)
  705,  // Clover (Mr. Smile)
  2278, // Mr. Smile (reward)
  7167, // Strange Steel Piece (Moscovia)
  7317, // Rusty Screw (Moscovia)
  7325, // Flexible Tube (Moscovia)
  7312, // Jubilee (Moscovia)
  2657, // Laboratory Permit (Bio Lab Cube Room)
  1059, // Fabric (Ayothaya Ancient Shrine)
  1022, // Fox Tail (Ayothaya / Amatsu)
  7190, // Solid Husk (Ayothaya)
  523,  // Holy Water (Ayothaya)
  7285, // Holy Threads / Thread Skein (Ayothaya access pass)
  7287, // Stronger Holy Threads (Ayothaya 2F pass)
  7160, // Lord's Passable Ticket (Amatsu Dungeon pass)
])

const ibanoff = { type: "talk", map: "moscovia", x: 135, y: 49, npc: "Mr. Ibanoff#npc" }
const fishbone = { type: "talk", map: "lighthalzen", x: 341, y: 224, npc: "Fishbone" }
const lhzSlumsGuard = { type: "talk", map: "lighthalzen", x: 267, y: 200, npc: "Guard#lhz01", menus: [], retryable: true }

// Exact deterministic Cube Room maze exits from npc/warps/dungeons/lhz_dun.txt (lines 87-205):
// every starting room reaches (123,18) -> (115,18) -> (248,184) puzzle room in 2-4 hops with zero random warps.
const cubeMazeRooms = Object.freeze([
  { cx: 66, cy: 74, exit: { x: 66, y: 67 } },   // cubew01-2 -> (10,18)
  { cx: 66, cy: 136, exit: { x: 74, y: 136 } }, // cubew02-1 -> (10,193)
  { cx: 67, cy: 193, exit: { x: 67, y: 200 } }, // cubew03-4 -> (10,136)
  { cx: 66, cy: 18, exit: { x: 66, y: 26 } },   // cubew04-4 -> (123,18)
  { cx: 10, cy: 18, exit: { x: 10, y: 11 } },   // cubew05-2 -> (123,18)
  { cx: 10, cy: 74, exit: { x: 10, y: 67 } },   // cubew06-2 -> (123,18)
  { cx: 10, cy: 136, exit: { x: 18, y: 136 } }, // cubew07-1 -> (10,74)
  { cx: 10, cy: 193, exit: { x: 3, y: 192 } },  // cubew08-3 -> (10,74)
  { cx: 123, cy: 18, exit: { x: 115, y: 18 } }, // cubew09-3 -> (248,184) Puzzle Room!
])

// Three keypad sequences from Picture#cube (quests_lighthalzen.txt lines 742-753 & 917-921).
const cubeKeypads = Object.freeze({
  3: [4, 3, 2, 9, 1, 6, 8, 2, 7],
  4: [3, 6, 4, 1, 2, 8, 7, 1, 5],
  5: [4, 9, 3, 7, 6, 2, 8, 6, 6],
})

/** Returns the exact deterministic warp cell out of the current lhz_cube maze room toward the puzzle room. */
export function cubeMazeExit(position) {
  if (!position) return undefined
  if (position.x >= 215 && position.y >= 170) return undefined // already in the puzzle room
  let best
  let bestDist = 16
  for (const room of cubeMazeRooms) {
    const d = Math.hypot(position.x - room.cx, position.y - room.cy)
    if (d < bestDist) {
      bestDist = d
      best = room.exit
    }
  }
  return best
}

/** Whether a bot in Lighthalzen is on the Uptown side of the wall and must cross Guard#lhz01 to reach Slums. */
export function needsLighthalzenSlumsGate(map, position) {
  return map === "lighthalzen" && Boolean(position) && position.x < 280
}

/** Next step inside the Bio Lab Cube Room puzzle (lhz_cube,248,184) from quests_lighthalzen.txt lines 657-1681. */
function cubeRoomPuzzleStep(progress, inventory) {
  const s1 = progress.lhzSecret01 ?? 0
  const s2 = progress.lhzSecret02 ?? 0
  const s3 = progress.lhzSecret03 ?? 0
  const stage = progress.biolab ?? 7

  // Branch 1: Red Key -> Jackknife -> Picture code -> Axe -> Barrel keypad -> Yellow Key -> Generator -> Light -> Black Key -> Oval.
  if (s1 < 1) return { type: "talk", map: "lhz_cube", x: 237, y: 198, npc: "Bundle of Files#cube", menus: [/^Rummage through the files[.]$/] }
  if (s1 === 1) return { type: "talk", map: "lhz_cube", x: 242, y: 201, npc: "Drawer#cube", menus: [], inputs: ["Red Key"] }
  if (s1 === 2) return { type: "talk", map: "lhz_cube", x: 234, y: 202, npc: "Picture#cube", menus: [/^Look behind picture[.]$/], inputs: ["Jackknife"] }
  if (stage < 8) return { type: "talk", map: "lhz_cube", x: 248, y: 179, npc: "Chest#cube", menus: [/^Take the utility Axe[.]$/] }
  if (stage === 8) return { type: "talk", map: "lhz_cube", x: 237, y: 183, npc: "Barrel#cube", menus: [], inputs: ["Axe"] }
  if (stage === 9 && s1 >= 3 && s1 <= 5) return { type: "talk", map: "lhz_cube", x: 237, y: 183, npc: "Barrel#cube", menus: [], inputs: cubeKeypads[s1] }
  if (s1 === 6) return { type: "talk", map: "lhz_cube", x: 224, y: 192, npc: "Power Generator#cube", menus: [], inputs: ["Yellow Key"] }
  if (s1 === 7) return { type: "talk", map: "lhz_cube", x: 244, y: 201, npc: "Status Light#cube", menus: [/^Smash the light bulb[.]$/] }
  if (s1 === 8) return { type: "talk", map: "lhz_cube", x: 224, y: 197, npc: "Experiment Tube#cube", menus: [], inputs: ["Black Key"] }

  // Branch 2: Short Stick (Desk) + Short Stick (Bed) -> Long Stick -> Cube under Bed.
  if (s2 === 0) return { type: "talk", map: "lhz_cube", x: 234, y: 200, npc: "Desk#cube", menus: [/^Under the desk$/] }
  if (s2 === 1) return { type: "talk", map: "lhz_cube", x: 247, y: 198, npc: "Bed#cube", menus: [/^Under the bed$/] }
  if (s2 === 2) return { type: "talk", map: "lhz_cube", x: 234, y: 200, npc: "Desk#cube", menus: [/^Under the desk$/] }
  if (s2 === 3) return { type: "talk", map: "lhz_cube", x: 247, y: 198, npc: "Bed#cube", menus: [/^Under the bed$/], inputs: ["Long Stick"] }

  // Branch 3: Rusty Key (Goblet) -> Chemicals -> Green Key -> Cabinet -> Polygon.
  if (s3 === 0) return { type: "talk", map: "lhz_cube", x: 229, y: 184, npc: "Goblet#cube", menus: [/^Examine the goblet[.]$/] }
  if (s3 === 1) return { type: "talk", map: "lhz_cube", x: 231, y: 202, npc: "Chemicals#cube", menus: [], inputs: ["Rusty Key"] }
  if (s3 === 2) return { type: "talk", map: "lhz_cube", x: 249, y: 191, npc: "Cabinet#cube", menus: [], inputs: ["Green Key"] }

  // Combine Oval, Cube, Polygon in Box#cube1 -> Open box for Laboratory Permit (2657) -> Experiment Tube -> MISC_QUEST |= 512.
  if (s1 === 9) return { type: "talk", map: "lhz_cube", x: 248, y: 193, npc: "Box#cube1", menus: [/^Oval Hole$/], inputs: ["Oval"] }
  if (s2 === 4) return { type: "talk", map: "lhz_cube", x: 248, y: 193, npc: "Box#cube1", menus: [/^Cube Hole$/], inputs: ["Cube"] }
  if (s3 === 3) return { type: "talk", map: "lhz_cube", x: 248, y: 193, npc: "Box#cube1", menus: [/^Polygon Hole$/], inputs: ["Polygon"] }
  if (stage < 10 || count(inventory, 2657) < 1) {
    return { type: "talk", map: "lhz_cube", x: 248, y: 193, npc: "Box#cube1", menus: [/^Open the box[.]$/] }
  }
  return { type: "talk", map: "lhz_cube", x: 224, y: 197, npc: "Experiment Tube#cube", menus: [/^Go downstairs$/], inputs: ["Laboratory Permit"] }
}

/**
 * One real next action for the bot's current story/access quest; `{ type: "complete" }` when finished.
 * @param {string} key
 * @param {Record<string, any> | undefined} progress
 * @param {Map<number, import("./types.d.ts").InventoryItem>} inventory
 * @param {{ map?: string, position?: import("./types.d.ts").Point }} [location]
 */
export function adventureStep(key, progress, inventory, { map, position } = {}) {
  if (!progress) return { type: "query" }

  if (key === "brasilis") return brasilisStep(progress.brasilis, inventory, map, position)
  if (key === "abyss") return abyssStep(inventory, map, position)

  if (key === "biolab") {
    if (progress.laboratoryAccess) return { type: "complete" }
    if (progress.biolab < 5) {
      if (needsLighthalzenSlumsGate(map, position)) return lhzSlumsGuard
      return { ...fishbone, menus: [/^Okay[.]$/] }
    }
    if (progress.biolab === 5) {
      if (count(inventory, 909) < 20) {
        return { type: "gather", map: "prt_fild08", x: 170, y: 200, mob: 1002, item: 909, needed: 20, name: "Jellopy" }
      }
      if (needsLighthalzenSlumsGate(map, position)) return lhzSlumsGuard
      return { ...fishbone, menus: [/^Here you go!$/] }
    }
    // Stage 6..10: enter lhz_cube via Fishbone, navigate the maze deterministically, and solve the Cube Room puzzle.
    if (map === "lhz_cube") {
      const mazeExit = cubeMazeExit(position)
      if (mazeExit) return { type: "warp", map: "lhz_cube", x: mazeExit.x, y: mazeExit.y, label: "Cube Room maze portal" }
      return cubeRoomPuzzleStep(progress, inventory)
    }
    if (needsLighthalzenSlumsGate(map, position)) return lhzSlumsGuard
    return { ...fishbone, menus: [/^(Yes[.]|Sure)$/] }
  }

  if (key === "culvert") {
    if (progress.culvertAccess) return { type: "complete" }
    return {
      type: "talk", map: "prt_in", x: 88, y: 105, npc: "Recruiter",
      door: { map: "prontera", x: 45, y: 346 },
      menus: [/^Volunteer[.]$/],
    }
  }

  if (key === "turtle") {
    if (progress.turtleAccess) return { type: "complete" }
    return {
      type: "talk", map: "alberta_in", x: 23, y: 104, npc: "Grandpa Turtle#tur",
      door: { map: "alberta", x: 65, y: 233 },
      menus: [/^How can I get there\?$/],
    }
  }

  if (key === "ayothaya") {
    if (progress.ayothaya >= 3 && (count(inventory, 7285) > 0 || count(inventory, 7287) > 0)) return { type: "complete" }
    if (progress.ayothaya === 0) {
      return {
        type: "talk", map: "ayothaya", x: 83, y: 132, npc: "Dusit#thai",
        menus: [/^What is it\?$/, /^Yes, I do and I think they're scary!$/],
      }
    }
    if (progress.ayothaya === 1) {
      return {
        type: "talk", map: "ayo_in01", x: 181, y: 193, npc: "Shaman#thai",
        door: { map: "ayothaya", x: 62, y: 104 },
        menus: [/^I want to explore the ancient ruins[.]$/, /^Sure!$/],
      }
    }
    // Pre-Renewal Shaman#thai (quests_ayothaya.txt line 1340): 1 Fabric (1059), 1 Fox Tail (1022), 1 Solid Husk (7190), 1 Holy Water (523).
    for (const [item, needed, name, mob, gatherMap, x, y] of [
      [1059, 1, "Fabric", 1179, "gef_dun02", 106, 132],
      [1022, 1, "Fox Tail", 1180, "pay_fild11", 190, 180],
      [7190, 1, "Solid Husk", 1494, "um_fild02", 180, 180],
      [523, 1, "Holy Water", 1264, "iz_dun04", 130, 130],
    ]) {
      if (count(inventory, item) < needed) return { type: "gather", map: gatherMap, x, y, item, needed, name, mob }
    }
    return {
      type: "talk", map: "ayo_in01", x: 181, y: 193, npc: "Shaman#thai",
      door: { map: "ayothaya", x: 62, y: 104 },
      menus: [],
    }
  }

  if (key === "amatsu") {
    if (progress.amatsu >= 6) return { type: "complete" }
    if (progress.amatsu === 0) return { type: "talk", map: "amatsu", x: 164, y: 174, npc: "Gate Soldier#ama5", menus: [] }
    if (progress.amatsu === 1) {
      return {
        type: "talk", map: "ama_in02", x: 200, y: 176, npc: "Lord of Palace#ama",
        door: { map: "amatsu", x: 85, y: 235 },
        menus: [/^I heard about your mother[.][.][.]$/],
      }
    }
    if (progress.amatsu === 2) return { type: "talk", map: "amatsu", x: 189, y: 166, npc: "Kouji#ama", menus: [] }
    if (progress.amatsu === 3) {
      return {
        type: "talk", map: "ama_in01", x: 180, y: 173, npc: "Kitsune Mask#ama",
        door: { map: "ama_fild01", x: 174, y: 331 },
        menus: [/^Taaaaah!!$/],
      }
    }
    if (progress.amatsu === 4) {
      return {
        type: "talk", map: "ama_in01", x: 22, y: 111, npc: "Grandma#ama2",
        door: { map: "amatsu", x: 168, y: 182 },
        menus: [/^Taaaah!!$/],
        retryable: true,
      }
    }
    return {
      type: "talk", map: "ama_in02", x: 200, y: 176, npc: "Lord of Palace#ama",
      door: { map: "amatsu", x: 85, y: 235 },
      menus: [],
    }
  }

  if (key === "mrsmile") {
    if (count(inventory, 2278) > 0) return { type: "complete" }
    for (const [item, needed, name, mob, gatherMap, x, y] of [
      [909, 10, "Jellopy", 1002, "prt_fild08", 170, 200],
      [914, 10, "Fluff", 1007, "gef_fild07", 160, 189],
      [705, 10, "Clover", 1063, "prt_fild01", 155, 141],
    ]) {
      if (count(inventory, item) < needed) return { type: "gather", map: gatherMap, x, y, item, needed, name, mob }
    }
    return {
      type: "talk", map: "prontera", x: 157, y: 187, npc: "Smile Assistance#prt",
      menus: [/Construct .*Mr\. Smile/i],
    }
  }

  if (key !== "moscovia") return { type: "complete" }
  if (progress.moscovia >= 4) return voyageStep(progress, inventory, map)
  if (progress.moscovia === 0) {
    return {
      type: "talk", map: "moscovia", x: 171, y: 71, npc: "Berbayeff#npc",
      menus: [/^(Do you have a problem[?]|Tell me[.]|The island doesn't appear anymore[?])$/],
    }
  }
  if (progress.moscovia === 1) return { ...ibanoff, menus: [/^(Tell me an adventure story[.]|Interesting[.] Keep talking[.])$/] }
  if (progress.moscovia === 2) return { ...ibanoff, menus: [/^Lend me your ship[.]$/] }
  // Pre-Renewal mob_db: Zipper Bears (35%) drop Strange Steel Pieces; Teddy Bears (38%) drop Rusty Screws;
  // Metalings drop Flexible Tubes (40%) and Jubilees (50%).
  for (const [item, needed, name, mob, gatherMap, x, y] of [
    [7167, 10, "Strange Steel Piece", 1417, "gon_dun01", 150, 150],
    [7317, 10, "Rusty Screw", 1622, "ein_dun02", 150, 150],
    [7325, 5, "Flexible Tube", 1613, "lhz_fild01", 200, 200],
    [7312, 10, "Jubilee", 1613, "lhz_fild01", 200, 200],
  ]) {
    if (count(inventory, item) < needed) return { type: "gather", map: gatherMap, x, y, item, needed, name, mob }
  }
  return { ...ibanoff, menus: [] }
}

/** Prefer resumable chapters and the actual next destination, including the field for a missing drop.
 * Every reachable expedition keeps a chance, even with several nearby quests still open. */
export function chooseAdventure({ level, progress, inventory = new Map(), cost, random = Math.random, maxCost = 8,
  map, position, visits = {}, skip = new Set() }) {
  const options = []
  let total = 0
  for (const story of adventures) {
    if (level < story.minLevel || skip.has(story.key)) continue
    const step = adventureStep(story.key, progress, inventory, { map, position })
    if (step.type === "complete" || step.type === "defer") continue
    const goal = step.map === map && map ? map : step.door?.map ?? step.map ?? story.map
    const distance = goal === map ? 0 : cost(goal)
    if (!Number.isFinite(distance) || distance > maxCost) continue
    const resume = progress?.[story.key] > 0
    const weight = (resume ? 4 : 1) * (visits[goal] ? 1 : 1.5) / (1 + distance)
    total += weight
    options.push({ story, total })
  }
  const roll = random() * total
  return options.find(entry => roll < entry.total)?.story
}

// Public comments follow an observed native milestone, never a timer pretending a quest was completed.
export function adventureLine(key, stage) {
  return ({
    moscovia: {
      1: "Berbayeff says an island moves out at sea. I want to see it for myself.",
      2: "Ibanoff has traveled all over Rune-Midgarts. Maybe he will lend me his ship.",
      13: "Whale Island is real! I can see someone on the shore.",
      30: "We found Whale Island again. I need proof for the Csar.",
      38: "I can play the Gusli now. Time to perform for the Csar.",
      3: "Ibanoff's ship needs repairs. I will have to find the materials first.",
    },
    biolab: {
      5: "Fishbone finally agreed to help. He wants twenty Jellopy for the favor.",
      6: "Fishbone knows a secret maze into Regenschirm. Heading into the Cube Room!",
      10: "Found the Laboratory Permit inside the Cube Room. Time to open the passage.",
    },
    ayothaya: {
      1: "Dusit warned me about the Sa-mhing Tiger in the ancient ruins. Time to see Boonthom.",
      2: "Boonthom can weave Holy Threads if I gather the ritual materials.",
    },
    amatsu: {
      1: "The Feudal Lord's mother is gravely ill. I should offer my help at the palace.",
      2: "Lord Ishida asked me to find out what is afflicting his mother.",
      3: "Little Kouji's song hinted at a fox spirit and the North Shrine.",
      4: "Takehue taught me how to channel my spirit to drive the fox out.",
      5: "The Nine Tails spirit is gone! Bringing the proof back to Lord Ishida.",
    },
  })[key]?.[stage]
}
