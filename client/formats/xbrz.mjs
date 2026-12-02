// Makes pixel art larger by the xBRZ rules. Every pixel becomes a block of 2, 3 or 4 by as many, and where
// neighbouring pixels meet along a slope, a curve or a corner the block is shaded along that edge: a
// stair-step becomes a smooth line, an outline gets soft, partly see-through edges, and a lone pixel or a
// straight edge stays as it is.
//
// A port of xBRZ by Zenju (https://sourceforge.net/projects/xbrz/, GNU GPL 3), in the ARGB mode of the
// copy FreeFileSync ships: the colour distance, the corner rules, their thresholds and the shading of each
// scale are xBRZ's. Two things differ: the colour distance is worked out each time instead of read from
// xBRZ's 64 MB table, and the pictures are straight RGBA bytes, top-down.
//
// Everything outside the picture counts as transparent, as in xBRZ's ARGB mode, and all fully transparent
// pixels count as the same colour whatever colour they carry.

const equalColorTolerance = 30
const centerDirectionBias = 4
const dominantDirectionThreshold = 3.6
const steepDirectionThreshold = 2.4

const none = 0
const normal = 1
const dominant = 2

// ITU-R BT.2020 luma weights, as xBRZ uses them.
const kB = 0.0593
const kR = 0.2627
const kG = 1 - kB - kR
const scaleB = 0.5 / (1 - kB)
const scaleR = 0.5 / (1 - kR)

// How far apart two colours look: their distance in YCbCr, worked out on the difference (the conversion is
// linear), and with transparency counted so that see-through and solid are as far apart as black and white.
function distance(p, q) {
  if (p === q) return 0
  const r = (p & 255) - (q & 255)
  const g = ((p >>> 8) & 255) - ((q >>> 8) & 255)
  const b = ((p >>> 16) & 255) - ((q >>> 16) & 255)
  const y = kR * r + kG * g + kB * b
  const cb = scaleB * (b - y)
  const cr = scaleR * (r - y)
  const d = Math.sqrt(y * y + cb * cb + cr * cr)
  const alphaP = (p >>> 24) / 255
  const alphaQ = (q >>> 24) / 255
  return alphaP < alphaQ ? alphaP * d + 255 * (alphaQ - alphaP) : alphaQ * d + 255 * (alphaP - alphaQ)
}

const alike = (p, q) => distance(p, q) < equalColorTolerance

// `front` laid `m`/`n` of the way over `back`, each weighted by its opacity: no alpha blending, so a
// see-through pixel lends no colour. Divisions round, as xBRZ's do.
function mix(front, back, m, n) {
  const weightFront = (front >>> 24) * m
  const weightBack = (back >>> 24) * (n - m)
  const sum = weightFront + weightBack
  if (sum === 0) return 0
  const half = sum >>> 1
  const red = Math.floor(((front & 255) * weightFront + (back & 255) * weightBack + half) / sum)
  const green = Math.floor((((front >>> 8) & 255) * weightFront + ((back >>> 8) & 255) * weightBack + half) / sum)
  const blue = Math.floor((((front >>> 16) & 255) * weightFront + ((back >>> 16) & 255) * weightBack + half) / sum)
  const alpha = Math.floor((sum + (n >>> 1)) / n)
  return ((alpha << 24) | (blue << 16) | (green << 8) | red) >>> 0
}

// How each scale shades the bottom-right corner of a block, as row, column, m, n: the edge's colour laid
// m/n of the way over what is there (m = n sets it). The other three corners are the same turned round.
const shadings = {
  2: {
    shallow: [1, 0, 1, 4, 1, 1, 3, 4],
    steep: [0, 1, 1, 4, 1, 1, 3, 4],
    both: [1, 0, 1, 4, 0, 1, 1, 4, 1, 1, 5, 6],
    diagonal: [1, 1, 1, 2],
    corner: [1, 1, 21, 100],
  },
  3: {
    shallow: [2, 0, 1, 4, 1, 2, 1, 4, 2, 1, 3, 4, 2, 2, 1, 1],
    steep: [0, 2, 1, 4, 2, 1, 1, 4, 1, 2, 3, 4, 2, 2, 1, 1],
    both: [2, 0, 1, 4, 0, 2, 1, 4, 2, 1, 3, 4, 1, 2, 3, 4, 2, 2, 1, 1],
    diagonal: [1, 2, 1, 8, 2, 1, 1, 8, 2, 2, 7, 8],
    corner: [2, 2, 45, 100],
  },
  4: {
    shallow: [3, 0, 1, 4, 2, 2, 1, 4, 3, 1, 3, 4, 2, 3, 3, 4, 3, 2, 1, 1, 3, 3, 1, 1],
    steep: [0, 3, 1, 4, 2, 2, 1, 4, 1, 3, 3, 4, 3, 2, 3, 4, 2, 3, 1, 1, 3, 3, 1, 1],
    both: [3, 1, 3, 4, 1, 3, 3, 4, 3, 0, 1, 4, 0, 3, 1, 4, 2, 2, 1, 3, 3, 3, 1, 1, 3, 2, 1, 1, 2, 3, 1, 1],
    diagonal: [3, 2, 1, 2, 2, 3, 1, 2, 3, 3, 1, 1],
    corner: [3, 3, 68, 100, 3, 2, 9, 100, 2, 3, 9, 100],
  },
}

