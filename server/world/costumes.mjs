// Bifrost cosmetic packs live outside the game database. An edit never changes equipment or restarts a map.
import path from "node:path"
import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { decodePng, encodePng } from "../png.mjs"
import { atomicJson, readJson } from "./store.mjs"

const hash = bytes => createHash("sha256").update(bytes).digest("hex")
const validId = id => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id)
function number(value, low, high, label) {
  if (!Number.isInteger(value) || value < low || value > high) throw Error("Invalid " + label)
  return value
}

export function validateCostume(raw) {
  if (!validId(raw?.id)) throw Error("Use a lowercase costume id with letters, numbers and hyphens.")
  if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 48) throw Error("Enter a costume name of up to 48 characters.")
  if (!Array.isArray(raw.layers) || !raw.layers.length || raw.layers.length > 8) throw Error("Provide one to eight layers.")
  const base = raw.base ?? "job"
  if (!["job", "outfit"].includes(base)) throw Error("Invalid costume base.")
  let pixels = 0
  const layers = raw.layers.map(layer => {
    if (!["back","body","head","crown","front","feet"].includes(layer.slot)) throw Error("Invalid attachment point.")
    const directions = layer.directions ?? 1
    if (![1,8].includes(directions)) throw Error("Use one or eight rows.")
    const frames = number(layer.frames ?? 1, 1, 16, "frame count")
    const interval = number(layer.interval ?? 150, 0, 5000, "frame interval")
    if (interval && interval < 50) throw Error("Use 0 for pose sync or at least 50 ms.")
    if (typeof layer.png !== "string" || layer.png.length > 1400000 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(layer.png)) throw Error("Supply a base64 PNG.")
    const bytes = Buffer.from(layer.png, "base64")
    const decoded = decodePng(bytes, { maxPixels: 1048576 - pixels })
    const { width, height } = decoded
    pixels += width * height
    const scale = number(layer.scale ?? 100, 10, 300, "scale")
    if (width % frames || height % directions || Math.max(width/frames, height/directions) * scale > 19200)
      throw Error("Use equal frame sizes up to 192 displayed pixels per side.")
    // Publish only the validated pixels. Imports can contain unrelated metadata or extra animation chunks.
    const png = encodePng(decoded).toString("base64")
    if (png.length > 1400000) throw Error("Use a smaller PNG layer.")
    return { slot: layer.slot, x: number(layer.x ?? 0,-128,128,"horizontal offset"),
      y: number(layer.y ?? 0,-128,128,"vertical offset"), scale, frames, directions, interval, png }
  })
  if (base === "outfit" && !layers.some(l => l.slot === "body")) throw Error("A full outfit needs a body layer.")
  return { id:raw.id, base, name:raw.name.trim(), enabled:raw.enabled !== false,
    hideHeadgear:raw.hideHeadgear === true, hideRobe:raw.hideRobe === true, layers }
}

// Admin can run separately from the host. Atomic replacement changes the file stamp for both processes.
function documentStore(file, fallback, prepare = data => data) {
  let cache
  return {
    async read() {
      const info = await stat(file).catch(error => { if (error.code !== "ENOENT") throw error })
      const stamp = info && [info.ino, info.mtimeMs, info.size].join("/")
      if (!cache || cache.stamp !== stamp) cache = { stamp, value:prepare(await readJson(file, fallback)) }
      return cache.value
    },
    async write(value) {
      await atomicJson(file, value)
      cache = undefined
    },
  }
}

function catalog(all) {
  const images = new Map()
  const packs = all.filter(p => p.enabled).map(pack => ({ ...pack, layers:pack.layers.map(({ png, ...layer }) => {
    const bytes = Buffer.from(png, "base64")
    const image = hash(bytes)
    images.set(image, bytes)
    return { ...layer, image }
  }) }))
  return { all, packs, images, ids:new Set(packs.map(p => p.id)) }
}

export function createWardrobe(folder) {
  // Changing an outfit writes only the character choices. The PNG library stays decoded and hashed.
  const library = documentStore(path.join(folder, "costumes.json"), [], catalog)
  const choices = documentStore(path.join(folder, "costume-choices.json"), {})
  let cache, tail = Promise.resolve()
  function update(change) {
    const result = tail.then(async () => change(await library.read(), await choices.read()))
    tail = result.catch(() => {})
    return result
  }
  return {
    async admin(input) {
      if (input) await update(async ({all}, worn) => {
        if (input.action === "delete") {
          if (!validId(input.id)) throw Error("Invalid costume id.")
          await choices.write(Object.fromEntries(Object.entries(worn).filter(([,id]) => id !== input.id)))
          await library.write(all.filter(p => p.id !== input.id))
        } else if (input.action === "save") {
          const pack = validateCostume(input.pack)
          const packs = [...all]
          const index = packs.findIndex(p => p.id === pack.id)
          if (index < 0) packs.push(pack)
          else packs[index] = pack
          if (packs.length > 64 || JSON.stringify(packs).length > 16000000) throw Error("Wardrobe storage limit reached.")
          await library.write(packs)
        } else throw Error("Unknown costume action.")
      })
      return { packs:(await library.read()).all }
    },
    async image(key) { return (await library.read()).images.get(key) },
    async snapshot(version) {
      const { packs, ids } = await library.read()
      const selected = await choices.read()
      if (cache?.packs !== packs || cache.selected !== selected) {
        const worn = Object.fromEntries(Object.entries(selected).filter(([,id]) => ids.has(id)))
        const view = { packs, worn }
        cache = { packs, selected, view, version:hash(JSON.stringify(view)) }
      }
      return version === cache.version ? { version } : { version:cache.version, ...cache.view }
    },
    async equip(identity, input) {
      const character = identity?.characterId
      if (!Number.isSafeInteger(character) || character <= 0) throw Error("Enter the game first.")
      await update(async ({ids}, worn) => {
        const id = input?.id
        if (id !== null && !ids.has(id)) throw Error("Costume unavailable.")
        if ((worn[character] ?? null) === id) return
        const next = { ...worn }
        if (id === null) delete next[character]
        else next[character] = id
        await choices.write(next)
      })
      return this.snapshot()
    },
  }
}
