// Loads the host installation's interface art for Bifrost's Original look.
//
// Each piece is read like any other picture of the game, so its magenta is see-through. A bar that comes
// in three parts (left end, middle, right end) is joined into one strip. The strips go to the style sheet
// as custom properties: --skin-title is the picture, --skin-title-l and --skin-title-r the widths of its
// two ends and --skin-title-h its height, in pixels. The rules under :root[data-skin="on"] in style.css
// stretch the middle and leave the ends as they are.
import { imageToCanvas } from "../assets.mjs"
import { context2d } from "../canvas.mjs"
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
}

// Optional pieces, each used when it is there: the title bar's dot and minimize button, the blue and red
// HP and SP gauges in three parts, the rail the Inventory's tabs stand on, and the later client's hotkey bar.
const extraPieces = {
  // One row of the hotkey bar (290 by 34): the row's number in the 15 pixels at its left, nine 26-pixel cells
  // every 29 pixels from x 15 and y 4, and 17 pixels at its right for the up and down arrows that turn the rows.
  hotbar: { parts: ["shortcut/shortcut_frame"], size: [290, 34] },
  "hotbar-up": ["shortcut/btn_minus_normal"],
  "hotbar-down": ["shortcut/btn_plus_normal"],
  // The chat: full 600x24 dialog_bg for exact desktop 1:1 alignment (left channel box x=6..92, message box
  // x=110..567), plus a 3-slice stretched strip (`chatbar`) for narrow viewports, and the scroll bar arrows.
  chatfull: { parts: ["dialog_bg"], size: [600, 24] },
  chatbar: [["dialog_bg", 0, 3], ["dialog_bg", 107, 3], ["dialog_bg", 300, 1], ["dialog_bg", 568, 2], ["dialog_bg", 596, 4]],
  "chat-up": ["dialscr_up"],
  "chat-down": ["dialscr_down"],
  // Classic 11x11 right-pointing stat raise arrow inside statwin_bg's middle box (x=76..88).
  statarrow: { parts: ["arw_right"], size: [11, 11] },
  // Classic Pre-Renewal Equipment window (280x130, without the later bottom bar of equipwin_bg2).
  equipclassic: { parts: ["equipwin_bg"], size: [280, 130] },
  // The minimap's buttons that fold and unfold it.
  "map-minus": ["minimap/i_minus_1"],
  "map-plus": ["minimap/i_plus_1"],
  sysbase: ["sys_base_off"],
  "sysbase-over": ["sys_base_on"],
  sysmini: ["sys_mini_off"],
  "sysmini-over": ["sys_mini_on"],
  gzeblue: ["gzeblue_left", "gzeblue_mid", "gzeblue_right"],
  gzered: ["gzered_left", "gzered_mid", "gzered_right"],
  invrail: ["btnbar_mid2"],
  // The Skill Tree's list: a striped strip along its top and a striped foot under it (20 and 32 pixels tall,
  // rounded at the outer corners), with a double grey line down each side between them; and the "Lv UP"
  // button that raises a skill (24 by 24: normal, pointed at and pressed). The tree's Apply and Reset
  // pictures have Korean words, so those stay the shared buttons.
  skilltop: ["skill_upbar_left", "skill_upbar_mid", "skill_upbar_right"],
  skillfoot: ["skill_botbar_left", "skill_botbar_mid", "skill_botbar_right"],
  skillup: ["skill_up_a"],
  "skillup-over": ["skill_up_b"],
  "skillup-press": ["skill_up_c"],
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
  // The later client's Equip window: the five rows of each side, acc.1 and acc.2, and a bar
  // at its foot, 280 by 157.
  equipbg: ["equipwin_bg2"],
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

// The screens before the game, as the later client draws them. Each screen takes the original look only
// when all of its pictures are there and of the size its layout in style.css was measured on; otherwise it
// keeps Bifrost's own. Pictures whose words are in Korean (the old login window, the select screen's OK,
// Make and Delete buttons, the save box's label) are not used: those parts are drawn with the shared
// button pieces and English words.
const screenPieces = {
  // The login window (301 by 132): three boxes 158 pixels wide from x 13 (y 10, 37 and 61), the first with
  // a drop-down arrow, a 12-pixel box at 56, 84 for remembering the account name, and the big Login button
  // drawn into the right of it, which the three bt_start pictures cover at 192, 33.
  loginbox: { parts: ["login_interface/bg_login.tga"], size: [301, 132] },
  loginstart: { parts: ["login_interface/bt_start_normal"], size: [84, 84] },
  "loginstart-over": ["login_interface/bt_start_over"],
  "loginstart-press": ["login_interface/bt_start_press"],
  loginjoin: { parts: ["login_interface/bt_join_normal"], size: [84, 21] },
  "loginjoin-over": ["login_interface/bt_join_over"],
  "loginjoin-press": ["login_interface/bt_join_press"],
  // The tick of the save box, without its Korean word.
  loginchk: [["login_interface/chk_saveon", 0, 10]],
  // The picture behind the login and select screens: the install's own title art.
  loginart: ["@t_login.jpg"],
  // The character select window (576 by 358): three boxes 131 by 141 at x 57, 222 and 387 from y 31, a table
  // of NAME, JOB, Lv., EXP, HP and SP beside STR to LUK in rows of 17 pixels from y 198, MAP at 306, a box
  // for the count of characters at 455, 177, and a striped foot from y 330 for the buttons.
  selectwin: { parts: ["select_character/bg_select_character"], size: [576, 358] },
  selectmark: { parts: ["select_character/select_mark"], size: [134, 144] },
  selectadd: ["select_character/btn_add_out"],
  "selectadd-over": ["select_character/btn_add_over"],
  "selectadd-press": ["select_character/btn_add_press"],
  selectleft: ["select_character/chr_arrow_l_out"],
  "selectleft-over": ["select_character/chr_arrow_l_over"],
  selectright: ["select_character/chr_arrow_r_out"],
  "selectright-over": ["select_character/chr_arrow_r_over"],
  selectball: ["select_character/page_ball_empty"],
  "selectball-on": ["select_character/page_ball_fill"],
  // The make window (794 by 422): the race cards (364 by 166) at the left, the model on its stand with the
  // gender buttons above it and a box for the name under it in the middle, the hair styles at the right
  // with the colours under them, and the Make button at the foot of that column.
  makewin: { parts: ["make_character_ver2/bg_makebg"], size: [794, 422] },
  makehuman: { parts: ["make_character_ver2/img_human_on"], size: [364, 166] },
  // Pre-Renewal has no Doram: the game's own "coming soon" card stands in its place.
  makedoram: { parts: ["make_character_ver2/img_doram_comingsoon"], size: [364, 166] },
  makeclose: ["make_character_ver2/bt_close_normal"],
  "makeclose-over": ["make_character_ver2/bt_close_over"],
  "makemale-on": ["make_character_ver2/bt_male_on"],
  "makemale-off": ["make_character_ver2/bt_male_off"],
  "makemale-over": ["make_character_ver2/bt_male_over"],
  "makefemale-on": ["make_character_ver2/bt_female_on"],
  "makefemale-off": ["make_character_ver2/bt_female_off"],
  "makefemale-over": ["make_character_ver2/bt_female_over"],
  maketurnleft: ["make_character_ver2/bt_leftturn_normal"],
  "maketurnleft-over": ["make_character_ver2/bt_leftturn_over"],
  maketurnright: ["make_character_ver2/bt_rightturn_normal"],
  "maketurnright-over": ["make_character_ver2/bt_rightturn_over"],
  makebutton: { parts: ["make_character_ver2/bt_make_normal"], size: [152, 27] },
  "makebutton-over": ["make_character_ver2/bt_make_over"],
  "makebutton-press": ["make_character_ver2/bt_make_press"],
  makestyle: ["make_character_ver2/bt_hairstyle_normal"],
  "makestyle-on": ["make_character_ver2/bt_hairstyle_select"],
}
// Which pieces each screen needs before it changes its look.
const screenNeeds = {
  login: ["loginbox", "loginstart", "loginstart-over", "loginstart-press", "loginjoin", "loginchk"],
  select: ["selectwin", "selectmark", "selectadd", "selectleft", "selectright", "selectball", "selectball-on"],
  make: ["makewin", "makehuman", "makedoram", "makeclose", "makemale-on", "makemale-off", "makefemale-on", "makefemale-off",
    "maketurnleft", "maketurnright", "makebutton", "makestyle", "makestyle-on"],
}

// The size of each screen's window, as screenPieces measures it.
const screenWindows = { login: [301, 132], select: [576, 358], make: [794, 422] }
// The smallest a screen's window may be zoomed before its 12-pixel words are too small to read.
export const smallestFit = 0.75
const screenKey = screen => `${screen[0].toUpperCase()}${screen.slice(1)}`

/**
 * Whether each screen before the game takes the later client's window on a browser window this size. A window
 * that does not fit is zoomed down (--fit-<screen>, a phone held sideways); one that would have to shrink below
 * three quarters keeps Bifrost's own look, which fits any width (a phone held upright). The select window waits for
 * the make window too: its Make button opens that one, and without it nobody could make a character. Call it again
 * when the browser window changes size.
 */
export function fitScreens(root = document.documentElement, width = globalThis.innerWidth, height = globalThis.innerHeight) {
  for (const [screen, [w, h]] of Object.entries(screenWindows)) {
    const scale = Math.min(1, (width - 16) / w, (height - 16) / h)
    root.style.setProperty(`--fit-${screen}`, String(scale))
    root.dataset[`skin${screenKey(screen)}Screen`] = root.dataset[`skin${screenKey(screen)}Art`] === "on" && scale >= smallestFit ? "on" : "off"
  }
  if (root.dataset.skinMakeScreen === "off") root.dataset.skinSelectScreen = "off"
}

// One of the interface's pictures drawn into a canvas as it is (a hair style's or a colour's button in the
// make window), or left empty when the install lacks it. `file` is under the interface folder.
export function interfaceArt(assets, file, className) {
  const canvas = document.createElement("canvas")
  if (className) canvas.className = className
  canvas.setAttribute("aria-hidden", "true")
  assets.image(`data/texture/${interfaceFolder}/${file}`).then(image => {
    if (!image) return
    canvas.width = image.width
    canvas.height = image.height
    context2d(canvas).drawImage(imageToCanvas(image), 0, 0)
  }).catch(() => {})
  return canvas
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
  const context = context2d(canvas)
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
    url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height,
    left: parts.length > 1 ? widthOf(parts.slice(0, middle)) : parts[0].width,
    right: parts.length > 1 ? widthOf(parts.slice(middle + 1)) : 0,
  }
}

