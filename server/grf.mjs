// Reads the GRF archives a Ragnarok install keeps its data in, straight from disk:
// - versions 0x101-0x103 (the 2002 clients: a plain file table whose names are DES-scrambled),
// - 0x200 (every client since), signed "Master of Magic" or, by GRF Editor, "Event Horizon",
// - 0x300 (GRF Editor's archives past 4 GB, with 64-bit offsets), including ones tagged 0x300 but laid out as 0x200;
// with zlib, LZMA, stored and DES-encrypted entries. Layouts and rules follow rAthena's src/common/grfio.cpp.
// File names are CP949 (Korean) byte strings, or UTF-8 in some repacked archives; each archive's names are
// decoded once here, so the rest of Bifrost only sees ordinary Unicode paths.
import { open } from "node:fs/promises"
import { inflateSync } from "node:zlib"
import { decodeFull, decodeHeader, desBlock } from "./grf-des.mjs"
import { decodeCp949 } from "./lua/cp949.mjs"
import { decompress } from "./vendor/js-lzma.mjs"

const headerSize = 46
const entryLimit = 96 * 1024 * 1024
const tableLimit = 512 * 1024 * 1024
const signatures = ["Master of Magic", "Event Horizon"]

// Entry type bits (rAthena's FILELIST_TYPE_*), plus the bit kRO's protected archives set.
const isFile = 0x01
const encryptMixed = 0x02
const encryptHeader = 0x04
const isProtected = 0x80

export const normalizeName = name => name.replaceAll("\\", "/").toLowerCase()

function unpackLzma(bytes, expected) {
  // GRF's LZMA variant stores a zero marker, five decoder property bytes and a raw LZMA stream.
  if (bytes.length < 11) throw new Error("Invalid LZMA entry size.")
  const dictionarySize = bytes.readUInt32LE(2)
  if (bytes[1] >= 225 || dictionarySize > entryLimit || bytes[6] !== 0) throw new Error("Invalid LZMA decoder properties.")
  let inputOffset = 1
  let outputOffset = 0
  const output = Buffer.alloc(expected)
  decompress(
    { size: 5, readByte: () => bytes[inputOffset++] },
    {
      readByte() {
        if (inputOffset >= bytes.length) throw new Error("LZMA stream is truncated.")
        return bytes[inputOffset++]
      },
    },
    {
      writeByte(byte) {
        if (outputOffset >= expected) throw new Error("GRF entry is larger than declared.")
        output[outputOffset++] = byte
      },
    },
    expected,
  )
  if (outputOffset !== expected) throw new Error("GRF entry is smaller than declared.")
  return output
}

