// Draws Bifrost's mark, the picture beside the login screen's title (server/brand-mark.mjs), into build/icon.png
// and build/icon.ico for the installers and Windows taskbar/windows, and build/tray.png for the tray. The web page's
// favicon is the same picture, so the app, its tray and the browser tab look alike. It is drawn rather than kept
// as a picture in the repository.
//
//   node scripts/icons.mjs
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { drawBrandMark } from "../../server/brand-mark.mjs"

// Builds a PNG-in-ICO container (supported on Windows Vista+) with multiple standard taskbar/titlebar sizes.
function buildIco(sizes) {
  const images = sizes.map(size => ({ size, png: drawBrandMark(size) }))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)

  const dir = Buffer.alloc(16 * images.length)
  let offset = header.length + dir.length
  images.forEach(({ size, png }, index) => {
    const entry = index * 16
    dir.writeUInt8(size >= 256 ? 0 : size, entry)
    dir.writeUInt8(size >= 256 ? 0 : size, entry + 1)
    dir.writeUInt8(0, entry + 2) // palette
    dir.writeUInt8(0, entry + 3) // reserved
    dir.writeUInt16LE(1, entry + 4) // color planes
    dir.writeUInt16LE(32, entry + 6) // bits per pixel
    dir.writeUInt32LE(png.length, entry + 8)
    dir.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })
  return Buffer.concat([header, dir, ...images.map(image => image.png)])
}

const out = path.resolve(import.meta.dirname, "..", "build")

await mkdir(out, { recursive: true })
await writeFile(path.join(out, "icon.png"), drawBrandMark(512))
await writeFile(path.join(out, "icon.ico"), buildIco([16, 32, 48, 64, 128, 256]))
// The tray keeps the whole tile: its dark arch alone would vanish on a dark taskbar.
await writeFile(path.join(out, "tray.png"), drawBrandMark(32))
console.log(`Drew build/icon.png, build/icon.ico and build/tray.png`)
