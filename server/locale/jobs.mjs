// Jobs (player classes) and entities (everything the map server draws by "view id": players, NPCs and
// monsters). Sprite paths are relative to data/sprite/ without extension and are verified against the
// installed client data.
import { doramJobs, femaleBase, jobRows } from "./jobs-data.mjs"
import { LuaTable, decoders, loadLua, redecode, toJS } from "../lua/index.mjs"
import { equipmentPaths } from "./equipment.mjs"
import { plainText } from "./util.mjs"

const races = { human: "인간족", doram: "도람족" }
const genderMark = { male: "남", female: "여" }

const hasSprite = (catalog, path) => catalog.hasAsset(`data/sprite/${path}.spr`)

function bodyPath(race, gender, base, id) {
  const stem = gender === "female" ? femaleBase.get(id) ?? base : base
  return `${races[race]}/몸통/${genderMark[gender]}/${stem}_${genderMark[gender]}`
}

/**
 * jobs.json: job id -> names and sprite locations.
 * @returns {{ jobs: Record<string, any>, missing: string[] }}
 */
export function buildJobs({ catalog, log }) {
  const jobs = {}
  const missing = []
  for (const [id, key, name, base] of jobRows) {
    const race = doramJobs.has(id) ? "doram" : "human"
    const body = {}
    const equipmentSprite = {}
    for (const gender of ["male", "female"]) {
      const path = bodyPath(race, gender, base, id)
      body[gender] = hasSprite(catalog, path.toLowerCase()) ? path.toLowerCase() : null
      const stem = gender === "female" ? femaleBase.get(id) ?? base : base
      equipmentSprite[gender] = body[gender] ? equipmentPaths(races[race], stem, gender) : null
    }
    // Several classes only exist for one gender (Bard, Dancer, ...); only a class without any sprite is a problem.
    if (!body.male && !body.female) missing.push(`${id} ${name} (${base})`)
    jobs[String(id)] = {
      id,
      name: plainText(name),
      key: key ?? null,
      race,
      bodySprite: body,
      headFolder: {
        male: `${races[race]}/머리통/${genderMark.male}`,
        female: `${races[race]}/머리통/${genderMark.female}`,
      },
      equipmentSprite,
    }
  }
  log?.(`Jobs: ${Object.keys(jobs).length}${missing.length ? `, ${missing.length} without any body sprite: ${missing.slice(0, 5).join("; ")}` : ""}`)
  return { jobs, missing }
}

/** Hairstyle numbers that have head sprites, per race and gender. */
export function buildAppearance({ names }) {
  const styles = {}
  for (const [raceKey, folder] of Object.entries(races)) {
    styles[raceKey] = { male: [], female: [] }
    for (const [genderKey, mark] of Object.entries(genderMark)) {
      const prefix = `data/sprite/${folder}/머리통/${mark}/`
      const found = new Set()
      for (const name of names) {
        if (!name.startsWith(prefix) || !name.endsWith(".spr")) continue
        const match = new RegExp(`^(\\d+)_${mark}\\.spr$`).exec(name.slice(prefix.length))
        if (match) found.add(Number(match[1]))
      }
      styles[raceKey][genderKey] = [...found].sort((a, b) => a - b)
    }
  }
  return { hairStyles: styles }
}

/**
 * Runs the identity and name scripts and returns Map(view id -> spellings of the sprite stem). The stem is
 * read once as correct CP949 and once the way Node's euc-kr decoder (and so server/grf.mjs) reads it, because
 * the two only differ for a few rare Hangul syllables and the file lookup must match the archive's spelling.
 */
export async function readEntityNames({ read }) {
  const base = "data/luafiles514/lua files/datainfo/"
  const sources = []
  for (const file of ["npcidentity.lub", "jobname.lub"]) {
    const bytes = await read(base + file)
    if (!bytes) throw new Error(`The client has no ${base}${file}.`)
    sources.push(bytes)
  }
  const names = new Map()
  for (const decode of [decoders.cp949, decoders.eucKr]) {
    const globals = new LuaTable()
    for (const bytes of sources) loadLua(bytes, { globals, decode })
    const table = toJS(globals.get("JobNameTable")) ?? {}
    for (const [id, stem] of Object.entries(table)) {
      if (typeof stem !== "string" || !stem) continue
      const spellings = names.get(Number(id)) ?? []
      if (!spellings.includes(stem)) spellings.push(stem)
      names.set(Number(id), spellings)
    }
  }
  return names
}