async function installArt(assets, root, art) {
  const loaded = new Set()
  // The art is loaded again when the player picks another skin: what was there before is let go, and a
  // piece the new pictures cannot make is gone rather than left from the last skin.
  const release = name => {
    const before = /url[(]"(blob:[^"]+)"[)]/.exec(root.style.getPropertyValue(`--skin-${name}`))?.[1]
    if (before) URL.revokeObjectURL(before)
  }
  const forget = name => {
    release(name)
    for (const suffix of ["", "-l", "-r", "-w", "-h"]) root.style.removeProperty(`--skin-${name}${suffix}`)
    root.removeAttribute(`data-skin-${name}`)
  }
  await Promise.all(Object.entries(art).map(async ([name, specification]) => {
    const { parts, size } = Array.isArray(specification) ? { parts: specification } : specification
    let piece
    try { piece = await strip(assets, parts) } catch { return forget(name) }
    if (!piece) return forget(name)
    if (size && (piece.width !== size[0] || piece.height !== size[1])) {
      URL.revokeObjectURL(piece.url)
      return forget(name)
    }
    release(name)
    root.style.setProperty(`--skin-${name}`, `url("${piece.url}")`)
    root.style.setProperty(`--skin-${name}-l`, String(piece.left))
    root.style.setProperty(`--skin-${name}-r`, String(piece.right))
    root.style.setProperty(`--skin-${name}-w`, String(piece.width))
    root.style.setProperty(`--skin-${name}-h`, String(piece.height))
    root.setAttribute(`data-skin-${name}`, "on")
    loaded.add(name)
  }))
  return loaded
}

