// How a bot player sees a battleground (Bifrost's own bot logic). The class AI in combat.mjs fights monsters and
// looks after its party, so in a battleground the other team is shown to it as monsters and its own team as its
// party: Storm Gust, Sanctuary, Devotion and kiting then work against players the way they do in the field.
//
// On top of that it fights the way players fight each other (each job's part is in playbooks.mjs): a team forms
// up with its front line at the enemy, its casters and archers behind that line in reach of the enemy and its
// healers behind them; it calls one target for everyone to hit; a hurt bot backs off to its healers and comes
// back healed; after a death it gathers with the rest of the respawn wave and buffs before it goes back in; it
// steps out of an enemy's area spell once it sees the casting circle. In Tierra Gorge and Flavius the team
// splits into raiders, a main body and defenders of its own camp (dutyFor), and bots are sent to whichever
// queue needs them (battlegroundQueues).
import { canReach, distance, isWalkable } from "./navigation.mjs"
import { forbiddenInBattle, lineOf, roleOf } from "./playbooks.mjs"

// Enemy area spells worth stepping out of: how far from the aimed cell they reach and how long they keep hurting
// once they land. The reach is the spell's area in rAthena's pre-renewal skill_db (Storm Gust's 9x9 is 4 cells
// out) with a cell more where the spell scatters or pushes (Meteor Storm's meteors, Lord of Vermilion's bolts,
// Storm Gust's knockback). Grand Cross is aimed at its caster's own cell. A `soft` one only slows, blinds or
// burns a little for a long while (Quagmire, Wall of Fog, Bomb): players walk through it to reach their target,
// and a melee bot that waited it out stood still for up to 20 seconds where the two front lines meet.
export const groundDangers = Object.freeze({
  21: { radius: 2, lasts: 1500 }, // Thunderstorm, 5x5
  83: { radius: 5, lasts: 3000 }, // Meteor Storm, meteors over 7x7 with 7x7 splashes
  85: { radius: 5, lasts: 4000 }, // Lord of Vermilion
  89: { radius: 5, lasts: 4600 }, // Storm Gust, 9x9, ten hits 450 ms apart
  91: { radius: 2, lasts: 600 }, // Heaven's Drive, 5x5
  92: { radius: 2, lasts: 10000, soft: true }, // Quagmire, 5x5
  229: { radius: 1, lasts: 20000, soft: true }, // Bomb (Acid Demonstration's fire), 3x3
  254: { radius: 2, lasts: 1200 }, // Grand Cross, a cross inside 5x5
  404: { radius: 2, lasts: 12000, soft: true }, // Wall of Fog, 5x3, blinds
  484: { radius: 2, lasts: 9000 }, // Gravitation Field, 5x5
})

const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/**
 * Remembers an enemy's area spell, from its casting circle (`castMs` before it lands) or from its landing. It
 * counts from `seen`, so a bot reacts as late as a player who has to notice the circle first.
 */
export function noteDanger(dangers, { source, skill, x, y, now, castMs = 0, seen = now }) {
  const look = groundDangers[skill]
  if (!look || !Number.isFinite(x) || !Number.isFinite(y)) return
  // A spell seen while it was cast and seen again when it lands keeps the moment it was first noticed.
  const key = `${source}:${skill}:${x},${y}`
  const from = Math.min(dangers.get(key)?.from ?? seen, seen)
  dangers.set(key, { x, y, radius: look.radius, from, until: now + castMs + look.lasts, soft: Boolean(look.soft) })
}

/**
 * The enemy spell `cell` stands in, if any; with `soft: false`, only one worth stepping out of or not walking
 * into (groundDangers). Spells that are over are forgotten.
 */
export function dangerAt(dangers, cell, now, margin = 0, { soft = true } = {}) {
  if (!cell) return undefined
  for (const [key, danger] of dangers) {
    if (danger.until <= now) {
      dangers.delete(key)
      continue
    }
    if (!soft && danger.soft) continue
    if (danger.from <= now && chebyshev(cell, danger) <= danger.radius + margin) return danger
  }
  return undefined
}

/**
 * The nearest cell out of every enemy spell that the bot can walk to, leaning towards `towards` (its own team or
 * base) so that it does not dodge into the other team.
 * @param {any} grid
 * @param {{ x: number, y: number }} from
 * @param {Map<any, any>} dangers
 * @param {number} now
 * @param {{ towards?: { x: number, y: number }, reach?: number }} [options]
 */
export function escapeCell(grid, from, dangers, now, { towards, reach = 9 } = {}) {
  if (!grid || !from) return undefined
  const cells = []
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const cell = { x: from.x + dx, y: from.y + dy }
      if (!isWalkable(grid, cell.x, cell.y) || dangerAt(dangers, cell, now, 1)) continue
      cells.push({ cell, score: chebyshev(from, cell) * 2 + (towards ? chebyshev(cell, towards) * 0.25 : 0) })
    }
  }
  cells.sort((a, b) => a.score - b.score)
  for (const { cell } of cells.slice(0, 12)) if (canReach(grid, from, cell, 1500)) return cell
  return undefined
}

