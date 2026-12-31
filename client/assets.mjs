// Game resources from the host. Everything is requested by its UTF-8 path inside the player's own
// Ragnarok installation; the bytes and decoded images used last are kept, up to a limit.
import { decodeBmp, decodeTga } from "./formats/image.mjs"

const imageTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" }
// The interface folder, whose pictures a skin replaces (its name is Korean, spelled with code points).
const interfacePrefix = `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/`

// A busy tunnel can fail a request briefly. Retry those failures before a sprite is omitted, and bound
// each attempt (including its body) so a stalled download cannot leave the map spinner up forever.
async function fetchBytes(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (response.status === 404) return undefined
      if (!response.ok) {
        const error = /** @type {Error & { retryable?: boolean }} */ (new Error(`Could not load ${url} (${response.status}).`))
        error.retryable = [408, 429, 500, 502, 503, 504].includes(response.status)
        await response.body?.cancel()
        throw error
      }
      return new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      if (attempt >= 2 || error.retryable === false) throw error
      await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt))
    }
  }
}

// How much is kept, in bytes: about the maps of a journey (a large town takes 15 MB of files and 35 MB of decoded
// pictures). What was let go comes back from the browser's own cache, which the host lets keep files for a day
// (server/web.mjs).
const filesKept = 64 * 1024 * 1024
const picturesKept = 128 * 1024 * 1024

// Downloads by name, with the ones used longest ago let go once all of them together pass `limit`. A download
// under way, and a file the installation does not have, take no room and stay.
export class Recent {
  #entries = new Map()
  #total = 0
  #limit
  #sizeOf

  constructor(limit, sizeOf) {
    this.#limit = limit
    this.#sizeOf = sizeOf
  }

  get(key) {
    const entry = this.#entries.get(key)
    if (!entry) return undefined
    this.#entries.delete(key)
    this.#entries.set(key, entry)
    return entry.pending
  }

  set(key, pending) {
    this.delete(key)
    const entry = { pending, size: 0 }
    this.#entries.set(key, entry)
    pending.then(value => {
      if (this.#entries.get(key) !== entry || !value) return
      entry.size = this.#sizeOf(value)
      this.#total += entry.size
      for (const [name, old] of this.#entries) {
        if (this.#total <= this.#limit) break
        if (old.size && old !== entry) this.delete(name)
      }
    }, () => {
      // A failed download is allowed another try.
      if (this.#entries.get(key) === entry) this.#entries.delete(key)
    })
  }

  delete(key) {
    this.#total -= this.#entries.get(key)?.size ?? 0
    this.#entries.delete(key)
  }

  keys() { return [...this.#entries.keys()] }
}

export class Assets {
  #base
  #bytes = new Recent(filesKept, bytes => bytes.byteLength)
  #images = new Recent(picturesKept, image => image.rgba.byteLength)
  // The skin in use ({ name, files } from the host's list), or undefined for the game's own pictures.
  #skin

  #cells

  constructor(token) {
    this.#base = `/assets/${token}/`
    this.#cells = `/cells/${token}/`
  }

  // The game server's own walkable cells of a map, or undefined when the host has none for it (another
  // server than Bifrost's own). The server plans walks on these, not on the installation's map file.
  async serverCells(map) {
    const bytes = await fetchBytes(this.#cells + encodeURIComponent(map.toLowerCase()))
    if (!bytes || bytes.length < 4) return undefined
    const width = bytes[0] | (bytes[1] << 8)
    const height = bytes[2] | (bytes[3] << 8)
    if (bytes.length < 4 + width * height) return undefined
    return { width, height, cells: bytes.subarray(4, 4 + width * height) }
  }

  url(path) {
    return this.#base + path.split("/").map(encodeURIComponent).join("/")
  }

  // The interface skins in the host's install (skin/<name>/...), each with the pictures it has.
  async skins() {
    const response = await fetch(this.url("skin/list.json"))
    if (!response.ok) return []
    const { skins } = await response.json()
    return Array.isArray(skins) ? skins.filter(skin => typeof skin?.name === "string" && Array.isArray(skin.files)) : []
  }

  // Takes the interface pictures from `skin` where it has them, and from the game's own folder where it
  // has not, as the game client does; undefined goes back to the game's own. Pictures already read from
  // the interface folder are read again.
  useSkin(skin) {
    this.#skin = skin ? { name: skin.name, files: new Set(skin.files.map(file => file.toLowerCase())) } : undefined
    for (const cache of [this.#bytes, this.#images]) {
      for (const key of cache.keys()) if (key.startsWith(interfacePrefix)) cache.delete(key)
    }
  }

  // Where a picture is read from: the skin's own copy of an interface picture, when the skin has one.
  #source(name) {
    if (!this.#skin || !name.startsWith(interfacePrefix)) return name
    const file = name.slice(interfacePrefix.length)
    return this.#skin.files.has(file) ? `skin/${this.#skin.name}/${file}` : name
  }

  // Resolves to a Uint8Array, or undefined when the installation has no such file. With `hd` the host
  // gives the sharper picture it has made of a map texture (scripts/upscale.mjs) where it has one, and
  // the game's own file where it has not.
  invalidateGenerated() {
    for(const cache of [this.#bytes,this.#images])for(const key of cache.keys())if(/^data\/(?:bw_|texture\/bw_grass)/.test(key))cache.delete(key)
  }

  bytes(path, { hd = false } = {}) {
    const name = path.toLowerCase()
    const key = hd ? `${name}?hd` : name
    let pending = this.#bytes.get(key)
    if (!pending) {
      pending = fetchBytes(this.url(this.#source(name)) + (hd ? "?hd=1" : ""))
      this.#bytes.set(key, pending)
    }
    return pending
  }

  // Like bytes(), but the result is not kept: for files the caller decodes and keeps itself (sounds).
  async load(path) {
    return fetchBytes(this.url(path.toLowerCase()))
  }

  // Decodes BMP, TGA, JPG and PNG into straight RGBA, applying the colour-key transparency Ragnarok uses.
  image(path, { hd = false } = {}) {
    const name = path.toLowerCase()
    const key = hd ? `${name}?hd` : name
    let pending = this.#images.get(key)
    if (!pending) {
      pending = this.bytes(name, { hd }).then(bytes => (bytes ? decodeImage(name, bytes) : undefined))
      this.#images.set(key, pending)
    }
    return pending
  }
}

// What the bytes are, whatever the file is called: the host's sharper textures are PNG under the name
// of the game's own file.
export function imageKind(path, bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg"
  return path.slice(path.lastIndexOf(".") + 1)
}

export async function decodeImage(path, bytes) {
  const extension = imageKind(path, bytes)
  if (extension === "bmp") return decodeBmp(bytes)
  if (extension === "tga") return decodeTga(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: imageTypes[extension] ?? "image/png" }))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  context.drawImage(bitmap, 0, 0)
  // The size is read before the bitmap is released: afterwards it reports 0 by 0.
  const { width, height } = bitmap
  const { data } = context.getImageData(0, 0, width, height)
  bitmap.close()
  return { width, height, rgba: new Uint8Array(data.buffer) }
}

// Paints decoded RGBA onto a canvas so DOM windows can show icons from the game's own images.
export function imageToCanvas(image) {
  const canvas = document.createElement("canvas")
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength), image.width, image.height), 0, 0)
  return canvas
}
