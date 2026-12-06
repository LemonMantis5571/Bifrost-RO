// Reads a run's hunt telemetry (telemetry.mjs) and says what happened in each MVP hunt and where the bots went
// wrong: how long the squad travelled, searched and fought, who dealt the damage, who died, what the MVP cast,
// and a list of defects, each with the time it happened so it can be found in the recording.
//
// Event kinds this reads (who is a bot's name; `hunt` is the hunt's number within the run):
//   hunt.start {hunt, mvp, name, map}      hunt.stage {hunt, stage}        hunt.search {hunt, stops, coverage}
//   hunt.arrived {hunt, map}               mvp.seen {hunt, hp, maxHp}      mvp.state {hunt, hp, maxHp, x, y}
//   mvp.cast {hunt, skill, ground}         mvp.hit {hunt, target, skill, amount}
//   dmg {hunt, target, skill, amount}      act {hunt, kind, skill}         skill.fail {skill, cause}
//   vitals {hunt, hp, maxHp, sp, maxSp, opt1, branch}    death {hunt}   revive {hunt}    stuck {hunt, ms, map, x, y, why}
//   lag {hunt, away, ms}                   mvp.killed {hunt}               mvp.lost {hunt, reason}
//   hunt.end {hunt, outcome, reason}       bot.error {message}             recording.start {wall}
//   route.none {hunt, from, to}            route.giveup {hunt, map, goal, step, to, spot, tries, ms}
//   hunt.gathered {hunt, near, of, missing}
//   escape {hunt, map, x, y, by}   npc.touch {hunt, map, npc}   sitout {hunt, map, deaths}   walk.refused {hunt, map, x, y, confirmed, to}   gate.retry {hunt, map, gate, from}   respawn {hunt, map}
//   cast {hunt, skill, duration}   anchor {hunt, skill, ms}   delay {hunt, skill, ms}   act also has dist and los
// A defect has `code`, `severity` ("high", "medium" or "low"), `hunt`, `who`, `t` (ms into the run) and `detail`.
import { afterCastDelays } from "./combat.mjs"

