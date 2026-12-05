// A small QR code encoder for the launcher, so a phone on the same network can join by pointing its camera at
// the terminal (`--share lan`). Bifrost adds a dependency only when the standard library cannot do the job, and
// a link needs very little of QR: byte mode, error correction level M, versions 1 to 10 (up to 213 bytes). The
// tables and steps are ISO/IEC 18004's; the structure follows Project Nayuki's QR Code generator (MIT), which
// documents each step.

// Error correction level M: for each version, the codewords of error correction per block and the blocks as
// [count, data codewords] (ISO/IEC 18004 table 9).
const blocksM = [
  undefined,
  { ec: 10, groups: [[1, 16]] },
  { ec: 16, groups: [[1, 28]] },
  { ec: 26, groups: [[1, 44]] },
  { ec: 18, groups: [[2, 32]] },
  { ec: 24, groups: [[2, 43]] },
  { ec: 16, groups: [[4, 27]] },
  { ec: 18, groups: [[4, 31]] },
  { ec: 22, groups: [[2, 38], [2, 39]] },
  { ec: 22, groups: [[3, 36], [2, 37]] },
  { ec: 26, groups: [[4, 43], [1, 44]] },
]
// Where the centres of the alignment patterns go (ISO/IEC 18004 annex E).
const alignment = [undefined, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]
const maxVersion = blocksM.length - 1

const dataCapacity = version => blocksM[version].groups.reduce((sum, [count, data]) => sum + count * data, 0)

// ---- Reed-Solomon over GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1 ----

function multiply(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function divisor(degree) {
  const result = new Array(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = multiply(result[j], root)
      if (j + 1 < degree) result[j] ^= result[j + 1]
    }
    root = multiply(root, 0x02)
  }
  return result
}

function remainder(data, div) {
  const result = new Array(div.length).fill(0)
  for (const byte of data) {
    const factor = byte ^ result.shift()
    result.push(0)
    div.forEach((coefficient, i) => { result[i] ^= multiply(coefficient, factor) })
  }
  return result
}

// ---- the codewords ----

function codewords(bytes, version) {
  const bits = []
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  put(0b0100, 4) // byte mode
  put(bytes.length, version <= 9 ? 8 : 16)
  for (const byte of bytes) put(byte, 8)
  const capacity = dataCapacity(version) * 8
  put(0, Math.min(4, capacity - bits.length))
  while (bits.length % 8) bits.push(0)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8)
  const data = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0))

  // Split into blocks, add each block's error correction, and interleave.
  const { ec, groups } = blocksM[version]
  const div = divisor(ec)
  const blocks = []
  let at = 0
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const block = data.slice(at, at + size)
      at += size
      blocks.push({ data: block, ec: remainder(block, div) })
    }
  }
  const result = []
  const longest = Math.max(...blocks.map(block => block.data.length))
  for (let i = 0; i < longest; i++) for (const block of blocks) if (i < block.data.length) result.push(block.data[i])
  for (let i = 0; i < ec; i++) for (const block of blocks) result.push(block.ec[i])
  return result
}

// ---- the symbol ----

function bchFormat(mask) {
  const data = (0b00 << 3) | mask // level M is 00
  let rem = data
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  return ((data << 10) | rem) ^ 0x5412
}

function bchVersion(version) {
  let rem = version
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
  return (version << 12) | rem
}

const masks = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

