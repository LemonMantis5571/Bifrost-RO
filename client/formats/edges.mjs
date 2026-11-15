// Cut-out textures (leaves, fences, railings) mark their holes with fully transparent pixels, and those
// carry no colour of their own: black. A graphics card that smooths a texture mixes neighbouring pixels,
// so along every cut edge it mixes that black in and the leaves get a dark rim. Giving the transparent
// pixels next to an edge the colour of what they border (they stay transparent) removes the rim.

/**
 * Spreads colour from the opaque pixels into the transparent ones around them, `reach` pixels deep, in
 * place. `wrap` treats the picture as repeating, as a tiled ground texture does. Returns true when it
 * changed anything.
 * @param {Uint8Array} rgba straight RGBA, width * height * 4 bytes
 */
export function spreadEdgeColour(rgba, width, height, { reach = 6, wrap = true } = {}) {
  const count = width * height
  // 1 = has a colour worth spreading: any pixel that is not fully transparent, then every one filled in.
  const coloured = new Uint8Array(count)
  let holes = 0
  for (let i = 0; i < count; i++) {
    if (rgba[i * 4 + 3] === 0) holes++
    else coloured[i] = 1
  }
  if (holes === 0 || holes === count) return false

  const neighbour = (x, y, dx, dy) => {
    let nx = x + dx
    let ny = y + dy
    if (wrap) {
      nx = (nx + width) % width
      ny = (ny + height) % height
    } else if (nx < 0 || ny < 0 || nx >= width || ny >= height) return -1
    return ny * width + nx
  }
  const steps = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]

  // The transparent pixels that touch a coloured one; each round fills those and finds the next ring.
  let ring = []
  const queued = new Uint8Array(count)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      if (coloured[at]) continue
      for (const [dx, dy] of steps) {
        const other = neighbour(x, y, dx, dy)
        if (other >= 0 && coloured[other]) {
          ring.push(at)
          queued[at] = 1
          break
        }
      }
    }
  }

  for (let round = 0; round < reach && ring.length; round++) {
    const filled = new Uint8Array(ring.length * 3)
    ring.forEach((at, index) => {
      const x = at % width
      const y = (at - x) / width
      let red = 0
      let green = 0
      let blue = 0
      let total = 0
      for (const [dx, dy] of steps) {
        const other = neighbour(x, y, dx, dy)
        if (other < 0 || !coloured[other]) continue
        red += rgba[other * 4]
        green += rgba[other * 4 + 1]
        blue += rgba[other * 4 + 2]
        total++
      }
      filled[index * 3] = red / total
      filled[index * 3 + 1] = green / total
      filled[index * 3 + 2] = blue / total
    })
    // A ring is written only once it is all worked out, so it takes its colour from the ring before it.
    const next = []
    ring.forEach((at, index) => {
      rgba[at * 4] = filled[index * 3]
      rgba[at * 4 + 1] = filled[index * 3 + 1]
      rgba[at * 4 + 2] = filled[index * 3 + 2]
      coloured[at] = 1
    })
    for (const at of ring) {
      const x = at % width
      const y = (at - x) / width
      for (const [dx, dy] of steps) {
        const other = neighbour(x, y, dx, dy)
        if (other >= 0 && !coloured[other] && !queued[other]) {
          queued[other] = 1
          next.push(other)
        }
      }
    }
    ring = next
  }
  return true
}