const defaultPrey = Object.freeze({ support: 6, caster: 5, ranged: 2, tank: -3, peel: 2 })

/**
 * The enemy player this bot should go after (an id), or undefined. By default a player who is casting, a healer
 * and a spellcaster come before the tank in front of them, then whoever is hurt and close; `prey` weighs the
 * enemy's part another way (playbooks.mjs: a front line peels whoever hits its casters, an assassin dives for
 * the healers). A melee bot leaves alone an enemy who stands inside the other team's area spell. The choice
 * holds for a few seconds, as a player's does.
 * @param {any} view
 * @param {{ now?: number, previous?: any, melee?: boolean, dangers?: any, range?: number, prey?: Record<string, number> }} [options]
 */
export function chooseFocus(view, { now, previous, melee = false, dangers, range = 14, prey = defaultPrey } = {}) {
  let best
  let bestScore = -Infinity
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    const away = distance(view.self.position, unit.position)
    if (away > range) continue
    let score = -away
    if ((unit.castingUntil ?? 0) > now) score += 6
    score += prey[roleOf.get(unit.job)] ?? 0
    // Hitting one of this bot's casters or healers.
    const victim = view.aggroTargets?.get(unit.id)
    if (victim !== undefined && lineOf(view.party?.members.get(victim)?.job) !== "front") score += prey.peel ?? 0
    if (unit.maxHp > 0 && unit.hp >= 0) score += (1 - unit.hp / unit.maxHp) * 6
    if (unit.opt1 === 1 || unit.opt1 === 2) score -= 4
    if (melee && dangers && dangerAt(dangers, unit.position, now, 0, { soft: false })) score -= 12
    if (previous && unit.id === previous.id && now < previous.until) score += 4
    if (score > bestScore) {
      bestScore = score
      best = unit
    }
  }
  return best?.id
}

/**
 * Where a bot of formation `line` that is backing off goes: a healer to `rear`, its team's rear, where it heals
 * itself; any other bot to its team's nearest healer, and nowhere when its team has no healer left on the field.
 * With nothing to heal it, a bot that backed off to the rear anyway stood there 20 seconds at a time, waiting for
 * HP that did not come, while its team fought on; it drinks and fights instead.
 */
export const refugeFor = (view, line, rear) => (line === "back" ? rear : nearestHealer(view))

/** Where a badly hurt bot falls back to: its team's nearest living healer, if one is on the field. */
export function nearestHealer(view) {
  let best
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || roleOf.get(member.job) !== "support") continue
    const at = view.units.get(member.accountId)?.position ?? (member.x || member.y ? { x: member.x, y: member.y } : undefined)
    if (!at) continue
    const away = distance(view.self.position, at)
    if (!best || away < best.away) best = { at, away }
  }
  return best?.at
}

// KVM (npc/battleground/kvm/kvm01.txt; kvm02.txt and kvm03.txt raise the same walls on bat_c02 and bat_c03). Each
// team waits out the minute of preparation in a pen around its respawn point (RespawnX/RespawnY in
// db/battleground_db.yml: 52,129 and 147,55), whose mouth OnInit closes for good with two setwall lines running
// north-east (direction 7). When the fight starts, bg_warp puts the teams on the field in front of their pens
// (OnTimer61000), and a player who dies there comes back in the pen, out of the fight until the next match. The
// map cache knows none of it: bots marched on the other team's respawn point, and a team pushed back to its pen
// kited, dodged and fell back into it; the server refused 19 in 20 of those walks while the other team hit them.
const northEast = (x, y, size) => Array.from({ length: size }, (_, step) => ({ x: x + step, y: y + step }))
const kvm = {
  entries: [{ x: 61, y: 120 }, { x: 138, y: 63 }],
  walls: [...northEast(54, 122, 6), ...northEast(55, 122, 5), ...northEast(140, 56, 6), ...northEast(140, 57, 5)],
  // The cells behind the walls: Guillaume's pen north-west of the line y - x = 68 that the wall from 54,122 runs
  // along, Croix's south-east of the line x - y = 84 from 140,56.
  pens: [({ x, y }) => x <= 59 && y >= 122 && y - x > 68, ({ x, y }) => x >= 140 && y <= 61 && x - y > 84],
}
const kvmMaps = new Set(["bat_c01", "bat_c02", "bat_c03"])

/**
 * Which side of KVM's walls `cell` is on: the pen it lies in (0 for Guillaume's, 1 for Croix's) or -1 for the
 * field, and -1 everywhere on another map.
 */
export function penAt(map, cell) {
  if (!cell || !kvmMaps.has(mapKey(map))) return -1
  return kvm.pens.findIndex(inPen => inPen(cell))
}

// The two team bases of each arena: in KVM where each team comes onto the field (its respawn point is walled
// off), and where Tierra Gorge and Flavius send each team at the start (bg_warp in
// npc/battleground/tierra/tierra01.txt and flavius/flavius01.txt).
const bases = Object.freeze({
  bat_c01: kvm.entries,
  bat_c02: kvm.entries,
  bat_c03: kvm.entries,
  bat_a01: [{ x: 352, y: 342 }, { x: 353, y: 52 }],
  bat_a02: [{ x: 352, y: 342 }, { x: 353, y: 52 }],
  bat_b01: [{ x: 87, y: 75 }, { x: 311, y: 224 }],
  bat_b02: [{ x: 87, y: 75 }, { x: 311, y: 224 }],
})

