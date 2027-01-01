// The English game text tables built by the host (see server/locale/build.mjs). The client never reads
// the Korean data tables from the game files, so names and descriptions can only come from here.

// How long after an item file could not be fetched it is asked for again.
const itemRetryMs = 5000
const tables = ["skills", "skilltree", "jobs", "entities", "maps", "messages", "quests", "appearance", "sound", "status", "server", "skillfx", "warps"]

// Fallback 2D sprites for entities whose original client entries point at Granny 3D (.gr2) models
// (Flavius Camp Guardians 1949/1950, Castle Guardians 1285-1287, Emperium 1288, Thor Volcano Guardians
// 1829/1830, WoE SE Guardians 1899/1900, Treasure Chests, and the castles' Guild Flags 722). Kept client-side too so hosts with
// already-built entities.json render them immediately without waiting for a locale rebuild.
const monsterSpriteFolder = String.fromCodePoint(0xbaac, 0xc2a4, 0xd130)
const gr2KnightGuardianIds = new Set([1286, 1829, 1899, 1949])
const gr2ArcherGuardianIds = new Set([1285, 1830, 1900, 1950])
const gr2SoldierGuardianIds = new Set([1287])
// JT_GUILD_FLAG (rAthena npc.hpp): a castle's flag, which carries its owners' emblem.
export const guildFlagJob = 722
const gr2EmperiumIds = new Set([1288, 1846])
const gr2TreasureBoxIds = new Set([
  1732, 1798, 1845, 1902, 1903, 1955,
  ...Array.from({ length: 40 }, (_, i) => 1324 + i),
  ...Array.from({ length: 9 }, (_, i) => 1938 + i),
])

function gr2FallbackSprite(viewId) {
  if (gr2KnightGuardianIds.has(viewId)) return `${monsterSpriteFolder}/khalitzburg`
  if (gr2ArcherGuardianIds.has(viewId)) return `${monsterSpriteFolder}/raydric_archer`
  if (gr2SoldierGuardianIds.has(viewId)) return `${monsterSpriteFolder}/raydric`
  if (gr2EmperiumIds.has(viewId)) return `${monsterSpriteFolder}/s_empel_1`
  if (gr2TreasureBoxIds.has(viewId)) return "npc/4_treasure_box"
  if (viewId === guildFlagJob) return "npc/1_flag_lion"
  return undefined
}

// Classic RO opt1 / opt2 ailments sent via ZC_STATE_CHANGE3 (0x0229) without a 0x0983 EFST packet.
const optStatuses = {
  [-1]: { id: -1, name: "Stone Curse", short: "Stone", debuff: true, description: ["Petrified: cannot move, attack, or cast skills. Takes extra fire damage."] },
  [-2]: { id: -2, name: "Frozen", short: "Frozen", debuff: true, description: ["Frozen solid: cannot move, attack, or cast skills. Element becomes Water."] },
  [-3]: { id: -3, name: "Stun", short: "Stun", debuff: true, description: ["Stunned: cannot move, attack, or cast skills. FLEE drops to 0."] },
  [-4]: { id: -4, name: "Sleep", short: "Sleep", debuff: true, description: ["Asleep: cannot act; wakes up on taking damage (2x critical chance)."] },
  [-6]: { id: -6, name: "Petrifying", short: "Stone...", debuff: true, description: ["Turning to stone shortly."] },
  [-7]: { id: -7, name: "Burning", short: "Burn", debuff: true, description: ["Taking periodic fire damage; MDEF reduced."] },
  [-8]: { id: -8, name: "White Imprison", short: "Prison", debuff: true, description: ["Trapped in glass; immune to most physical hits except Ghost."] },
  [-101]: { id: -101, name: "Poison", short: "Poison", debuff: true, description: ["Losing HP periodically. DEF reduced by 25% and SP recovery halted."] },
  [-102]: { id: -102, name: "Curse", short: "Curse", debuff: true, description: ["Movement speed drastically reduced, ATK -25%, LUK set to 0."] },
  [-103]: { id: -103, name: "Silence", short: "Silence", debuff: true, description: ["Cannot cast skills."] },
  [-104]: { id: -104, name: "Signum Crucis", short: "Signum", debuff: true, description: ["DEF reduced by Signum Crucis."] },
  [-105]: { id: -105, name: "Blind", short: "Blind", debuff: true, description: ["HIT and FLEE reduced by 25%."] },
  [-106]: { id: -106, name: "Angelus", short: "Angelus", debuff: false, description: ["Increases VIT DEF."] },
  [-107]: { id: -107, name: "Bleeding", short: "Bleed", debuff: true, description: ["Losing HP periodically; HP/SP natural recovery stopped."] },
  [-108]: { id: -108, name: "Deadly Poison", short: "D.Poison", debuff: true, description: ["Rapidly losing HP; DEF reduced and SP recovery stopped."] },
}

