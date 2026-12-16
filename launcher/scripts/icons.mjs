// Draws Bifrost's mark, the picture beside the login screen's title (server/brand-mark.mjs), into build/icon.png
// for the installers and the windows, and build/tray.png for the tray. The web page's favicon is the same picture,
// so the app, its tray and the browser tab look alike. It is drawn rather than kept as a picture in the repository.
//
//   node scripts/icons.mjs
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { drawBrandMark } from "../../server/brand-mark.mjs"

const out = path.resolve(import.meta.dirname, "..", "build")

await mkdir(out, { recursive: true })
await writeFile(path.join(out, "icon.png"), drawBrandMark(512))
// The tray keeps the whole tile: its dark arch alone would vanish on a dark taskbar.
await writeFile(path.join(out, "tray.png"), drawBrandMark(32))
console.log(`Drew build/icon.png and build/tray.png`)