export const isBattlegroundMap = map => /^bat_[abc]0\d$/i.test(String(map ?? "").replace(/\.gat$/i, ""))

/**
 * Whether any of `bots` is in a match, or has been called into one ("entering") and not yet arrived. Signing
 * out then would leave a team short in front of the players who are in it, so a new gear tier waits for this to
 * be false (scripts/bots.mjs).
 */
export const inMatch = bots => bots.some(bot => isBattlegroundMap(bot.map) || bot.queue === "entering")

const mapKey = map => String(map ?? "").replace(/\.gat$/i, "").toLowerCase()

// The battlegrounds bots queue for, by the names rAthena's db/battleground_db.yml gives them. `required` is its
// MinPlayers (a match starts once both teams have that many), `teamSize` Bifrost's MaxPlayers
// (rathena/db/bifrost_battleground_db.yml). The two lower KVM brackets need characters under level 80, which
// battleground bots are not.
export const battlegroundQueues = Object.freeze([
  { name: "KVM (Level 80 and up)", maps: ["bat_c01"], required: 5, teamSize: 5 },
  { name: "Tierra Gorge", maps: ["bat_a01", "bat_a02"], required: 6, teamSize: 10 },
  { name: "Flavius", maps: ["bat_b01", "bat_b02"], required: 6, teamSize: 10 },
])

/** The queue whose matches are fought on `map`, if bots fill it. */
export const queueForMap = map => battlegroundQueues.find(queue => queue.maps.includes(mapKey(map)))

/**
 * How many more bots `queue` wants in its line just now. With no match on, one short of a match
 * (2 x required - 1), so that a match always starts with a player. During a match, enough to bring both teams
 * to full size: rAthena puts whoever queues while a match is on into it, on the smaller side
 * (bg_queue_join_multi). `playing` are the bots in the match, `lined` the bots queued or on their way in,
 * `players` the people the bots have seen fighting in it. The line is never longer than one short of a match
 * either way: a match that is over looks like one short of bots while they leave, and its queue already takes
 * the next match's line (rathena/patches/battleground-requeue.patch), which bots alone must not start.
 */
export function queueWants(queue, { playing = 0, lined = 0, players = 0 }) {
  const short = 2 * queue.required - 1 - lined
  if (playing > 0) return Math.max(0, Math.min(2 * queue.teamSize - playing - players - lined, short))
  return Math.max(0, short)
}

// The part each battleground bot plays in a team (builds.mjs battlegroundGroups), taken in turn when bots are
// sent to a queue, so that the queue can split them either way and both sides still have a healer.
export const teamParts = Object.freeze(["healer", "front", "magic", "range", "damage"])

/**
 * Which of `free` bots ({ group, playedAt }) go to a queue that wants `count`: the parts in turn, and within a
 * part whoever played longest ago, so that every bot takes its turn and no two matches look alike.
 */
export function chooseForQueue(free, count, random = Math.random) {
  const order = free.map(bot => ({ bot, key: random() })).sort((a, b) => (a.bot.playedAt ?? 0) - (b.bot.playedAt ?? 0) || a.key - b.key)
  const chosen = []
  let turn = Math.floor(random() * teamParts.length)
  while (chosen.length < count && order.length) {
    const part = teamParts[turn++ % teamParts.length]
    const at = order.findIndex(entry => entry.bot.group === part)
    chosen.push(order.splice(at >= 0 ? at : 0, 1)[0].bot)
  }
  return chosen
}