// The shared chrome expects the complete base set. Every other piece is used on its own when it is there,
// so a missing or incompatible bitmap only affects its own component.
export async function loadSkin(assets, root = document.documentElement, extraArt = {}) {
  const sizes = {
    statbg: [280, 103], equipbg: [280, 157], tradebg: [280, 103], questbg: [350, 375],
    basebg: [220, 151], menubg: [220, 225], menuclosebg: [219, 9], menuopenbg: [219, 9],
  }
  const windows = Object.fromEntries(Object.entries(wholeWindows).map(([name, parts]) => [name, { parts, size: sizes[name] }]))
  const loaded = await installArt(assets, root, {
    ...pieces, ...extraPieces, ...windows, msgbox: ["@win_msgbox"], ...screenPieces, ...extraArt,
  })
  for (const [screen, needs] of Object.entries(screenNeeds)) {
    root.dataset[`skin${screenKey(screen)}Art`] = needs.every(name => loaded.has(name)) ? "on" : "off"
  }
  fitScreens(root)
  root.dataset.skinGauge = ["gzeblue", "gzered"].every(name => loaded.has(name)) ? "on" : "off"
  root.dataset.skinChrome = ["sysbase", "sysmini"].every(name => loaded.has(name)) ? "on" : "off"
  root.dataset.skinInvrail = loaded.has("invrail") ? "on" : "off"
  root.dataset.skinSkilltree = ["skilltop", "skillfoot", "skillup", "skillup-over", "skillup-press"].every(name => loaded.has(name)) ? "on" : "off"
  root.dataset.skinStat = loaded.has("statbg") ? "on" : "off"
  root.dataset.skinEquip = loaded.has("equipbg") ? "on" : "off"
  root.dataset.skinTrade = loaded.has("tradebg") ? "on" : "off"
  root.dataset.skinQuest = loaded.has("questbg") ? "on" : "off"
  root.dataset.skinBase = ["basebg", "menubg", "menuclosebg", "menuopenbg"].every(k => loaded.has(k)) ? "on" : "off"
  root.dataset.skinFull = Object.keys(wholeWindows).every(name => loaded.has(name)) ? "on" : "off"
  return Object.keys(pieces).every(name => loaded.has(name))
}

