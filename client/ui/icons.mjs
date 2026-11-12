// Icons come from the player's own game files (24x24 item and skill pictures). They are painted onto
// canvases once the bytes arrive so the colour-keyed background is transparent.
//
// The game's window frames, buttons and banners carry Korean text baked into the bitmaps, so the client
// draws its own interface in CSS and only ever shows icon art: anything outside the item art folder is
// refused here instead of being displayed.
import { imageToCanvas } from "../assets.mjs"
import { el } from "./dom.mjs"

// The UI texture folder is named with Korean characters; they are spelled as code points to keep this
// source free of Korean text.
const interfaceFolder = String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)
const allowedPrefix = `data/texture/${interfaceFolder}/item/`

export const iconAllowed = path => typeof path === "string" && path.toLowerCase().startsWith(allowedPrefix) && !path.includes("..")

export function icon(assets, path, className = "icon") {
  const canvas = el("canvas", { class: className, width: 24, height: 24, "aria-hidden": "true" })
  if (!iconAllowed(path)) return canvas
  assets.image(path).then(image => {
    if (!image) return
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext("2d").drawImage(imageToCanvas(image), 0, 0)
  }).catch(() => {})
  return canvas
}
