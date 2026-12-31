// The pointer over things in the world that a click acts on: a sword over what can be attacked, a speech
// bubble over who can be talked to. Bifrost draws its own crisp icons for Night mode (and fallback), and
// extracts the install's original `data/sprite/cursors.act` + `.spr` for the Original look.
import { context2d } from "../canvas.mjs"
import { parseAct } from "../formats/act.mjs"
import { parseSpr } from "../formats/spr.mjs"

const size = 32
const ink = "#1b2230"

// Classic RO action and frame indices in `data/sprite/cursors.act` and their CSS fallback keywords.
// Action 1 (talk) starts with a tiny opening dot on frames 0-1 and opens into the full speech bubble on frame 2;
// action 9 is the open pickup hand and action 10 is the target ring (action 7 is the warp door).
export const gameCursorActions = Object.freeze({
  default: { action: 0, frame: 0, fallback: "default" },
  talk: { action: 1, frame: 2, fallback: "help" },
  attack: { action: 5, frame: 0, fallback: "crosshair" },
  pickup: { action: 9, frame: 0, fallback: "grab" },
  aim: { action: 10, frame: 0, fallback: "crosshair" },
})

function stroke(context, width, style, path) {
  context.lineWidth = width
  context.strokeStyle = style
  context.beginPath()
  path()
  context.stroke()
}

// A sword lying from the top left, where its point is, down to the right.
function paintSword(context) {
  context.lineCap = "round"
  context.lineJoin = "round"
  const blade = () => { context.moveTo(3.5, 3.5); context.lineTo(19, 19) }
  const guard = () => { context.moveTo(14, 23.5); context.lineTo(23.5, 14) }
  const grip = () => { context.moveTo(20, 20); context.lineTo(26.5, 26.5) }
  stroke(context, 7.5, ink, blade)
  stroke(context, 6.5, ink, guard)
  stroke(context, 6.5, ink, grip)
  stroke(context, 4.5, "#dfe7f3", blade)
  stroke(context, 1.4, "#ffffff", () => { context.moveTo(4.6, 3.6); context.lineTo(18.4, 17.4) })
  stroke(context, 3.5, "#f2c35b", guard)
  stroke(context, 3.5, "#a3622f", grip)
  context.fillStyle = "#f2c35b"
  context.beginPath()
  context.arc(27.6, 27.6, 2.7, 0, Math.PI * 2)
  context.fill()
  stroke(context, 1.2, ink, () => context.arc(27.6, 27.6, 2.7, 0, Math.PI * 2))
}

// A speech bubble whose tail ends at the top left, where the pointer points.
function paintBubble(context) {
  context.lineJoin = "round"
  const outline = () => {
    context.moveTo(2, 2)
    context.lineTo(15, 7)
    context.lineTo(25, 7)
    context.quadraticCurveTo(30, 7, 30, 12)
    context.lineTo(30, 21)
    context.quadraticCurveTo(30, 26, 25, 26)
    context.lineTo(12, 26)
    context.quadraticCurveTo(7, 26, 7, 21)
    context.lineTo(7, 12)
    context.closePath()
  }
  context.fillStyle = "#ffffff"
  context.beginPath()
  outline()
  context.fill()
  stroke(context, 2, ink, outline)
  context.fillStyle = "#3f6fd0"
  for (const x of [12.5, 18.5, 24.5]) {
    context.beginPath()
    context.arc(x, 16.5, 1.9, 0, Math.PI * 2)
    context.fill()
  }
}

/** Draws the cursors and gives them to the style sheet. Without a canvas the plain cursors stay. */
export function installCursors(root = document.documentElement) {
  // A drawn cursor names where its point is, and the plain cursor to use where it cannot be shown.
  const make = (paint, x, y, plain) => {
    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext("2d")
    if (!context) return undefined
    paint(context)
    return `url(${canvas.toDataURL("image/png")}) ${x} ${y}, ${plain}`
  }
  const cursors = { attack: make(paintSword, 3, 3, "crosshair"), talk: make(paintBubble, 2, 2, "help") }
  for (const [name, value] of Object.entries(cursors)) if (value) root.style.setProperty(`--cursor-${name}`, value)
}

/**
 * Extracts cursor frames from the install's `data/sprite/cursors.act` + `data/sprite/cursors.spr`
 * and installs them as `--skin-cursor-*` custom properties for the Original look.
 */
export async function installGameCursors(assets, root = document.documentElement) {
  if (!assets?.bytes) return false
  const [actBytes, sprBytes] = await Promise.all([
    assets.bytes("data/sprite/cursors.act"),
    assets.bytes("data/sprite/cursors.spr"),
  ])
  if (!actBytes || !sprBytes) return false
  const act = parseAct(actBytes)
  const spr = parseSpr(sprBytes)
  let installed = 0
  for (const [name, { action, frame: frameIndex = 0, fallback }] of Object.entries(gameCursorActions)) {
    const frames = act.actions[action]?.frames
    const frame = frames?.[frameIndex] ?? frames?.[0]
    const layer = frame?.layers?.find(entry => entry.sprIndex >= 0)
    if (!layer) continue
    const idx = layer.sprType === 1 ? spr.indexedCount + layer.sprIndex : layer.sprIndex
    const image = spr.frames[idx]
    if (!image?.width || !image?.height) continue
    // Keep cursor within 32x32 while preserving aspect ratio (e.g. 35x20 target ring -> 32x18).
    const scale = Math.min(1, 32 / Math.max(image.width, image.height))
    const w = Math.max(1, Math.round(image.width * scale))
    const h = Math.max(1, Math.round(image.height * scale))
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const context = canvas.getContext("2d")
    if (!context) continue
    const full = document.createElement("canvas")
    full.width = image.width
    full.height = image.height
    context2d(full).putImageData(new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height), 0, 0)
    context.drawImage(full, 0, 0, w, h)
    // In cursors.act, (0, 0) is the hotspot relative to the center of the layer offset by (layer.x, layer.y).
    const hotX = Math.max(0, Math.min(w - 1, Math.round((image.width / 2 - layer.x) * scale)))
    const hotY = Math.max(0, Math.min(h - 1, Math.round((image.height / 2 - layer.y) * scale)))
    root.style.setProperty(`--skin-cursor-${name}`, `url(${canvas.toDataURL("image/png")}) ${hotX} ${hotY}, ${fallback}`)
    installed++
  }
  if (installed > 0) root.dataset.skinCursors = "on"
  return installed > 0
}
