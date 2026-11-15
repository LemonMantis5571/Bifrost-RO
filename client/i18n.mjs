// The English game text tables built by the host (see server/locale/build.mjs). The client never reads
// the Korean data tables from the game files, so names and descriptions can only come from here.

const tables = ["skills", "skilltree", "jobs", "entities", "maps", "messages", "quests", "appearance", "sound", "status", "server", "skillfx", "warps"]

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

  async prepareItems(ids) {
    const chunks = new Set(ids.map(id => Math.floor(id / this.#itemIndex.chunkSize)))
    await Promise.all([...chunks].map(chunk => this.#loadChunk(chunk)))
  }

  #loadChunk(chunk) {
    if (!this.#itemChunks.has(chunk)) {
      const loading = this.#itemIndex.chunks[chunk] === undefined
        ? Promise.resolve({})
        : fetch(`${this.#base}items/${chunk}.json${this.#built}`).then(response => (response.ok ? response.json() : {}))
      this.#itemChunks.set(chunk, loading.then(data => {
        for (const [id, item] of Object.entries(data)) this.#items.set(Number(id), item)
      }))
    }
    return this.#itemChunks.get(chunk)
  }

  // Item details; call prepareItems() first. Unknown ids get a readable placeholder.
  item(id) {
    const entry = this.#items.get(id)
    if (!entry) return { id, name: `Unknown Item #${id}`, description: [], icon: undefined }
    return { ...entry, icon: entry.icon ? `data/texture/${entry.icon}` : undefined }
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
    return this.#t.entities[viewId]
  }

  // Sprite paths (relative to data/sprite/, without extension) for what a player wears, by part. Each part
  // lists the files to try in order: a weapon falls back to the plain sprite of its kind when the job has
  // no sprite for that particular weapon. The map server names weapons and shields by item id, which
  // becomes the item's view here; call prepareItems() with those ids first.
  equipmentSprites(look, gender) {
    const equipment = this.#t.appearance?.equipment
    const stems = this.#t.jobs[look.job]?.equipmentSprite?.[gender]
    if (!equipment || !stems) return {}
    const sprites = {}
    const weapon = this.#items.get(look.weapon)?.view ?? look.weapon
    if (weapon > 0) {
      const names = [equipment.weapons[weapon], equipment.weapons[equipment.weaponBase[weapon]]].filter(Boolean)
      if (names.length) sprites.weapon = names.map(name => `${stems.weapon}${name}`)
    }
    const shield = this.#items.get(look.shield)?.view ?? look.shield
    if (shield > 0) {
      sprites.shield = [`${stems.shield}${equipment.shields[shield] ?? `_${shield}${equipment.numberedShield}`}`]
    }
    for (const part of ["headBottom", "headMid", "headTop"]) {
      const name = equipment.accessories[look[part]]
      if (look[part] > 0 && name) sprites[part] = [`${equipment.accessoryFolder[gender]}${name}`]
    }
    const robe = equipment.robes[look.robe]
    if (look.robe > 0 && robe) sprites.robe = [`${equipment.robeFolder}/${robe}/${stems.robe}`]
    return sprites
  }

  // The kind of weapon behind a weapon's item or view id (1 dagger, 2 sword, 11 bow ...; 0 is a bare hand).
  // Like equipmentSprites(), it needs prepareItems() for ids the map server sent.
  weaponKind(weapon) {
    const view = this.#items.get(weapon)?.view ?? weapon ?? 0
    return this.#t.appearance?.equipment?.weaponBase?.[view] ?? view
  }

  // What the game files have for each skill beyond the hand-made table: see client/skill-effects.mjs.
  get skillEffects() {
    return this.#t.skillfx ?? {}
  }

  // How many storages an account has on this server; the storage window offers a tab for each.
  get storages() {
    return this.#t.server?.storages ?? 1
  }

  // A status effect (Blessing, being poisoned, carrying too much). Only the ones with a picture are shown.
  status(id) {
    const entry = this.#t.status?.[id]
    if (!entry) return { id, name: `Status ${id}`, description: [], icon: undefined }
    return { ...entry, icon: entry.icon ? `data/texture/${entry.icon}` : undefined }
  }

  // The music track of a map, and of the screens before the game; undefined when the installation has none.
  music(map) {
    return this.#t.sound?.music?.[map.toLowerCase().replace(/[.]gat$/, "")] ?? undefined
  }

  get titleMusic() {
    return this.#t.sound?.title ?? undefined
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
