// PNG, as much of it as the texture upscaler needs: writing 8-bit RGBA, and reading what an image tool
// writes (8 bits a channel, not interlaced; grey, grey with alpha, RGB, palette and RGBA).
//
// A PNG is an 8-byte signature and then chunks: u32 length, 4-letter type, the data, and a CRC-32 of the
// type and data. IHDR gives the size and layout, the IDAT chunks together are one zlib stream of the
// rows, each row led by a byte naming the filter it was written with, and IEND ends the file.
import { deflateSync, inflateSync } from "node:zlib"

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let value = n
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  crcTable[n] = value >>> 0
}

function crc32(...parts) {
  let crc = 0xffffffff
  for (const part of parts) for (let i = 0; i < part.length; i++) crc = crcTable[(crc ^ part[i]) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, "latin1")
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(head.subarray(4), data), 0)
  return Buffer.concat([head, data, tail])
}

/**
 * @param {{width:number,height:number,rgba:Uint8Array}} image straight RGBA, top-down
 * @returns {Buffer}
 */
export function encodePng({ width, height, rgba }) {
  if (rgba.length !== width * height * 4) throw new Error(`PNG: ${rgba.length} bytes are not a ${width}x${height} picture.`)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits a channel
  header[9] = 6 // RGBA
  const row = width * 4
  const rows = Buffer.alloc((row + 1) * height)
  for (let y = 0; y < height; y++) {
    // Every row is written unfiltered (a leading 0).
    rows.set(rgba.subarray(y * row, (y + 1) * row), y * (row + 1) + 1)
  }
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 6 })), chunk("IEND", Buffer.alloc(0))])
}

const channelsOf = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/**
 * @param {Uint8Array} bytes
 * @returns {{width:number,height:number,rgba:Uint8Array}} straight RGBA, top-down
 */
export function decodePng(bytes, { maxPixels = Infinity } = {}) {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (file.length < 8 || !file.subarray(0, 8).equals(signature)) throw new Error("PNG: not a PNG file.")
  let header
  let palette
  let transparency
  const data = []
  for (let at = 8; at + 12 <= file.length;) {
    const length = file.readUInt32BE(at)
    const type = file.toString("latin1", at + 4, at + 8)
    const body = file.subarray(at + 8, at + 8 + length)
    if (body.length < length) throw new Error("PNG: the file ends inside a chunk.")
    if (type === "IHDR") header = body
    else if (type === "PLTE") palette = body
    else if (type === "tRNS") transparency = body
    else if (type === "IDAT") data.push(body)
    else if (type === "IEND") break
    at += 12 + length
  }
  if (!header || header.length < 13) throw new Error("PNG: no header.")
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  const depth = header[8]
  const kind = header[9]
  const channels = channelsOf[kind]
  if (depth !== 8 || !channels || header[12] !== 0) {
    throw new Error(`PNG: only 8-bit pictures that are not interlaced can be read (this one: ${depth} bits, colour type ${kind}, interlace ${header[12]}).`)
  }
  if (kind === 3 && !palette) throw new Error("PNG: a palette picture without its palette.")
  const row = width * channels
  if (!width || !height || width * height > maxPixels) throw new Error("PNG dimensions exceed the limit.")
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: (row + 1) * height })
  if (raw.length < (row + 1) * height) throw new Error("PNG: the picture data is too short.")

  // Undo each row's filter in place: a byte was stored as its difference from the byte one pixel to the
  // left (a), the one above (b), their average, or whichever of a, b and the one above-left (c) is
  // nearest to a + b - c.
  const pixels = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]
    const from = y * (row + 1) + 1
    const to = y * row
    for (let x = 0; x < row; x++) {
      const a = x >= channels ? pixels[to + x - channels] : 0
      const b = y > 0 ? pixels[to + x - row] : 0
      const c = x >= channels && y > 0 ? pixels[to + x - row - channels] : 0
      let value = raw[from + x]
      if (filter === 1) value += a
      else if (filter === 2) value += b
      else if (filter === 3) value += (a + b) >> 1
      else if (filter === 4) {
        const estimate = a + b - c
        const da = Math.abs(estimate - a)
        const db = Math.abs(estimate - b)
        const dc = Math.abs(estimate - c)
        value += da <= db && da <= dc ? a : db <= dc ? b : c
      } else if (filter !== 0) throw new Error(`PNG: unknown row filter ${filter}.`)
      pixels[to + x] = value
    }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0, o = 0; i < width * height; i++, o += 4) {
    const at = i * channels
    if (kind === 6) {
      rgba[o] = pixels[at]; rgba[o + 1] = pixels[at + 1]; rgba[o + 2] = pixels[at + 2]; rgba[o + 3] = pixels[at + 3]
    } else if (kind === 2) {
      rgba[o] = pixels[at]; rgba[o + 1] = pixels[at + 1]; rgba[o + 2] = pixels[at + 2]; rgba[o + 3] = 255
    } else if (kind === 0 || kind === 4) {
      rgba[o] = rgba[o + 1] = rgba[o + 2] = pixels[at]
      rgba[o + 3] = kind === 4 ? pixels[at + 1] : 255
    } else {
      const index = pixels[at]
      rgba[o] = palette[index * 3]; rgba[o + 1] = palette[index * 3 + 1]; rgba[o + 2] = palette[index * 3 + 2]
      rgba[o + 3] = transparency && index < transparency.length ? transparency[index] : 255
    }
  }
  return { width, height, rgba }
}
