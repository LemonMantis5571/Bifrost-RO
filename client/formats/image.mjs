// BMP and TGA decoders for the texture and icon formats Ragnarok ships that browsers cannot show properly.
// (JPG and PNG are left to the browser.) Both return { width, height, rgba } with rgba a top-down,
// straight (non-premultiplied) Uint8Array of R, G, B, A.
//
// BMP: file header "BM" + size u32 + 4 reserved + u32 pixel offset, then a DIB header (12-byte OS/2 core, or
//   40/52/56/108/124-byte Windows info headers). Supported: 1, 4 and 8 bit palettized, 16 bit (555, or
//   565/other via bit masks), 24 bit, 32 bit (BI_RGB or bit masks), RLE8 and RLE4; bottom-up (positive
//   height) and top-down (negative height). Rows are padded to 4 bytes.
//   Colour key: Ragnarok marks transparent texels with magenta; pixels with r > 230, g < 20 and b > 230
//   (roBrowser's tolerance, which also catches near-magenta left over from editing) become fully
//   transparent black (a texel that keeps its pink colour would bleed pink under bilinear filtering).
//   32-bit BMPs use their 4th byte as alpha only when at least one pixel has a non-zero alpha; most RO files
//   just leave it zero. Pass { colorKey: false } to keep magenta opaque.
//
// TGA: 18-byte header, optional image id, optional colour map, then pixels. Supported: uncompressed and RLE
//   (types 1, 2, 3, 9, 10, 11) at 8 (indexed/greyscale), 15/16, 24 and 32 bits per pixel; all four origin
//   corners (flag bits 4 and 5). 32-bit alpha is kept as stored; there is no colour key for TGA.
import { Reader, toBytes } from "./binary.mjs"

const maxSide = 16384
const maxPixels = 1 << 26

const isKey = (r, g, b) => r > 230 && g < 20 && b > 230

function checkSize(reader, width, height) {
  if (!width || !height || width > maxSide || height > maxSide || width * height > maxPixels) {
    reader.fail(`implausible image size ${width}x${height}`)
  }
}

/**
 * @param {ArrayBuffer|ArrayBufferView} input
 * @param {{colorKey?: boolean}} [options]
 * @returns {{width:number,height:number,rgba:Uint8Array}}
 */
