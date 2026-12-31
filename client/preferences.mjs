// UI preferences use local storage immediately and an authenticated host backup after entering the game.
// Cloudflare Quick Tunnels change browser origins, so localStorage alone cannot keep a player's settings.
export const preferenceKey = key => /^(?:bifrost\.(?:keys|display|sound|toggles|macros|emblems|menu|chat|questTracker|homunculus\.ai|mercenary\.ai|gearSets\.\d{1,10}|storage\.order|skillbar(?:\.original|\.rows)?|window\.[a-zA-Z0-9_-]+|quests\.shown\..{1,40}))$/.test(key)
const ownerKey = "bifrost.preferences.owner"

export function createPreferenceStorage(backing) {
  const memory = new Map()
  const changed = new Set()
  const restored = new Set()
  try {
    for (let index = 0; index < (backing?.length ?? 0); index++) {
      const key = backing.key(index)
      if (preferenceKey(key) || key === ownerKey) memory.set(key, backing.getItem(key))
    }
  } catch { /* A browser may refuse storage entirely. */ }
  function put(key, value) {
    if (value === null) memory.delete(key)
    else memory.set(key, String(value))
    try { value === null ? backing?.removeItem(key) : backing?.setItem(key, String(value)) } catch { /* Kept in memory. */ }
  }
  return {
    getItem(key) {
      if (memory.has(key)) return memory.get(key)
      try { return backing?.getItem(key) ?? null } catch { return null }
    },
    setItem(key, value) {
      put(key, value)
      if (preferenceKey(key)) for (const listener of changed) listener(key, String(value))
    },
    removeItem(key) {
      put(key, null)
      if (preferenceKey(key)) for (const listener of changed) listener(key, null)
    },
    snapshot() { return Object.fromEntries([...memory].filter(([key]) => preferenceKey(key))) },
    restore(values) {
      for (const key of Object.keys(this.snapshot())) if (!(key in values)) put(key, null)
      for (const [key, value] of Object.entries(values)) if (preferenceKey(key) && typeof value === "string") put(key, value)
      for (const listener of restored) listener()
    },
    onChange(listener) { changed.add(listener); return () => changed.delete(listener) },
    onRestore(listener) { restored.add(listener); return () => restored.delete(listener) },
  }
}
let browserStorage
try { browserStorage = globalThis.localStorage } catch { /* Storage disabled. */ }
export const preferences = createPreferenceStorage(browserStorage)

// The ticket is claimed by a whisper from the authenticated game connection, using rAthena's '#' delimiter
// (clif_parse_WisMessage at the pinned revision). It and the invite are never part of the preference backup.
export function createPreferenceSync({ invite, whisper, storage = preferences, fetcher = globalThis.fetch, delay = 1500, retryDelay = 15000, onAuthenticated = (..._) => {}, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), log = console.warn }) {
  let generation = 0
  let accountId
  let characterId
  let ticket
  let loaded = false
  let timer
  let retryTimer
  let revision = 0
  let savedRevision = -1
  let savingRun
  let dirty = new Map()
  const endpoint = `/preferences/${invite}/`
  const headers = () => ({ Authorization: `Bearer ${ticket}`, "Content-Type": "application/json" })
  async function save(run) {
    if (run !== generation || !loaded || savingRun === run) return
    clearTimeout(timer)
    savingRun = run
    const version = revision
    try {
      const response = await fetcher(`${endpoint}profile`, { method: "PUT", keepalive: true, headers: headers(), body: JSON.stringify(storage.snapshot()) })
      if (response.status === 401 && run === generation) {
        const id = accountId
        accountId = undefined
        loaded = false
        retryTimer = setTimeout(() => { if (run === generation) api.start(id, { localValues: storage.snapshot() }) }, 0)
        return
      }
      if (!response.ok) throw new Error(`Preference save: ${response.status}`)
      if (run === generation) savedRevision = version
    } catch (error) { log(error.message) }
    finally {
      if (savingRun === run) savingRun = undefined
      if (run === generation && loaded && revision !== savedRevision) timer = setTimeout(() => save(run), 5000)
    }
  }
  storage.onChange((key, value) => {
    revision++
    if (!loaded) dirty.set(key, value)
    clearTimeout(timer)
    if (loaded) timer = setTimeout(() => save(generation), delay)
  })
  const api = {
    flush() { return save(generation) },
    /**
     * @param {any} id
     * @param {{ localValues?: any, changes?: Map<string, any>, characterId?: any }} [options]
     */
    async start(id, { localValues, changes, characterId: nextCharacterId = characterId } = {}) {
      if (accountId === id && characterId === nextCharacterId) return
      this.stop()
      accountId = id
      characterId = nextCharacterId
      if (changes) dirty = changes
      const run = generation
      try {
        const response = await fetcher(`${endpoint}session`, { method: "POST" })
        if (!response.ok) throw new Error(`Preference session: ${response.status}`)
        const issued = await response.json()
        if (run !== generation) return
        ticket = issued.ticket
        if (!/^[a-f0-9]{64}$/.test(ticket)) throw new Error("Invalid preference ticket")
        for (let attempt = 0; attempt < 30 && run === generation; attempt++) {
          if (attempt % 5 === 0) whisper("npc:BifrostPreferences", `claim#${ticket}`)
          await wait(2000)
          if (run !== generation) return
          const answer = await fetcher(`${endpoint}profile`, { headers: headers() })
          if (answer.status === 425 || answer.status === 503) continue
          if (!answer.ok) throw new Error(`Preference restore: ${answer.status}`)
          const profile = await answer.json()
          if (run !== generation) return
          if (profile.accountId !== id) throw new Error("Preference account mismatch")
          const owner = storage.getItem(ownerKey)
          const values = { ...(localValues ?? profile.values ?? (!owner || owner === String(id) ? storage.snapshot() : {})) }
          for (const [key, value] of dirty) value === null ? delete values[key] : values[key] = value
          storage.restore(values)
          storage.setItem(ownerKey, String(id))
          dirty.clear()
          loaded = true
          onAuthenticated(ticket, { accountId: id })
          await save(run)
          return
        }
        throw new Error("Preference verification timed out; local settings are still available")
      } catch (error) {
        if (run !== generation) return
        log(error.message)
        retryTimer = setTimeout(() => {
          if (run !== generation) return
          const changes = new Map(dirty)
          accountId = undefined
          api.start(id, { localValues, changes })
        }, retryDelay)
      }
    },
    stop() {
      // What was changed in the last moment before leaving is sent now: nothing sends it later, and the next visit
      // would bring the older settings back.
      if (loaded && revision !== savedRevision) {
        clearTimeout(timer)
        savingRun = undefined
        save(generation)
      }
      onAuthenticated(undefined)
      generation++
      accountId = undefined
      characterId = undefined
      ticket = undefined
      loaded = false
      dirty = new Map()
      clearTimeout(timer)
      clearTimeout(retryTimer)
    },
  }
  return api
}
