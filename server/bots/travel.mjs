// Authentic Pre-Renewal world travel router for Bifrost bots.
//
// Plans map-to-map journeys across Rune-Midgarts without ever depending on a custom Warper NPC:
//   1. Real rAthena map warp portals (loaded from warps.json / server/locale/warps.mjs)
//   2. Official Pre-Renewal Kafra Corporation Teleport Services (Prontera, Alberta, Izlude, Geffen, Payon,
//      Morocc, Al De Baran, Comodo, Umbala, Juno, Pharos Beacon)
//   3. Official Pre-Renewal boats, ferries, and instance entrances (Captain Janssen -> e_tower,
//      Tower Protection Stone -> 1@tower, Fisk, Izlude Sailor -> Byalan, Mr. Claus -> Lutie, foreign port ships)
//   4. Butterfly Wing back to the Prontera hub when crossing continents is cheaper than walking on foot
//   5. Optional custom Warper / Town Warper shortcuts ONLY when actually present on the current map —
//      seamlessly falling back to Kafra + boats + portals when disabled (`warper=0`) or locked (`towns_only`).
import { readFile } from "node:fs/promises"
import path from "node:path"
import { buildPortalAreas, buildWarps } from "../locale/warps.mjs"
import { distance, isTowerMap, normalizeMapName } from "./navigation.mjs"

// Official Kafra Employee sprites across Pre-Renewal towns.
export const kafraSprites = Object.freeze([112, 113, 114, 115, 116, 117, 721, 860, 861])

// Custom Warper & Town Warper menu matchers by map ID (used ONLY when such an NPC is actually spawned).
export const warperTownPatterns = Object.freeze({
  prontera: /^Prontera$/i,
  izlude: /^Izlude$/i,
  payon: /^Payon$/i,
  geffen: /^Geffen$/i,
  morocc: /^Morocc$/i,
  alberta: /^Alberta$/i,
  aldebaran: /^Al ?De ?Baran$/i,
  yuno: /^Juno$/i,
  comodo: /^Comodo$/i,
  umbala: /^Umbala$/i,
  xmas: /^Lutie$/i,
  amatsu: /^Amatsu$/i,
  gonryun: /^(Kunlun|Gonryun)$/i,
  louyang: /^L(ou|uo)yang$/i,
  ayothaya: /^Ayothaya$/i,
  moscovia: /^Moscovia$/i,
  einbroch: /^Einbroch$/i,
  einbech: /^Einbech$/i,
  lighthalzen: /^Lighthalzen$/i,
  hugel: /^Hugel$/i,
  rachel: /^Rachel$/i,
  veins: /^Veins$/i,
  niflheim: /^Niflheim$/i,
})

// Official Pre-Renewal Kafra Teleport network (`npc/kafras/functions_kafras.txt` + `npc/kafras/kafras.txt`).
export const kafraTeleports = Object.freeze({
  prontera: {
    spots: [{ x: 146, y: 89 }, { x: 152, y: 326 }, { x: 151, y: 29 }, { x: 29, y: 207 }, { x: 282, y: 200 }],
    destinations: [
      { to: "izlude", label: "Izlude" },
      { to: "geffen", label: "Geffen" },
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "gef_fild10", label: "Orc Dungeon" },
      { to: "alberta", label: "Alberta" },
    ],
  },
  alberta: {
    spots: [{ x: 113, y: 60 }, { x: 28, y: 229 }],
    destinations: [
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "prontera", label: "Prontera" },
    ],
  },
  aldebaran: {
    spots: [{ x: 143, y: 119 }],
    destinations: [
      { to: "geffen", label: "Geffen" },
      { to: "yuno", label: "Juno" },
      { to: "izlude", label: "Izlude" },
      { to: "mjolnir_02", label: "Mjolnir Dead Pit" },
    ],
  },
  comodo: {
    spots: [{ x: 195, y: 150 }],
    destinations: [
      { to: "morocc", label: "Morocc" },
      { to: "cmd_fild07", label: "Comodo Pharos Beacon" },
      { to: "umbala", label: "Umbala" },
    ],
  },
  cmd_fild07: {
    spots: [{ x: 136, y: 134 }],
    destinations: [
      { to: "comodo", label: "Comodo" },
      { to: "morocc", label: "Morocc" },
    ],
  },
  geffen: {
    spots: [{ x: 120, y: 62 }, { x: 203, y: 123 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "aldebaran", label: "Al De Baran" },
      { to: "gef_fild10", label: "Orc Dungeon" },
      { to: "mjolnir_02", label: "Mjolnir Dead Pit" },
    ],
  },
  izlude: {
    spots: [{ x: 134, y: 87 }],
    destinations: [
      { to: "geffen", label: "Geffen" },
      { to: "payon", label: "Payon" },
      { to: "morocc", label: "Morocc" },
      { to: "aldebaran", label: "Al De Baran" },
    ],
  },
  morocc: {
    spots: [{ x: 156, y: 97 }, { x: 160, y: 258 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "payon", label: "Payon" },
      { to: "alberta", label: "Alberta" },
      { to: "comodo", label: "Comodo" },
      { to: "cmd_fild07", label: "Comodo Pharos Beacon" },
    ],
  },
  umbala: {
    spots: [{ x: 87, y: 160 }],
    destinations: [{ to: "comodo", label: "Comodo" }],
  },
  payon: {
    spots: [{ x: 181, y: 104 }, { x: 175, y: 226 }],
    destinations: [
      { to: "prontera", label: "Prontera" },
      { to: "alberta", label: "Alberta" },
      { to: "morocc", label: "Morocc" },
    ],
  },
  yuno: {
    spots: [{ x: 152, y: 187 }, { x: 327, y: 108 }, { x: 277, y: 221 }],
    destinations: [{ to: "aldebaran", label: "Al De Baran" }],
  },
})