// ---- Tierra Gorge and Flavius: battles won by destroying the other team's camp ----
//
// Guillaume's team (TeamA) holds the north of Tierra Gorge and the west of Flavius, Croix's (TeamB) the south and
// the east. The objects are bg_monster units with the names the scripts give them (npc/battleground/tierra/
// tierra01.txt, flavius/flavius01.txt; the 02 arenas are copies on bat_a02 and bat_b02).
const tierra = {
  sideAt: ({ y }) => (y >= 200 ? "guillaume" : "croix"),
  ownerOf(unit) {
    const name = unit.name ?? ""
    if (/^Food Storage/i.test(name)) return "guillaume"
    if (/^Food Depot/i.test(name)) return "croix"
    if (/^Barricade/i.test(name)) return unit.position?.y >= 200 ? "guillaume" : "croix"
    if (/^Neutrality Flag/i.test(name)) return "neutral"
    if (/^Guillaume/i.test(name)) return "guillaume"
    if (/^Croix/i.test(name)) return "croix"
    return undefined
  },
  // The Food Storage (177,345) and Food Depot (167,50), and the Neutrality Flag on the way (273,203). A captured
  // flag is guarded by 457,599 HP Camp Guardians; going through them is not worth a fight. The flag is the main
  // body's: raiders pass it by on their way to the Depot, and defenders stay at their post.
  targets(unit, enemy, state, duty) {
    const owner = tierra.ownerOf(unit)
    if (owner === "neutral") return duty !== "raid" && duty !== "defend"
    return owner === enemy && /^Food (Storage|Depot)/i.test(unit.name ?? "")
  },
  march: (side) => (side === "guillaume" ? { x: 168, y: 54 } : { x: 177, y: 341 }),
  // The main body takes the Neutrality Flag first: the team that brings it down respawns beside the middle and
  // gets three Camp Guardians there (OBJ#bat_a01_n in tierra01.txt). Once either side holds it the body pushes
  // on the other camp's Food Depot, and leaves the Guardians alone.
  mainBody: "hold",
  hold: (side, state) => (state.flag ? tierra.march(side) : { x: 273, y: 203 }),
  // Where defenders wait: a few cells in front of their own Food Storage (177,345) or Food Depot (167,50), on
  // the side the raiders come from (walkable cells in the map cache).
  guard: { guillaume: { x: 176, y: 335 }, croix: { x: 166, y: 58 } },
  // The barricade walls (setwall "bat_a01",186,266,16,6 and 170,129,16,6, with a Barricade monster on each cell
  // and one more): the server keeps them up until a barricade falls, and the map cache does not know them.
  walls: [{ from: 185, to: 201, y: 266 }, { from: 169, to: 185, y: 129 }],
}

const flavius = {
  sideAt: ({ x }) => (x < 200 ? "guillaume" : "croix"),
  ownerOf(unit) {
    const name = unit.name ?? ""
    if (/^Pink Crystal/i.test(name)) return "guillaume"
    if (/^Blue Crystal/i.test(name)) return "croix"
    if (/^Guillaume/i.test(name)) return "guillaume"
    if (/^Croix/i.test(name)) return "croix"
    return undefined
  },
  // Each Crystal cannot be hurt while its two Camp Guardians stand (UMOB_DMGIMMUNE until they fall).
  targets(unit, enemy, state) {
    if (flavius.ownerOf(unit) !== enemy) return false
    return /Crystal/i.test(unit.name ?? "") ? Boolean(state.guardiansDown?.[enemy]) : /Guardian/i.test(unit.name ?? "")
  },
  // Guillaume's Crystal stands at 61,150 behind its Guardians at 108,141 and 108,159; Croix's at 328,150 behind
  // 307,138 and 307,160.
  march(side, state) {
    const enemy = side === "guillaume" ? "croix" : "guillaume"
    const down = state.guardiansDown?.[enemy]
    if (enemy === "croix") return down ? { x: 325, y: 150 } : { x: 305, y: 149 }
    return down ? { x: 64, y: 150 } : { x: 110, y: 150 }
  },
  // Flavius has no flag: the main body goes for the other camp's Guardians and Crystal.
  mainBody: "attack",
  hold: (side, state) => flavius.march(side, state),
  // Defenders wait between their own Crystal and its two Guardians, where raiders have to come.
  guard: { guillaume: { x: 100, y: 150 }, croix: { x: 315, y: 150 } },
  walls: [],
}

const battlefields = Object.freeze({ bat_a01: tierra, bat_a02: tierra, bat_b01: flavius, bat_b02: flavius })

/**
 * What a team asks of one match: the target it calls (`focus`), the enemies it has opened for a finisher with
 * Lex Aeterna (`opened`, id to until), the teammates already under a Paladin's Devotion (`guarded`, id to until:
 * a player devoted by one cannot be devoted by another), the area spells it has down (`areas`), and each bot's
 * duty by name. A team's bots share one plan, as players share a voice channel (runBots keeps one per map and
 * team).
 */
export const freshTeamPlan = () => ({ focus: undefined, opened: new Map(), guarded: new Map(), areas: [], duties: new Map() })

/**
 * The duty of a bot of `group` (builds.mjs battlegroundGroups) and formation `line` in its team, given once and
 * kept for the match. In Tierra Gorge and Flavius players split into attack and defence: the melee damage
 * dealers "raid" the other camp, slipping past the fight and turning only on an enemy in their way; one bot in
 * five (at least one, never a healer or a raider) stays to "defend" its own; the others are the main body
 * ("hold" takes Tierra's flag first; "attack" in Flavius goes for the Guardians). Creators and Alchemists throw
 * from behind the front and heal with their potions, so they go with the main body. Two teams that only fight
 * each other in the middle, healed by their priests, never end a battle. KVM has no camp: everyone attacks.
 */
export function dutyFor(team, map, { name, group, line }) {
  if (team.duties.has(name)) return team.duties.get(name)
  const field = battlefields[mapKey(map)]
  const duties = [...team.duties.values()]
  let duty = "attack"
  if (field && group === "damage" && line === "front") duty = "raid"
  else if (field) {
    const defenders = duties.filter(each => each === "defend").length
    duty = group !== "healer" && defenders < Math.max(1, Math.floor((duties.length + 1) / 5)) ? "defend" : field.mainBody
  }
  team.duties.set(name, duty)
  return duty
}

