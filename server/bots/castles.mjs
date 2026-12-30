// Bifrost's guild orders and room navigation use rAthena's guildcastles.txt warps and agit_main.txt goals. Room
// navigation also covers every other map whose warps lead to cells of the same map (the Geffen Tower, the Prontera
// maze, the Treasure Island caves, building interiors): a walk there has to hop through those warps.
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { isCastleMap } from "./siege.mjs"
import { normalizeMapName } from "./navigation.mjs"

// Emperium locations from the pinned rAthena npc/guild/agit_main.txt (OnStartArena).
export const emperiumSpots = Object.fromEntries(
  Object.entries({
    aldeg: [
      [216, 23],
      [213, 23],
      [205, 31],
      [36, 217],
      [27, 101],
    ],
    gefg: [
      [197, 181],
      [176, 178],
      [244, 166],
      [174, 177],
      [194, 184],
    ],
    payg: [
      [139, 139],
      [38, 25],
      [269, 265],
      [270, 28],
      [30, 30],
    ],
    prtg: [
      [197, 197],
      [157, 174],
      [16, 220],
      [291, 14],
      [266, 266],
    ],
  }).flatMap(([realm, spots]) => spots.map(([x, y], i) => [`${realm}_cas0${i + 1}`, { x, y }])),
)

export function parseCastleWarps(text, { anyMap = false } = {}) {
  const maps = new Map()
  let randomGate
  for (const line of text.split(/\r?\n/)) {
    // Aldebaran 4's last gate is an OnTouch_ script with random destinations, rather than a warp NPC, and so are
    // some rooms of the Prontera maze (prt_maze03's room 24 has no other way out). Each destination is a gate of
    // its own; the walk replans from the server's actual landing room on each hop, so repeated tries get across.
    const script = (anyMap ? /^(\w+),(\d+),(\d+),\d+\s+script\s+/ : /^(aldeg_cas04),(\d+),(\d+),\d+\s+script\s+/).exec(line)
    if (script) randomGate = { map: script[1], x: +script[2], y: +script[3] }
    if (line === "}") randomGate = undefined
    if (randomGate) {
      const jump = new RegExp(`warp "${randomGate.map}",([0-9]+),([0-9]+)`).exec(line)
      if (jump) {
        const list = maps.get(randomGate.map) ?? []
        list.push({ x: randomGate.x, y: randomGate.y, to: { x: +jump[1], y: +jump[2] } })
        maps.set(randomGate.map, list)
      }
    }
    const m = /^(\w+),(\d+),(\d+),\d+\s+warp2?\s+\S+\s+\d+,\d+,(\w+),(\d+),(\d+)/.exec(line)
    if (!m || (!anyMap && !isCastleMap(m[1])) || m[1] !== m[4]) continue
    const list = maps.get(m[1]) ?? []
    list.push({ x: +m[2], y: +m[3], to: { x: +m[5], y: +m[6] } })
    maps.set(m[1], list)
  }
  return maps
}

export async function loadCastleWarps(root) {
  return parseCastleWarps(
    await readFile(path.join(root, ".bifrost/rathena/npc/warps/guildcastles.txt"), "utf8").catch(() => ""),
  )
}

/** Every warp of rAthena's npc/warps that lands on its own map, by map: the gates between a map's rooms. */
export async function loadRoomWarps(root) {
  const dir = path.join(root, ".bifrost/rathena/npc/warps")
  const files = (await readdir(dir, { recursive: true }).catch(() => [])).filter((name) => name.endsWith(".txt")).sort()
  const maps = new Map()
  for (const name of files) {
    const text = await readFile(path.join(dir, name), "utf8").catch(() => "")
    for (const [map, list] of parseCastleWarps(text, { anyMap: true })) maps.set(map, [...(maps.get(map) ?? []), ...list])
  }
  return maps
}

