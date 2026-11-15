// The game's own interface pictures, for the "Original" look (Options, Display, Windows).
//
// The classic look draws its windows in CSS. This look builds them from the pieces the game itself
// builds them from, read from the player's installation: the title bar, the close button, the buttons
// and tabs, the cell of an item window, the bar at a window's foot, the skill bar, the bar the chat is
// typed into and the box with the character's name, health and levels. With them the things that are
// always on the screen stand where the game puts them: that box in the top left corner with the menu in
// its right column, the skill bar beside it, the map in the top right corner, the chat at the bottom left. Only pieces without lettering are used. Where the game writes Korean into a picture (a tab's name, a button's word), Bifrost writes the
// English text over a plain piece instead.
//
// Each piece is read like any other picture of the game, so its magenta is see-through. A bar that comes
// in three parts (left end, middle, right end) is joined into one strip. The strips go to the style sheet
// as custom properties: --skin-title is the picture, --skin-title-l and --skin-title-r the widths of its
// two ends and --skin-title-h its height, in pixels. The rules under :root[data-skin="on"] in style.css
// stretch the middle and leave the ends as they are.
import { imageToCanvas } from "../assets.mjs"
import { interfaceFolder } from "./icons.mjs"

const folder = `data/texture/${interfaceFolder}/basic_interface/`

// The property's name, and the pictures that make it up from left to right. A part is a whole picture,
// or [picture, from, width]: that many columns of it, starting at the column `from`.
const pieces = {
  title: ["titlebar_left", "titlebar_mid", "titlebar_right"],
  close: ["sys_close_off"],
  "close-over": ["sys_close_on"],
  button: ["btn_out_left", "btn_out_mid", "btn_out_right"],
  "button-over": ["btn_over_left", "btn_over_mid", "btn_over_right"],
  "button-press": ["btn_press_left", "btn_press_mid", "btn_press_right"],
  "button-off": ["btn_disable_left", "btn_disable_mid", "btn_disable_right"],
  tab: ["tab_l", "tab_m", "tab_r"],
  "tab-on": ["tab_a_l", "tab_a_m", "tab_a_r"],
  cell: ["itemwin_mid"],
  foot: ["btnbar_left", "btnbar_mid", "btnbar_right"],
  // The skill bar: nine cells for the slots and a tenth for the number of the row, each 24 pixels square,
  // the first 6 pixels from the left and 2 from the top, 27 pixels from one to the next.
  shortcut: ["shortcut_bg"],
  // The box with the character, 280 by 120: a title bar, room for the name and job at the left with the
  // places of two gauges beside it (22 and 43 pixels down, 110 in, 85 by 9), a grey field for the two
  // levels, a line at the foot for weight and Zeny, and a column at the right for the menu.
  profile: ["basewin_bg"],
  // The back of a gauge, 85 by 9, for the experience of the two levels.
  gauge: ["gze_bg"],
  // The bar the chat is typed into. The game's has a small box for a name at its left and a box for the
  // words; this takes the bar's two ends and the box for the words, which is stretched between them.
  chatbar: [["dialog_bg", 0, 3], ["dialog_bg", 107, 3], ["dialog_bg", 300, 1], ["dialog_bg", 568, 2], ["dialog_bg", 596, 4]],
}

async function strip(assets, names) {
  const parts = await Promise.all(names.map(async part => {
    const [name, from, width] = Array.isArray(part) ? part : [part]
    const image = await assets.image(`${folder}${name}.bmp`)
    if (!image) return undefined
    // A cut that the picture is too narrow for: another picture than the one this was measured on.
    if (from !== undefined && from + width > image.width) return undefined
    return { image, from: from ?? 0, width: width ?? image.width }
  }))
  if (parts.some(part => !part)) return undefined
  const canvas = document.createElement("canvas")
  canvas.width = parts.reduce((sum, part) => sum + part.width, 0)
  canvas.height = Math.max(...parts.map(part => part.image.height))
  const context = canvas.getContext("2d")
  let left = 0
  for (const part of parts) {
    context.drawImage(imageToCanvas(part.image), part.from, 0, part.width, part.image.height, left, 0, part.width, part.image.height)
    left += part.width
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"))
  if (!blob) return undefined
  // The part in the middle is the one that stretches; what is before it and after it keeps its size.
  const middle = Math.floor(parts.length / 2)
  const widthOf = list => list.reduce((sum, part) => sum + part.width, 0)
  return {
    url: URL.createObjectURL(blob), height: canvas.height,
    left: parts.length > 1 ? widthOf(parts.slice(0, middle)) : parts[0].width,
    right: parts.length > 1 ? widthOf(parts.slice(middle + 1)) : 0,
  }
}

/**
 * Reads the pieces and hands them to the style sheet. Resolves to true when every piece was there; an
 * installation that lacks one keeps the classic look, and nothing is set.
 */
export async function loadSkin(assets, root = document.documentElement) {
  const made = await Promise.all(Object.entries(pieces).map(async ([name, names]) => {
    try {
      return [name, await strip(assets, names)]
    } catch {
      return [name, undefined]
    }
  }))
  if (made.some(([, piece]) => !piece)) {
    for (const [, piece] of made) if (piece) URL.revokeObjectURL(piece.url)
    return false
  }
  for (const [name, piece] of made) {
    root.style.setProperty(`--skin-${name}`, `url("${piece.url}")`)
    root.style.setProperty(`--skin-${name}-l`, String(piece.left))
    root.style.setProperty(`--skin-${name}-r`, String(piece.right))
    root.style.setProperty(`--skin-${name}-h`, String(piece.height))
  }
  return true
}
