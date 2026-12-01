// The leveling guide's data (leveling.json): which monsters live on each field and dungeon a player can reach,
// what they are worth, and how to get there from Prontera. The client ranks the places for a character's level
// (client/leveling.mjs); the guide is Bifrost's own, built from the game server's own Pre-Renewal data.
//
// Where monsters live comes from rAthena's spawn scripts, one group a line, with tabs between the four parts:
//
//   prt_fild08,0,0	monster	Poring	1002,70,0,0,0
//   <map>,<x>,<y>[,<xs>,<ys>]   monster or boss_monster   <name>   <monster id>,<how many>[,...]
//
// npc/pre-re/scripts_monsters.conf lists the spawn files the server loads; a line that starts with // is off.
// Bosses (boss_monster lines and monsters of the Boss class) are left out: a guide for leveling is about the
// monsters a character fights by the dozen.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { buildTravelGraph, planWorldRoute } from "../bots/travel.mjs"
import { listedScripts } from "./warps.mjs"

const tab = String.fromCharCode(9)
const spawnLine = new RegExp(`^([A-Za-z0-9_@-]+),\\d+,\\d+(?:,\\d+,\\d+)?${tab}+(boss_)?monster(?:\\([^)]*\\))?${tab}+[^${tab}]+${tab}+(\\d+),(\\d+)`)

/** The monster groups a spawn script makes: [{ map, id, count, boss }]. */
export function parseSpawns(text) {
  const spawns = []
  for (const line of text.split(/\r?\n/)) {
    const match = spawnLine.exec(line)
    if (match) spawns.push({ map: match[1].toLowerCase(), id: Number(match[3]), count: Number(match[4]), boss: Boolean(match[2]) })
  }
  return spawns
}

// rAthena's Aegis AI types that attack a player on sight (doc/mob_db_mode_list.txt: the types with the
// aggressive bit, 0x4): 04 angry, 05, 08 to 13, 19 to 21, 26 and 27.
const aggressiveAi = new Set([4, 5, 8, 9, 10, 11, 12, 13, 19, 20, 21, 26, 27])

/** What the guide shows of a mob_db.yml entry. */
export function monsterFacts(mob, name = String(mob.Name ?? mob.AegisName)) {
  return {
    name,
    level: Number(mob.Level) || 1,
    hp: Number(mob.Hp) || 1,
    baseExp: Number(mob.BaseExp) || 0,
    jobExp: Number(mob.JobExp) || 0,
    element: String(mob.Element ?? "Neutral"),
    elementLevel: Number(mob.ElementLevel) || 1,
    race: String(mob.Race ?? "Formless"),
    size: String(mob.Size ?? "Small"),
    aggressive: Boolean(mob.Modes?.Aggressive ?? aggressiveAi.has(Number(mob.Ai))),
  }
}

// Maps that are not places to level: battlegrounds, arenas, guild castles, job and quest rooms, instances.
const notForLeveling = /^(bat_|pvp_|guild_|job_|que_|prt_are|.*_cas0\d|.*@)/

/** "field" for open country, "dungeon" for the rest. */
export const mapKind = map => (/fild|^mjolnir_/.test(map) ? "field" : "dungeon")

/**
 * The way from Prontera, as steps the client words: walk to a map, a Kafra's teleport, or a ship or guide
 * (another NPC). Undefined when the server has no way there (a map only a quest or a script leads to).
 */
export function routeFromProntera(graph, map) {
  if (map === "prontera") return []
  const plan = planWorldRoute(graph, "prontera", map, { maxCost: 60 })
  if (!plan) return undefined
  return plan.steps.map(step => ({
    by: step.kind === "portal" ? "walk" : String(step.id ?? "").startsWith("kafra:") ? "kafra" : "npc",
    to: step.to,
  }))
}

/**
 * The guide's table: `monsters` by id, and `spots`, one a map that a player can reach and that has monsters
 * to level on, each with its monsters ([id, how many]), its kind and the way there.
 */
export function buildLeveling({ spawns, mobs, names = new Map(), warps = {} }) {
  const graph = buildTravelGraph(warps)
  const byMap = new Map()
  for (const spawn of spawns) {
    const mob = mobs.get(spawn.id)
    if (!mob || spawn.boss || mob.Class === "Boss" || notForLeveling.test(spawn.map)) continue
    const list = byMap.get(spawn.map) ?? new Map()
    byMap.set(spawn.map, list)
    list.set(spawn.id, (list.get(spawn.id) ?? 0) + spawn.count)
  }
  const monsters = {}
  const spots = []
  for (const [map, list] of [...byMap].sort(([a], [b]) => a.localeCompare(b))) {
    const route = routeFromProntera(graph, map)
    if (!route) continue
    const present = [...list].filter(([id]) => (Number(mobs.get(id).BaseExp) || 0) > 0)
    if (!present.length) continue
    for (const [id] of present) monsters[id] ??= monsterFacts(mobs.get(id), names.get(id))
    spots.push({ map, kind: mapKind(map), monsters: present.sort((a, b) => b[1] - a[1]), route })
  }
  return { monsters, spots }
}

/** Reads the spawn scripts the server loads and builds the guide; empty when they were not copied. */
export async function loadLeveling({ rathenaDir, mobDb, names, warps }) {
  const conf = await readFile(path.join(rathenaDir, "npc", "pre-re", "scripts_monsters.conf"), "utf8").catch(() => "")
  const spawns = []
  for (const script of listedScripts(conf)) {
    const text = await readFile(path.join(rathenaDir, script), "utf8").catch(() => "")
    spawns.push(...parseSpawns(text))
  }
  const mobs = new Map(mobDb.map(mob => [mob.Id, mob]))
  return buildLeveling({ spawns, mobs, names, warps })
}
