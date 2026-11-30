// The game server's own idea of which cells of a map can be walked on.
//
// rAthena does not read the maps' .gat files when it runs: it reads a map cache made from them, once,
// from whatever client its makers had. A player's installation can be newer or patched, and then a few
// cells differ: Prontera's flower beds end one cell later in one than in the other. The server plans
// every walk on its cache, so the client has to plan on the same cells, or it asks for walks the server
// refuses and draws routes the server does not take.
//
// A map cache file (db/import/map_cache.dat, db/pre-re/map_cache.dat, db/map_cache.dat; the first that
// has a map wins, as in rAthena's map.cpp) is, little-endian:
//   u32 fileSize, u16 mapCount, 2 bytes of padding, then per map:
//   name[12], i16 width, i16 height, i32 length, `length` bytes of zlib data
// which unpack to width * height bytes, one per cell, row by row from the south-west corner. A cell's byte
// is its .gat type; types 1 (wall) and 5 (gap) cannot be walked on, every other type can.
import { open, readFile } from "node:fs/promises"
import { inflateSync } from "node:zlib"

const headerSize = 8
const entrySize = 20
const unwalkable = new Set([1, 5])

/** Reads one cache file's list of maps: name -> { file, offset, width, height, length }. */
export function readMapCacheIndex(bytes, file) {
  const maps = new Map()
  if (bytes.length < headerSize) return maps
  const count = bytes.readUInt16LE(4)
  let offset = headerSize
  for (let index = 0; index < count && offset + entrySize <= bytes.length; index++) {
    const name = bytes.subarray(offset, offset + 12).toString("latin1").replace(/\0.*$/s, "").toLowerCase()
    const width = bytes.readInt16LE(offset + 12)
    const height = bytes.readInt16LE(offset + 14)
    const length = bytes.readInt32LE(offset + 16)
    if (!name || width <= 0 || height <= 0 || length <= 0 || offset + entrySize + length > bytes.length) break
    if (!maps.has(name)) maps.set(name, { file, offset: offset + entrySize, width, height, length })
    offset += entrySize + length
  }
  return maps
}

/** Unpacks a map's cells into one byte per cell: 1 where a character can walk, 0 where it cannot. */
export function walkableCells(packed, width, height) {
  const types = inflateSync(packed)
  if (types.length < width * height) throw new Error("The map cache entry is shorter than its map.")
  const cells = new Uint8Array(width * height)
  for (let index = 0; index < cells.length; index++) cells[index] = unwalkable.has(types[index]) ? 0 : 1
  return cells
}

/**
 * Opens the server's map caches. `files` are tried in order; a file that is not there is skipped.
 * @returns {Promise<{ maps: number, cells(name: string): Promise<{width:number,height:number,cells:Uint8Array}|undefined> }>}
 */
export async function openMapCache(files) {
  const index = new Map()
  for (const file of files) {
    const bytes = await readFile(file).catch(() => undefined)
    if (!bytes) continue
    for (const [name, entry] of readMapCacheIndex(bytes, file)) if (!index.has(name)) index.set(name, entry)
  }
  const unpacked = new Map()
  return {
    maps: index.size,
    async cells(name) {
      const raw = name.toLowerCase().replace(/[.](gat|rsw|gnd)$/, "")
      const key = index.has(raw) ? raw : raw.replace(/^\d{3}(\d@)/, "$1")
      const entry = index.get(key)
      if (!entry) return undefined
      if (!unpacked.has(key)) {
        const handle = await open(entry.file, "r")
        try {
          const packed = Buffer.alloc(entry.length)
          await handle.read(packed, 0, entry.length, entry.offset)
          unpacked.set(key, { width: entry.width, height: entry.height, cells: walkableCells(packed, entry.width, entry.height) })
        } finally {
          await handle.close()
        }
      }
      return unpacked.get(key)
    },
  }
}