function build(version, words, mask) {
  const size = version * 4 + 17
  const dark = Array.from({ length: size }, () => new Array(size).fill(false))
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false))
  const set = (x, y, on) => { dark[y][x] = on; fixed[y][x] = true }

  // Timing patterns, then finders with their separators, then alignment patterns.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx
        const y = cy + dy
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        const ring = Math.max(Math.abs(dx), Math.abs(dy))
        set(x, y, ring !== 2 && ring !== 4)
      }
    }
  }
  const centres = alignment[version]
  for (const cy of centres) {
    for (const cx of centres) {
      const onFinder = (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)
      if (onFinder) continue
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }
  }

  // Format information (two copies) and the dark module.
  const format = bchFormat(mask)
  const bit = (value, i) => ((value >>> i) & 1) === 1
  for (let i = 0; i <= 5; i++) set(8, i, bit(format, i))
  set(8, 7, bit(format, 6))
  set(8, 8, bit(format, 7))
  set(7, 8, bit(format, 8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(format, i))
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(format, i))
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(format, i))
  set(8, size - 8, true)

  // Version information from version 7.
  if (version >= 7) {
    const info = bchVersion(version)
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      set(a, b, bit(info, i))
      set(b, a, bit(info, i))
    }
  }

  // The codewords, in two-module columns zigzagging up and down from the bottom right, masked.
  let index = 0
  const total = words.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (fixed[y][x]) continue
        let on = false
        if (index < total) on = bit(words[index >>> 3], 7 - (index & 7))
        index++
        dark[y][x] = masks[mask](x, y) ? !on : on
      }
    }
  }
  return dark
}

// ISO/IEC 18004's penalty: runs, 2x2 blocks, finder-like patterns and the balance of dark and light.
function penalty(dark) {
  const size = dark.length
  let score = 0
  const lines = []
  for (let i = 0; i < size; i++) {
    lines.push(dark[i])
    lines.push(dark.map(row => row[i]))
  }
  for (const line of lines) {
    let run = 1
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++
      else {
        if (run >= 5) score += run - 2
        run = 1
      }
    }
    const text = line.map(on => (on ? "1" : "0")).join("")
    for (const pattern of ["10111010000", "00001011101"]) {
      for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40
    }
  }
  for (let y = 0; y + 1 < size; y++) {
    for (let x = 0; x + 1 < size; x++) {
      const c = dark[y][x]
      if (c === dark[y][x + 1] && c === dark[y + 1][x] && c === dark[y + 1][x + 1]) score += 3
    }
  }
  const darkCount = dark.flat().filter(Boolean).length
  score += Math.floor(Math.abs(darkCount * 20 - size * size * 10) / (size * size)) * 10
  return score
}

/** The modules of a QR code for `text` (true is dark), with the mask that scores best. */
export function qrModules(text) {
  const bytes = [...new TextEncoder().encode(text)]
  let version = 1
  // Mode and length take 12 bits up to version 9 and 20 from version 10.
  while (version <= maxVersion && dataCapacity(version) * 8 < 4 + (version <= 9 ? 8 : 16) + bytes.length * 8) version++
  if (version > maxVersion) throw new Error(`Too long for a QR code here: ${bytes.length} bytes.`)
  const words = codewords(bytes, version)
  let best
  for (let mask = 0; mask < masks.length; mask++) {
    const dark = build(version, words, mask)
    const score = penalty(dark)
    if (!best || score < best.score) best = { dark, score }
  }
  return best.dark
}

/**
 * The QR code as lines for a terminal, two rows of modules per line in half blocks, dark on light whatever the
 * terminal's own colours, with the quiet zone readers need around it.
 */
export function qrLines(text, { quiet = 2 } = {}) {
  const modules = qrModules(text)
  const size = modules.length + quiet * 2
  const at = (x, y) => {
    const mx = x - quiet
    const my = y - quiet
    return my >= 0 && mx >= 0 && my < modules.length && mx < modules.length && modules[my][mx]
  }
  const lines = []
  for (let y = 0; y < size; y += 2) {
    let line = "\x1b[30;47m"
    for (let x = 0; x < size; x++) {
      const top = at(x, y)
      const bottom = y + 1 < size && at(x, y + 1)
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " "
    }
    lines.push(`${line}\x1b[0m`)
  }
  return lines
}

/** Crisp standalone SVG QR code for web UIs (e.g. the Admin panel's mobile invite link). */
export function qrSvg(text, { quiet = 2, moduleSize = 5 } = {}) {
  const modules = qrModules(text)
  const size = modules.length + quiet * 2
  const rects = []
  for (let y = 0; y < modules.length; y++) {
    for (let x = 0; x < modules.length; x++) {
      if (modules[y][x]) rects.push(`<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`)
    }
  }
  const px = size * moduleSize
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="Invite QR code"><rect width="${size}" height="${size}" fill="#ffffff"/><g fill="#111827">${rects.join("")}</g></svg>`
}
