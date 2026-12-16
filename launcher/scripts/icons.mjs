// Draws Bifrost's icon, a rainbow bridge over a night-blue tile (the same picture as src/renderer's BifrostMark),
// into build/icon.png for the installers and the windows, and build/tray.png for the tray. It is drawn here rather
// than kept as a picture in the repository, and encoded with Bifrost's own PNG writer (server/png.mjs).
//
//   node scripts/icons.mjs
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { encodePng } from "../../server/png.mjs"

const out = path.resolve(import.meta.dirname, "..", "build")
const bands = ["#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#4dabf7", "#9775fa"].map(hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)))
const night = [0x0d, 0x11, 0x1a]

// The colour at a point of the 64-unit picture, or undefined outside the rounded tile.
function sample(x, y, { tile }) {
  const corner = 14
  const cx = Math.min(Math.max(x, corner), 64 - corner)
  const cy = Math.min(Math.max(y, corner), 64 - corner)
  const outside = tile && Math.hypot(x - cx, y - cy) > corner
  if (outside) return undefined
  // The bands are half circles around (32, 48), each 3.2 units wide, from radius 22 inward.
  if (y <= 48) {
    const radius = Math.hypot(x - 32, y - 48)
    for (let index = 0; index < bands.length; index++) {
      const middle = 22 - index * 3
      if (Math.abs(radius - middle) <= 1.6) return bands[index]
    }
  }
  return tile ? night : undefined
}

// Each pixel is the average of 4 x 4 samples, so the edges are smooth.
function draw(size, { tile = true } = {}) {
  const rgba = new Uint8Array(size * size * 4)
  const grid = 4
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = 0; sy < grid; sy++) {
        for (let sx = 0; sx < grid; sx++) {
          const color = sample(((px + (sx + 0.5) / grid) / size) * 64, ((py + (sy + 0.5) / grid) / size) * 64, { tile })
          if (!color) continue
          r += color[0]
          g += color[1]
          b += color[2]
          a += 1
        }
      }
      const at = (py * size + px) * 4
      if (a) {
        rgba[at] = r / a
        rgba[at + 1] = g / a
        rgba[at + 2] = b / a
      }
      rgba[at + 3] = Math.round((a / (grid * grid)) * 255)
    }
  }
  return encodePng({ width: size, height: size, rgba })
}

await mkdir(out, { recursive: true })
await writeFile(path.join(out, "icon.png"), draw(512))
// The tray shows the bridge alone, which reads better at 32 pixels on a light or dark taskbar.
await writeFile(path.join(out, "tray.png"), draw(32, { tile: false }))
console.log(`Drew build/icon.png and build/tray.png`)