// Status icon ids (rAthena's EFST_* numbers) that are debuffs though their names do not say so: Quagmire,
// Decrease AGI, the two overweight marks, the four strips, Ankle Snare, Bleeding, slowed, no Asura Strike,
// Close Confine, unable to move. Others are known by their names (`debuffNames`).
const debuffEfst = new Set([8, 13, 35, 36, 50, 51, 52, 53, 95, 124, 180, 183, 201, 202])
const debuffNames = /CURSE|POISON|SILENCE|BLIND|STUN|FREEZE|STONE|SLEEP|BLOOD|BLEED|SLOW|DEC_AGI|STRIP|QUAGMIRE|WEIGHT|WOUND|HALLUC|CHAOS|CONFUS|FEAR|BURN|DEEP_SLEEP/i
// Buffs whose names match a debuff word: Enchant Poison, Poison React, Slow Poison.
const buffEfst = new Set([6, 7, 14])
const shortStatusNames = {
  9: "Angelus", 10: "Bless", 12: "AGI Up", 13: "AGI Down", 19: "Kyrie", 20: "Magnificat", 21: "Gloria", 22: "Lex Aet.",
  35: "50% Wt", 36: "90% Wt", 86: "Fury", 87: "Steel", 107: "Berserk", 110: "Assumptio", 124: "Bleed",
}

// A map's name for a narrow list: "Prontera City, Capital of Rune-Midgard" is "Prontera City".
export const shortMap = name => String(name ?? "").split(",")[0].trim()

export class Locale {
  #base
  // What is put after a table's address so that tables built since the browser last kept them are fetched.
  #built
  #t
  #itemIndex
  #itemChunks = new Map()
  #items = new Map()

  static async load(token) {
    const base = `/locale/${token}/en/`
    // The browser keeps the tables for an hour. The manifest is asked for anew every time and says when
    // they were built, and that goes into each table's address: tables built since are fetched, not
    // taken from what the browser kept.
    const manifest = await fetch(`${base}manifest.json`, { cache: "no-store" })
      .then(response => (response.ok ? response.json() : undefined)).catch(() => undefined)
    const built = manifest?.generatedAt ? `?v=${encodeURIComponent(manifest.generatedAt)}` : ""
    const fetchJson = async name => {
      const response = await fetch(`${base}${name}.json${built}`)
      if (!response.ok) throw new Error(`The English text table ${name} is missing. Ask your host to rebuild it with npm run locale.`)
      return response.json()
    }
    const [loaded, itemIndex] = await Promise.all([
      Promise.all(tables.map(async name => [name, await fetchJson(name)])),
      fetchJson("items/index"),
    ])
    return new Locale(base, Object.fromEntries(loaded), itemIndex, built)
  }

  constructor(base, loaded, itemIndex, built = "") {
    this.#base = base
    this.#built = built
    this.#t = loaded
    this.#itemIndex = itemIndex
  }

  #leveling
  #worldMap

  /**
   * Where each field and dungeon lies on the World Map picture (worldmap.json), fetched the first time the
   * World Map opens. A host whose tables predate it, or whose install lacks the client's tables, has none.
   */
  worldMap() {
    this.#worldMap ??= fetch(`${this.#base}worldmap.json${this.#built}`)
      .then(response => (response.ok ? response.json() : undefined))
      .catch(() => undefined)
    return this.#worldMap
  }