// Label connected walkable rooms once per server map cache. Four-way connectivity also respects the
// client's rule against diagonal corner cutting. Warps are directed edges between these rooms.
const roomCache = new WeakMap()
function rooms(grid) {
  if (roomCache.has(grid)) return roomCache.get(grid)
  const labels = new Int32Array(grid.cells.length)
  const queue = new Int32Array(labels.length)
  let room = 0
  for (let start = 0; start < labels.length; start++) {
    if (!grid.cells[start] || labels[start]) continue
    labels[start] = ++room
    let head = 0,
      tail = 1
    queue[0] = start
    while (head < tail) {
      const at = queue[head++],
        x = at % grid.width,
        y = Math.floor(at / grid.width)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy,
          next = ny * grid.width + nx
        if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height || !grid.cells[next] || labels[next]) continue
        labels[next] = room
        queue[tail++] = next
      }
    }
  }
  roomCache.set(grid, labels)
  return labels
}

/**
 * The next reachable gate toward a point in a different room, or the point itself in the same room.
 * @returns {{ x: number, y: number, portal?: boolean } | undefined}
 */
export function castleWaypoint(grid, from, goal, portals = []) {
  if (!grid || !from || !goal) return undefined
  const labels = rooms(grid)
  const walkablePoint = (p) => {
    for (let radius = 0; radius <= 2; radius++)
      for (let dy = -radius; dy <= radius; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          const x = Math.round(p.x) + dx,
            y = Math.round(p.y) + dy
          if (x >= 0 && y >= 0 && x < grid.width && y < grid.height && labels[y * grid.width + x]) return { x, y }
        }
  }
  const label = (p) => {
    const at = walkablePoint(p)
    return at ? labels[at.y * grid.width + at.x] : 0
  }
  const start = label(from),
    end = label(goal)
  if (!start || !end) return undefined
  if (start === end) return walkablePoint(goal)
  // A gate with several landings (a script's random warp) splits a party that follows its leader through it: the
  // Prontera maze's room 24 sent Turquesa to 14,71 and Ragnhild to 98,151. Such gates are used only when no
  // route of fixed gates gets there.
  const landings = new Map()
  for (const gate of portals) landings.set(`${gate.x},${gate.y}`, (landings.get(`${gate.x},${gate.y}`) ?? 0) + 1)
  const fixed = portals.filter((gate) => landings.get(`${gate.x},${gate.y}`) === 1)
  const search = (gates) => {
    const queue = [{ room: start }],
      seen = new Set([start])
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]
      for (const gate of gates) {
        const next = label(gate.to)
        if (label(gate) !== current.room || !next || seen.has(next)) continue
        const first = current.first ?? gate
        if (next === end) return { ...walkablePoint(first), portal: true }
        seen.add(next)
        queue.push({ room: next, first })
      }
    }
    return undefined
  }
  return (fixed.length < portals.length ? search(fixed) : undefined) ?? search(portals)
}

/** Guild chat authenticates membership on the server; ignore bot echoes and honor optional addressing. */
export function parseGuildOrder(text, botName, botNames = []) {
  const packet = /^(.+?) : (.+)$/.exec(String(text ?? ""))
  if (!packet || botNames.includes(packet[1])) return undefined
  let body = packet[2].trim().toLowerCase()
  const addressed = /^@?([\w]+)[:,]?\s+(.+)$/.exec(body)
  if (addressed && botNames.some((n) => n.toLowerCase() === addressed[1])) {
    if (addressed[1] !== botName.toLowerCase()) return undefined
    body = addressed[2]
  }
  if (/^(retreat|cancel)$/.test(body)) return { action: body, sender: packet[1] }
  const m = /^(siege|defend|rally)(?:\s+(\w+(?:\.gat)?))?(?:\s+(\d+)\s+(\d+))?$/.exec(body)
  if (!m) return undefined
  const map = normalizeMapName(m[2])
  if (m[2] && !isCastleMap(map)) return undefined
  if (m[1] === "siege" && !map) return undefined
  return {
    action: m[1],
    map: map || undefined,
    point: m[3] === undefined ? undefined : { x: +m[3], y: +m[4] },
    sender: packet[1],
  }
}