// Loads one of the install's classic map-transition illustrations (`loading00.jpg` .. `loading08.jpg`)
// as an object URL for the Original look's loading overlay, caching discovered URLs for the session.
const loadingCache = new WeakMap()
export async function pickLoadingArt(assets) {
  if (!assets?.image) return undefined
  let state = loadingCache.get(assets)
  if (!state) {
    state = { urls: new Map(), missing: new Set(), next: Math.floor(Math.random() * 9) }
    loadingCache.set(assets, state)
  }
  for (let attempt = 0; attempt < 9; attempt++) {
    const idx = (state.next + attempt) % 9
    if (state.missing.has(idx)) continue
    if (state.urls.has(idx)) {
      state.next = (idx + 1) % 9
      return state.urls.get(idx)
    }
    const path = `data/texture/${interfaceFolder}/loading0${idx}.jpg`
    const image = await assets.image(path).catch(() => undefined)
    if (!image) {
      state.missing.add(idx)
      continue
    }
    const blob = await new Promise(resolve => imageToCanvas(image).toBlob(resolve, "image/jpeg", 0.9))
    if (!blob) {
      state.missing.add(idx)
      continue
    }
    const url = URL.createObjectURL(blob)
    state.urls.set(idx, url)
    state.next = (idx + 1) % 9
    return url
  }
  return undefined
}