  /**
   * What the emitters of a map give off (emitters/<map>.json, server/locale/emitters.mjs). A map whose script the install
   * lacks, and a host whose tables predate them, has none.
   */
  emitters(map) {
    return fetch(`${this.#base}emitters/${encodeURIComponent(map)}.json${this.#built}`)
      .then(response => (response.ok ? response.json() : {}))
      .catch(() => ({}))
  }

  /**
   * The leveling guide's places and monsters (leveling.json), fetched the first time the guide opens: most
   * players never need it. A host whose tables predate the guide has none, and the guide says so.
   */
  leveling() {
    this.#leveling ??= fetch(`${this.#base}leveling.json${this.#built}`)
      .then(response => (response.ok ? response.json() : { monsters: {}, spots: [] }))
      .catch(() => ({ monsters: {}, spots: [] }))
    return this.#leveling
  }

  // ---- skills ----

  skill(id) {
    const entry = this.#t.skills[id]
    if (!entry) return { id, name: `Skill ${id}`, maxLevel: 1, description: [], icon: undefined }
    return { ...entry, icon: entry.icon ? `data/texture/${entry.icon}` : undefined }
  }

  // Tabs for the Skill Tree window: one per job whose skills this job inherits, Novice first. A
  // transcendent job (Creator) shares its tab with the job it grew from (Alchemist), as in the game: its
  // few skills have their places in the gaps of that job's grid.
  skillTree(jobId, knownIds = []) {
    const tree = this.#t.skilltree[jobId] ?? this.#t.skilltree[0]
    const groups = new Map()
    const place = (skill, groupName) => {
      if (!groups.has(groupName)) groups.set(groupName, [])
      groups.get(groupName).push(skill)
    }
    const own = tree?.name ?? "Novice"
    // A skill of an earlier job has its place on the grid in that job's own tree.
    const placesOf = new Map()
    const placeIn = key => {
      if (!placesOf.has(key)) {
        const source = Object.values(this.#t.skilltree).find(entry => entry.key === key)
        placesOf.set(key, new Map((source?.skills ?? []).filter(skill => !skill.inheritedFrom && skill.slot !== undefined).map(skill => [skill.id, skill.slot])))
      }
      return placesOf.get(key)
    }
    for (const skill of tree?.skills ?? []) {
      if (!skill.inheritedFrom) place(skill, own)
      else place({ ...skill, slot: skill.slot ?? placeIn(skill.inheritedFrom).get(skill.id) }, titleCase(skill.inheritedFrom))
    }
    const listed = new Set((tree?.skills ?? []).map(skill => skill.id))
    for (const id of knownIds) if (!listed.has(id)) place({ id, maxLevel: this.skill(id).maxLevel, requires: [] }, "Other")
    const tabs = []
    for (const [name, skills] of groups) {
      const before = tabs.at(-1)
      const taken = new Set(before?.skills.map(skill => skill.slot).filter(slot => slot !== undefined))
      // Every skill of this job has a place, and none of them is taken in the tab before: one grid.
      const fits = name !== "Other" && taken.size > 0 && skills.every(skill => skill.slot !== undefined && !taken.has(skill.slot))
      if (fits) tabs[tabs.length - 1] = { name, skills: [...before.skills, ...skills] }
      else tabs.push({ name, skills })
    }
    return tabs
  }

  // The warp portals of a map: [[x, y, "<map it leads to>"], ...], for the dots on the map.
  warps(map) {
    return this.#t.warps?.[map] ?? []
  }

  // ---- items ----

  // Never fails: items whose file cannot be had just now show their placeholder, and the file is asked for again.
  async prepareItems(ids) {
    const chunks = new Set(ids.map(id => Math.floor(id / this.#itemIndex.chunkSize)))
    await Promise.all([...chunks].map(chunk => this.#loadChunk(chunk)))
  }

  #loadChunk(chunk) {
    if (this.#itemIndex.chunks[chunk] === undefined) return undefined
    if (!this.#itemChunks.has(chunk)) {
      this.#itemChunks.set(chunk, fetch(`${this.#base}items/${chunk}.json${this.#built}`).then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        for (const [id, item] of Object.entries(await response.json())) this.#items.set(Number(id), item)
      }).catch(() => {
        // Windows ask at every change they draw, so a host in trouble is left alone for a moment.
        setTimeout(() => this.#itemChunks.delete(chunk), itemRetryMs)
      }))
    }
    return this.#itemChunks.get(chunk)
  }

  // Item details; call prepareItems() first. Unknown ids get a readable placeholder.
  item(id) {
    const entry = this.#items.get(id)
    if (!entry) return { id, name: `Unknown Item #${id}`, description: [], icon: undefined }
    return {
      ...entry,
      icon: entry.icon ? `data/texture/${entry.icon}` : undefined,
      collection: entry.collection ? `data/texture/${entry.collection}` : undefined,
      illustration: entry.illustration ? `data/texture/${entry.illustration}` : undefined,
    }
  }

  addWorldQuests(entries) {
    for(const [id,value] of Object.entries(entries))if(Number(id)>=0x10000000&&value&&typeof value.title==="string"&&Array.isArray(value.summary))this.#t.quests[id]=value
  }

  quest(id) {
    return this.#t.quests[id] ?? { title: `Quest #${id}`, summary: [] }
  }

  // ---- jobs, entities, maps, messages ----

  job(id) {
    return this.#t.jobs[id]
  }

  jobName(id) {
    return this.#t.jobs[id]?.name ?? `Job ${id}`
  }

  entity(viewId) {
    const entry = this.#t.entities[viewId]
    if (entry?.sprite) return entry
    const fallback = gr2FallbackSprite(Number(viewId))
    if (!fallback) return entry
    return entry ? { ...entry, sprite: fallback } : { kind: Number(viewId) === guildFlagJob ? "npc" : "monster", sprite: fallback }
  }

  // The act file (relative to data/sprite/, without extension) a pet wearing this accessory look is moved
  // with, from the install's petinfo; none when the install has no such file.
  petAccessory(view) {
    return this.#t.appearance?.equipment?.petAccessories?.[view]
  }

  // Sprite paths (relative to data/sprite/, without extension) for what a player wears, by part. Each part
  // lists the files to try in order: a weapon falls back to the plain sprite of its kind when the job has
  // no sprite for that particular weapon, and Transcendent / Baby / Mounted jobs fall back to their base
  // job's weapon, shield and garment folders when the client archive stores them only under the 2nd job.
  equipmentSprites(look, gender) {
    const equipment = this.#t.appearance?.equipment
    const primary = this.#t.jobs[look.job]?.equipmentSprite?.[gender]
    if (!equipment || !primary) return {}
    const fallbackIds = []
    if (look.job >= 4001 && look.job <= 4022) fallbackIds.push(look.job - 4001)
    else if (look.job >= 4023 && look.job <= 4045) fallbackIds.push(look.job - 4023)
    if (look.job === 13 || look.job === 4014) fallbackIds.push(7)
    if (look.job === 21 || look.job === 4022) fallbackIds.push(14)
    if (look.job === 4048) fallbackIds.push(4047)
    const stemList = [primary]
    for (const id of fallbackIds) {
      const fb = this.#t.jobs[id]?.equipmentSprite?.[gender]
      if (fb && !stemList.includes(fb)) stemList.push(fb)
    }
    const sprites = {}
    const weapon = this.#items.get(look.weapon)?.view ?? look.weapon
    if (weapon > 0) {
      const names = [...new Set([equipment.weapons[weapon], equipment.weapons[equipment.weaponBase[weapon]]].filter(Boolean))]
      if (names.length) sprites.weapon = stemList.flatMap(stems => names.map(name => `${stems.weapon}${name}`))
    }
    const shield = this.#items.get(look.shield)?.view ?? look.shield
    if (shield > 0) {
      const suffix = equipment.shields[shield] ?? `_${shield}${equipment.numberedShield}`
      sprites.shield = stemList.map(stems => `${stems.shield}${suffix}`)
    }
    for (const part of ["headBottom", "headMid", "headTop"]) {
      const name = equipment.accessories[look[part]]
      if (look[part] > 0 && name) sprites[part] = [`${equipment.accessoryFolder[gender]}${name}`]
    }
    const robe = equipment.robes[look.robe]
    if (look.robe > 0 && robe) sprites.robe = stemList.map(stems => `${equipment.robeFolder}/${robe}/${stems.robe}`)
    return sprites
  }

  // The kind of weapon behind a weapon's item or view id (1 dagger, 2 sword, 11 bow ...; 0 is a bare hand).
  // Like equipmentSprites(), it needs prepareItems() for ids the map server sent.
  weaponKind(weapon) {
    const view = this.#items.get(weapon)?.view ?? weapon ?? 0
    return this.#t.appearance?.equipment?.weaponBase?.[view] ?? view
  }

  // What the game files have for each skill beyond the hand-made table: see client/skill-effects.mjs.
  // Whether a garment is drawn over or under the body, frame by frame, from the client's own scripts
  // (server/locale/garment-layers.mjs); undefined in tables built before it, or from a client without them.
  get garmentLayers() {
    return this.#t.appearance?.equipment?.garmentLayers
  }

  // How far in front each headgear look is drawn, from the client's priority table
  // (server/locale/layer-priority.mjs); undefined in tables built before it.
  get layerPriority() {
    return this.#t.appearance?.equipment?.layerPriority
  }

  get skillEffects() {
    return this.#t.skillfx ?? {}
  }

  // How many storages an account has on this server; the storage window offers a tab for each.
  get storages() {
    return this.#t.server?.storages ?? 1
  }

  // A status effect (Blessing, Increase AGI, Curse, Poison, overweight, etc.).
  status(id) {
    if (optStatuses[id]) return { ...optStatuses[id], icon: undefined }
    const entry = this.#t.status?.[id]
    if (!entry) return { id, name: `Status ${id}`, short: shortStatusNames[id], debuff: !buffEfst.has(id) && debuffEfst.has(id), description: [], icon: undefined }
    const key = entry.key ?? ""
    const debuff = !buffEfst.has(id) && (debuffEfst.has(id) || debuffNames.test(key))
    const short = shortStatusNames[id] ?? (entry.name.length <= 10 ? entry.name : entry.name.split(/\s+/).slice(0, 2).join(" ").slice(0, 10))
    return { ...entry, short, debuff, icon: entry.icon ? `data/texture/${entry.icon}` : undefined }
  }

  // The music track of a map, and of the screens before the game; undefined when the installation has none.
  music(map) {
    return this.#t.sound?.music?.[map.toLowerCase().replace(/[.]gat$/, "")] ?? undefined
  }

  get titleMusic() {
    return this.#t.sound?.title ?? undefined
  }

  /** Every map the host's table names (maps.json), as lower-case file names without ".gat". */
  mapList() {
    return Object.keys(this.#t.maps)
  }

  mapName(map) {
    return this.#t.maps[map.toLowerCase().replace(/\.gat$/, "")] ?? `Unnamed map (${map.toLowerCase().replace(".gat", "")})`
  }

  // Messages the game server sends by number. The ones rAthena itself uses come first (`server`: some are
  // missing from the installed client's table, a few read badly there), then the client's own table.
  // `value` fills the %d of messages such as "You must wait %d more seconds".
  message(id, value) {
    const { table, server = {} } = this.#t.messages
    const text = server[id] ?? (table[id]?.trim() ? table[id] : undefined)
    if (text === undefined) return `The server sent a message (number ${id}) that Bifrost has no English text for.`
    return value === undefined ? text : text.replace("%d", String(value))
  }
}

function titleCase(text) {
  return text.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase())
}