const looksLikeZlib = bytes => bytes.length > 2 && (bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0

function unpack(bytes, size) {
  // GRF Editor stores some entries as they are, with equal packed and real sizes (iRO ships PNGs that way);
  // a zlib stream that happens to be exactly as long as its output is still inflated.
  if (bytes.length === size) {
    if (looksLikeZlib(bytes)) {
      try {
        const inflated = inflateSync(bytes)
        if (inflated.length === size) return inflated
      } catch {
        // not zlib after all
      }
    }
    return bytes
  }
  return bytes[0] === 0 ? unpackLzma(bytes, size) : inflateSync(bytes)
}

function parseHeader(header) {
  const signature = header.toString("latin1", 0, 15).split("\0")[0]
  if (!signatures.includes(signature)) throw new Error("Not a GRF archive (unknown signature).")
  const version = header.readUInt32LE(42)
  // 0x1xx and 0x200 keep the table offset, a seed and the seeded entry count in the same places.
  const v2 = layout => ({
    layout,
    version,
    tableOffset: headerSize + header.readUInt32LE(30),
    count: header.readUInt32LE(38) - header.readUInt32LE(34) - 7,
  })
  if (version >> 8 === 0x01) return v2("legacy")
  if (version === 0x200) return v2("v2")
  if (version === 0x300) {
    const high = header.readUInt32LE(34)
    // GRF Editor's check: a real 64-bit offset's high word is tiny, so a larger one is a 0x200 seed and the
    // archive is 0x200 laid out under a 0x300 tag.
    if (high >> 8 !== 0) return v2("v2")
    return { layout: "v3", version, tableOffset: headerSize + header.readUInt32LE(30) + high * 2 ** 32, count: header.readUInt32LE(38) }
  }
  throw new Error(`GRF version 0x${version.toString(16)} is not one Bifrost reads (0x1xx, 0x200 and 0x300 are).`)
}

// 0x1xx archives encrypt every file, and their table records no mode: the client picks it from the extension
// (rAthena's isFullEncrypt), streaming map ground, altitude, actions and effects with only a header pass.
const headerOnly = new Set([".gnd", ".gat", ".act", ".str"])
const legacyMode = name => {
  const dot = name.lastIndexOf(".")
  return dot !== -1 && headerOnly.has(name.slice(dot).toLowerCase()) ? encryptHeader : encryptMixed
}

// Rewrites a 0x1xx file table in the 0x200 layout, so the rest of the reader knows one layout. Each 0x1xx row is
// a block length, two unused bytes, the scrambled name, then packed+real+715, aligned+37579, real size, type and
// offset; the name's length comes from the block length's low byte, as rAthena reads it.
function legacyTable(table, count) {
  const rows = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (at + 4 > table.length) throw new Error("GRF file table is truncated.")
    const fields = at + 4 + table.readUInt32LE(at)
    if (fields + 17 > table.length) throw new Error("GRF file table is truncated.")
    const nameStart = at + 6
    const nameLength = Math.max(0, table[at] - 6)
    const name = Buffer.from(table.subarray(nameStart, Math.min(fields, nameStart + Math.ceil(nameLength / 8) * 8)))
    for (let block = 0; block + 8 <= name.length; block += 8) {
      for (let j = block; j < block + 8; j++) name[j] = ((name[j] >> 4) | (name[j] << 4)) & 0xff
      desBlock(name, block)
    }
    const end = name.subarray(0, nameLength).indexOf(0)
    const clean = name.subarray(0, end === -1 ? nameLength : end)
    const size = table.readUInt32LE(fields + 8)
    const packed = table.readUInt32LE(fields) - size - 715
    const aligned = table.readUInt32LE(fields + 4) - 37579
    let type = table[fields + 12]
    if (packed < 0 || aligned < 0) type &= ~isFile
    else if (type & isFile) type |= legacyMode(clean.toString("latin1"))
    const row = Buffer.alloc(17)
    row.writeUInt32LE(Math.max(0, packed), 0)
    row.writeUInt32LE(Math.max(0, aligned), 4)
    row.writeUInt32LE(size, 8)
    row[12] = type
    row.writeUInt32LE(table.readUInt32LE(fields + 13), 13)
    rows.push(clean, Buffer.of(0), row)
    at = fields + 17
  }
  return Buffer.concat(rows)
}

function* rows(table, count, fieldSize) {
  let start = 0
  for (let i = 0; i < count; i++) {
    const end = table.indexOf(0, start)
    const fields = end + 1
    if (end === -1 || fields + fieldSize > table.length) throw new Error("GRF file table is truncated.")
    yield [start, end, fields]
    start = fields + fieldSize
  }
}

// Repacked archives sometimes store names as UTF-8. Korean CP949 names are almost never valid UTF-8, so an
// archive whose non-ASCII names (up to 200 of them) all decode as UTF-8 is read as UTF-8.
const strictUtf8 = new TextDecoder("utf-8", { fatal: true })
const utf8 = new TextDecoder("utf-8")
function nameDecoder(table, count, fieldSize) {
  let sampled = 0
  let invalid = 0
  for (const [start, end] of rows(table, count, fieldSize)) {
    const name = table.subarray(start, end)
    if (!name.some(byte => byte > 0x7f)) continue
    try {
      strictUtf8.decode(name)
    } catch {
      invalid++
    }
    if (++sampled >= 200) break
  }
  return sampled && invalid * 100 < sampled ? { name: "UTF-8", decode: bytes => utf8.decode(bytes) } : { name: "CP949", decode: decodeCp949 }
}