export function decodeBmp(input, { colorKey = true } = {}) {
  const bytes = toBytes(input)
  const reader = new Reader(bytes, "BMP")
  if (reader.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) reader.fail("missing 'BM' signature")
  reader.seek(10)
  const dataOffset = reader.u32()
  const headerSize = reader.u32()
  let width, height, bpp, compression = 0, colorsUsed = 0
  if (headerSize === 12) {
    width = reader.u16()
    height = reader.u16()
    reader.u16()
    bpp = reader.u16()
  } else if (headerSize >= 40 && headerSize <= 256) {
    width = reader.i32()
    height = reader.i32()
    reader.u16()
    bpp = reader.u16()
    compression = reader.u32()
    reader.skip(12)
    colorsUsed = reader.u32()
    reader.skip(4)
  } else {
    reader.fail(`unsupported DIB header size ${headerSize}`)
  }
  const topDown = height < 0
  height = Math.abs(height)
  checkSize(reader, width, height)
  if (![1, 4, 8, 16, 24, 32].includes(bpp)) reader.fail(`unsupported bit depth ${bpp}`)
  if (compression === 1 && bpp !== 8) reader.fail("RLE8 needs 8 bits per pixel")
  if (compression === 2 && bpp !== 4) reader.fail("RLE4 needs 4 bits per pixel")
  if (compression > 3 && compression !== 6) reader.fail(`unsupported compression ${compression}`)

  // Channel masks for 16 and 32 bit images.
  let masks = null
  if (bpp === 16 || bpp === 32) {
    if (compression === 3 || compression === 6) {
      if (headerSize >= 52) {
        reader.seek(14 + 40)
        masks = [reader.u32(), reader.u32(), reader.u32(), headerSize >= 56 ? reader.u32() : 0]
      } else {
        reader.seek(14 + 40)
        masks = [reader.u32(), reader.u32(), reader.u32(), 0]
      }
    } else if (bpp === 16) {
      masks = [0x7c00, 0x03e0, 0x001f, 0]
    }
  }

  // Palette (1/4/8 bit).
  let palette = null
  if (bpp <= 8) {
    const entrySize = headerSize === 12 ? 3 : 4
    const entries = Math.min(colorsUsed || 1 << bpp, 1 << bpp)
    reader.seek(14 + headerSize)
    if (reader.remaining < entries * entrySize) reader.fail("truncated palette")
    palette = new Uint8Array(256 * 3)
    for (let i = 0; i < entries; i++) {
      palette[i * 3 + 2] = reader.u8()
      palette[i * 3 + 1] = reader.u8()
      palette[i * 3] = reader.u8()
      if (entrySize === 4) reader.u8()
    }
  }

  if (dataOffset > reader.length) reader.fail("pixel data offset is past the end of the file")
  const rgba = new Uint8Array(width * height * 4)
  const rowOf = y => (topDown ? y : height - 1 - y)

  if (compression === 1 || compression === 2) {
    decodeBmpRle(reader, dataOffset, compression === 1, width, height, palette, rgba, rowOf)
  } else {
    const stride = ((width * bpp + 31) >> 5) << 2
    reader.seek(dataOffset)
    if (reader.remaining < stride * height) reader.fail(`pixel data needs ${stride * height} bytes, ${reader.remaining} remain`)
    const data = reader.bytes(stride * height)
    let anyAlpha = false
    for (let y = 0; y < height; y++) {
      const row = y * stride
      let out = rowOf(y) * width * 4
      for (let x = 0; x < width; x++, out += 4) {
        let r, g, b, a = 255
        if (bpp === 8) {
          const index = data[row + x] * 3
          r = palette[index]; g = palette[index + 1]; b = palette[index + 2]
        } else if (bpp === 4) {
          const byte = data[row + (x >> 1)]
          const index = (x & 1 ? byte & 15 : byte >> 4) * 3
          r = palette[index]; g = palette[index + 1]; b = palette[index + 2]
        } else if (bpp === 1) {
          const index = ((data[row + (x >> 3)] >> (7 - (x & 7))) & 1) * 3
          r = palette[index]; g = palette[index + 1]; b = palette[index + 2]
        } else if (bpp === 24) {
          const at = row + x * 3
          b = data[at]; g = data[at + 1]; r = data[at + 2]
        } else if (bpp === 32 && !masks) {
          const at = row + x * 4
          b = data[at]; g = data[at + 1]; r = data[at + 2]; a = data[at + 3]
          if (a) anyAlpha = true
        } else {
          const at = row + x * (bpp >> 3)
          const value = bpp === 16 ? data[at] | (data[at + 1] << 8) : (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0
          r = extractChannel(value, masks[0]); g = extractChannel(value, masks[1]); b = extractChannel(value, masks[2])
          if (masks[3]) {
            a = extractChannel(value, masks[3])
            if (a) anyAlpha = true
          }
        }
        rgba[out] = r; rgba[out + 1] = g; rgba[out + 2] = b; rgba[out + 3] = a
      }
    }
    if (bpp === 32 && !anyAlpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  }

  if (colorKey) {
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] && isKey(rgba[i], rgba[i + 1], rgba[i + 2])) {
        rgba[i] = 0; rgba[i + 1] = 0; rgba[i + 2] = 0; rgba[i + 3] = 0
      }
    }
  }
  return { width, height, rgba }
}

// Scales an arbitrary-width masked channel to 0..255.
function extractChannel(value, mask) {
  if (!mask) return 0
  let shift = 0
  while (!((mask >>> shift) & 1)) shift++
  let bits = 0
  while ((mask >>> (shift + bits)) & 1 && shift + bits < 32) bits++
  const raw = (value & mask) >>> shift
  const max = bits >= 32 ? 0xffffffff : (1 << bits) - 1
  return Math.round((raw * 255) / max)
}

function decodeBmpRle(reader, offset, eight, width, height, palette, rgba, rowOf) {
  reader.seek(offset)
  let x = 0
  let y = 0
  const put = index => {
    if (x < width && y < height) {
      const at = (rowOf(y) * width + x) * 4
      rgba[at] = palette[index * 3]
      rgba[at + 1] = palette[index * 3 + 1]
      rgba[at + 2] = palette[index * 3 + 2]
      rgba[at + 3] = 255
    }
    x++
  }
  while (reader.remaining >= 2) {
    const count = reader.u8()
    const value = reader.u8()
    if (count > 0) {
      for (let i = 0; i < count; i++) put(eight ? value : i & 1 ? value & 15 : value >> 4)
      continue
    }
    if (value === 0) { x = 0; y++ } // end of line
    else if (value === 1) break // end of bitmap
    else if (value === 2) { x += reader.u8(); y += reader.u8() } // delta
    else {
      // Absolute run of `value` pixels, padded to a 16-bit boundary.
      const bytes = eight ? value : (value + 1) >> 1
      const run = reader.bytes(bytes)
      for (let i = 0; i < value; i++) put(eight ? run[i] : i & 1 ? run[i >> 1] & 15 : run[i >> 1] >> 4)
      if (bytes & 1 && reader.remaining) reader.skip(1)
    }
  }
}

