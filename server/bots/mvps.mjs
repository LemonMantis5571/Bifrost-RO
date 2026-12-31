// MVP hunting knowledge (Bifrost's own bots): where each Pre-Renewal MVP lives, how hard it is, how a squad sweeps
// a map to find one whose spawn cell is random, and in what order a campaign visits them.
//
// Sources, both at the rAthena commit rathena/Dockerfile pins and both read from the host's copy under
// .bifrost/rathena: the `boss_monster` lines of npc/pre-re/mobs/** (map, spawn rectangle, respawn delay and
// window; a rectangle of 0,0,0,0 means "anywhere on the map") and db/pre-re/mob_db.yml (level, HP, attack,
// defence, race, element, size). The server has no mob_skill_db copy, so what an MVP casts is learnt from the
// telemetry of real fights (mvp-report.mjs, "boss skills seen") rather than assumed here.
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { parse } from "yaml"
import { distance, isWalkable } from "./navigation.mjs"

const spawnLine = /^([a-z0-9_@]+)(?:,(\d+),(\d+)(?:,(\d+),(\d+))?)?\s+boss_monster\s+(.+?)\s+(\d+),(\d+),(\d+),(\d+)/i

/** The MVP spawns in the text of a spawn script: `{ map, x, y, xs, ys, name, id, respawnMs, windowMs }` each. */
export function parseBossSpawns(text) {
  const spawns = []
  for (const line of String(text).split(/\r?\n/)) {
    if (line.startsWith("//")) continue
    const match = spawnLine.exec(line.trim())
    if (!match) continue
    const [, map, x, y, xs, ys, name, id, , respawn, window] = match
    spawns.push({
      map: map.toLowerCase(), x: Number(x ?? 0), y: Number(y ?? 0), xs: Number(xs ?? 0), ys: Number(ys ?? 0),
      name, id: Number(id), respawnMs: Number(respawn), windowMs: Number(window),
    })
  }
  return spawns
}

/** The `Mobs` of mob_db.yml as `{ id, name, level, hp, atk, def, mdef, race, element, elementLevel, size }`, restricted to `ids` when given. */
export function parseMobDb(text, ids, drops) {
  const wanted = ids && new Set(ids)
  const out = new Map()
  for (const mob of parse(String(text))?.Body ?? []) {
    if (wanted && !wanted.has(mob.Id)) continue
    if (mob.Drops) drops?.set(mob.Id, mob.Drops)
    out.set(mob.Id, {
      id: mob.Id, name: mob.Name, level: mob.Level ?? 1, hp: mob.Hp ?? 1, atk: [mob.Attack ?? 0, mob.Attack2 ?? mob.Attack ?? 0],
      def: mob.Defense ?? 0, mdef: mob.MagicDefense ?? 0, race: mob.Race ?? "Formless", element: mob.Element ?? "Neutral",
      elementLevel: mob.ElementLevel ?? 1, size: mob.Size ?? "Medium", mvpExp: mob.MvpExp ?? 0,
    })
  }
  return out
}

const filesUnder = dir => readdirSync(dir).flatMap(name => {
  const full = path.join(dir, name)
  return statSync(full).isDirectory() ? filesUnder(full) : [full]
})

/** Every MVP as `{ ...stats, spawns: [{ map, x, y, xs, ys, respawnMs, windowMs }] }`, from the host's rAthena copy. */
export function loadMvpCatalog(root, monsterStats) {
  const rathena = path.join(root, ".bifrost", "rathena")
  const spawns = filesUnder(path.join(rathena, "npc", "pre-re", "mobs")).filter(file => file.endsWith(".txt"))
    .flatMap(file => parseBossSpawns(readFileSync(file, "utf8")))
  const stats = monsterStats ?? parseMobDb(readFileSync(path.join(rathena, "db", "pre-re", "mob_db.yml"), "utf8"), spawns.map(spawn => spawn.id))
  return buildCatalog(spawns, stats)
}

/** Joins spawn lines to monster stats, one entry per MVP; a spawn of a monster the database lacks is left out. */
export function buildCatalog(spawns, stats) {
  const catalog = new Map()
  for (const spawn of spawns) {
    const mob = stats.get(spawn.id)
    if (!mob) continue
    const entry = catalog.get(spawn.id) ?? { ...mob, spawns: [] }
    entry.spawns.push({ map: spawn.map, x: spawn.x, y: spawn.y, xs: spawn.xs, ys: spawn.ys, respawnMs: spawn.respawnMs, windowMs: spawn.windowMs })
    catalog.set(spawn.id, entry)
  }
  return catalog
}

