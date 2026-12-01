// How a bot player sees a battleground (Bifrost's own bot logic). The class AI in combat.mjs fights monsters and
// looks after its party, so in a battleground the other team is shown to it as monsters and its own team as its
// party: Storm Gust, Sanctuary, Devotion and kiting then work against players the way they do in the field.
//
// On top of that it fights the way players fight each other: it steps out of an enemy's area spell once it sees the
// casting circle, goes after the enemy who is casting or keeping the other team alive rather than the nearest
// one, and a healer stays with its team instead of walking into the enemy. In Tierra Gorge and Flavius it goes
// for the other camp's Food Depot or Crystal, and it is sent to whichever queue needs it (battlegroundQueues).
import { canReach, distance, isWalkable } from "./navigation.mjs"

// Enemy area spells worth stepping out of: how far from the aimed cell they reach and how long they keep hurting
// once they land. The reach is the spell's area in rAthena's pre-renewal skill_db (Storm Gust's 9x9 is 4 cells
// out) with a cell more where the spell scatters or pushes (Meteor Storm's meteors, Lord of Vermilion's bolts,
// Storm Gust's knockback). Grand Cross is aimed at its caster's own cell.
export const groundDangers = Object.freeze({
  21: { radius: 2, lasts: 1500 }, // Thunderstorm, 5x5
  83: { radius: 5, lasts: 3000 }, // Meteor Storm, meteors over 7x7 with 7x7 splashes
  85: { radius: 5, lasts: 4000 }, // Lord of Vermilion
  89: { radius: 5, lasts: 4600 }, // Storm Gust, 9x9, ten hits 450 ms apart
  91: { radius: 2, lasts: 600 }, // Heaven's Drive, 5x5
  92: { radius: 2, lasts: 10000 }, // Quagmire, 5x5
  229: { radius: 1, lasts: 20000 }, // Bomb (Acid Demonstration's fire), 3x3
  254: { radius: 2, lasts: 1200 }, // Grand Cross, a cross inside 5x5
  404: { radius: 2, lasts: 12000 }, // Wall of Fog, 5x3, blinds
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
  dangers.set(key, { x, y, radius: look.radius, from, until: now + castMs + look.lasts })
}

/** The enemy spell `cell` stands in, if any. Spells that are over are forgotten. */
export function dangerAt(dangers, cell, now, margin = 0) {
  if (!cell) return undefined
  for (const [key, danger] of dangers) {
    if (danger.until <= now) {
      dangers.delete(key)
      continue
    }
    if (danger.from <= now && chebyshev(cell, danger) <= danger.radius + margin) return danger
  }
  return undefined
}

/**
 * The nearest cell out of every enemy spell that the bot can walk to, leaning towards `towards` (its own team or
 * base) so that it does not dodge into the other team.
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

// The part each job plays, for picking whom to go after: the bot roster's own jobs, and the other Transcendent
// and 2nd jobs a player may bring.
const roleOf = new Map([
  [8, "support"], [4009, "support"], [9, "caster"], [4010, "caster"], [16, "caster"], [4017, "caster"],
  [11, "ranged"], [4012, "ranged"], [19, "ranged"], [20, "ranged"], [4020, "ranged"], [4021, "ranged"],
  [7, "tank"], [4008, "tank"], [14, "tank"], [4015, "tank"],
])

/**
 * The enemy player this bot should go after (an id), or undefined. A player who is casting, a healer and a
 * spellcaster come before the tank in front of them, then whoever is hurt and close; a melee bot leaves alone
 * an enemy who stands inside its own team's area spell. The choice holds for a few seconds, as a player's does.
 */
export function chooseFocus(view, { now, previous, melee = false, dangers, range = 14 } = {}) {
  let best
  let bestScore = -Infinity
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    const away = distance(view.self.position, unit.position)
    if (away > range) continue
    let score = -away
    if ((unit.castingUntil ?? 0) > now) score += 6
    const role = roleOf.get(unit.job)
    if (role === "support") score += 6
    else if (role === "caster") score += 5
    else if (role === "ranged") score += 2
    else if (role === "tank") score -= 3
    if (unit.maxHp > 0 && unit.hp >= 0) score += (1 - unit.hp / unit.maxHp) * 6
    if (unit.opt1 === 1 || unit.opt1 === 2) score -= 4
    if (melee && dangers && dangerAt(dangers, unit.position, now)) score -= 12
    if (previous && unit.id === previous.id && now < previous.until) score += 4
    if (score > bestScore) {
      bestScore = score
      best = unit
    }
  }
  return best?.id
}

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

/** Where a healer goes when it has no one to heal: next to the nearest teammate who is not a healer. */
export function followTeammate(view) {
  let best
  for (const member of view.party?.members.values() ?? []) {
    if (member.accountId === view.self.accountId || member.dead || roleOf.get(member.job) === "support") continue
    const at = view.units.get(member.accountId)?.position ?? (member.x || member.y ? { x: member.x, y: member.y } : undefined)
    if (!at) continue
    const away = distance(view.self.position, at)
    if (!best || away < best.away) best = { at, away }
  }
  return best?.at
}

