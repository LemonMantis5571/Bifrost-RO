// Icons come from the player's own game files (24x24 item and skill pictures). They are painted onto
// canvases once the bytes arrive so the colour-keyed background is transparent.
//
// Frames and labels use HTML and CSS. Only item art and the fixed set of text-free HUD buttons are
// displayed from the game's files.
import { imageToCanvas } from "../assets.mjs"
import { el } from "./dom.mjs"

// The UI texture folder is named with Korean characters; they are spelled as code points to keep this
// source free of Korean text.
const interfaceFolder = String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)
const allowedPrefix = `data/texture/${interfaceFolder}/item/`

export const iconAllowed = path => typeof path === "string" && path.toLowerCase().startsWith(allowedPrefix) && !path.includes("..")

const menuIcons = { status: "status", equipment: "equip", inventory: "item", skills: "skill", quests: "quest" }

async function paint(assets, path, canvas) {
  try {
    const image = await assets.image(path)
    if (!image) return false
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext("2d").drawImage(imageToCanvas(image), 0, 0)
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

export function menuIcon(assets, key, fallback) {
  const label = el("span", { class: "menu-icon-fallback", textContent: fallback, "aria-hidden": "true" })
  const canvas = el("canvas", { class: "menu-icon", width: 32, height: 34, hidden: true, "aria-hidden": "true" })
  const stem = menuIcons[key]
  if (stem) paint(assets, `data/texture/${interfaceFolder}/menu_icon/bt_${stem}.bmp`, canvas).then(ready => {
    if (ready) {
      canvas.hidden = false
      label.hidden = true
    }
  })
  return [canvas, label]
}