/**
 * How hard an MVP is for a squad to take, as one number to order a campaign by: its hit points (the length of the
 * fight), its strongest hit (what a front line must take) and its level.
 */
export const difficulty = mob => mob.hp / 100000 + mob.atk[1] / 1500 + mob.level / 50

/**
 * The order a campaign visits MVP spawns in: from `start`, always the next spawn that is cheapest to reach
 * (`travel(from, to)` is the route's cost, undefined when there is no way), with a small push towards the easier
 * ones first so a squad warms up. Every entry is `{ mob, spawn, cost }`. `only` limits it to those ids, `exclude`
 * leaves some out, `limit` stops after so many.
 * @param {any} catalog
 * @param {{ start?: any, travel?: (from: any, to: any) => number | undefined, only?: number[], exclude?: number[], limit?: number, easyFirst?: number }} [options]
 */
export function planCampaign(catalog, { start, travel, only, exclude = [], limit = Infinity, easyFirst = 0.6 } = {}) {
  const left = []
  for (const mob of catalog.values()) {
    if (only && !only.includes(mob.id)) continue
    if (exclude.includes(mob.id)) continue
    for (const spawn of mob.spawns) left.push({ mob, spawn })
  }
  const order = []
  let here = start
  while (left.length && order.length < limit) {
    let best
    for (const entry of left) {
      const cost = entry.spawn.map === here ? 0 : travel(here, entry.spawn.map)
      if (cost === undefined) continue
      const score = cost + difficulty(entry.mob) * easyFirst
      if (!best || score < best.score) best = { ...entry, cost, score }
    }
    if (!best) break
    left.splice(left.findIndex(entry => entry.spawn === best.spawn), 1)
    order.push({ mob: best.mob, spawn: best.spawn, cost: best.cost })
    here = best.spawn.map
  }
  return order
}

/**
 * MVP hunts the bots of the world set out on by themselves (Bifrost's own, like their hunting parties): a level 90
 * leader with four to seven free bots of level 85 or more around it, one of them a healer, goes after an MVP not
 * far off. One hunt at a time in the world; the first some minutes after the host starts, then one every while.
 */
export const worldHuntRules = Object.freeze({
  leaderLevel: 90, memberLevel: 85, fewest: 4, most: 7,
  firstAfterMs: 10 * 60000, everyMs: [45 * 60000, 90 * 60000],
  // An MVP hunted lately (found and killed, or not found) is left alone this long: most take an hour or two to
  // come back (the respawn delay of their spawn line).
  restMs: 2 * 60 * 60000,
  // How far a squad goes: a trip within this cost of the travel graph (bots/travel.mjs).
  maxCost: 10,
  // What a squad can take (squadStrength, canTake): hit points per point of strength, the hardest hit a front line
  // of full strength stands, and how far above the squad's average level the MVP may be.
  hpPerPower: 130000, frontHit: 6500, levelAbove: 5,
})

/**
 * One member's share of a squad's strength ({ level, gear, transcendent }): its level counts from 70 (nothing) to 99
 * (all), times its gear (builds.mjs gearScore, 1 for a full kit), a fifth more for a transcendent job.
 */
export function memberPower({ level, gear = 1, transcendent = false }) {
  const byLevel = Math.max(0, Math.min(1, (level - 70) / 29))
  return byLevel * gear * (transcendent ? 1.2 : 1)
}

/**
 * How strong a squad is (every member, its leader too, as { level, gear, transcendent, archetype }): `power`, the
 * sum of its members' shares; `level`, their average; `front`, the strongest share among those who take the hits
 * (tanks, else melee, else anyone).
 */
export function squadStrength(members) {
  const power = members.reduce((sum, member) => sum + memberPower(member), 0)
  const level = members.length ? members.reduce((sum, member) => sum + member.level, 0) / members.length : 0
  const front = ["tank", "melee", undefined].map(kind => members.filter(member => !kind || member.archetype === kind)).find(group => group.length) ?? []
  return { power, level, front: Math.max(0, ...front.map(memberPower)) }
}