// The two team bases of each arena (RespawnX/RespawnY in rAthena's db/battleground_db.yml): KVM's, and where
// Tierra Gorge and Flavius send each team at the start (bg_warp in npc/battleground/tierra/tierra01.txt and
// flavius/flavius01.txt).
const bases = Object.freeze({
  bat_c01: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
  bat_c02: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
  bat_c03: [{ x: 52, y: 129 }, { x: 147, y: 55 }],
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
  // flag is guarded by 457,599 HP Camp Guardians; going through them is not worth a fight.
  targets(unit, enemy) {
    const owner = tierra.ownerOf(unit)
    if (owner === "neutral") return true
    return owner === enemy && /^Food (Storage|Depot)/i.test(unit.name ?? "")
  },
  march: (side) => (side === "guillaume" ? { x: 168, y: 54 } : { x: 177, y: 341 }),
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
  walls: [],
}

const battlefields = Object.freeze({ bat_a01: tierra, bat_a02: tierra, bat_b01: flavius, bat_b02: flavius })

/**
 * Whether a bot of `part` (builds.mjs battlegroundGroups) raids on `map`: in Tierra Gorge and Flavius a team's
 * damage dealers slip past the fight in the middle and go for the other camp, as players split into attack and
 * defence. Two teams that only fight each other in the middle, healed by their priests, never end a battle.
 */
export const raids = (map, part) => Boolean(battlefields[mapKey(map)]) && part === "damage"

// How close an enemy player has to be before a raider turns to fight it.
export const raiderReach = 4

/** Whether `map` is a battleground won by destroying the other camp (Tierra Gorge, Flavius). */
export const hasObjectives = map => Boolean(battlefields[mapKey(map)])

/** Which team ("guillaume" or "croix") a bot fights for, from where it arrived on `map`. */
export function sideFor(map, arrival) {
  const field = battlefields[mapKey(map)]
  return field && arrival ? field.sideAt(arrival) : undefined
}

/** What a bot on `map` has heard so far: which Crystals have lost their Guardians (Flavius). */
export const freshFieldState = () => ({ guardiansDown: { guillaume: false, croix: false } })

/**
 * Takes in a line the battleground announced to the map (mapannounce in flavius01.txt): the Guardians of a
 * Crystal have fallen, or a Crystal was destroyed, which starts a new round with both camps whole again.
 */
export function noteAnnouncement(state, text) {
  const slain = /Guardian protecting (Guillaume|Croix)'s Crystal has been slain/i.exec(text ?? "")
  if (slain) {
    state.guardiansDown[slain[1].toLowerCase()] = true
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
 * waited at the empty spot never brought them down.
 */
export function noteSightings(sightings, view, now) {
  for (const unit of view.units.values()) {
    if (unit.objective && unit.position && !unit.dead) sightings.set(unit.id, { position: unit.position, at: now })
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

/** Where a bot of `side` heads when nothing is in reach: the other camp's object, or what guards it. */
export function marchPoint(map, side, state = freshFieldState()) {
  const field = battlefields[mapKey(map)]
  return field && side ? field.march(side, state) : undefined
}

/** `grid` with the walls a battleground's script raises and the map cache does not show. */
export function withBattlefieldWalls(map, grid) {
  const field = battlefields[mapKey(map)]
  if (!grid || !field?.walls.length) return grid
  const cells = new Uint8Array(grid.cells)
  for (const wall of field.walls) {
    for (let x = wall.from; x <= wall.to; x++) cells[wall.y * grid.width + x] = 0
  }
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
 * character's team, `teamHealth` teammates' HP from the server's team packets.
 */
export function battleView(ctx, { camp, camps, teamHealth = new Map(), focus, side, field: state = freshFieldState(), reach = Infinity }) {
  if (!camp) return ctx
  const field = battlefields[mapKey(ctx.map)]
  const enemy = side === "guillaume" ? "croix" : side === "croix" ? "guillaume" : undefined
  const units = new Map()
  const members = new Map([[ctx.self.accountId, { accountId: ctx.self.accountId, name: ctx.self.name, online: true, map: ctx.map, leader: false }]])
  for (const [id, unit] of ctx.units) {
    const side = camps.get(id)
    if (unit.kind === 0 && side && side !== camp) {
      // An enemy player, shown to the class AI as a monster it may fight; a raider (`reach`) only fights the
      // ones that stand in its way.
      if (unit.position && ctx.self.position && distance(ctx.self.position, unit.position) > reach) continue
      units.set(id, { ...unit, kind: 5, player: true })
      continue
    }
    if (field && unit.kind === 5) {
      // A camp's object: the class AI sees only those of the other camp that are worth hitting now. Its own
      // camp's, and a Crystal its Guardians still shield, cannot be hurt by this bot and would hold it in place.
      if (enemy && field.targets(unit, enemy, state)) units.set(id, { ...unit, objective: true })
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
  return { ...ctx, units, party: { id: -camp, name: "", members }, stance: "aggressive", focus }
}

/** The nearest living enemy player this bot can see, for walking towards when the class AI has nothing to do. */
export function nearestEnemy(view, range = 30) {
  let best
  for (const unit of view.units.values()) {
    if (!unit.player || unit.dead || !unit.position) continue
    const d = distance(view.self.position, unit.position)
    if (d <= range && (!best || d < best.d)) best = { unit, d }
  }
  return best?.unit
}