// The original client renders Guardians, the Emperium, Treasure Chests and the castles' Guild Flags as Granny 3D (.gr2) models
// rather than 2D sprites. Until a .gr2 renderer exists, check first whether the install ships a 2D .spr
// under the same stem, and otherwise fall back to classic RO monster/NPC sprites so they are never invisible.
const gr2Fallbacks = {
  "kguardian90_7.gr2": ["몬스터/kguardian90_7", "몬스터/khalitzburg", "몬스터/bloody_knight", "몬스터/raydric"],
  "aguardian90_8.gr2": ["몬스터/aguardian90_8", "몬스터/raydric_archer", "몬스터/skel_archer"],
  "sguardian90_9.gr2": ["몬스터/sguardian90_9", "몬스터/raydric", "몬스터/soldier"],
  "empelium90_0.gr2": ["몬스터/empelium90_0", "몬스터/s_empel_1", "몬스터/crystal_1"],
  "treasurebox_2.gr2": ["몬스터/treasurebox_2", "npc/4_treasure_box", "몬스터/treasure_mimic", "몬스터/mimic"],
  "guildflag90_1.gr2": ["npc/guildflag90_1", "npc/1_flag_lion", "npc/1_flag_eagle"],
}

function candidates(id, stem) {
  const lower = stem.toLowerCase().replaceAll("\\", "/")
  if (lower in gr2Fallbacks) return gr2Fallbacks[lower].map(path => ({ kind: path.startsWith("npc/") && id < 1000 ? "npc" : "monster", path }))
  if (lower.includes("/")) return [{ kind: "mercenary", path: `인간족/몸통/${lower}` }]
  if (id >= 6001 && id <= 6100) return [{ kind: "homunculus", path: `homun/${lower}` }, { kind: "monster", path: `몬스터/${lower}` }, { kind: "npc", path: `npc/${lower}` }]
  if (id >= 1000 && id < 6000) return [{ kind: "monster", path: `몬스터/${lower}` }, { kind: "npc", path: `npc/${lower}` }]
  return [{ kind: "npc", path: `npc/${lower}` }, { kind: "monster", path: `몬스터/${lower}` }]
}

/**
 * entities.json: view id -> { kind, sprite, name? }.
 * @param {{ jobs: any, entityNames: Map<number,string[]>, mobs: Map<number,string>, catalog: any, facts?: any,
 *   log?: (message: string) => void }} input
 */
// `facts` gives a monster's level and full health by its id ({ level, hp }), from the server's database.
export function buildEntities({ jobs, entityNames, mobs, facts = new Map(), catalog, log }) {
  const entities = {}
  const stats = { npc: 0, monster: 0, player: 0, homunculus: 0, mercenary: 0, unresolved: 0, collisions: 0 }

  for (const job of Object.values(jobs)) {
    const entry = { kind: "player", sprite: job.bodySprite.male ?? job.bodySprite.female, name: job.name }
    if (job.bodySprite.female) entry.spriteFemale = job.bodySprite.female
    entities[String(job.id)] = entry
    stats.player++
  }

  for (const [id, stems] of [...entityNames].sort((a, b) => a[0] - b[0])) {
    if (entities[String(id)]) {
      stats.collisions++
      continue
    }
    const found = stems.flatMap(stem => candidates(id, stem)).find(candidate => hasSprite(catalog, candidate.path.toLowerCase()))
    const mobName = mobs.get(id)
    if (!found) {
      stats.unresolved++
      if (mobName) entities[String(id)] = { kind: "monster", sprite: null, name: mobName }
      continue
    }
    const kind = mobName && found.kind === "npc" ? "monster" : found.kind
    const entry = { kind, sprite: found.path.toLowerCase() }
    if (mobName) entry.name = mobName
    entities[String(id)] = entry
    stats[kind]++
  }

  // Monsters the database knows but the client scripts do not name.
  for (const [id, name] of mobs) {
    if (entities[String(id)]) continue
    entities[String(id)] = { kind: "monster", sprite: null, name }
    stats.unresolved++
  }
  // What the server's database says of a monster: the client is only told a monster's health once it is hurt.
  for (const [id, { level, hp }] of facts) {
    const entry = entities[String(id)]
    if (entry?.kind !== "monster") continue
    if (level > 0) entry.level = level
    if (hp > 0) entry.hp = hp
  }
  log?.(`Entities: ${Object.keys(entities).length} (${stats.player} players, ${stats.npc} NPCs, ${stats.monster} monsters, ${stats.homunculus} homunculi, ${stats.mercenary} mercenaries, ${stats.unresolved} without a sprite file)`)
  return { entities, stats }
}

export { redecode }
