// A character drawn into a 2D canvas, standing and facing the viewer: the character screen's cards and the
// Equipment window show it. The layers are laid out exactly as the world renderer lays them out (see
// Actor.quads), from the game's own SPR and ACT files.
import { parseAct } from "../formats/act.mjs"
import { parseSpr } from "../formats/spr.mjs"
import { layerOrder } from "./actor.mjs"
import { lookPalettes, lookSprites } from "./look.mjs"

const sprites = new Map()
const pictures = new WeakMap()

// `palette` recolours the sprite (dyed hair or clothes); without a readable one it keeps its own colours.
function loadSprite(assets, path, palette) {
  const key = `${path}|${palette ?? ""}`
  if (!sprites.has(key)) {
    sprites.set(key, Promise.all([
      assets.bytes(`data/sprite/${path}.spr`), assets.bytes(`data/sprite/${path}.act`),
      palette ? assets.bytes(palette).catch(() => undefined) : undefined,
    ])
      .then(([spr, act, colours]) => (spr && act ? { spr: parseSpr(spr, colours), act: parseAct(act) } : undefined))
      .catch(() => undefined))
  }
  return sprites.get(key)
}

async function firstSprite(assets, paths, palette) {
  for (const path of paths ?? []) {
    const sprite = await loadSprite(assets, path, palette)
    if (sprite) return sprite
  }
  return undefined
}

// One SPR frame as a canvas, made once.
function picture(frame) {
  let canvas = pictures.get(frame)
  if (!canvas) {
    canvas = document.createElement("canvas")
    canvas.width = frame.width
    canvas.height = frame.height
    canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(frame.rgba.buffer, frame.rgba.byteOffset, frame.width * frame.height * 4), frame.width, frame.height), 0, 0)
    pictures.set(frame, canvas)
  }
  return canvas
}

/**
 * Draws `look` into `canvas`, scaled to fit with the feet near the bottom. Resolves to false when the
 * game files have no body sprite for the job.
 */
export async function drawPortrait(canvas, { assets, locale, look, direction = 0 }) {
  const paths = await lookSprites(locale, look)
  const parts = Object.keys(paths)
  const palettes = lookPalettes(locale, look)
  const loaded = await Promise.all(parts.map(part => firstSprite(assets, paths[part], palettes[part])))
  const sheets = Object.fromEntries(parts.map((part, index) => [part, loaded[index]]).filter(([, sheet]) => sheet))
  if (!sheets.body) return false
  const frameOf = sheet => (sheet.act.actions[direction] ?? sheet.act.actions[0])?.frames[0]
  const bodyFrame = frameOf(sheets.body)
  const bodyAnchor = bodyFrame?.anchors?.[0]
  const draws = []
  for (const part of layerOrder(direction)) {
    const sheet = sheets[part]
    const frame = sheet && frameOf(sheet)
    if (!frame) continue
    const anchor = frame.anchors?.[0]
    const offset = part !== "body" && bodyAnchor && anchor ? [bodyAnchor.x - anchor.x, bodyAnchor.y - anchor.y] : [0, 0]
    draws.push(...layerDraws(sheet, frame, offset))
  }
  return paint(canvas, draws)
}

/**
 * Draws a creature or an NPC (one sprite, by its path under data/sprite) into `canvas`, standing and
 * facing the viewer. Resolves to false when the game files have no such sprite.
 */
export async function drawCreature(canvas, { assets, sprite }) {
  const sheet = await loadSprite(assets, sprite)
  const frame = sheet?.act.actions[0]?.frames[0]
  return frame ? paint(canvas, layerDraws(sheet, frame, [0, 0])) : false
}

// The pictures one frame of a sprite is made of, each with where it goes from the feet.
function layerDraws(sheet, frame, offset) {
  const draws = []
  for (const layer of frame.layers) {
    if (layer.sprIndex < 0) continue
    const image = sheet.spr.frames[layer.sprType === 0 ? layer.sprIndex : sheet.spr.indexedCount + layer.sprIndex]
    if (!image?.width) continue
    const width = image.width * Math.abs(layer.scaleX || 1)
    const height = image.height * Math.abs(layer.scaleY || 1)
    draws.push({ image, x: layer.x + offset[0], y: layer.y + offset[1], width, height, mirrored: layer.mirrored, alpha: (layer.color?.[3] ?? 255) / 255 })
  }
  return draws
}

// Paints the pictures into the canvas, scaled to fit with the feet near the bottom. False when there is
// nothing to paint.
function paint(canvas, draws) {
  if (!draws.length) return false
  // The feet are at (0, 0); fit everything drawn into the canvas.
  const left = Math.min(...draws.map(draw => draw.x - draw.width / 2))
  const right = Math.max(...draws.map(draw => draw.x + draw.width / 2))
  const top = Math.min(...draws.map(draw => draw.y - draw.height / 2))
  const bottom = Math.max(...draws.map(draw => draw.y + draw.height / 2))
  const scale = Math.min((canvas.width * 0.92) / (right - left), (canvas.height * 0.92) / (bottom - top), 3)
  const context = canvas.getContext("2d")
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = false
  context.save()
  context.translate(canvas.width / 2 - ((left + right) / 2) * scale, canvas.height - (bottom * scale) - canvas.height * 0.04)
  context.scale(scale, scale)
  for (const draw of draws) {
    context.save()
    context.globalAlpha = draw.alpha
    context.translate(draw.x, draw.y)
    if (draw.mirrored) context.scale(-1, 1)
    context.drawImage(picture(draw.image), -draw.width / 2, -draw.height / 2, draw.width, draw.height)
    context.restore()
  }
  context.restore()
  return true
}
