// Makes pixel art larger without making it blocky or blurred, by the EPX rule (also known as Scale2x).
// Every pixel becomes four. A corner of the four takes the colour of the two neighbours it lies between
// when those two are alike and the pixels opposite them are not: a stair-step becomes a slope, a straight
// edge stays as it is, and no colour is invented that the picture did not have.
//
// Pictures are straight RGBA, top-down. Everything outside the picture counts as transparent, and all
// fully transparent pixels count as alike whatever colour they carry.

// Two colours count as alike when their channels differ by no more than this in sum. Sprites shade one
// surface in several close tones, and a rule that asked for the very same colour would leave most of
// their steps alone.
const defaultTolerance = 36

function alike(a, b, tolerance) {
  if (a === b) return true
  const alphaA = a >>> 24
  const alphaB = b >>> 24
  if (alphaA === 0 || alphaB === 0) return alphaA === alphaB
  if (tolerance <= 0) return false
  return Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255))
    + Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) + Math.abs(alphaA - alphaB) <= tolerance
}

// The picture's pixels as whole numbers, one per pixel. A view where the bytes allow it, otherwise a copy.
function words(rgba) {
  if (rgba.byteOffset % 4 === 0) return new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2)
  return new Uint32Array(rgba.slice().buffer)
}

/**
 * The picture at twice its size.
 * @param {Uint8Array} rgba width * height * 4 bytes
 * @returns {{width:number,height:number,rgba:Uint8Array}}
 */
export function scale2x(rgba, width, height, { tolerance = defaultTolerance } = {}) {
  const source = words(rgba)
  const wide = width * 2
  const out = new Uint32Array(wide * height * 2)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      const centre = source[at]
      const up = y > 0 ? source[at - width] : 0
      const down = y < height - 1 ? source[at + width] : 0
      const left = x > 0 ? source[at - 1] : 0
      const right = x < width - 1 ? source[at + 1] : 0
      let topLeft = centre
      let topRight = centre
      let bottomLeft = centre
      let bottomRight = centre
      if (!alike(up, down, tolerance) && !alike(left, right, tolerance)) {
        if (alike(left, up, tolerance)) topLeft = left
        if (alike(up, right, tolerance)) topRight = right
        if (alike(left, down, tolerance)) bottomLeft = left
        if (alike(down, right, tolerance)) bottomRight = right
      }
      const to = y * 2 * wide + x * 2
      out[to] = topLeft
      out[to + 1] = topRight
      out[to + wide] = bottomLeft
      out[to + wide + 1] = bottomRight
    }
  }
  return { width: wide, height: height * 2, rgba: new Uint8Array(out.buffer) }
}

/**
 * A frame `times` as large (1, 2 or 4), smoothed. Four times is twice two times.
 * @param {{width:number,height:number,rgba:Uint8Array}} frame
 */
export function enlarge(frame, times, options) {
  let picture = { width: frame.width, height: frame.height, rgba: frame.rgba }
  for (let size = 1; size < times; size *= 2) picture = scale2x(picture.rgba, picture.width, picture.height, options)
  return picture
}