// How close an enemy player has to be before a raider turns to fight it.
export const raiderReach = 4
// How far from its post a defender goes after an enemy.
export const defenderReach = 12

/**
 * Where a bot of `side` with `duty` goes when no enemy is near (Tierra Gorge and Flavius): the other camp's
 * object or what guards it ("attack", "raid"), the flag and then the other camp ("hold"), or its own post
 * ("defend").
 */
export function dutyPoint(map, side, duty, state = freshFieldState()) {
  const field = battlefields[mapKey(map)]
  if (!field || !side) return undefined
  if (duty === "defend") return field.guard[side]
  return duty === "hold" ? field.hold(side, state) : field.march(side, state)
}

/** Whether `map` is a battleground won by destroying the other camp (Tierra Gorge, Flavius). */
export const hasObjectives = map => Boolean(battlefields[mapKey(map)])

/** Which team ("guillaume" or "croix") a bot fights for, from where it arrived on `map`. */
export function sideFor(map, arrival) {
  const field = battlefields[mapKey(map)]
  return field && arrival ? field.sideAt(arrival) : undefined
}

/**
 * What a bot on `map` has heard so far: which Crystals have lost their Guardians (Flavius), and which camp took
 * the Neutrality Flag (Tierra Gorge).
 */
export const freshFieldState = () => ({ guardiansDown: { guillaume: false, croix: false }, flag: undefined })

/**
 * Takes in a line the battleground announced to the map (mapannounce in flavius01.txt and tierra01.txt): the
 * Guardians of a Crystal have fallen, a Crystal was destroyed, which starts a new round with both camps whole
 * again, or a camp captured Tierra Gorge's Neutrality Flag.
 */
export function noteAnnouncement(state, text) {
  const slain = /Guardian protecting (Guillaume|Croix)'s Crystal has been slain/i.exec(text ?? "")
  if (slain) {
    state.guardiansDown[slain[1].toLowerCase()] = true
    return true
  }
  const flag = /(Guillaume|Croix) captured a Neutrality Flag/i.exec(text ?? "")
  if (flag) {
    state.flag = flag[1].toLowerCase()
    return true
  }
  if (/(Guillaume|Croix)'s Crystal has been destroyed/i.test(text ?? "")) {
    state.guardiansDown = { guillaume: false, croix: false }
    return true
  }
  return false
}

/**
 * Remembers where the bot saw the other camp's objects. A team's bots share one record, as players call out a
 * target: Flavius's Camp Guardians chase whoever hits them far from where they stand at first, and a team that
 * waited at the empty spot never brought them down. Tierra Gorge's Neutrality Flag is no camp's: a raider that
 * took the team's sighting of it for its goal stopped at the flag fight instead of going on to the Depot.
 */
export function noteSightings(sightings, view, now) {
  for (const unit of view.units.values()) {
    if (!unit.objective || !unit.position || unit.dead || /^Neutrality Flag/i.test(unit.name ?? "")) continue
    sightings.set(unit.id, { position: unit.position, at: now })
  }
}

/** The nearest of the other camp's objects a teammate saw in the last `maxAge` milliseconds, if any. */
export function nearestSighting(sightings, from, now, maxAge = 30000) {
  let best
  for (const [id, seen] of sightings) {
    if (now - seen.at > maxAge) {
      sightings.delete(id)
      continue
    }
    const away = distance(from, seen.position)
    if (!best || away < best.away) best = { position: seen.position, away }
  }
  return best?.position
}

/** `grid` with the walls a battleground's script raises and the map cache does not show. */
export function withBattlefieldWalls(map, grid) {
  const field = battlefields[mapKey(map)]
  const kvmWalls = kvmMaps.has(mapKey(map)) ? kvm.walls : []
  if (!grid || (!field?.walls.length && !kvmWalls.length)) return grid
  const cells = new Uint8Array(grid.cells)
  for (const wall of field?.walls ?? []) {
    for (let x = wall.from; x <= wall.to; x++) cells[wall.y * grid.width + x] = 0
  }
  for (const { x, y } of kvmWalls) cells[y * grid.width + x] = 0
  return { ...grid, cells }
}

/**
 * The other camp's object (or the neutral flag) this bot should hit when no enemy player is in reach: the one
 * that wins the battle first, then the nearest.
 */
export function objectiveFocus(view, { map, side, state = freshFieldState(), range = 16 }) {
  const field = battlefields[mapKey(map)]
  if (!field || !side) return undefined
  let best
  for (const unit of view.units.values()) {
    if (!unit.objective || unit.dead || !unit.position) continue
    const away = distance(view.self.position, unit.position)
    if (away > range) continue
    const score = away - (/Crystal|Food (Storage|Depot)/i.test(unit.name ?? "") ? 20 : 0)
    if (!best || score < best.score) best = { unit, score }
  }
  return best?.unit.id
}

/** The base of the other team: the one farther from where this bot arrived. */
export function enemyBaseFor(map, arrival) {
  const pair = bases[String(map).replace(/\.gat$/i, "").toLowerCase()]
  if (!pair || !arrival) return undefined
  return distance(arrival, pair[0]) > distance(arrival, pair[1]) ? pair[0] : pair[1]
}

