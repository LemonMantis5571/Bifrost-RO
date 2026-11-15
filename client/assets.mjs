// Game resources from the host. Everything is requested by its UTF-8 path inside the player's own
// Ragnarok installation; bytes and decoded images are cached for the session.
import { decodeBmp, decodeTga } from "./formats/image.mjs"

const imageTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" }

export class Assets {
  #base
  #bytes = new Map()
  #images = new Map()

  #cells

  constructor(token) {
    this.#base = `/assets/${token}/`
    this.#cells = `/cells/${token}/`
  }

  // The game server's own walkable cells of a map, or undefined when the host has none for it (another
  // server than Bifrost's own). The server plans walks on these, not on the installation's map file.
  async serverCells(map) {
    const response = await fetch(this.#cells + encodeURIComponent(map.toLowerCase()))
    if (!response.ok) return undefined
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length < 4) return undefined
    const width = bytes[0] | (bytes[1] << 8)
    const height = bytes[2] | (bytes[3] << 8)
    if (bytes.length < 4 + width * height) return undefined
    return { width, height, cells: bytes.subarray(4, 4 + width * height) }
  }

  url(path) {
    return this.#base + path.split("/").map(encodeURIComponent).join("/")
  }

  // Resolves to a Uint8Array, or undefined when the installation has no such file. With `hd` the host
  // gives the sharper picture it has made of a map texture (scripts/upscale.mjs) where it has one, and
  // the game's own file where it has not.
  bytes(path, { hd = false } = {}) {
    const name = path.toLowerCase()
    const key = hd ? `${name}?hd` : name
    let pending = this.#bytes.get(key)
    if (!pending) {
      pending = fetch(this.url(name) + (hd ? "?hd=1" : "")).then(async response => {
        if (response.status === 404) return undefined
        if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`)
        return new Uint8Array(await response.arrayBuffer())
      })
      this.#bytes.set(key, pending)
      pending.catch(() => this.#bytes.delete(key))
    }
    return pending
  }

  // Like bytes(), but the result is not kept: for files the caller decodes and keeps itself (sounds).
  async load(path) {
    const response = await fetch(this.url(path.toLowerCase()))
    if (response.status === 404) return undefined
    if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`)
    return new Uint8Array(await response.arrayBuffer())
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
