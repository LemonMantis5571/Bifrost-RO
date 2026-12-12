// Native steps from rAthena npc/quests/quests_moscovia.txt, quests_brasilis.txt and
// npc/warps/fields/abyss_warper.txt. Progress comes from the attached character.
const talk = (map, x, y, npc, menus = []) => ({ type: "talk", map, x, y, npc, menus })
const walk = (map, x, y) => ({ type: "warp", map, x, y })
const complete = { type: "complete" }
const wait = { type: "defer" }
const count = (inventory, id) => [...inventory.values()].reduce((sum, item) => sum + (item.id === id ? item.count : 0), 0)

function missing(inventory, ingredients) {
  for (const [item, needed, name, mob, map, x, y] of ingredients) {
    if (count(inventory, item) < needed) return { type: "gather", item, needed, name, mob, map, x, y }
  }
}

const gusli = [
  [7201, 30, "Log", 1495, "um_fild02", 180, 180],
  [7197, 20, "Tough Vines", 1493, "um_fild01", 190, 190],
  [7106, 20, "Antelope Horn", 1372, "ein_fild06", 185, 185],
  [7065, 10, "Sea-Otter Fur", 1323, "cmd_fild04", 180, 180],
]
const dragonParts = [
  [1035, 1, "Dragon Canine", 1155, "hu_fild07", 195, 195],
  [1036, 1, "Dragon Scale", 1156, "hu_fild04", 190, 190],
  [1037, 1, "Dragon Tail", 1384, "hu_fild04", 190, 190],
]
export const expeditionItems = [2707, 11515, ...gusli.map(row => row[0]), ...dragonParts.map(row => row[0])]

export function voyageStep(progress, inventory, map) {
  const { moscovia: stage, hour } = progress
  const dock = menus => talk("moscovia", 135, 49, "Mr. Ibanoff#npc", menus)
  const stranger = menus => talk("mosk_fild01", 86, 104, "Aged Stranger#npc", menus)
  const sail = [/^Let's go[.]$/]
  if (stage >= 39 && stage <= 41) return complete
  if (map === "mosk_ship") {
    if (stage === 12) return walk(map, 81, 110)
    // S_D_1 stores the random heading in the quest variable. S_Rud1 expects
    // the same direction even if there is an empty first option in the menu.
    const directions = [/^East$/, /^West$/, /^South$/, /^North$/]
    const direction = stage === 5 || stage === 20 ? 0 : stage === 7 || stage === 22 ? 3
      : stage >= 91 && stage <= 94 ? stage - 91 : stage >= 241 && stage <= 244 ? stage - 241 : -1
    if (direction >= 0) return talk(map, 101, 111, "rudder#ship", [directions[direction]])
    return { ...talk(map, 98, 110, "Mr. Ibanoff#npc2"), retryable: true }
  }
  if (map === "mosk_fild01") {
    if (stage === 30) return stranger([/^Explain the whole story/, /^Don't you have a way/])
    if (stage === 31) return stranger([/^I am ready/])
    if (stage === 34 || stage === 35) return { ...stranger([/^I want to learn the Gusli/]), retryable: true }
    if (stage === 36 || stage === 37) {
      const instrument = [...inventory.values()].find(item => item.id === 2707)
      if (!instrument) return wait
      if (!instrument.equipped) return { type: "gusli", item: instrument }
      return { ...stranger(), retryable: true }
    }
    if (stage === 38) return stranger([/^Go back to the mainland/])
    return stranger()
  }
  if (stage === 16 || stage === 17 || stage === 38) {
    const audience = stage === 16
      ? talk("mosk_in", 127, 89, "Prime Minister Dmitree#m", [/^To see the dear Csar/, /^I have an adventure story/])
      : talk("mosk_in", 131, 92, "Csar Alexsay III#npc", [/^Tell the story/])
    return { ...audience, door: { map: "moscovia", x: 256, y: 138 } }
  }
  if (stage === 15) return dock([/^Explain the whole story/])
  if (stage === 18) return dock([/^Try again to find Whale Island/])
  if (stage === 33) return missing(inventory, gusli) ?? dock(sail)
  if (stage >= 34 && stage <= 37) return dock(sail)
  if (stage === 32 || stage >= 91) return dock()
  // Only Ibanoff can start a crossing. Use the map server's clock, never the host's timezone.
  if (hour !== undefined && hour % 6 >= 3) return wait
  return dock(sail)
}

const museum = { map: "brasilis", x: 146, y: 162 }
const puzzle = [
  ["Door", 149, 184, /^Turn the key/, /^Turn the key/, "Mother the door won't open!", 7],
  ["Toilet", 144, 187, /^Use the toilet/, /^Flush the toilet/, "Mother the water is flooding!", 3],
  ["Faucet", 134, 189, /^Examine it/, /^Turn on the water/, "Mother the drought has started!", 1],
  ["Carpet", 138, 184, /^Examine it/, /^Shake the carpet/, "Mother where are my friends?", 7],
  ["Mirror", 151, 180, /^Examine it/, /^Take the eye bandage off/, "Where are you mom?"],
]

export function brasilisStep(stage, inventory, map, position) {
  if (stage === undefined) return wait
  if (stage >= 8) return complete
  if (!stage) return talk("brasilis", 185, 246, "Pedro#bra", [
    /^Ask about the gossip/, /^Can you tell me more/, /^So then what happened/, /^So was it a ghost/,
    /^Did anyone tell you/, /^Wanna help me/,
  ])
  const inside = map === "bra_in01" && position?.x > 100
  if (stage === 7) {
    if (!inside) return { ...walk("bra_in01", 12, 185), door: museum }
    if (position.x < 180) return talk("bra_in01", 144, 187, "Toilet#bra", [/^Flush the toilet/])
    return talk("bra_in01", 206, 188, "Open Manhole#todunbra")
  }
  if (stage === 1 || !inside) {
    if (!count(inventory, 11515)) return { ...talk("brasilis", 221, 128, "Fruit Gardener#bra"), type: "buy", item: 11515 }
    return { ...talk("bra_in01", 7, 181, "Curator#bra", [
      /^I need to use the bathroom/, /^But I forgot something/, /^It's such a hot day/,
    ]), door: museum }
  }
  const [npc, x, y, first, second, words, number] = puzzle[stage - 2]
  return { ...talk(map, x, y, npc + "#bra", [first, second]), inputs: number ? [words, number] : [words] }
}

export function abyssStep(inventory, map, position) {
  if (map === "abyss_01") return complete
  // The column consumes all three items before moving the player onto the island.
  if (map === "hu_fild05" && position && Math.hypot(position.x - 184, position.y - 204) < 24) return walk(map, 196, 210)
  return missing(inventory, dragonParts) ?? talk("hu_fild05", 168, 304, "Column#abyss1", [/^Insert Dragon Body Parts/])
}
