// SPR: sprite images (the pictures that ACT animations are built from).
//
// Layout (little-endian): "SP", u8 minor, u8 major (so bytes 01 02 mean version 2.1), then
//   u16 indexedCount; v2.0+: u16 rgbaCount
//   indexed frames (v1.x raw, v2.0 raw, v2.1 RLE), each: u16 width, u16 height, then
//       v < 2.1: width*height palette indexes
//       v2.1:    u16 compressedSize, then the RLE stream: a non-zero byte is one pixel; a zero byte is
//                followed by a run length n and means n transparent (index 0) pixels
//   rgbaCount true-colour frames, each: i16 width, i16 height, width*height*4 bytes stored as A, B, G, R per
//       pixel with the rows BOTTOM-UP; they are converted here to top-down R, G, B, A
//   v1.1+: 256 * 4 byte palette (R, G, B, unused) in the last 1024 bytes of the file (a few all-RGBA sprites
//       omit it and end with unexplained extra bytes instead)
//
// Output frames are always straight (non-premultiplied) top-down RGBA. Palette index 0 is transparent, and
// so is any palette entry that is exactly magenta (255, 0, 255), the old "colour key". The palette's own
// alpha byte is ignored: every other entry is opaque. Indexed frames also keep their `indices` so a
// different palette can be applied later without re-parsing (see applyPalette).
//
// An external palette (a ".pal" file: 1024 bytes RGBA or 768 bytes RGB) replaces the embedded palette for
// indexed frames; true-colour frames are never affected. Frame order: indexed frames first, then RGBA
// frames, which is the order ACT sprite indexes use ("sprType 0" indexes the indexed frames, "sprType 1" the
// RGBA ones, counted from the first RGBA frame).
import { Reader } from "./binary.mjs"
import { parsePal } from "./pal.mjs"

const maxFrameSide = 4096
const maxFrames = 1 << 16

/**
 * @param {ArrayBuffer|ArrayBufferView} bytes
 * @param {ArrayBuffer|ArrayBufferView} [externalPalette] 1024-byte RGBA or 768-byte RGB palette
 * @param {{ fallbackOnMismatch?: boolean }} [options]
 * @returns {{version:string,palette:Uint8Array,indexedCount:number,rgbaCount:number,
 *   frames:{width:number,height:number,rgba:Uint8Array,indices:Uint8Array|null}[]}}
 */
export function parseSpr(bytes, externalPalette, { fallbackOnMismatch = false } = {}) {
  const reader = new Reader(bytes, "SPR")
  const tag = reader.tag(2)
  if (tag !== "SP") reader.fail(`bad magic "${tag}", expected "SP"`)
  const minor = reader.u8()
  const major = reader.u8()
  const version = major + minor / 10
  if (major < 1 || major > 2) reader.fail(`unsupported version ${major}.${minor}`)
  const indexedCount = reader.u16()
  const rgbaCount = version >= 2.0 ? reader.u16() : 0
  if (indexedCount + rgbaCount > maxFrames) reader.fail(`implausible frame count ${indexedCount + rgbaCount}`)

  const hasPalette = version >= 1.1
  // The palette sits at the very end. Sprites made only of true-colour frames sometimes omit it, so frame
  // data is bounded by the file end and the palette is checked afterwards.
  const dataEnd = reader.length

  const indexedFrames = []
  for (let i = 0; i < indexedCount; i++) {
    const width = reader.u16()
    const height = reader.u16()
    if (width > maxFrameSide || height > maxFrameSide) reader.fail(`frame ${i} is ${width}x${height}`)
    const size = width * height
    let indices
    if (version >= 2.1) {
      const packed = reader.u16()
      if (reader.position + packed > dataEnd) reader.fail(`frame ${i} data runs past the end of the file`)
      indices = decodeRle(reader.bytes(packed), size)
    } else {
      if (reader.position + size > dataEnd) reader.fail(`frame ${i} data runs past the end of the file`)
      indices = reader.bytes(size).slice()
    }
    indexedFrames.push({ width, height, indices })
  }

  const rgbaFrames = []
  for (let i = 0; i < rgbaCount; i++) {
    const width = reader.i16()
    const height = reader.i16()
    if (width < 0 || height < 0 || width > maxFrameSide || height > maxFrameSide) {
      reader.fail(`true-colour frame ${i} is ${width}x${height}`)
    }
    if (reader.position + width * height * 4 > dataEnd) reader.fail(`true-colour frame ${i} runs past the end of the file`)
    rgbaFrames.push({ width, height, rgba: flipAbgr(reader.bytes(width * height * 4), width, height), indices: null })
  }

  let embeddedPalette
  /** @type {Uint8Array} */
  let palette = new Uint8Array(1024)
  if (hasPalette && reader.remaining >= 1024) {
    reader.seek(reader.length - 1024)
    embeddedPalette = normalizePalette(reader.bytes(1024))
    palette = embeddedPalette
  } else if (indexedCount > 0 && (externalPalette === undefined || externalPalette === null)) {
    reader.fail("indexed frames but no palette at the end of the file")
  }
  if (externalPalette !== undefined && externalPalette !== null) {
    const candidate = parsePal(externalPalette)
    if (!fallbackOnMismatch || !embeddedPalette || paletteFitsFrames(indexedFrames, embeddedPalette, candidate)) {
      palette = candidate
    }
  }

  const frames = indexedFrames.map(frame => ({ ...frame, rgba: paletteToRgba(frame.indices, palette) }))
  frames.push(...rgbaFrames)
  return { version: `${major}.${minor}`, palette, indexedCount, rgbaCount, frames }
}