/**
 * Whether a squad of `strength` (squadStrength) can take `mob`: its hit points within what the squad wears down
 * (`hpPerPower` a point), its hardest hit within what the front line stands (`frontHit` at full strength), and its
 * level within `levelAbove` of the squad's average. Five level 85 bots take Eddga or Dracula, not Orc Lord; six level
 * 90 transcendent ones take Baphomet; eight level 99 ones take Amon Ra or Boitata; no squad of eight takes Kiel D-01,
 * Gloom Under Night, Valkyrie Randgris or Ifrit, which need a guild.
 */
export function canTake(strength, mob, rules = worldHuntRules) {
  return mob.hp <= strength.power * rules.hpPerPower
    && mob.atk[1] <= strength.front * rules.frontHit
    && mob.level <= strength.level + rules.levelAbove
}

/**
 * The MVP a squad of the world sets out for from `start`: one of the four nearest and easiest that `squad` (its
 * members, as squadStrength takes them) can take and that has not been hunted within `worldHuntRules.restMs`
 * (`recent` maps an MVP's id to when it was last hunted). `travel(from, to)` gives a trip's cost, or undefined
 * when there is no way. Without a squad every MVP counts.
 * @param {Map<number, any>} catalog
 * @param {{ start?: string, travel?: (from: string, to: string) => number | undefined, squad?: any[], recent?: Map<number, number>,
 *   now?: number, random?: () => number, rules?: any }} [options]
 */
export function chooseWorldHunt(catalog, { start, travel, squad, recent = new Map(), now = Date.now(), random = Math.random, rules = worldHuntRules } = {}) {
  const strength = squad && squadStrength(squad)
  const options = []
  for (const mob of catalog.values()) {
    if (now - (recent.get(mob.id) ?? -Infinity) < rules.restMs) continue
    if (strength && !canTake(strength, mob, rules)) continue
    for (const spawn of mob.spawns) {
      const cost = spawn.map === start ? 0 : travel(start, spawn.map)
      if (cost === undefined || cost > rules.maxCost) continue
      options.push({ mob, spawn, cost, score: cost + difficulty(mob) * 0.6 })
    }
  }
  const near = options.sort((a, b) => a.score - b.score).slice(0, 4)
  if (!near.length) return undefined
  const { score, ...pick } = near[Math.floor(random() * near.length)]
  return pick
}

/**
 * Who goes with `leader` ({ level, archetype }): from `candidates` ({ level, archetype, ... }, free bots close by)
 * those of `rules.memberLevel` or more, a healer and a front line first (errands.mjs pickCompanions), up to
 * `rules.most`. Undefined when fewer than `rules.fewest` would go, or no one of the squad can heal.
 */
export function chooseWorldSquad(leader, candidates, pick, random = Math.random, rules = worldHuntRules) {
  if (leader.level < rules.leaderLevel) return undefined
  const strong = candidates.filter(entry => entry.level >= rules.memberLevel)
  const chosen = pick(leader, strong, rules.most, random)
  if (chosen.length < rules.fewest) return undefined
  if (leader.archetype !== "support" && !chosen.some(entry => entry.archetype === "support")) return undefined
  return chosen
}

/** The cells of the map an MVP spawn can be on: its rectangle, or the whole map when the spawn has none. */
export function spawnArea(grid, spawn) {
  if (spawn.xs > 0 || spawn.ys > 0) {
    return { x0: Math.max(0, spawn.x - spawn.xs), x1: Math.min(grid.width - 1, spawn.x + spawn.xs), y0: Math.max(0, spawn.y - spawn.ys), y1: Math.min(grid.height - 1, spawn.y + spawn.ys) }
  }
  return { x0: 0, x1: grid.width - 1, y0: 0, y1: grid.height - 1 }
}

const eight = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

/**
 * The cells a walker at `from` can get to, by rAthena's rule that a diagonal step needs both side cells open, as
 * room numbers: 0 for a cell out of reach, 1 for the room the walker is in, 2 and up for the rooms behind `gates`
 * (warps that land on the same map, bots/castles.mjs loadRoomWarps; `{x, y, to: {x, y}}`). A gate counts as taken
 * from any reached cell within three of it, because the grid a bot walks on has the warp's own cells closed.
 */