// The 3x3 neighbourhood (a b c / d e f / g h i, centre e) turned a quarter clockwise at a time, so that
// one set of rules for the bottom-right corner serves all four corners.
const turnedKernel = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8],
  [6, 3, 0, 7, 4, 1, 8, 5, 2],
  [8, 7, 6, 5, 4, 3, 2, 1, 0],
  [2, 5, 8, 1, 4, 7, 0, 3, 6],
]

// Where row, column of a turned block lands in the picture, for each quarter turn.
function blockOffsets(scale, rowLength, turn) {
  const offsets = new Int32Array(scale * scale)
  const last = scale - 1
  for (let row = 0; row < scale; row++) {
    for (let col = 0; col < scale; col++) {
      const [r, c] = turn === 0 ? [row, col] : turn === 1 ? [last - col, row] : turn === 2 ? [last - row, last - col] : [col, last - row]
      offsets[row * scale + col] = r * rowLength + c
    }
  }
  return offsets
}

// The corner of each pixel is kept in two bits of a byte: top left, top right, bottom right, bottom left.
const turnBlend = (blend, turn) => (turn === 0 ? blend : ((blend << (2 * turn)) | (blend >>> (8 - 2 * turn))) & 0xff)

// Shades the bottom-right corner of the block at `base`, seen turned by `turn` quarters.
function shadeCorner(kernel, turn, blendInfo, out, base, offsets, scale, rules) {
  const blend = turnBlend(blendInfo, turn)
  const bottomRight = (blend >>> 4) & 3
  if (bottomRight === none) return
  const at = turnedKernel[turn]
  const b = kernel[at[1]]
  const c = kernel[at[2]]
  const d = kernel[at[3]]
  const e = kernel[at[4]]
  const f = kernel[at[5]]
  const g = kernel[at[6]]
  const h = kernel[at[7]]
  const i = kernel[at[8]]
  let line = true
  if (bottomRight < dominant) {
    // Not when a neighbouring corner of this pixel blends too (a lone pixel, an eye), unless the two meet
    // at a right angle; and only the corner for an L-shape.
    if (((blend >>> 2) & 3) !== none && !alike(e, g)) line = false
    else if ((blend >>> 6) !== none && !alike(e, c)) line = false
    else if (!alike(e, i) && alike(g, h) && alike(h, i) && alike(i, f) && alike(f, c)) line = false
  }
  const colour = distance(e, f) <= distance(e, h) ? f : h
  let shading = rules.corner
  if (line) {
    const fg = distance(f, g)
    const hc = distance(h, c)
    const shallow = steepDirectionThreshold * fg <= hc && e !== g && d !== g
    const steep = steepDirectionThreshold * hc <= fg && e !== c && b !== c
    shading = shallow ? (steep ? rules.both : rules.shallow) : steep ? rules.steep : rules.diagonal
  }
  for (let s = 0; s < shading.length; s += 4) {
    const to = base + offsets[shading[s] * scale + shading[s + 1]]
    out[to] = shading[s + 2] === shading[s + 3] ? colour : mix(colour, out[to], shading[s + 2], shading[s + 3])
  }
}

/**
 * The picture `scale` (2, 3 or 4) times as large.
 * @param {Uint8Array} rgba width * height * 4 bytes, straight (not premultiplied) RGBA
 * @returns {{width:number,height:number,rgba:Uint8Array}}
 */