/** This bot's own base: the one nearer to where it arrived. */
export function ownBaseFor(map, arrival) {
  const pair = bases[String(map).replace(/\.gat$/i, "").toLowerCase()]
  if (!pair || !arrival) return undefined
  return distance(arrival, pair[0]) > distance(arrival, pair[1]) ? pair[1] : pair[0]
}

/**
 * The combat context the class AI should see in a battleground. `camp` is this bot's team, `camps` every known
 * character's team, `teamHealth` teammates' HP and `teamPositions` their places on the minimap, from the
 * server's team packets. Enemy players farther than `reach` from `around` (the bot itself, or a defender's post)
 * are left out, and so are the camp objects that are not this bot's `duty` (dutyFor). Skills the map forbids are
 * not offered (playbooks.mjs forbiddenInBattle), nor the ones the bot's playbook `spares`.
 */
/** @param {any} ctx @param {Record<string, any>} team the bot's side of the field, as battle-tick.mjs keeps it */
export function battleView(ctx, {
  camp, camps, teamHealth = new Map(), teamPositions = new Map(), focus, side, field: state = freshFieldState(), reach = Infinity, around, duty, spares = [],
}) {
  if (!camp) return ctx
  const field = battlefields[mapKey(ctx.map)]
  const enemy = side === "guillaume" ? "croix" : side === "croix" ? "guillaume" : undefined
  const origin = around ?? ctx.self.position
  const units = new Map()
  /** @type {Map<number, any>} */
  const members = new Map([[ctx.self.accountId, { accountId: ctx.self.accountId, name: ctx.self.name, online: true, map: ctx.map, leader: false }]])
  // A player on the other side of KVM's walls is out of this bot's reach: one who fell waits out the match in its
  // pen, where nobody can hit, heal or join it. A Champion healed a teammate in there for 80 seconds.
  const pen = penAt(ctx.map, ctx.self.position)
  const across = position => penAt(ctx.map, position) !== pen
  for (const [id, unit] of ctx.units) {
    const side = camps.get(id)
    if (unit.kind === 0 && across(unit.position)) continue
    if (unit.kind === 0 && side && side !== camp) {
      // An enemy player, shown to the class AI as a monster it may fight; a raider (`reach`) only fights the
      // ones that stand in its way, a defender the ones that come at its post.
      if (unit.position && origin && distance(origin, unit.position) > reach) continue
      units.set(id, { ...unit, kind: 5, player: true })
      continue
    }
    if (field && unit.kind === 5) {
      // A camp's object: the class AI sees only those of the other camp that are worth hitting now. Its own
      // camp's, and a Crystal its Guardians still shield, cannot be hurt by this bot and would hold it in place.
      if (enemy && field.targets(unit, enemy, state, duty)) units.set(id, { ...unit, objective: true })
      continue
    }
    units.set(id, unit)
    if (unit.kind === 0 && side === camp && id !== ctx.self.accountId) {
      const health = teamHealth.get(id)
      members.set(id, {
        accountId: id, name: unit.name, online: true, map: ctx.map, leader: false, job: unit.job,
        x: unit.position?.x ?? 0, y: unit.position?.y ?? 0, dead: Boolean(unit.dead),
        hp: health?.hp ?? unit.hp, maxHp: health?.maxHp ?? unit.maxHp,
      })
    }
  }
  // Teammates out of sight, known from the minimap: where they are and what they play, so the rows can follow a
  // front line that is out of view. Their HP is left out, so nobody heals or resurrects someone it cannot see.
  for (const [id, { position, job, name = "" }] of teamPositions) {
    if (id === ctx.self.accountId || members.has(id) || ctx.units.has(id) || across(position)) continue
    members.set(id, { accountId: id, name, online: true, map: ctx.map, leader: false, job, x: position.x, y: position.y, dead: false })
  }
  const learnedSkills = ctx.learnedSkills && new Map([...ctx.learnedSkills].filter(([skill]) => !forbiddenInBattle.has(skill) && !spares.includes(skill)))
  return { ...ctx, units, party: { id: -camp, name: "", members }, stance: "aggressive", focus, learnedSkills }
}

/**
 * The shape of this bot's team around it: where its front line stands (the middle of its living front liners
 * within `range`, or with none that close the nearest one within `follow`, for a row that fell behind), the
 * enemy player nearest that line, this bot's place in its own row (`slot` of `slots`, by account id, so
 * neighbours spread out along the row instead of stacking on one cell), and how far off the nearest teammate
 * of the casting or healing rows is (`rows`, within `follow`), for a front line to wait for them. Only the
 * teammates `with` this bot count: the main body does not form up on a defender at its post, nor on a raider.
 */
/**
 * @param {any} view
 * @param {any} line
 * @param {{ range?: number, follow?: number, with?: (member: any) => boolean }} [options]
 */