/** Re-colours every indexed frame with another palette (1024-byte RGBA from parsePal). */
export function applyPalette(spr, palette) {
  const pal = palette.length === 1024 ? palette : parsePal(palette)
  return spr.frames.map(frame => (frame.indices ? { ...frame, rgba: paletteToRgba(frame.indices, pal) } : frame))
}

// Zero runs: "0, n" expands to n zero pixels. Decoding is tolerant: it stops at `size` pixels and leaves any
// shortfall transparent, because a few ancient sprites carry stray trailing bytes.
function decodeRle(packed, size) {
  const out = new Uint8Array(size)
  let at = 0
  for (let i = 0; i < packed.length && at < size; i++) {
    const value = packed[i]
    if (value !== 0) {
      out[at++] = value
    } else {
      const run = i + 1 < packed.length ? packed[++i] : 0
      at += run // zeros are already there
    }
  }
  return out
}

function normalizePalette(raw) {
  const palette = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) {
    palette[i * 4] = raw[i * 4]
    palette[i * 4 + 1] = raw[i * 4 + 1]
    palette[i * 4 + 2] = raw[i * 4 + 2]
    palette[i * 4 + 3] = i === 0 ? 0 : 255
  }
  return palette
}

function isMagenta(palette, index) {
  const at = index * 4
  return palette[at] === 255 && palette[at + 1] === 0 && palette[at + 2] === 255
}

// Custom-client archives sometimes override a job SPR with re-indexed colours while their matching palette
// archive is encrypted; falling back to the base kRO PAL then maps used body indices to magenta (255,0,255)
// and erases large parts of the sprite. Detect that mismatch so callers keep the sprite's embedded palette.
function paletteFitsFrames(frames, embedded, candidate) {
  const erasedIndex = new Uint8Array(256)
  let anyRisk = false
  for (let i = 1; i < 256; i++) {
    if (!isMagenta(embedded, i) && isMagenta(candidate, i)) {
      erasedIndex[i] = 1
      anyRisk = true
    }
  }
  if (!anyRisk) return true
  let opaque = 0
  let erased = 0
  let sampled = 0
  for (const frame of frames) {
    if (!frame.indices?.length) continue
    for (let i = 0; i < frame.indices.length; i++) {
      const idx = frame.indices[i]
      if (idx === 0 || isMagenta(embedded, idx)) continue
      opaque++
      if (erasedIndex[idx]) erased++
    }
    if (++sampled >= 16) break
  }
  return opaque === 0 || erased <= opaque * 0.05
}

function paletteToRgba(indices, palette) {
  const out = new Uint8Array(indices.length * 4)
  const opaque = new Uint8Array(256)
  for (let i = 1; i < 256; i++) {
    const at = i * 4
    // Index 0 and the magenta colour key are transparent.
    opaque[i] = palette[at] === 255 && palette[at + 1] === 0 && palette[at + 2] === 255 ? 0 : 1
  }
  for (let i = 0, o = 0; i < indices.length; i++, o += 4) {
    const index = indices[i]
    out[o] = palette[index * 4]
    out[o + 1] = palette[index * 4 + 1]
    out[o + 2] = palette[index * 4 + 2]
    out[o + 3] = opaque[index] ? 255 : 0
  }
  return out
}

// A, B, G, R bottom-up  ->  R, G, B, A top-down. Fully transparent pixels lose their colour so linear
// filtering does not drag dark fringes in.
function flipAbgr(source, width, height) {
  const out = new Uint8Array(width * height * 4)
  const row = width * 4
  for (let y = 0; y < height; y++) {
    let from = (height - 1 - y) * row
    let to = y * row
    for (let x = 0; x < width; x++, from += 4, to += 4) {
      const alpha = source[from]
      if (alpha === 0) continue
      out[to] = source[from + 3]
      out[to + 1] = source[from + 2]
      out[to + 2] = source[from + 1]
      out[to + 3] = alpha
    }
  }
  return out
}
