// A character drawn into a 2D canvas, standing and facing the viewer: the character screen's cards and the
// Equipment window show it. The layers are laid out exactly as the world renderer lays them out (see
// Actor.quads), from the game's own SPR and ACT files.
import { Recent } from "../assets.mjs"
import { costumeOrder, costumeLayer } from "./costumes.mjs"
import { crownAnchor, outfitAnchor, outfitPose } from "./costume-base.mjs"
import { parseAct } from "../formats/act.mjs"
import { parseSpr } from "../formats/spr.mjs"
import { garmentOnTop, layerOrder, lookPriority } from "./actor.mjs"
import { lookPalettes, lookSprites } from "./look.mjs"

// The sprites drawn last, up to this many bytes of pictures: the character screen shows a dozen characters of up to
// eight sprites each, and every other look tried on in the wardrobe adds its own. One whose download failed is not kept.
const spritesKept = 48 * 1024 * 1024
const sprites = new Recent(spritesKept, ({ spr }) => spr.frames.reduce((sum, frame) => sum + frame.rgba.byteLength, 0))
const pictures = new WeakMap()
const creatures = new WeakMap()

// `palette` recolours the sprite (dyed hair or clothes); without a readable one it keeps its own colours.
function loadSprite(assets, path, palette) {
  const key = `${path}|${palette ?? ""}`
  let sprite = sprites.get(key)
  if (!sprite) {
    sprite = Promise.all([
      assets.bytes(`data/sprite/${path}.spr`), assets.bytes(`data/sprite/${path}.act`),
      palette ? assets.bytes(palette).catch(() => undefined) : undefined,
    ])
      .then(([spr, act, colours]) => (spr && act ? { spr: parseSpr(spr, colours, { fallbackOnMismatch: true }), act: parseAct(act) } : undefined))
    sprites.set(key, sprite)
  }
  return sprite.catch(() => undefined)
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
 * Draws `look` into `canvas`, scaled to fit with the feet near the bottom (or framed tightly around the
 * head, headgear and shoulders when `crop` is `"bust"`). Resolves to false when the game files have no
 * body sprite for the job.
 * @param {any} canvas
 * @param {{ assets: any, locale: any, look: any, direction?: number, crop?: string, costume?: any, time?: number }} options
 */
export async function drawPortrait(canvas, { assets, locale, look, direction = 0, crop = "full", costume, time = 0 }) {
  const bust = crop === "bust"
  const paths = await lookSprites(locale, look)
  const parts = Object.keys(paths).filter(part => !bust || (part !== "weapon" && part !== "shield"))
  const palettes = lookPalettes(locale, look)
  const loaded = await Promise.all(parts.map(part => firstSprite(assets, paths[part], palettes[part])))
  const sheets = Object.fromEntries(parts.map((part, index) => [part, loaded[index]]).filter(([, sheet]) => sheet))
  if (!sheets.body) return false
  const frameOf = sheet => (sheet.act.actions[direction] ?? sheet.act.actions[0])?.frames[0]
  const bodyFrame = frameOf(sheets.body)
  const outfit = costume?.base === "outfit" && outfitPose()
  const bodyAnchor = outfit ? outfitAnchor(outfit, sheets.head && frameOf(sheets.head)) : bodyFrame?.anchors?.[0]
  const draws = []
  // The garment's side, as the client decides it for standing in this facing (garmentOnTop).
  const robeOnTop = look.robe ? garmentOnTop(locale.garmentLayers, { robe: look.robe, sex: look.sex, job: look.job, act: direction, frame: 0 }) : undefined
  for (const part of costumeOrder(layerOrder(direction, robeOnTop ?? undefined, lookPriority(locale.layerPriority, look, direction)), costume, direction)) {
    if (typeof part !== "string") {
      const anchor = part.slot === "crown" && sheets.head ? crownAnchor(bodyAnchor, frameOf(sheets.head)) : bodyAnchor
      const layer = costumeLayer(part, anchor, direction, time, 0, 1, outfit)
      draws.push(...layerDraws(part.sheet, { layers:[layer] }, [0,0], part.slot === "head" || part.slot === "crown"))
      continue
    }
    if (bust && (part === "weapon" || part === "shield")) continue
    const sheet = sheets[part]
    const frame = sheet && frameOf(sheet)
    if (!frame) continue
    const anchor = frame.anchors?.[0]
    const offset = part !== "body" && bodyAnchor && anchor ? [bodyAnchor.x - anchor.x, bodyAnchor.y - anchor.y] : [0, 0]
    const focus = part === "head" || part === "headTop" || part === "headMid" || part === "headBottom"
    draws.push(...layerDraws(sheet, frame, offset, focus))
  }
  return paint(canvas, draws, { crop })
}

/**
 * Draws a creature or an NPC (one sprite, by its path under data/sprite) into `canvas`, standing and
 * facing the viewer. Resolves to false when the game files have no such sprite.
 */
export async function drawCreature(canvas, { assets, sprite }) {
  // Scrolling the Atlas can visit hundreds of monsters. Keep only the standing pose, without
  // pinning the downloaded bytes and every animation frame in the character sprite cache.
  let poses = creatures.get(assets)
  if (!poses) creatures.set(assets, poses = new Map())
  if (!poses.has(sprite)) {
    if (poses.size >= 96) poses.delete(poses.keys().next().value)
    const read = ext => assets.load(`data/sprite/${sprite}.${ext}`)
    poses.set(sprite, Promise.all([read("spr"), read("act")]).then(([spr, act]) => {
      const frame = act && parseAct(act).actions[0]?.frames[0]
      return frame && spr ? layerDraws({ spr: parseSpr(spr) }, frame, [0, 0]) : []
    }).catch(() => {
      // Nothing is drawn now; it is asked for again the next time.
      poses.delete(sprite)
      return []
    }))
  }
  return paint(canvas, await poses.get(sprite))
}

/**
 * Draws one frame of one action of a sprite (its path under data/sprite) into `canvas`, fitted to it: the
 * Emotions window shows each emotion this way. Without `frame` the middle of the action is drawn, where an
 * emotion is whole. Resolves to false when the game files lack the sprite or the action.
 * @param {any} canvas
 * @param {{ assets: any, sprite: string, action?: number, frame?: number }} options
 */
export async function drawSpriteFrame(canvas, { assets, sprite, action = 0, frame }) {
  const sheet = await loadSprite(assets, sprite)
  const frames = sheet?.act.actions[action]?.frames ?? []
  const shown = frames[frame ?? frames.length >> 1]
  return shown ? paint(canvas, layerDraws(sheet, shown, [0, 0])) : false
}

// The pictures one frame of a sprite is made of, each with where it goes from the feet.
function layerDraws(sheet, frame, offset, focus = false) {
  const draws = []
  for (const layer of frame.layers) {
    if (layer.sprIndex < 0) continue
    const image = sheet.spr.frames[layer.sprType === 0 ? layer.sprIndex : sheet.spr.indexedCount + layer.sprIndex]
    if (!image?.width) continue
    const width = image.width * Math.abs(layer.scaleX || 1)
    const height = image.height * Math.abs(layer.scaleY || 1)
    const rotation = ((layer.rotation || 0) * Math.PI) / 180
    draws.push({ image, x: layer.x + offset[0], y: layer.y + offset[1], width, height, rotation, mirrored: layer.mirrored, alpha: (layer.color?.[3] ?? 255) / 255, focus })
  }
  return draws
}

// Paints the pictures into the canvas, scaled to fit with the feet near the bottom (or framed on the
// head, headgear and shoulders when `crop` is `"bust"`). False when there is nothing to paint.
function paint(canvas, draws, { crop = "full" } = {}) {
  if (!draws.length) return false
  // The feet are at (0, 0); fit everything drawn (including rotated headgear/wing layers) into the canvas.
  const bounds = draw => {
    const hw = draw.width / 2
    const hh = draw.height / 2
    if (!draw.rotation) return { left: draw.x - hw, right: draw.x + hw, top: draw.y - hh, bottom: draw.y + hh }
    const cos = Math.abs(Math.cos(draw.rotation))
    const sin = Math.abs(Math.sin(draw.rotation))
    const rx = hw * cos + hh * sin
    const ry = hw * sin + hh * cos
    return { left: draw.x - rx, right: draw.x + rx, top: draw.y - ry, bottom: draw.y + ry }
  }
  const boxes = draws.map(bounds)
  let left = Math.min(...boxes.map(box => box.left))
  let right = Math.max(...boxes.map(box => box.right))
  let top = Math.min(...boxes.map(box => box.top))
  let bottom = Math.max(...boxes.map(box => box.bottom))
  let marginBottom = canvas.height * 0.04
  if (crop === "bust") {
    const headBoxes = draws.map((draw, i) => (draw.focus ? boxes[i] : null)).filter(Boolean)
    if (headBoxes.length) {
      left = Math.min(...headBoxes.map(box => box.left)) - 6
      right = Math.max(...headBoxes.map(box => box.right)) + 6
      top = Math.min(...headBoxes.map(box => box.top)) - 3
      bottom = Math.max(...headBoxes.map(box => box.bottom)) + 16
    } else {
      bottom = top + (bottom - top) * 0.62
    }
    marginBottom = 0
  }
  const width = Math.max(1, right - left)
  const height = Math.max(1, bottom - top)
  const scale = Math.min((canvas.width * 0.94) / width, (canvas.height * 0.94) / height, 3)
  const context = canvas.getContext("2d")
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = false
  context.save()
  context.translate(canvas.width / 2 - ((left + right) / 2) * scale, canvas.height - (bottom * scale) - marginBottom)
  context.scale(scale, scale)
  for (const draw of draws) {
    context.save()
    context.globalAlpha = draw.alpha
    context.translate(draw.x, draw.y)
    if (draw.rotation) context.rotate(draw.rotation)
    if (draw.mirrored) context.scale(-1, 1)
    context.drawImage(picture(draw.image), -draw.width / 2, -draw.height / 2, draw.width, draw.height)
    context.restore()
  }
  context.restore()
  return true
}