export async function openGrf(path) {
  const handle = await open(path, "r")
  try {
    const { size: fileSize } = await handle.stat()
    const readAt = async (offset, length) => {
      if (offset < 0 || length < 0 || offset + length > fileSize) throw new Error("GRF entry points outside the archive.")
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, offset)
      if (bytesRead !== length) throw new Error("GRF archive is truncated.")
      return buffer
    }

    const { layout, version, tableOffset, count } = parseHeader(await readAt(0, headerSize))
    if (count < 0) throw new Error("Invalid GRF file count.")
    let table
    if (layout === "legacy") {
      // A 0x1xx table is stored as it is, from its offset to the end of the archive.
      if (fileSize - tableOffset > tableLimit) throw new Error("GRF file table is too large.")
      table = legacyTable(await readAt(tableOffset, fileSize - tableOffset), count)
    } else {
      // 0x300 puts four more bytes before the table sizes: the length of the key block that kRO's protected
      // archives keep after the table, which Bifrost does not read.
      const tableHeaderSize = layout === "v3" ? 12 : 8
      const tableHeader = await readAt(tableOffset, tableHeaderSize)
      const tablePacked = tableHeader.readUInt32LE(tableHeaderSize - 8)
      const tableUnpacked = tableHeader.readUInt32LE(tableHeaderSize - 4)
      if (tableUnpacked > tableLimit) throw new Error("GRF file table is too large.")
      table = inflateSync(await readAt(tableOffset + tableHeaderSize, tablePacked))
      if (table.length !== tableUnpacked) throw new Error("GRF file table has an unexpected size.")
    }

    const fieldSize = layout === "v3" ? 21 : 17
    const names = nameDecoder(table, count, fieldSize)
    const entries = new Map()
    let protectedEntries = 0
    for (const [start, end, fields] of rows(table, count, fieldSize)) {
      const packed = table.readUInt32LE(fields)
      const size = table.readUInt32LE(fields + 8)
      let type = table[fields + 12]
      // GRF Editor marks an entry it stored uncompressed with type 0, which otherwise means a folder; a folder
      // has no content, so type 0 with equal, non-zero sizes is a file.
      if (type === 0 && size > 0 && packed === size) type = isFile
      if (type & isProtected) {
        protectedEntries++
        continue
      }
      if (!(type & isFile)) continue
      const offset = layout === "v3" ? Number(table.readBigUInt64LE(fields + 13)) : table.readUInt32LE(fields + 13)
      entries.set(normalizeName(names.decode(table.subarray(start, end))), {
        packed,
        aligned: table.readUInt32LE(fields + 4),
        size,
        offset: headerSize + offset,
        type,
      })
    }

    return {
      path,
      version,
      nameEncoding: names.name,
      // kRO's protected archives (since 2025) encrypt entries with keys taken from its client; Bifrost leaves
      // those entries out and says so rather than decrypting them.
      protectedEntries,
      names: () => entries.keys(),
      has: name => entries.has(normalizeName(name)),
      async read(name) {
        const entry = entries.get(normalizeName(name))
        if (!entry) return undefined
        if (entry.size === 0) return Buffer.alloc(0)
        if (entry.size > entryLimit) throw new Error(`${name} is larger than the supported entry size.`)
        const encrypted = entry.type & (encryptMixed | encryptHeader)
        if (encrypted && entry.aligned < entry.packed) throw new Error(`${name} has an invalid encrypted length.`)
        // DES works on whole 8-byte blocks, so an encrypted entry is read up to its aligned length.
        let bytes = await readAt(entry.offset, encrypted ? Math.min(entry.aligned, Math.ceil(entry.packed / 8) * 8) : entry.packed)
        if (entry.type & encryptMixed) decodeFull(bytes, entry.packed)
        else if (entry.type & encryptHeader) decodeHeader(bytes)
        bytes = bytes.subarray(0, entry.packed)
        try {
          bytes = unpack(bytes, entry.size)
        } catch (error) {
          // Some private servers scramble their archives' entries with schemes of their own, which are not GRF.
          throw new Error(`${name} cannot be unpacked (${error.message}).`)
        }
        if (bytes.length !== entry.size) throw new Error(`${name} has an unexpected unpacked size.`)
        return bytes
      },
      close: () => handle.close(),
    }
  } catch (error) {
    await handle.close()
    throw error
  }
}