export function teamShape(view, line, { range = 18, follow = 45, with: alongside = (..._) => true } = {}) {
  const here = view.self.position
  let fronts = []
  let ahead
  let rows
  const row = [view.self.accountId]
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || !(member.x || member.y) || !alongside(member)) continue
    const away = distance(here, member)
    const memberLine = lineOf(member.job)
    if (memberLine === "front" && away <= follow && (!ahead || away < distance(here, ahead))) ahead = member
    if (memberLine !== "front" && away <= follow && (rows === undefined || away < rows)) rows = away
    if (away > range) continue
    if (memberLine === "front") fronts.push(member)
    if (memberLine === line) row.push(member.accountId)
  }
  if (line === "front") fronts.push({ x: here.x, y: here.y })
  if (!fronts.length && ahead) fronts = [ahead]
  const front = fronts.length
    ? { x: fronts.reduce((sum, at) => sum + at.x, 0) / fronts.length, y: fronts.reduce((sum, at) => sum + at.y, 0) / fronts.length }
    : undefined
  let enemy
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position || distance(here, unit.position) > range) continue
    const away = distance(front ?? here, unit.position)
    if (!enemy || away < enemy.away) enemy = { at: unit.position, away }
  }
  row.sort((a, b) => a - b)
  return { front, enemy: enemy?.at, slot: row.indexOf(view.self.accountId), slots: row.length, rows }
}

/**
 * A row follows a moving front, but never appoints a stationary player as a permanent leader. Each bot has
 * its own patience; after that it advances independently until the front catches up or the map changes.
 */
export function marchIndependently(memory, { front, goal, now, patience = 5000 }) {
  if (!front || !goal) return true
  if (!memory.front || distance(memory.front, front) >= 2) {
    memory.front = { ...front }
    memory.since = now
  }
  return now - memory.since >= patience
}

/**
 * Where a bot of the "mid" or "back" row stands (undefined for the front row, which walks into the fight).
 * Facing the enemy, or with none in sight the `goal` the team walks to: a caster or archer stands `reach` cells
 * short of the enemy but never ahead of its front line, a healer `reach` cells behind the front line, and on the
 * march the mid row walks 3 cells behind the front and the back row 6. Rows spread two cells apart across.
 * With a `home` (the team's base) the rows face from it towards the `goal`: once two front lines mix on a flag
 * or in the middle of KVM, the way from the front to the nearest enemy turns any way, and the rows with it.
 */
export function battleSpot({ line, reach, front, enemy, goal, self, home, slot = 0, slots = 1 }) {
  if (line === "front") return undefined
  const base = front ?? self
  const toward = enemy ?? goal
  if (!base || !toward) return undefined
  const facing = home && goal && Math.hypot(goal.x - home.x, goal.y - home.y) >= 1 ? { from: home, to: goal } : { from: base, to: toward }
  const length = Math.hypot(facing.to.x - facing.from.x, facing.to.y - facing.from.y)
  if (length < 1) return undefined
  const axis = { x: (facing.to.x - facing.from.x) / length, y: (facing.to.y - facing.from.y) / length }
  const back = (from, cells) => ({ x: from.x - axis.x * cells, y: from.y - axis.y * cells })
  let spot
  if (enemy && line === "mid") {
    spot = back(enemy, reach)
    // Ahead of its own front line: wait two cells behind it until the front closes in.
    if (front && (spot.x - front.x) * axis.x + (spot.y - front.y) * axis.y > -2) spot = back(front, 2)
  } else if (enemy) {
    spot = front ? back(front, reach) : back(enemy, reach + 3)
  } else {
    if (!front) return undefined
    spot = back(front, line === "back" ? 6 : 3)
  }
  const across = (slot - (slots - 1) / 2) * 2
  return { x: Math.round(spot.x - axis.y * across), y: Math.round(spot.y + axis.x * across) }
}

/** The walkable cell nearest `cell` (within 4) that is clear of the enemy's area spells. */
export function openCellNear(grid, cell, dangers, now) {
  if (!grid || !cell) return undefined
  for (let ring = 0; ring <= 4; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const at = { x: cell.x + dx, y: cell.y + dy }
        if (isWalkable(grid, at.x, at.y) && !(dangers && dangerAt(dangers, at, now))) return at
      }
    }
  }
  return undefined
}

/**
 * The target this bot fights: its team's called target while that one is alive and in reach, or one it calls
 * itself (chooseFocus), which the team then takes up for a while. A bot whose playbook `picks` its own (a front
 * line peeling, an assassin diving) does not change the team's call.
 */
export function teamFocus(team, view, { now, picks = "team", prey, melee, dangers, range = 14, previous, holdMs = 8000 }) {
  if (picks === "own") return chooseFocus(view, { now, previous, melee, dangers, range, prey })
  const called = team.focus && team.focus.until > now ? view.units.get(team.focus.id) : undefined
  if (called?.player && !called.dead && called.position && distance(view.self.position, called.position) <= range) return called.id
  const id = chooseFocus(view, { now, previous, melee, dangers, range })
  if (id !== undefined) team.focus = { id, until: now + holdMs }
  return id
}

/** Marks the enemy `id` opened by the team's Lex Aeterna, which lasts until the next hit (about `ms`). */
export const noteOpened = (team, id, now, ms = 5000) => team.opened.set(id, now + ms)

