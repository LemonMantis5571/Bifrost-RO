// Guild emblems. rAthena sends a guild's emblem as a zlib-packed bitmap of 24 by 24 pixels, magenta where it is
// see-through (ZC_GUILD_EMBLEM_IMG, clif_guild_emblem in clif.cpp), and only when it is asked for one guild at a
// time (CZ_REQ_GUILD_EMBLEM_IMG). The original client draws it to the left of a guild member's guild line.
import { decodeBmp } from "./formats/image.mjs"

/** Unpacks zlib data (RFC 1950), which is what the browser's "deflate" stream reads. */
export async function inflateZlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** The emblem's picture: { width, height, rgba }, magenta made transparent. */
export async function decodeEmblem(bytes) {
  return decodeBmp(await inflateZlib(bytes))
}

/** Packs data as zlib (RFC 1950), as rAthena unpacks an emblem (decode_zip in clif_validate_emblem). */
export async function deflateZlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * A picture ({ width, height, rgba }, top-down) as the 24-bit bitmap an emblem is: bottom-up rows of blue, green,
 * red, padded to four bytes, with magenta wherever the picture is more than half see-through.
 */
export function encodeEmblemBitmap({ width, height, rgba }) {
  const row = Math.ceil((width * 3) / 4) * 4
  const bitmap = new Uint8Array(54 + row * height)
  const data = new DataView(bitmap.buffer)
  bitmap.set([0x42, 0x4d])
  data.setUint32(2, bitmap.length, true)
  data.setUint32(10, 54, true)
  data.setUint32(14, 40, true)
  data.setInt32(18, width, true)
  data.setInt32(22, height, true)
  data.setUint16(26, 1, true)
  data.setUint16(28, 24, true)
  data.setUint32(34, row * height, true)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4
      const to = 54 + (height - 1 - y) * row + x * 3
      const clear = rgba[from + 3] < 128
      bitmap[to] = clear ? 0xff : rgba[from + 2]
      bitmap[to + 1] = clear ? 0x00 : rgba[from + 1]
      bitmap[to + 2] = clear ? 0xff : rgba[from]
    }
  }
  return bitmap
}

/**
 * Remembers the emblems seen so far. `request(guildId)` asks the server for one; `toUrl(image)` turns a decoded
 * picture into something an <img> can show. A guild without an emblem never answers, so each guild and version
 * is asked for once.
 */
export function createEmblems({ request, toUrl }) {
  const known = new Map()
  const listeners = new Set()
  return {
    /** The emblem of `guildId` at `version`, or undefined until the server has sent it. */
    get(guildId, version) {
      if (!guildId) return undefined
      const entry = known.get(guildId)
      if (entry && (version === undefined || entry.version === version)) return entry.url
      if (entry?.asked === version) return entry.url
      known.set(guildId, { ...entry, asked: version })
      request(guildId)
      return entry?.url
    },
    async receive({ guildId, emblem, data }) {
      try {
        const url = toUrl(await decodeEmblem(data))
        known.set(guildId, { version: emblem, asked: emblem, url })
        for (const listener of listeners) listener(guildId, url)
      } catch {
        // A damaged emblem is drawn as none.
      }
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    clear() { known.clear() },
  }
}
