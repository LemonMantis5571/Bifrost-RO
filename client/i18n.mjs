// The English game text tables built by the host (see server/locale/build.mjs). The client never reads
// the Korean data tables from the game files, so names and descriptions can only come from here.

const tables = ["skills", "skilltree", "jobs", "entities", "maps", "messages", "quests"]

export class Locale {
  #base
  #t
  #itemIndex
  #itemChunks = new Map()
  #items = new Map()

  static async load(token) {
    const base = `/locale/${token}/en/`
    const fetchJson = async name => {
      const response = await fetch(`${base}${name}.json`)
      if (!response.ok) throw new Error(`The English text table ${name} is missing. Ask your host to rebuild it with npm run locale.`)
      return response.json()
    }
    const [loaded, itemIndex] = await Promise.all([
      Promise.all(tables.map(async name => [name, await fetchJson(name)])),
      fetchJson("items/index"),
    ])
    return new Locale(base, Object.fromEntries(loaded), itemIndex)
  }

  constructor(base, loaded, itemIndex) {
    this.#base = base
    this.#t = loaded
    this.#itemIndex = itemIndex
  }

  // ---- skills ----

  skill(id) {
    const entry = this.#t.skills[id]
    if (!entry) return { id, name: `Skill ${id}`, maxLevel: 1, description: [], icon: undefined }
    return { ...entry, icon: entry.icon ? `data/texture/${entry.icon}` : undefined }
  }

  // Tabs for the Skill Tree window: one per job whose skills this job inherits, Novice first.
  skillTree(jobId, knownIds = []) {
    const tree = this.#t.skilltree[jobId] ?? this.#t.skilltree[0]
    const groups = new Map()
    const place = (skill, groupName) => {
      if (!groups.has(groupName)) groups.set(groupName, [])
      groups.get(groupName).push(skill)
    }
    const own = tree?.name ?? "Novice"
    for (const skill of tree?.skills ?? []) {
      const source = skill.inheritedFrom ? titleCase(skill.inheritedFrom) : own
      place(skill, source)
    }
    const listed = new Set((tree?.skills ?? []).map(skill => skill.id))
    for (const id of knownIds) if (!listed.has(id)) place({ id, maxLevel: this.skill(id).maxLevel, requires: [] }, "Other")
    return [...groups].map(([name, skills]) => ({ name, skills }))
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
        : fetch(`${this.#base}items/${chunk}.json`).then(response => (response.ok ? response.json() : {}))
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

  mapName(map) {
    return this.#t.maps[map.toLowerCase().replace(/\.gat$/, "")] ?? titleCase(map.replaceAll("_", " "))
  }

  message(id) {
    return this.#t.messages.table[id] ?? "The server sent a message that has no English text."
  }
}

function titleCase(text) {
  return text.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase())
}