const seconds = ms => Math.round(ms / 100) / 10
export const mmss = ms => {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

// How long a bot may stand still, fail the same skill, lie dead or sit idle in a fight before it counts as a defect.
export const limits = Object.freeze({
  stuckMs: 12000, failRepeat: 4, failWindowMs: 20000, deadMs: 45000, idleMs: 9000, noDamageMs: 25000, lagMs: 20000, dryMs: 15000, absentMs: 60000,
})

const huntOf = event => event.hunt ?? 0

/** Splits the events by hunt; events outside any hunt (hunt 0) are kept apart for the run-level findings. */
function groupByHunt(events) {
  const hunts = new Map()
  for (const event of events) {
    const id = huntOf(event)
    if (!hunts.has(id)) hunts.set(id, [])
    hunts.get(id).push(event)
  }
  return hunts
}

function timings(events) {
  const at = kind => events.find(event => event.kind === kind)?.t
  const stage = name => events.find(event => event.kind === "hunt.stage" && event.stage === name)?.t
  const start = at("hunt.start")
  const end = events.findLast(event => event.kind === "hunt.end")?.t
  const arrived = at("hunt.arrived") ?? stage("search")
  const seen = at("mvp.seen")
  const engaged = stage("engage") ?? seen
  const killed = at("mvp.killed")
  return {
    start, end, arrived, seen, engaged, killed,
    travelMs: arrived !== undefined && start !== undefined ? arrived - start : undefined,
    searchMs: seen !== undefined && arrived !== undefined ? Math.max(0, seen - arrived) : undefined,
    fightMs: killed !== undefined && engaged !== undefined ? killed - engaged : undefined,
    totalMs: end !== undefined && start !== undefined ? end - start : undefined,
  }
}

/** Damage dealt to the MVP by each member, and what it did to the squad, from the `dmg` and `mvp.hit` events. */
function damage(events) {
  const dealt = new Map()
  const taken = new Map()
  const bySkill = new Map()
  for (const event of events) {
    if (event.kind === "dmg" && event.target === "mvp") dealt.set(event.who, (dealt.get(event.who) ?? 0) + event.amount)
    if (event.kind === "mvp.hit") {
      taken.set(event.target, (taken.get(event.target) ?? 0) + event.amount)
      const key = event.skill ?? "melee"
      const entry = bySkill.get(key) ?? { skill: key, hits: 0, total: 0, max: 0 }
      entry.hits++
      entry.total += event.amount
      entry.max = Math.max(entry.max, event.amount)
      bySkill.set(key, entry)
    }
  }
  return { dealt: Object.fromEntries(dealt), taken: Object.fromEntries(taken), bossSkills: [...bySkill.values()].sort((a, b) => b.total - a.total) }
}

/** What the MVP cast, by skill id: how often, and how often on the ground (an area spell the squad can step out of). */
function casts(events) {
  const bySkill = new Map()
  for (const event of events) {
    if (event.kind !== "mvp.cast") continue
    const entry = bySkill.get(event.skill) ?? { skill: event.skill, casts: 0, ground: 0, longest: 0 }
    entry.casts++
    if (event.ground) entry.ground++
    entry.longest = Math.max(entry.longest, event.duration ?? 0)
    bySkill.set(event.skill, entry)
  }
  return [...bySkill.values()].sort((a, b) => b.casts - a.casts)
}

/** A bot back on its feet: raised by a healer, or sent to its save point (the act the bot itself took). */
const getsUp = event => event.kind === "revive" || event.kind === "respawn" || (event.kind === "act" && event.action === "respawn")

function findDefects(id, events, squadNames) {
  const found = []
  const add = (code, severity, who, t, detail) => found.push({ code, severity, hunt: id, who, t, detail })
  const time = timings(events)
  const end = events.findLast(event => event.kind === "hunt.end")
  const inFight = event => time.engaged !== undefined && event.t >= time.engaged && (time.killed === undefined || event.t <= time.killed)

  if (end?.outcome === "not-found") add("NOT_FOUND", "high", end.who, end.t, `searched ${events.find(e => e.kind === "hunt.search")?.stops ?? "?"} stops (${Math.round((events.find(e => e.kind === "hunt.search")?.coverage ?? 0) * 100)}% of the map) and never saw it`)
  if (end?.outcome === "wipe") add("WIPE", "high", end.who, end.t, end.reason ?? "every member of the squad was down at once")
  if (end?.outcome === "timeout") add("TIMEOUT", "high", end.who, end.t, end.reason ?? "the hunt ran out of time")
  if (end?.outcome === "error") add("HUNT_ERROR", "high", end.who, end.t, end.reason ?? "the hunt stopped on an error")
  for (const event of events.filter(e => e.kind === "mvp.lost")) add("MVP_LOST", "medium", event.who, event.t, event.reason ?? "the MVP left the squad's sight before it died")
  for (const event of events.filter(e => e.kind === "bot.error")) add("BOT_ERROR", "medium", event.who, event.t, event.message)
  // A bot reports the same stand-still again as it grows (12 s, 37 s, 112 s): one defect per place, with the longest.
  const stands = new Map()
  for (const event of events.filter(e => e.kind === "stuck" && e.ms >= limits.stuckMs)) {
    const key = `${event.who}:${event.map}:${event.x},${event.y}`
    const stand = stands.get(key)
    if (!stand) stands.set(key, { first: event, longest: event })
    else if (event.ms > stand.longest.ms) stand.longest = event
  }
  for (const { first, longest } of stands.values()) {
    const extra = [longest.why, longest.foes ? `${longest.foes} monsters near` : undefined, longest.misses ? `${longest.misses} refused walks` : undefined, longest.grid, longest.branch ? `doing: ${longest.branch}` : undefined, longest.route ? `route: ${longest.route}` : undefined].filter(Boolean).join(", ")
    add("STUCK", longest.ms >= 3 * limits.stuckMs ? "high" : "medium", first.who, first.t - limits.stuckMs, `still for ${seconds(longest.ms)} s at ${first.map} ${first.x},${first.y}${extra ? ` (${extra})` : ""}`)
  }
  for (const event of events.filter(e => e.kind === "lag" && e.ms >= limits.lagMs)) add("STRAGGLER", "low", event.who, event.t, `${Math.round(event.away)} cells behind the leader for ${seconds(event.ms)} s`)
  for (const event of events.filter(e => e.kind === "escape")) add("CORNERED", "low", event.who, event.t, `cornered alone at ${event.map} ${event.x},${event.y}, got out by ${event.by}`)
  // One entry per NPC: a script that speaks to whoever enters a map (ids 110013241-2 met the squad on every map of a
  // campaign) would otherwise fill the list with one line per bot and map.
  const touches = new Map()
  for (const event of events.filter(e => e.kind === "npc.touch")) {
    const entry = touches.get(event.npc) ?? { first: event, who: new Set(), maps: new Set() }
    entry.who.add(event.who)
    entry.maps.add(event.map)
    touches.set(event.npc, entry)
  }
  for (const [npc, { first, who, maps }] of touches) {
    add("NPC_TOUCH", "low", who.size > 1 ? `${who.size} bots` : first.who, first.t, `${npc} spoke to ${who.size > 1 ? `${who.size} bots` : "it"} on ${[...maps].join(", ")}; each dialogue was read through and closed`)
  }
  for (const event of events.filter(e => e.kind === "sitout")) add("SAT_OUT", "low", event.who, event.t, `sat the hunt out in ${event.map} after dying ${event.deaths} times`)
  for (const event of events.filter(e => e.kind === "walk.refused")) add("WALK_REFUSED", "medium", event.who, event.t, `the server refused three walks in a row at ${event.map} ${event.x},${event.y} toward ${event.to} (last confirmed at ${event.confirmed ?? "?"})`)
  for (const event of events.filter(e => e.kind === "route.none")) add("NO_ROUTE", "high", event.who, event.t, `knows no way from ${event.from} to ${event.to}`)
  for (const event of events.filter(e => e.kind === "route.giveup")) add("ROUTE_GIVEUP", "medium", event.who, event.t, `gave up the ${event.step}${event.to ? ` to ${event.to}` : ""} at ${event.map} ${event.spot ? `${event.spot.x},${event.spot.y}` : "?"} after ${event.tries} tries in ${seconds(event.ms)} s`)

  // The same skill refused again and again by one bot inside a short window.
  const fails = new Map()
  for (const event of events.filter(e => e.kind === "skill.fail")) {
    const key = `${event.who}:${event.skill}`
    const recent = (fails.get(key) ?? []).filter(t => event.t - t <= limits.failWindowMs)
    recent.push(event.t)
    fails.set(key, recent)
    if (recent.length === limits.failRepeat) add("FAIL_LOOP", "medium", event.who, event.t, `skill ${event.skill} refused ${limits.failRepeat} times in ${seconds(limits.failWindowMs)} s (cause ${event.cause ?? "?"})`)
  }

  // A member lying dead a long time while the fight goes on, with someone alive to raise them.
  const downAt = new Map()
  for (const event of events) {
    if (event.kind === "death") downAt.set(event.who, event.t)
    if (getsUp(event)) {
      const since = downAt.get(event.who)
      if (since !== undefined && event.t - since >= limits.deadMs && inFight({ t: since })) add("DEAD_UNRESSED", "medium", event.who, since, `down for ${seconds(event.t - since)} s before it was raised`)
      downAt.delete(event.who)
    }
  }
  for (const [who, since] of downAt) {
    const until = time.end ?? events.at(-1)?.t ?? since
    if (inFight({ t: since }) && until - since >= limits.deadMs) add("DEAD_UNRESSED", "medium", who, since, `still down ${seconds(until - since)} s later, when the hunt ended`)
  }

  if (time.engaged !== undefined) {
    // A fight in which the MVP's HP stopped falling.
    const states = events.filter(e => e.kind === "mvp.state" && inFight(e) && e.maxHp > 0)
    let flatSince
    for (let i = 1; i < states.length; i++) {
      if (states[i].hp >= states[i - 1].hp) flatSince ??= states[i - 1].t
      else flatSince = undefined
      if (flatSince !== undefined && states[i].t - flatSince >= limits.noDamageMs) {
        add("NO_DAMAGE_WINDOW", "high", states[i].who, flatSince, `the MVP's HP did not fall for ${seconds(states[i].t - flatSince)} s (${states[i].hp}/${states[i].maxHp})`)
        flatSince = undefined
      }
    }
    // A member alive and at the fight that did nothing for a long stretch. One on another map is not idle but
    // absent, which is a defect of its own (below): the Dark Lord hunt counted eight members "idle" that were
    // still walking there, or standing still a few maps away.
    const fightMap = events.find(e => e.kind === "hunt.start")?.map
    const mapOf = new Map()
    const last = new Map(squadNames.map(name => [name, time.engaged]))
    const downNow = new Set()
    const away = new Map()
    const placeOf = new Map()
    for (const event of events) {
      if (event.kind === "vitals" && event.map) {
        mapOf.set(event.who, event.map)
        // A member walking to the MVP is on its way, not idle: Leif2 saw Stormy Knight 22 cells off, round a wall
        // of the Toy Factory, and the whole squad was "idle" for the ten seconds it took to walk there.
        const before = placeOf.get(event.who)
        if (before && before.map === event.map && Math.max(Math.abs(before.x - event.x), Math.abs(before.y - event.y)) >= 2 && last.has(event.who)) last.set(event.who, Math.max(last.get(event.who), event.t))
        placeOf.set(event.who, { map: event.map, x: event.x, y: event.y })
        if (inFight(event) && !event.dead && fightMap && event.map !== fightMap) {
          const entry = away.get(event.who) ?? { since: event.t, until: event.t, maps: new Set() }
          entry.until = event.t
          entry.maps.add(event.map)
          away.set(event.who, entry)
        }
      }
      if (event.kind === "death") downNow.add(event.who)
      if (getsUp(event)) {
        downNow.delete(event.who)
        last.set(event.who, event.t)
      }
      // A High Wizard held in place by its own Gravitation Field is busy, not idle, while the field lasts.
      if (event.kind === "anchor" && last.has(event.who)) last.set(event.who, Math.max(last.get(event.who), event.t + (event.ms ?? 0)))
      // So is a bot casting, and then waiting out the spell's after-cast delay, when rAthena takes no skill from it:
      // Meteor Storm is a 3-second cast and 7 seconds of delay.
      if (event.kind === "cast" && last.has(event.who)) last.set(event.who, Math.max(last.get(event.who), event.t + (event.duration ?? 0) + (afterCastDelays.get(event.skill) ?? 0)))
      if (event.kind === "act" && last.has(event.who) && event.t >= time.engaged) {
        const gap = event.t - last.get(event.who)
        const there = !fightMap || !mapOf.has(event.who) || mapOf.get(event.who) === fightMap
        if (gap >= limits.idleMs && inFight(event) && !downNow.has(event.who) && there) add("IDLE_IN_FIGHT", "medium", event.who, last.get(event.who), `no action for ${seconds(gap)} s during the fight`)
        last.set(event.who, event.t)
      }
    }
    for (const [who, entry] of away) {
      if (entry.until - entry.since >= limits.absentMs) add("ABSENT_FROM_FIGHT", "high", who, entry.since, `away from ${fightMap} for ${seconds(entry.until - entry.since)} s of the fight (on ${[...entry.maps].join(", ")})`)
    }
    // Casters out of SP for long.
    const dry = new Map()
    for (const event of events.filter(e => e.kind === "vitals" && inFight(e) && e.maxSp > 0)) {
      if (event.sp / event.maxSp < 0.05) {
        dry.set(event.who, dry.get(event.who) ?? event.t)
        if (event.t - dry.get(event.who) >= limits.dryMs) {
          add("SP_DRY", "medium", event.who, dry.get(event.who), `under 5% SP for ${seconds(event.t - dry.get(event.who))} s`)
          dry.set(event.who, event.t + 1e9)
        }
      } else dry.delete(event.who)
    }
  }
  return found
}

/**
 * The analysis of a run: `hunts` (one summary each, with timings, damage, boss skills and defects), `defects`
 * (all of them, worst first) and `squad` (what each member did over the whole run).
 */
export function analyze(events) {
  const grouped = groupByHunt(events)
  const squadEvent = events.find(event => event.kind === "squad.formed")
  const squadNames = (squadEvent?.members ?? []).map(member => member.name)
  const recording = events.find(event => event.kind === "recording.start")
  const hunts = []
  const defects = []
  for (const [id, list] of [...grouped].sort((a, b) => a[0] - b[0])) {
    if (id === 0) continue
    const start = list.find(event => event.kind === "hunt.start")
    const end = list.findLast(event => event.kind === "hunt.end")
    const time = timings(list)
    const hits = damage(list)
    const states = list.filter(event => event.kind === "mvp.state" && event.maxHp > 0)
    const found = findDefects(id, list, squadNames)
    defects.push(...found)
    const totalDealt = Object.values(hits.dealt).reduce((sum, value) => sum + value, 0)
    hunts.push({
      hunt: id, name: start?.name, mvp: start?.mvp, map: start?.map, outcome: end?.outcome ?? "unfinished", reason: end?.reason, waitedMs: end?.waitedMs,
      ...time,
      mvpHp: states.length ? { first: states[0].hp, last: states.at(-1).hp, max: states[0].maxHp } : undefined,
      dealt: hits.dealt, taken: hits.taken, dps: time.fightMs ? Math.round(totalDealt / (time.fightMs / 1000)) : undefined,
      bossCasts: casts(list), bossHits: hits.bossSkills.slice(0, 8),
      deaths: list.filter(event => event.kind === "death").map(event => ({ who: event.who, t: event.t })),
      revives: list.filter(event => event.kind === "revive").length,
      potions: list.filter(event => event.kind === "act" && event.action === "useItem").length,
      failures: found.length,
      dodges: list.filter(event => event.kind === "dodge" && !event.stay).length,
      shared: list.filter(event => event.kind === "dodge" && event.stay).length,
      healed: list.filter(event => event.kind === "mvp.heal").reduce((sum, event) => sum + (event.amount ?? 0), 0),
    })
  }
  for (const event of grouped.get(0) ?? []) {
    if (event.kind === "bot.error") defects.push({ code: "BOT_ERROR", severity: "medium", hunt: 0, who: event.who, t: event.t, detail: event.message })
  }
  const order = { high: 0, medium: 1, low: 2 }
  defects.sort((a, b) => order[a.severity] - order[b.severity] || a.t - b.t)
  const squad = {}
  for (const event of events) {
    if (!event.who || event.who === "run" || event.who === "squad") continue
    const entry = squad[event.who] ??= { acts: 0, skills: {}, deaths: 0, fails: 0 }
    if (event.kind === "act") {
      entry.acts++
      if (event.skill !== undefined) entry.skills[event.skill] = (entry.skills[event.skill] ?? 0) + 1
    }
    if (event.kind === "death") entry.deaths++
    if (event.kind === "skill.fail") entry.fails++
  }
  return { hunts, defects, squad, recordingAt: recording?.t, events: events.length, lastT: events.at(-1)?.t ?? 0 }
}

/** The analysis as text for a terminal or a markdown file. `offset` is the video's start on the run's clock. */
export function formatReport(analysis, { offset = analysis.recordingAt } = {}) {
  const clock = ms => (offset === undefined ? mmss(ms) : `${mmss(ms)}${ms >= offset ? ` (video ${mmss(ms - offset)})` : ""}`)
  const out = []
  out.push(`# MVP hunt report`, ``, `${analysis.events} events over ${mmss(analysis.lastT)}; ${analysis.hunts.length} hunt(s), ${analysis.defects.length} defect(s).`, ``)
  for (const hunt of analysis.hunts) {
    out.push(`## Hunt ${hunt.hunt}: ${hunt.name ?? "?"} on ${hunt.map ?? "?"} — ${hunt.outcome}${hunt.reason ? ` (${hunt.reason})` : ""}`)
    const phase = (label, ms) => (ms === undefined ? `${label} -` : `${label} ${mmss(ms)}`)
    out.push(`${phase("travel", hunt.travelMs)}, ${phase("search", hunt.searchMs)}, ${phase("fight", hunt.fightMs)}, ${phase("total", hunt.totalMs)}${hunt.waitedMs ? `; the leader waited for the squad ${mmss(hunt.waitedMs)}` : ""}.`)
    if (hunt.mvpHp) out.push(`MVP HP ${hunt.mvpHp.first} -> ${hunt.mvpHp.last} of ${hunt.mvpHp.max}${hunt.healed ? `; it healed itself for ${hunt.healed}` : ""}.`)
    if (hunt.dodges || hunt.shared) out.push(`Steps out of the MVP's area spells: ${hunt.dodges}; stayed to share a split one: ${hunt.shared}.`)
    const dealt = Object.entries(hunt.dealt).sort((a, b) => b[1] - a[1])
    if (dealt.length) out.push(`Damage: ${dealt.map(([who, amount]) => `${who} ${amount}`).join(", ")}${hunt.dps ? ` (${hunt.dps}/s)` : ""}.`)
    if (hunt.bossCasts.length) out.push(`The MVP cast: ${hunt.bossCasts.map(cast => `skill ${cast.skill} x${cast.casts}${cast.ground ? ` (${cast.ground} on the ground)` : ""}`).join(", ")}.`)
    if (hunt.bossHits.length) out.push(`The MVP hit for: ${hunt.bossHits.map(hit => `${hit.skill} ${hit.hits}x, max ${hit.max}`).join("; ")}.`)
    if (hunt.deaths.length) out.push(`Deaths: ${hunt.deaths.map(death => `${death.who} at ${clock(death.t)}`).join(", ")}; ${hunt.revives} raised; ${hunt.potions} potions.`)
    out.push(``)
  }
  out.push(`## Defects`)
  if (!analysis.defects.length) out.push(`None found.`)
  for (const defect of analysis.defects) out.push(`- [${defect.severity}] ${defect.code} (hunt ${defect.hunt}, ${defect.who}) at ${clock(defect.t)}: ${defect.detail}`)
  return out.join("\n")
}
