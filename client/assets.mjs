// Game resources from the host. Everything is requested by its UTF-8 path inside the player's own
// Ragnarok installation; bytes and decoded images are cached for the session.
import { decodeBmp, decodeTga } from "./formats/image.mjs"

const imageTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" }

export class Assets {
  #base
  #bytes = new Map()
  #images = new Map()

  constructor(token) {
    this.#base = `/assets/${token}/`
  }

  url(path) {
    return this.#base + path.split("/").map(encodeURIComponent).join("/")
  }

  // Resolves to a Uint8Array, or undefined when the installation has no such file.
  bytes(path) {
    const key = path.toLowerCase()
    let pending = this.#bytes.get(key)
    if (!pending) {
      pending = fetch(this.url(key)).then(async response => {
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
  image(path) {
    const key = path.toLowerCase()
    let pending = this.#images.get(key)
    if (!pending) {
      pending = this.bytes(key).then(bytes => (bytes ? decodeImage(key, bytes) : undefined))
      this.#images.set(key, pending)
    }
    return pending
  }
}

export async function decodeImage(path, bytes) {
  const extension = path.slice(path.lastIndexOf(".") + 1)
  if (extension === "bmp") return decodeBmp(bytes)
  if (extension === "tga") return decodeTga(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: imageTypes[extension] ?? "image/png" }))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  context.drawImage(bitmap, 0, 0)
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
  bitmap.close()
  return { width: bitmap.width, height: bitmap.height, rgba: new Uint8Array(data.buffer) }
}

// Paints decoded RGBA onto a canvas so DOM windows can show icons from the game's own images.
export function imageToCanvas(image) {
  const canvas = document.createElement("canvas")
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength), image.width, image.height), 0, 0)
  return canvas
}