export function reachableCells(grid, from, gates = []) {
  const seen = new Uint16Array(grid.width * grid.height)
  const flood = (x, y, room) => {
    const queue = [x + y * grid.width]
    seen[queue[0]] = room
    for (let head = 0; head < queue.length; head++) {
      const cx = queue[head] % grid.width
      const cy = Math.floor(queue[head] / grid.width)
      for (const [dx, dy] of eight) {
        const nx = cx + dx
        const ny = cy + dy
        if (!isWalkable(grid, nx, ny) || seen[nx + ny * grid.width]) continue
        if (dx && dy && (!isWalkable(grid, cx + dx, cy) || !isWalkable(grid, cx, cy + dy))) continue
        seen[nx + ny * grid.width] = room
        queue.push(nx + ny * grid.width)
      }
    }
  }
  const nearCell = (p, test, reach = 3) => {
    for (let r = 0; r <= reach; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = Math.round(p.x) + dx
          const y = Math.round(p.y) + dy
          if (x >= 0 && y >= 0 && x < grid.width && y < grid.height && test(x, y)) return { x, y }
        }
      }
    }
    return undefined
  }
  const start = { x: Math.round(from.x), y: Math.round(from.y) }
  if (!isWalkable(grid, start.x, start.y)) return seen
  flood(start.x, start.y, 1)
  let room = 1
  for (let opened = true; opened && room < 65535;) {
    opened = false
    for (const gate of gates) {
      if (!nearCell(gate, (x, y) => seen[x + y * grid.width] > 0)) continue
      const landing = nearCell(gate.to, (x, y) => isWalkable(grid, x, y))
      if (!landing || seen[landing.x + landing.y * grid.width]) continue
      flood(landing.x, landing.y, ++room)
      opened = true
    }
  }
  return seen
}

/**
 * The places to walk to, in order, so that every reachable cell of the spawn area comes within `radius` of one:
 * the monster is drawn on a client's screen from about 14 cells, so a stop every `radius` cells (11 by default)
 * leaves no gap. Stops are the reachable cells nearest a lattice, joined by always going to the nearest one next.
 * `coverage` is the share of the area's reachable cells the stops reach, which is below 1 only when `limit` cut
 * the tour short.
 * @param {any} grid
 * @param {any} from
 * @param {{ radius?: number, area?: any, limit?: number, gates?: any[] }} [options]
 */
export function searchWaypoints(grid, from, { radius = 11, area, limit = 400, gates = [] } = {}) {
  const box = area ?? { x0: 0, x1: grid.width - 1, y0: 0, y1: grid.height - 1 }
  const reach = reachableCells(grid, from, gates)
  const inArea = (x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1 && reach[x + y * grid.width] > 0
  const cells = []
  for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) if (inArea(x, y)) cells.push({ x, y, room: reach[x + y * grid.width] })
  if (!cells.length) return { stops: [], coverage: 0, cells: 0, rooms: 0 }
  // A lattice of squares `spacing` wide covers the area; each square gets one stop per room it holds cells of (a
  // maze's wall can split a square between two rooms), on the cell nearest the square's centre so a stop is not
  // parked in its corner. The nearest-neighbour tour below then orders the stops.
  const spacing = radius * 1.25
  const squares = new Map()
  for (const cell of cells) {
    const key = `${cell.room}:${Math.floor(cell.x / spacing)},${Math.floor(cell.y / spacing)}`
    const square = squares.get(key) ?? { cx: (Math.floor(cell.x / spacing) + 0.5) * spacing, cy: (Math.floor(cell.y / spacing) + 0.5) * spacing, pick: cell, best: Infinity }
    const d = distance(cell, { x: square.cx, y: square.cy })
    if (d < square.best) {
      square.best = d
      square.pick = cell
    }
    squares.set(key, square)
  }
  const stops = [...squares.values()].map(square => square.pick)
  const tour = []
  let at = { x: Math.round(from.x), y: Math.round(from.y), room: 1 }
  const pool = [...stops]
  // A room is finished before the next: a stop across a maze wall can be close as the crow flies and a dozen
  // warps away on foot.
  const cost = stop => distance(stop, at) + (stop.room === at.room ? 0 : 1e6)
  while (pool.length && tour.length < limit) {
    let nearest = 0
    for (let i = 1; i < pool.length; i++) if (cost(pool[i]) < cost(pool[nearest])) nearest = i
    at = pool.splice(nearest, 1)[0]
    tour.push(at)
  }
  // Every third cell is enough to measure the share covered, and keeps a 400 by 400 field quick.
  let covered = 0
  let sampled = 0
  for (let i = 0; i < cells.length; i += 3) {
    sampled++
    if (tour.some(stop => distance(stop, cells[i]) <= radius)) covered++
  }
  return { stops: tour.map(({ x, y }) => ({ x, y })), coverage: covered / sampled, cells: cells.length, rooms: new Set(cells.map(cell => cell.room)).size }
}

