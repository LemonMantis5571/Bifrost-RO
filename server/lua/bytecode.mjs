// Reads compiled Lua chunks (`luac` output) into plain function prototypes.
//
// Ragnarok clients ship two generations of data scripts: `data/lua files/**` is Lua 5.0 bytecode and
// `data/luafiles514/**`, `System/**` are Lua 5.1 bytecode. Both are little endian with 32 bit
// instructions and 64 bit doubles, which is what the retail compiler produced; anything else is
// rejected instead of being guessed at.
//
// Strings inside a chunk are raw bytes. Korean clients store CP949 and the English ones Windows-1252,
// so the caller chooses a decoder and every string constant is decoded exactly once, here.

import { decodeCp949, decodeEucKr } from "./cp949.mjs"

const western = new TextDecoder("windows-1252")

/** Decoders for the encodings seen in game data. They accept a Buffer or Uint8Array. */
export const decoders = {
  // Korean text. cp949 is complete; eucKr is what Node's own euc-kr decoder (and so server/grf.mjs file names) produces.
  cp949: decodeCp949,
  eucKr: decodeEucKr,
  windows1252: bytes => western.decode(bytes),
  latin1: bytes => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1"),
  utf8: bytes => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8"),
}

export const isBytecode = bytes => bytes.length >= 5 && bytes[0] === 0x1b && bytes.toString("latin1", 1, 4) === "Lua"

class Reader {
  constructor(bytes, decode) {
    this.bytes = bytes
    this.at = 0
    this.decode = decode
    this.intSize = 4
    this.sizeSize = 4
  }

  need(count) {
    if (this.at + count > this.bytes.length) throw new Error("Lua chunk is truncated.")
  }

  byte() {
    this.need(1)
    return this.bytes[this.at++]
  }

  int() {
    this.need(this.intSize)
    const value = this.intSize === 8 ? Number(this.bytes.readBigInt64LE(this.at)) : this.bytes.readInt32LE(this.at)
    this.at += this.intSize
    return value
  }

  size() {
    this.need(this.sizeSize)
    const value = this.sizeSize === 8 ? Number(this.bytes.readBigUInt64LE(this.at)) : this.bytes.readUInt32LE(this.at)
    this.at += this.sizeSize
    return value
  }

  double() {
    this.need(8)
    const value = this.bytes.readDoubleLE(this.at)
    this.at += 8
    return value
  }

  string() {
    const length = this.size()
    if (length === 0) return null
    this.need(length)
    // The stored length includes the terminating zero.
    const text = this.decode(this.bytes.subarray(this.at, this.at + length - 1))
    this.at += length
    return text
  }

  count() {
    const value = this.int()
    if (value < 0 || value > 0x4000000) throw new Error("Lua chunk has an invalid element count.")
    return value
  }
}

function loadHeader(reader) {
  const { bytes } = reader
  if (!isBytecode(bytes)) throw new Error("Not a compiled Lua chunk.")
  reader.at = 4
  const version = reader.byte()
  if (version === 0x51) {
    if (reader.byte() !== 0) throw new Error("Unsupported Lua 5.1 bytecode format.")
    if (reader.byte() !== 1) throw new Error("Only little endian Lua chunks are supported.")
    reader.intSize = reader.byte()
    reader.sizeSize = reader.byte()
    const instruction = reader.byte()
    const number = reader.byte()
    const integral = reader.byte()
    if (instruction !== 4 || number !== 8 || integral !== 0) throw new Error("Unsupported Lua 5.1 number format.")
  } else if (version === 0x50) {
    // Lua 5.0 describes its instruction layout and ends the header with a test number.
    if (reader.byte() !== 1) throw new Error("Only little endian Lua chunks are supported.")
    reader.intSize = 0
    const intSize = reader.byte()
    const sizeSize = reader.byte()
    const instruction = reader.byte()
    const opBits = reader.byte()
    const aBits = reader.byte()
    const bBits = reader.byte()
    const cBits = reader.byte()
    const number = reader.byte()
    if (instruction !== 4 || opBits !== 6 || aBits !== 8 || bBits !== 9 || cBits !== 9 || number !== 8) {
      throw new Error("Unsupported Lua 5.0 instruction layout.")
    }
    reader.intSize = intSize
    reader.sizeSize = sizeSize
    const test = reader.double()
    if (Math.abs(test - 3.14159265358979323846e7) > 1) throw new Error("Only little endian Lua chunks are supported.")
  } else {
    throw new Error(`Unsupported Lua bytecode version 0x${version.toString(16)}.`)
  }
  return version
}

function loadCode(reader) {
  const count = reader.count()
  reader.need(count * 4)
  const code = new Uint32Array(count)
  for (let i = 0; i < count; i++, reader.at += 4) code[i] = reader.bytes.readUInt32LE(reader.at)
  return code
}

function loadList(reader, loadOne) {
  const count = reader.count()
  const list = new Array(count)
  for (let i = 0; i < count; i++) list[i] = loadOne()
  return list
}

function loadFunction51(reader, parentSource) {
  const proto = { version: 0x51 }
  proto.source = reader.string() ?? parentSource
  proto.lineDefined = reader.int()
  reader.int() // last line
  proto.nups = reader.byte()
  proto.numParams = reader.byte()
  proto.isVararg = reader.byte() !== 0
  proto.maxStack = reader.byte()
  proto.code = loadCode(reader)
  proto.k = loadList(reader, () => {
    const type = reader.byte()
    switch (type) {
      case 0: return null
      case 1: return reader.byte() !== 0
      case 3: return reader.double()
      case 4: return reader.string()
      default: throw new Error(`Unknown Lua constant type ${type}.`)
    }
  })
  proto.p = loadList(reader, () => loadFunction51(reader, proto.source))
  const lines = reader.count()
  reader.at += lines * reader.intSize
  proto.locals = loadList(reader, () => ({ name: reader.string(), start: reader.int(), end: reader.int() }))
  proto.upvalueNames = loadList(reader, () => reader.string())
  return proto
}

function loadFunction50(reader, parentSource) {
  const proto = { version: 0x50 }
  proto.source = reader.string() ?? parentSource
  proto.lineDefined = reader.int()
  proto.nups = reader.byte()
  proto.numParams = reader.byte()
  proto.isVararg = reader.byte() !== 0
  proto.maxStack = reader.byte()
  const lines = reader.count()
  reader.at += lines * reader.intSize
  proto.locals = loadList(reader, () => ({ name: reader.string(), start: reader.int(), end: reader.int() }))
  proto.upvalueNames = loadList(reader, () => reader.string())
  proto.k = loadList(reader, () => {
    const type = reader.byte()
    switch (type) {
      case 0: return null
      case 3: return reader.double()
      case 4: return reader.string()
      default: throw new Error(`Unknown Lua constant type ${type}.`)
    }
  })
  proto.p = loadList(reader, () => loadFunction50(reader, proto.source))
  proto.code = loadCode(reader)
  return proto
}

/**
 * Parses a compiled chunk. Returns `{ version, main }` where `main` is the top level function
 * prototype: `{ source, nups, numParams, isVararg, maxStack, code: Uint32Array, k, p, locals }`.
 */
export function parseBytecode(bytes, { decode = decoders.cp949 } = {}) {
  const reader = new Reader(bytes, decode)
  const version = loadHeader(reader)
  const main = version === 0x51 ? loadFunction51(reader, "?") : loadFunction50(reader, "?")
  return { version, main }
}
