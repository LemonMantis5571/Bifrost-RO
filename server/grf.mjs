// Reads GRF 2.0 and 3.0 archives from disk. File names inside a GRF are CP949 (Korean) byte strings, so
// every name is decoded once here (with a complete CP949 table, which Node's euc-kr decoder is not) and the rest of Bifrost only sees ordinary Unicode paths.
import { open } from "node:fs/promises"
import { inflateSync } from "node:zlib"
import { decodeCp949 } from "./lua/cp949.mjs"
import { decompress } from "./vendor/js-lzma.mjs"

const headerSize = 46
const entryLimit = 96 * 1024 * 1024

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

    const header = await readAt(0, headerSize)
    const magic = header.toString("latin1", 0, 15)
    const version = header.readUInt32LE(42)
    const isV2 = version === 0x200 && magic === "Master of Magic"
    const isV3 = version === 0x300 && (magic.startsWith("Event Horizon\0") || magic === "Master of Magic")
    if (!isV2 && !isV3) {
      throw new Error("Only GRF version 2.0 and 3.0 archives are supported.")
    }
    const tableOffset = headerSize + (isV3 ? Number(header.readBigUInt64LE(30)) : header.readUInt32LE(30))
    const count = isV3 ? header.readUInt32LE(38) : header.readUInt32LE(38) - header.readUInt32LE(34) - 7
    if (count < 0) throw new Error("Invalid GRF file count.")
    const tableHeaderSize = isV3 ? 12 : 8
    const tableHeader = await readAt(tableOffset, tableHeaderSize)
    const tablePacked = tableHeader.readUInt32LE(isV3 ? 4 : 0)
    const tableUnpacked = tableHeader.readUInt32LE(isV3 ? 8 : 4)
    const table = inflateSync(await readAt(tableOffset + tableHeaderSize, tablePacked))
    if (table.length !== tableUnpacked) throw new Error("GRF file table has an unexpected size.")

    const fieldSize = isV3 ? 21 : 17
    const entries = new Map()
    let start = 0
    for (let i = 0; i < count; i++) {
      const end = table.indexOf(0, start)
      const fields = end + 1
      if (end === -1 || fields + fieldSize > table.length) throw new Error("GRF file table is truncated.")
      const flags = table[fields + 12]
      if (flags & 1) {
        const entryOffset = isV3 ? Number(table.readBigUInt64LE(fields + 13)) : table.readUInt32LE(fields + 13)
        entries.set(normalizeName(decodeCp949(table.subarray(start, end))), {
          packed: table.readUInt32LE(fields),
          size: table.readUInt32LE(fields + 8),
          offset: headerSize + entryOffset,
          encrypted: Boolean(flags & 6),
        })
      }
      start = fields + fieldSize
    }

    return {
      path,
      names: () => entries.keys(),
      has: name => entries.has(normalizeName(name)),
      async read(name) {
        const entry = entries.get(normalizeName(name))
        if (!entry) return undefined
        if (entry.encrypted) throw new Error(`${name} is encrypted in this archive.`)
        if (entry.size === 0) return Buffer.alloc(0)
        if (entry.size > entryLimit) throw new Error(`${name} is larger than the supported entry size.`)
        const packed = await readAt(entry.offset, entry.packed)
        let bytes
        try {
          bytes = packed[0] === 0 ? unpackLzma(packed, entry.size) : inflateSync(packed)
        } catch (error) {
          // Some community patch archives scramble their entries with a scheme that is not part of GRF.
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