// rAthena npc/custom/warper.txt at RATHENA_REF: D2 offers Abyss Lakes floors 1–3 in Pre-Renewal.
// These shortcuts exist only while the full Warper is actually visible, never in towns-only mode.
export const warperDungeonMenus = Object.freeze({
  abyss_01: [/Dungeons/i, /^Abyss Lakes$/i, /^Abyss Lakes 1$/i],
  abyss_02: [/Dungeons/i, /^Abyss Lakes$/i, /^Abyss Lakes 2$/i],
  abyss_03: [/Dungeons/i, /^Abyss Lakes$/i, /^Abyss Lakes 3$/i],
})

// Official Pre-Renewal boats, ferries, and instance entrances (always present with zero custom NPCs).
export const officialTransitNpcs = Object.freeze([
  {
    id: "janssen",
    from: "alberta",
    to: "e_tower",
    spot: { x: 214, y: 77 },
    sprites: [709],
    namePattern: /janssen/i,
    matchers: [/Sure thing|Yes|Let's go|donate|10,000/i],
    cost: 1.8,
    multiTalk: true, // First-time ET intro takes 4 quick clicks (in_102tower 0 -> 1 -> 2 -> 3 -> 4)
  },
  {
    id: "towerStoneEnter",
    from: "e_tower",
    to: "1@tower",
    spot: { x: 81, y: 105 },
    sprites: [406],
    namePattern: /tower protection stone/i,
    matchers: [/Enter the/i],
    cost: 1.2,
  },
  {
    id: "towerStoneReturn",
    from: "e_tower",
    to: "alberta",
    spot: { x: 81, y: 105 },
    sprites: [406],
    namePattern: /tower protection stone/i,
    matchers: [/Return to Alberta/i],
    cost: 1.5,
  },
  {
    id: "fiskIzlude",
    from: "alberta",
    to: "izlude",
    spot: { x: 189, y: 151 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Izlude Marina/i],
    cost: 1.5,
  },
  {
    id: "fiskSunken",
    from: "alberta",
    to: "alb2trea",
    spot: { x: 189, y: 151 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Sunken Ship/i],
    cost: 1.5,
  },
  {
    id: "fiskReturn",
    from: "alb2trea",
    to: "alberta",
    spot: { x: 39, y: 50 },
    sprites: [100],
    namePattern: /fisk/i,
    matchers: [/Yes please/i],
    cost: 1.5,
  },
  {
    id: "sailorByalan",
    from: "izlude",
    to: "izlu2dun",
    spot: { x: 201, y: 181 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Byalan Island/i],
    cost: 1.5,
  },
  {
    id: "sailorAlberta",
    from: "izlude",
    to: "alberta",
    spot: { x: 201, y: 181 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Alberta Marina/i],
    cost: 1.5,
  },
  {
    id: "sailorByalanReturn",
    from: "izlu2dun",
    to: "izlude",
    spot: { x: 108, y: 27 },
    sprites: [100],
    namePattern: /sailor/i,
    matchers: [/Yeah/i],
    cost: 1.5,
  },
  {
    id: "mrClaus",
    from: "aldebaran",
    to: "xmas_fild01",
    spot: { x: 223, y: 222 },
    sprites: [718],
    namePattern: /claus/i,
    matchers: [/Move to/i],
    cost: 1.5,
  },
  {
    id: "shipAmatsu",
    from: "alberta",
    to: "amatsu",
    spot: { x: 245, y: 93 },
    sprites: [709],
    namePattern: /sea captain/i,
    matchers: [/Go to Amatsu/i, /All Aboard/i],
    cost: 1.8,
  },
  {
    id: "shipAmatsuReturn",
    from: "amatsu",
    to: "alberta",
    spot: { x: 194, y: 79 },
    sprites: [709],
    namePattern: /sea captain/i,
    matchers: [/Back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipGonryun",
    from: "alberta",
    to: "gon_fild01",
    spot: { x: 245, y: 69 },
    sprites: [776],
    namePattern: /kunlun envoy/i,
    matchers: [/Visit Kunlun/i, /To Kunlun/i],
    cost: 1.8,
  },
  {
    id: "shipGonryunReturn",
    from: "gon_fild01",
    to: "alberta",
    spot: { x: 255, y: 79 },
    sprites: [776],
    namePattern: /kunlun envoy/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipLouyang",
    from: "alberta",
    to: "lou_fild01",
    spot: { x: 245, y: 45 },
    sprites: [815],
    namePattern: /girl/i,
    matchers: [/Go to Luoyang/i, /Yes/i],
    cost: 1.8,
  },
  {
    id: "shipLouyangReturn",
    from: "lou_fild01",
    to: "alberta",
    spot: { x: 190, y: 100 },
    sprites: [815],
    namePattern: /girl/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipAyothaya",
    from: "alberta",
    to: "ayothaya",
    spot: { x: 247, y: 42 },
    sprites: [843],
    namePattern: /aibakthing/i,
    matchers: [/Go to Ayothaya/i, /ready/i],
    cost: 1.8,
  },
  {
    id: "shipAyothayaReturn",
    from: "ayothaya",
    to: "alberta",
    spot: { x: 152, y: 68 },
    sprites: [843],
    namePattern: /aibakthing/i,
    matchers: [/Go back to Alberta/i],
    cost: 1.8,
  },
  {
    id: "shipMoscovia",
    from: "alberta",
    to: "moscovia",
    spot: { x: 245, y: 66 },
    sprites: [960],
    namePattern: /moscovia/i,
    matchers: [/Go to Moscovia/i, /Let's go/i],
    cost: 1.8,
  },
  {
    id: "shipMoscoviaReturn",
    from: "moscovia",
    to: "alberta",
    spot: { x: 166, y: 53 },
    sprites: [960],
    namePattern: /moscovia/i,
    matchers: [/Return to Alberta/i],
    cost: 1.8,
  },
])

// Maps that must never be used as intermediate transit hops (quest rooms, guild castles, indoor dead ends, airships).
const blockedTransitPattern = /^(que_|job_|pvp_|arena_|bat_|gld_|airplane|airport|turbo_|sec_|new_zone)|(_cas\d|_gld$|_airport$|_in\d*$|_church$|_castle$)/i
const allowedTransitRooms = new Set(["in_orcs01", "gef_tower"])

// The War of Emperium castles and the guild realm fields their gates stand in (npc/warps/guildcastles.txt).
const castleMap = /^(prtg|payg|gefg|aldeg)_cas0[1-5]$/i
const guildRealm = /^(prt|pay|gef|alde)_gld$/i

export function isTransitBlocked(map) {
  const clean = normalizeMapName(map)
  if (!clean) return true
  if (allowedTransitRooms.has(clean)) return false
  if (/^in_sphinx\d$/i.test(clean)) return false
  return blockedTransitPattern.test(clean)
}

/** Loads rAthena's map warp table from `.bifrost/locale/en/warps.json` or falls back to parsing the warp scripts. */
export async function loadWorldWarps(root) {
  const cached = path.join(root, ".bifrost", "locale", "en", "warps.json")
  const text = await readFile(cached, "utf8").catch(() => undefined)
  if (text) {
    try {
      return JSON.parse(text)
    } catch { /* fall back to scripts */ }
  }
  return buildWarps({ rathenaDir: path.join(root, ".bifrost", "rathena") }).catch(() => ({}))
}

/** The cells each portal covers, from the warp scripts copied out of the game server (none when they are not there). */
export function loadPortalAreas(root) {
  return buildPortalAreas({ rathenaDir: path.join(root, ".bifrost", "rathena") }).catch(() => ({}))
}

/**
 * Builds the directed world travel graph combining walkable warp portals, official Kafra teleports, and official
 * Pre-Renewal ships/ferries/instance entrances. Never assumes any custom Warper NPC exists.
 */
export function buildTravelGraph(warps = {}) {
  const edges = new Map()
  const add = (from, edge) => {
    const key = normalizeMapName(from)
    let list = edges.get(key)
    if (!list) {
      list = []
      edges.set(key, list)
    }
    list.push(edge)
  }

  // 1. Walkable map warp portals (grouped per (from -> to) so multiple gates to the same neighbor choose the nearest).
  for (const [rawFrom, list] of Object.entries(warps)) {
    const from = normalizeMapName(rawFrom)
    if (!from || !Array.isArray(list)) continue
    const byDest = new Map()
    for (const [x, y, rawTo] of list) {
      const to = normalizeMapName(rawTo)
      if (!to || to === from) continue
      let portals = byDest.get(to)
      if (!portals) {
        portals = []
        byDest.set(to, portals)
      }
      portals.push({ x, y })
    }
    for (const [to, portals] of byDest) {
      add(from, { kind: "portal", to, portals, cost: 1.0 })
    }
  }

  // 2. Official Kafra Corporation Teleport Services.
  for (const [from, kafra] of Object.entries(kafraTeleports)) {
    for (const dest of kafra.destinations) {
      add(from, {
        kind: "npc",
        id: `kafra:${from}:${dest.to}`,
        to: dest.to,
        spots: kafra.spots,
        sprites: kafraSprites,
        namePattern: /^Kafra(\s+Employee)?(#|$)/i,
        matchers: [/Use Teleport Service/i, new RegExp(`^${dest.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")],
        cost: 1.4,
      })
    }
  }

  // 3. Official ships, boats, ferries, and Endless Tower stone.
  for (const npc of officialTransitNpcs) {
    add(npc.from, {
      kind: "npc",
      id: npc.id,
      to: npc.to,
      spots: [npc.spot],
      sprites: npc.sprites,
      namePattern: npc.namePattern,
      matchers: npc.matchers,
      multiTalk: Boolean(npc.multiTalk),
      cost: npc.cost ?? 1.6,
    })
  }

  return edges
}

/** A name for one way out of a map, so a bot can rule out a door that will not open for it (quest-locked, gone). */
export function edgeKey(edge, from = edge.from) {
  if (edge.kind === "portal") return `portal:${normalizeMapName(from)}:${edge.to}`
  if (edge.kind === "warper") return `warper:${edge.shortcutKey}`
  return edge.id ?? `${edge.kind}:${normalizeMapName(from)}:${edge.to}`
}

/** Picks the closest coordinate from `spots` to `position` (falling back to the first spot). */
export function nearestSpot(spots, position) {
  if (!spots?.length) return undefined
  if (!position || spots.length === 1) return spots[0]
  let best = spots[0]
  let bestDist = distance(position, best)
  for (let i = 1; i < spots.length; i++) {
    const d = distance(position, spots[i])
    if (d < bestDist) {
      best = spots[i]
      bestDist = d
    }
  }
  return best
}

/**
 * Shortest multi-hop route from `fromMap` to `toMap` across portals, Kafras, official boats, and (optionally)
 * Butterfly Wing back to `saveMap` (`prontera`) or a currently visible custom Warper NPC.
 *
 * Returns `{ cost, steps }` where each step is one concrete action (`portal`, `npc`, `butterflyWing`, or `warper`),
 * or `undefined` when the destination is quest-locked or unreachable without a custom Warper.
 */
export function planWorldRoute(graph, fromMap, toMap, {
  saveMap = "prontera",
  hasButterflyWing = false,
  position,
  visibleWarper, // optional { id, job, position, mode: "all" | "towns_only" } actually spotted in view!
  blockedShortcuts = new Set(),
  blockedEdges = new Set(), // edgeKey()s this bot found shut
  towerCooldownBlocked = false,
  maxCost = 18,
} = {}) {
  const start = normalizeMapName(fromMap)
  const rawGoal = normalizeMapName(toMap)
  if (!start || !rawGoal || start === rawGoal) return undefined

  // Outside Endless Tower, any floor 2@tower..6@tower is entered through 1@tower first.
  const goal = !isTowerMap(start) && isTowerMap(rawGoal) ? "1@tower" : rawGoal
  const castleJourney = castleMap.test(goal) || castleMap.test(start)
  if ((goal === "e_tower" || isTowerMap(goal)) && !isTowerMap(start) && towerCooldownBlocked) return undefined

  // Build any extra one-hop edges available right from `start` (Butterfly Wing & visible Warper shortcut).
  const startExtras = []
  if (hasButterflyWing && !isTowerMap(start) && start !== saveMap) {
    startExtras.push({ kind: "butterflyWing", to: saveMap, cost: 2.2 })
  }
  if (visibleWarper && !isTowerMap(start)) {
    const keyBase = `${start}:${visibleWarper.mode}`
    if (visibleWarper.mode === "all" && !blockedShortcuts.has(`${keyBase}:e_tower`)) {
      startExtras.push({
        kind: "warper",
        shortcutKey: `${keyBase}:e_tower`,
        to: "e_tower",
        npcId: visibleWarper.id,
        spot: visibleWarper.position,
        matchers: [/Instances/i, /Endless Tower/i],
        cost: 0.9,
      })
    }
    if (visibleWarper.mode === "all") {
      for (const [to, matchers] of Object.entries(warperDungeonMenus)) {
        if (to === start || blockedShortcuts.has(`${keyBase}:${to}`)) continue
        startExtras.push({ kind: "warper", shortcutKey: `${keyBase}:${to}`, to,
          npcId: visibleWarper.id, spot: visibleWarper.position, matchers, cost: 0.9 })
      }
    }
    for (const [townMap, pattern] of Object.entries(warperTownPatterns)) {
      if (townMap === start || blockedShortcuts.has(`${keyBase}:${townMap}`)) continue
      const matchers = visibleWarper.mode === "all" ? [/Towns/i, pattern] : [pattern]
      startExtras.push({
        kind: "warper",
        shortcutKey: `${keyBase}:${townMap}`,
        to: townMap,
        npcId: visibleWarper.id,
        spot: visibleWarper.position,
        matchers,
        cost: 0.9,
      })
    }
  }

  // Dijkstra over the ~470-map world graph (<0.5ms).
  const dist = new Map([[start, 0]])
  const prev = new Map()
  const queue = [{ map: start, cost: 0 }]

  while (queue.length) {
    let bestIdx = 0
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].cost < queue[bestIdx].cost) bestIdx = i
    }
    const { map, cost } = queue.splice(bestIdx, 1)[0]
    if (cost > (dist.get(map) ?? Infinity)) continue
    if (map === goal) break
    if (cost >= maxCost) continue

    const neighbors = map === start ? [...(graph.get(map) ?? []), ...startExtras] : (graph.get(map) ?? [])
    for (const edge of neighbors) {
      // Guild realms are passable for journeys into or out of castles.
      if (edge.to !== goal && isTransitBlocked(edge.to) && !(castleJourney && guildRealm.test(normalizeMapName(edge.to)))) continue
      if (blockedEdges.size && blockedEdges.has(edgeKey(edge, map))) continue
      if (towerCooldownBlocked && (edge.to === "e_tower" || isTowerMap(edge.to))) continue
      // Don't route through another town's Kafra if Butterfly Wing from start can jump directly in 1 step.
      const nextCost = cost + edge.cost
      if (nextCost > maxCost) continue
      if (nextCost < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nextCost)
        prev.set(edge.to, { from: map, edge })
        queue.push({ map: edge.to, cost: nextCost })
      }
    }
  }

  if (!dist.has(goal)) return undefined
  const steps = []
  for (let cur = goal; cur !== start;) {
    const hop = prev.get(cur)
    if (!hop) return undefined
    const e = hop.edge
    const spot = e.kind === "portal"
      ? nearestSpot(e.portals, hop.from === start ? position : undefined)
      : e.kind === "npc"
        ? nearestSpot(e.spots, hop.from === start ? position : undefined)
        : e.spot
    steps.push({ ...e, from: hop.from, spot })
    cur = hop.from
  }
  steps.reverse()
  return { cost: dist.get(goal), steps }
}