/** Remembers an area spell the team put down at `x`,`y`, so another caster picks a different one there. */
export function noteArea(team, { skill, x, y, now, castMs = 0 }) {
  team.areas = team.areas.filter(area => area.until > now)
  team.areas.push({ skill, x, y, until: now + castMs + (groundDangers[skill]?.lasts ?? 4000) })
}

/**
 * Whether a bot backs off to its healers: once its HP falls below `at` it keeps going until it is back above
 * three quarters. In KVM a death is not undone until the next match, so bots back off a tenth sooner there.
 */
export function retreating(was, health, at, map) {
  const threshold = at + (queueForMap(map)?.name.startsWith("KVM") ? 0.1 : 0)
  return was ? health < 0.75 : health < threshold
}

/**
 * How long a cast by this bot can last before a hit likely cuts it off (combat.mjs castWouldBreak), in
 * milliseconds. None while something has hit it in the last 2 seconds or cut its cast off (`lastHitAt`): the next
 * hit is a moment away. About a second while an enemy archer or performer stands within the 9 cells its shots
 * reach (Range of Double Strafe, Sharp Shooting, Musical Strike and Throw Arrow in db/pre-re/skill_db.yml): it
 * turns on a player who starts to cast, and in recorded matches its shot cut a Jupitel Thunder off a median 1.05
 * seconds into the cast. Otherwise any cast. An enemy merely standing next to the bot is no reason: a wizard
 * there does not hit, and in recorded KVM, Tierra Gorge and Flavius matches the hits alone told the casts that
 * were cut off.
 */
export function castWindowMs(view, { now, lastHitAt = 0 }) {
  if (now - lastHitAt < 2000) return 0
  const archer = [...view.units.values()].some(unit => unit.player && !unit.dead && unit.position
    && roleOf.get(unit.job) === "ranged" && distance(view.self.position, unit.position) <= 9)
  return archer ? 1000 : Infinity
}

/**
 * The nearest living enemy player this bot can see, for walking towards when the class AI has nothing to do.
 * @param {any} view
 * @param {number} [range]
 * @param {{ dangers?: any, now?: number, avoidDanger?: boolean }} [options]
 */
export function nearestEnemy(view, range = 30, { dangers, now, avoidDanger = false } = {}) {
  let best
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    if (avoidDanger && dangers && dangerAt(dangers, unit.position, now, 0, { soft: false })) continue
    const d = distance(view.self.position, unit.position)
    if (d <= range && (!best || d < best.d)) best = { unit, d }
  }
  return best?.unit
}

/**
 * Steps off a tile shared with one or more teammates so bots do not stack on top of each other and soak
 * single-cell AoEs together. Returns an adjacent walkable, safe cell not occupied by any teammate, or undefined
 * when the bot is already clear.
 * @param {any} grid
 * @param {any} here
 * @param {any} view
 * @param {any} dangers
 * @param {number} now
 * @param {{ towards?: any }} [options]
 */
export function unstackCell(grid, here, view, dangers, now, { towards } = {}) {
  if (!grid || !here) return undefined
  const allies = []
  let stacked = false
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || !(member.x || member.y)) continue
    const pos = view.units.get(member.accountId)?.position ?? { x: member.x, y: member.y }
    allies.push(pos)
    if (pos.x === here.x && pos.y === here.y) stacked = true
  }
  if (!stacked) return undefined
  let best
  for (let ring = 1; ring <= 2; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const cell = { x: here.x + dx, y: here.y + dy }
        if (!isWalkable(grid, cell.x, cell.y)) continue
        if (dangers && dangerAt(dangers, cell, now, 0, { soft: false })) continue
        if (allies.some(ally => ally.x === cell.x && ally.y === cell.y)) continue
        const score = ring * 3 + (towards ? chebyshev(cell, towards) * 0.35 : 0)
        if (!best || score < best.score) best = { cell, score }
      }
    }
    if (best) return best.cell
  }
  return undefined
}

/**
 * Picks a safe flanking cell around an enemy or just outside a ground AoE hazard when walking straight at the
 * focus target would step into Storm Gust / Meteor Storm / Grand Cross. Prevents melee bots from freezing idle
 * in front of an active spell.
 * @param {any} grid
 * @param {any} here
 * @param {any} targetPos
 * @param {any} dangers
 * @param {number} now
 * @param {{ towards?: any }} [options]
 */
export function flankCell(grid, here, targetPos, dangers, now, { towards } = {}) {
  if (!grid || !here || !targetPos) return undefined
  let best
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (dx === 0 && dy === 0) continue
      const cell = { x: here.x + dx, y: here.y + dy }
      if (!isWalkable(grid, cell.x, cell.y)) continue
      if (dangers && dangerAt(dangers, cell, now, 0, { soft: false })) continue
      const distTarget = chebyshev(cell, targetPos)
      const distSelf = chebyshev(here, cell)
      if (distSelf < 2) continue
      const score = distTarget * 1.4 + distSelf * 0.5 + (towards ? chebyshev(cell, towards) * 0.2 : 0)
      if (!best || score < best.score) best = { cell, score }
    }
  }
  return best?.cell
}