/**
 * @param {ArrayBuffer|ArrayBufferView} input
 * @returns {{width:number,height:number,rgba:Uint8Array}}
 */
export function decodeTga(input) {
  const bytes = toBytes(input)
  const reader = new Reader(bytes, "TGA")
  if (reader.length < 18) reader.fail("file is too small for a TGA header")
  const idLength = reader.u8()
  const mapType = reader.u8()
  const type = reader.u8()
  const mapStart = reader.u16()
  const mapLength = reader.u16()
  const mapDepth = reader.u8()
  reader.skip(4) // x/y origin offsets, unused
  const width = reader.u16()
  const height = reader.u16()
  const depth = reader.u8()
  const flags = reader.u8()
  checkSize(reader, width, height)

  const rle = type >= 9
  const base = rle ? type - 8 : type
  if (base !== 1 && base !== 2 && base !== 3) reader.fail(`unsupported image type ${type}`)
  if (![8, 15, 16, 24, 32].includes(depth)) reader.fail(`unsupported pixel depth ${depth}`)
  if (base === 1 && depth !== 8) reader.fail("indexed TGA must be 8 bits per pixel")
  if (base === 3 && depth !== 8) reader.fail("greyscale TGA must be 8 bits per pixel")
  reader.skip(idLength)

  let map = null
  if (mapType === 1 || base === 1) {
    if (![15, 16, 24, 32].includes(mapDepth)) reader.fail(`unsupported colour map depth ${mapDepth}`)
    const entryBytes = (mapDepth + 7) >> 3
    reader.count(mapLength, entryBytes, "colour map entry")
    map = new Uint8Array((mapStart + mapLength) * 4)
    for (let i = 0; i < mapLength; i++) {
      writeTgaPixel(map, (mapStart + i) * 4, reader.bytes(entryBytes), 0, mapDepth)
    }
  } else if (mapType !== 0) {
    reader.fail(`unsupported colour map type ${mapType}`)
  }

  const pixelBytes = (depth + 7) >> 3
  const count = width * height
  const rgba = new Uint8Array(count * 4)
  const pixel = new Uint8Array(4)
  const rightToLeft = Boolean(flags & 0x10)
  const topToBottom = Boolean(flags & 0x20)
  const place = index => {
    const sx = index % width
    const sy = (index - sx) / width
    const x = rightToLeft ? width - 1 - sx : sx
    const y = topToBottom ? sy : height - 1 - sy
    return (y * width + x) * 4
  }
  const store = (index, source, at) => {
    const out = place(index)
    if (base === 1) {
      const entry = source[at] * 4
      if (map && entry + 3 < map.length) {
        rgba[out] = map[entry]; rgba[out + 1] = map[entry + 1]; rgba[out + 2] = map[entry + 2]; rgba[out + 3] = map[entry + 3]
      }
    } else if (base === 3) {
      rgba[out] = rgba[out + 1] = rgba[out + 2] = source[at]
      rgba[out + 3] = 255
    } else {
      writeTgaPixel(rgba, out, source, at, depth)
    }
  }

  if (!rle) {
    reader.count(count, pixelBytes, "pixel")
    const data = reader.bytes(count * pixelBytes)
    for (let i = 0; i < count; i++) store(i, data, i * pixelBytes)
  } else {
    let index = 0
    while (index < count) {
      const header = reader.u8()
      const run = (header & 0x7f) + 1
      if (index + run > count) reader.fail("RLE packet runs past the end of the image")
      if (header & 0x80) {
        pixel.set(reader.bytes(pixelBytes))
        for (let i = 0; i < run; i++) store(index++, pixel, 0)
      } else {
        const data = reader.bytes(run * pixelBytes)
        for (let i = 0; i < run; i++) store(index++, data, i * pixelBytes)
      }
    }
  }
  return { width, height, rgba }
}

// Writes one TGA pixel (B, G, R[, A] or 15/16-bit A1R5G5B5) as RGBA at `out`.
function writeTgaPixel(out, at, source, from, depth) {
  if (depth === 24 || depth === 32) {
    out[at] = source[from + 2]
    out[at + 1] = source[from + 1]
    out[at + 2] = source[from]
    out[at + 3] = depth === 32 ? source[from + 3] : 255
  } else {
    const value = source[from] | (source[from + 1] << 8)
    out[at] = ((value >> 10) & 31) * 255 / 31 | 0
    out[at + 1] = ((value >> 5) & 31) * 255 / 31 | 0
    out[at + 2] = (value & 31) * 255 / 31 | 0
    out[at + 3] = 255 // the attribute bit is unreliable in 16-bit TGAs, so they stay opaque
  }
}
