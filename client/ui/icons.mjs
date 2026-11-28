// Icons come from the player's own game files (24x24 item and skill pictures). They are painted onto
// canvases once the bytes arrive so the colour-keyed background is transparent.
//
// Frames and labels use HTML and CSS. Only item art and the fixed set of text-free HUD buttons are
// displayed from the game's files.
import { imageToCanvas } from "../assets.mjs"
import { enlarge } from "../formats/scale2x.mjs"
import { el } from "./dom.mjs"

// The UI texture folder is named with Korean characters; they are spelled as code points to keep this
// source free of Korean text.
export const interfaceFolder = String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)
const allowedPrefix = `data/texture/${interfaceFolder}/item/`
const cardArtPrefix = `data/texture/${interfaceFolder}/cardbmp/`
const collectionPrefix = `data/texture/${interfaceFolder}/collection/`

export const iconAllowed = path => typeof path === "string" && path.toLowerCase().startsWith(allowedPrefix) && !path.includes("..")
export const pictureAllowed = path => typeof path === "string" && !path.includes("..")
  && (path.toLowerCase().startsWith(cardArtPrefix) || path.toLowerCase().startsWith(collectionPrefix))

const menuIcons = { status: "status", equipment: "equip", inventory: "item", skills: "skill", quests: "quest" }

// An item's or a skill's picture is 24 pixels square and is shown larger than that. Stretched by the
// browser it comes out blurred, or with pixels of uneven size. So it is first made twice as large by the
// sprite smoother (formats/scale2x.mjs), which keeps its edges and invents no colour, and the browser
// fits that to the slot: a small step down or up from a picture with enough in it.
const iconTimes = 2
// Pictures up to this size are smoothed; a larger one (a button of the menu) is shown as it is.
const smoothUpTo = 32

async function paint(assets, path, canvas, { smooth = true } = {}) {
  try {
    const image = await assets.image(path)
    if (!image) return false
    const picture = smooth && image.width <= smoothUpTo && image.height <= smoothUpTo ? enlarge(image, iconTimes) : image
    canvas.width = picture.width
    canvas.height = picture.height
    canvas.getContext("2d").drawImage(imageToCanvas(picture), 0, 0)
    return true
  } catch {
    return false
  }
}

export function icon(assets, path, className = "icon") {
  const canvas = el("canvas", { class: className, width: 24, height: 24, "aria-hidden": "true" })
  if (iconAllowed(path)) paint(assets, path, canvas)
  return canvas
}

// Larger item artwork from the client archive: full card paintings (`cardbmp/*.bmp`) and 75x100 item
// collection portraits (`collection/*.bmp`). Decoded canvases are cached by path for instant repeat hovers.
const pictureCache = new Map()

export function itemPicture(assets, path, { className = "item-art", width = 75, height = 100, onLoad } = {}) {
  const canvas = el("canvas", { class: className, width, height, hidden: true, "aria-hidden": "true" })
  if (!assets || !pictureAllowed(path)) return canvas
  const draw = source => {
    if (!source) return
    canvas.width = source.width
    canvas.height = source.height
    canvas.getContext?.("2d")?.drawImage(source, 0, 0)
    canvas.hidden = false
    onLoad?.()
  }
  const cached = pictureCache.get(path)
  if (cached) {
    draw(cached)
    return canvas
  }
  assets.image(path).then(image => {
    if (!image) return
    const source = imageToCanvas(image)
    if (pictureCache.size > 200) pictureCache.clear()
    pictureCache.set(path, source)
    draw(source)
  }).catch(() => {})
  return canvas
}

// Status effect pictures are small text-free images in the effect folder. Only those are shown from it:
// a .tga there that is no bigger than a status picture.
const statusPrefix = "data/texture/effect/"
const statusSize = 64
export const statusIconAllowed = path => typeof path === "string" && path.toLowerCase().startsWith(statusPrefix)
  && path.toLowerCase().endsWith(".tga") && !path.includes("..") && !path.slice(statusPrefix.length).includes("/")

export function statusIcon(assets, path, fallback) {
  const canvas = el("canvas", { class: "icon", width: 32, height: 32, hidden: Boolean(fallback), "aria-hidden": "true" })
  if (!statusIconAllowed(path)) return canvas
  assets.image(path).then(image => {
    if (!image || image.width > statusSize || image.height > statusSize) return
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext?.("2d")?.drawImage(imageToCanvas(image), 0, 0)
    canvas.hidden = false
    if (fallback) fallback.hidden = true
  }).catch(() => {})
  return canvas
}

// The other looks mark the windows of the party and of the options with a sign, since the game has no picture
// for them in the five-button menu they draw. The Original look has the game's whole menu, and its buttons
// for those two windows are pictures too. They are made for every look and only that one shows them.
const fullMenuIcons = { party: "party", options: "option" }

export function menuPicture(assets, key) {
  const stem = fullMenuIcons[key]
  if (!stem) return undefined
  const canvas = el("canvas", { class: "menu-icon full-only", width: 32, height: 34, hidden: true, "aria-hidden": "true" })
  paint(assets, `data/texture/${interfaceFolder}/menu_icon/bt_${stem}.bmp`, canvas, { smooth: false }).then(ready => { canvas.hidden = !ready })
  return canvas
}

export function menuIcon(assets, key, fallback) {
  const label = el("span", { class: "menu-icon-fallback", textContent: fallback, "aria-hidden": "true" })
  const canvas = el("canvas", { class: "menu-icon", width: 32, height: 34, hidden: true, "aria-hidden": "true" })
  const stem = menuIcons[key]
  if (stem) paint(assets, `data/texture/${interfaceFolder}/menu_icon/bt_${stem}.bmp`, canvas, { smooth: false }).then(ready => {
    if (ready) {
      canvas.hidden = false
      label.hidden = true
    }
  })
  return [canvas, label]
}