export function xbrz(rgba, width, height, scale) {
  const rules = shadings[scale]
  if (!rules) throw new RangeError(`xBRZ makes pictures 2, 3 or 4 times as large, not ${scale}.`)
  // The picture inside a border of two transparent pixels, so that reading round the edge needs no checks.
  // Transparent pixels are made all alike here.
  const stride = width + 4
  const src = new Uint32Array(stride * (height + 4))
  const bytes = rgba.byteOffset % 4 === 0 ? rgba : rgba.slice()
  const source = new Uint32Array(bytes.buffer, bytes.byteOffset, width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = source[y * width + x]
      src[(y + 2) * stride + x + 2] = pixel >>> 24 ? pixel : 0
    }
  }
  const rowLength = width * scale
  const out = new Uint32Array(rowLength * height * scale)
  const offsets = [0, 1, 2, 3].map(turn => blockOffsets(scale, rowLength, turn))
  // The corners found so far of the pixels on the next row (and, at x + 1, on this one).
  const corners = new Uint8Array(stride)
  const kernel = new Uint32Array(9)
  // From one pixel before the picture on each side, so that its top and left corners are judged as its
  // bottom and right ones are.
  for (let y = -1; y < height; y++) {
    const up = (y + 1) * stride + 2
    const row = up + stride
    const down = row + stride
    const down2 = down + stride
    let nextBelow = 0
    for (let x = -1; x < width; x++) {
      // The 4x4 neighbourhood a b c (d) / e f g h / i j k l / (m) n o (p), this pixel at f. Its bottom-right
      // corner is judged from which diagonal, f-k or g-j, runs along an edge.
      const a = src[up + x - 1]
      const b = src[up + x]
      const c = src[up + x + 1]
      const e = src[row + x - 1]
      const f = src[row + x]
      const g = src[row + x + 1]
      const h = src[row + x + 2]
      const i = src[down + x - 1]
      const j = src[down + x]
      const k = src[down + x + 1]
      const l = src[down + x + 2]
      const n = src[down2 + x]
      const o = src[down2 + x + 1]
      let blendF = none
      let blendG = none
      let blendJ = none
      let blendK = none
      if (!((f === g && j === k) || (f === j && g === k))) {
        const jg = distance(i, f) + distance(f, c) + distance(n, k) + distance(k, h) + centerDirectionBias * distance(j, g)
        const fk = distance(e, j) + distance(j, o) + distance(b, g) + distance(g, l) + centerDirectionBias * distance(f, k)
        if (jg < fk) {
          const type = dominantDirectionThreshold * jg < fk ? dominant : normal
          if (f !== g && f !== j) blendF = type
          if (k !== j && k !== g) blendK = type
        } else if (fk < jg) {
          const type = dominantDirectionThreshold * fk < jg ? dominant : normal
          if (j !== f && j !== k) blendJ = type
          if (g !== f && g !== k) blendG = type
        }
      }
      // All four corners of this pixel are known now; pass on what was found for its neighbours.
      const at = x + 2
      const blend = corners[at] | (blendF << 4)
      nextBelow |= blendJ << 2
      corners[at] = nextBelow
      nextBelow = blendK
      corners[at + 1] |= blendG << 6
      if (y < 0 || x < 0) continue

      const base = y * scale * rowLength + x * scale
      // The block starts as the pixel's own colour; a transparent one is there already.
      if (f !== 0) {
        for (let r = 0, to = base; r < scale; r++, to += rowLength) {
          for (let s = 0; s < scale; s++) out[to + s] = f
        }
      }
      if (blend === 0) continue
      kernel[0] = a
      kernel[1] = b
      kernel[2] = c
      kernel[3] = e
      kernel[4] = f
      kernel[5] = g
      kernel[6] = i
      kernel[7] = j
      kernel[8] = k
      for (let turn = 0; turn < 4; turn++) shadeCorner(kernel, turn, blend, out, base, offsets[turn], scale, rules)
    }
  }
  return { width: rowLength, height: height * scale, rgba: new Uint8Array(out.buffer) }
}

/**
 * A frame `times` as large (1, 2, 3 or 4), smoothed; once is the frame itself.
 * @param {{width:number,height:number,rgba:Uint8Array}} frame
 */
export function enlarge(frame, times) {
  if (times <= 1) return { width: frame.width, height: frame.height, rgba: frame.rgba }
  return xbrz(frame.rgba, frame.width, frame.height, times)
}