/**
 * A boss's spells worth stepping out of while it casts them, for `noteBossDanger`. The reach is the skill's area in
 * the pinned rAthena db/pre-re/skill_db.yml; `lasts` is how long it keeps hurting once the cast ends.
 *
 * - Earthquake (653, NPC_EARTHQUAKE) is centred on the caster: its area is 13 cells out at levels 5 and 10, and its
 *   unit hits every 300 ms for 910 ms. Baphomet casts it for 2 s (mob_skill_db.txt) below 80% HP; in the Prontera
 *   maze it hit five bots for 12-19k each after Power Up and the squad was wiped. Two seconds are enough to walk
 *   out from most places in a fight.
 * - Brandish Spear (57) hits a block in front of the caster towards its target (SplashArea 2, up to 4 cells deep at
 *   level 10): Thorgrim took 32.7k and Skadi beside him 18.9k. A 500 ms cast leaves little time, but a bot that sees
 *   it does not walk into the block.
 *
 * Earthquake's damage is split among everyone it hits (skill.cpp skill_unit_onplace_timer, NK_SPLASHSPLIT): alone,
 * Astrid2 took 25k from one hit; four together took 3-5k each. So a bot leaves it only when it can be out before it
 * lands (`canClear`); one that cannot stays with the others and shares it, rather than taking more alone on the way.
 *
 * Hell's Judgement (662) is left out on purpose: its area is 14 cells and its cast 800 ms, so a bot cannot get out
 * and only loses its turn trying. Healers keep everyone topped up for it instead.
 */
export const bossDangers = Object.freeze({
  653: { radius: 13, lasts: 1500, on: "caster", split: true },
  57: { radius: 2, lasts: 400, on: "front", reach: 2 },
})

/**
 * Remembers a boss spell from its casting circle in the same map `battle.mjs` noteDanger keeps, so escapeCell and
 * dangerAt see it too. `caster` and `target` are positions; the danger counts from `seen` (the bot's reaction).
 */
export function noteBossDanger(dangers, { source, skill, caster, target, now, castMs = 0, seen = now }) {
  const look = bossDangers[skill]
  if (!look || !caster) return undefined
  let at = { x: Math.round(caster.x), y: Math.round(caster.y) }
  if (look.on === "front") {
    if (!target) return undefined
    const dx = target.x - caster.x
    const dy = target.y - caster.y
    const length = Math.hypot(dx, dy) || 1
    at = { x: Math.round(caster.x + (dx / length) * look.reach), y: Math.round(caster.y + (dy / length) * look.reach) }
  }
  const key = `boss:${source}:${skill}`
  const danger = { ...at, radius: look.radius, from: seen, lands: now + castMs, until: now + castMs + look.lasts, soft: false, boss: true, skill, key, split: Boolean(look.split) }
  dangers.set(key, danger)
  return danger
}

/**
 * Whether a bot at `here` gets out of `danger` before it lands, walking a cell every `cellMs`. A split spell
 * (Earthquake) is only worth leaving on time: a bot caught half way takes its share alone.
 */
/**
 * Where the hunt's leader walks in the fight when the class AI has nothing to do: toward the MVP when it is more
 * than 12 cells off, or, when nobody in the squad sees it now, to where it was last seen. The leader used to wait
 * for the MVP to come back into someone's sight, and the squad, following it, waited too: on beach_dun only
 * Thorgrim saw Tao Gunka, 26 cells off, and ten bots stood still for twelve seconds.
 */
export function engageWalk(here, mvp, lastSeen) {
  if (mvp) return distance(here, mvp) > 12 ? mvp : undefined
  return lastSeen && distance(here, lastSeen) > 3 ? lastSeen : undefined
}

export function canClear(danger, here, now, cellMs = 150) {
  if (!danger?.split || danger.lands === undefined) return true
  const out = danger.radius + 1 - Math.max(Math.abs(here.x - danger.x), Math.abs(here.y - danger.y))
  return now + Math.max(0, out) * cellMs * 1.2 <= danger.lands + 150
}
