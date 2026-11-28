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

// The whole backgrounds of the Status, Equipment, Trade and Quest windows, drawn by the game with its labels
// in English (Str, Agi, Atk, R-hand, "send yours", "get others", Zeny, "Summary", "Objective"...). They are
// optional: without them those windows keep the look of the others. style.css lays the windows' numbers,
// slots and buttons over them under :root[data-skin-full="on"]. A picture of another size means another
// version of the game's interface, whose numbers and slots would no longer stand where the layout puts
// them, so one that is missing or the wrong size takes all the whole windows back to the plain look.
//
// The quest window's picture has its title in Korean in the top 17 rows. They are never drawn: the window's
// own title bar (a piece above) stands in their place, and the picture is laid from its row 17 down.
const wholeWindows = {
  statbg: ["statwin_bg"],
  equipbg: ["equipwin_bg"],
  tradebg: ["exchange_bg"],
  questbg: ["quest_window"],
  // The character's window, Basic Information: the picture without a gauge for the fourth jobs' AP (220 by
  // 151, its title bar has no lettering), the panel of the menu under it (half black, with a white and a
  // black line at its right and lower edge) and the two bars that close and open that panel.
  basebg: ["basewin_bg3"],
  menubg: ["menu_icon/bg_menu.tga"],
  menuclosebg: ["menu_icon/bt_menu_close_normal"],
  menuopenbg: ["menu_icon/bt_menu_normal"],
}

async function strip(assets, names) {
  const parts = await Promise.all(names.map(async part => {
    const [name, from, width] = Array.isArray(part) ? part : [part]
    // A name with "@" is directly in the interface root (e.g. win_msgbox.bmp); one with a slash is in a
    // subfolder under it; one with an extension is not a bitmap.
    const rootFile = name.startsWith("@")
    const bare = rootFile ? name.slice(1) : name
    const file = /[.]\w+$/.test(bare) ? bare : `${bare}.bmp`
    const image = await assets.image(rootFile || file.includes("/") ? `data/texture/${interfaceFolder}/${file}` : `${folder}${file}`)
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
  // The whole windows, each only when its picture could be read and is the size the layout was made for.
  const sizes = {
    statbg: [280, 103], equipbg: [280, 130], tradebg: [280, 103], questbg: [350, 375],
    basebg: [220, 151], menubg: [220, 225], menuclosebg: [219, 9], menuopenbg: [219, 9],
  }
  let full = true
  for (const [name, names] of Object.entries(wholeWindows)) {
    let piece
    try { piece = await strip(assets, names) } catch { piece = undefined }
    const [width, height] = sizes[name]
    if (!piece || piece.left !== width || piece.height !== height) {
      if (piece) URL.revokeObjectURL(piece.url)
      full = false
      continue
    }
    root.style.setProperty(`--skin-${name}`, `url("${piece.url}")`)
  }
  // Optional NPC dialog frame from the interface root (win_msgbox.bmp, 280x120).
  try {
    const msgbox = await strip(assets, ["@win_msgbox"])
    if (msgbox) root.style.setProperty("--skin-msgbox", `url("${msgbox.url}")`)
  } catch { /* optional */ }
  root.dataset.skinFull = full ? "on" : "off"
  return true
}
