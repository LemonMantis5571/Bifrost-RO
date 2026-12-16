// The Bifrost mark, the picture beside the login screen's title (client/style.css .brand-mark): a rounded tile
// shaded with a conic gradient of cyan, violet and gold, under a dark arch, the bridge. It is drawn here so the
// desktop app's icons (launcher/scripts/icons.mjs) and the page's favicon and web app icons (server/web.mjs) are one
// picture, encoded with Bifrost's own PNG writer rather than kept as pictures in the repository.
import { encodePng } from "./png.mjs"

const hex = value => [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16))
// conic-gradient(from 210deg, #6fd6ef, #a68bff, #f2c35b, #6fd6ef): the stops spread evenly round the turn.
const stops = ["#6fd6ef", "#a68bff", "#f2c35b", "#6fd6ef"].map(hex)
// The arch's border colour, rgba(8, 12, 20, 0.85).
const archColor = [8, 12, 20]
const archAlpha = 0.85

// The colour at a point of the 42-unit tile (the CSS pixels of .brand-mark), or undefined outside its corners.
function sample(x, y) {
  const size = 42
  const corner = 12
  const cx = Math.min(Math.max(x, corner), size - corner)
  const cy = Math.min(Math.max(y, corner), size - corner)
  if (Math.hypot(x - cx, y - cy) > corner) return undefined
  // CSS measures a conic gradient's angle clockwise from straight up.
  const angle = ((Math.atan2(x - 21, 21 - y) * 180) / Math.PI + 360) % 360
  const along = ((((angle - 210) % 360) + 360) % 360 / 360) * (stops.length - 1)
  const index = Math.min(Math.floor(along), stops.length - 2)
  const part = along - index
  const color = stops[index].map((value, channel) => value + (stops[index + 1][channel] - value) * part)
  // ::after is a 20 by 10 box with a 3-unit border and none at the bottom, rounded 20 at the top. CSS shrinks those
  // corners to fit the 26 by 13 box, which makes a half ring from radius 13 to 10, standing on y = 30.5 (the box
  // is centred in the tile and pushed 6 down by its margin).
  const radius = Math.hypot(x - 21, y - 30.5)
  if (y > 30.5 || radius > 13 || radius < 10) return color
  return color.map((value, channel) => value + (archColor[channel] - value) * archAlpha)
}

/** The mark as a `size` by `size` PNG. Each pixel is the average of 4 x 4 samples, so the edges are smooth. */
export function drawBrandMark(size) {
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
          const color = sample(((px + (sx + 0.5) / grid) / size) * 42, ((py + (sy + 0.5) / grid) / size) * 42)
          if (!color) continue
          r += color[0]
          g += color[1]
          b += color[2]
          a += 1
        }
      }
      const at = (py * size + px) * 4
      if (a) {
        rgba[at] = Math.round(r / a)
        rgba[at + 1] = Math.round(g / a)
        rgba[at + 2] = Math.round(b / a)
      }
      rgba[at + 3] = Math.round((a / (grid * grid)) * 255)
    }
  }
  return encodePng({ width: size, height: size, rgba })
}

/** The sizes the page asks for: the browser tab, the iPhone home screen, and the web app's two. */
export const brandMarkSizes = Object.freeze([32, 180, 192, 512])
