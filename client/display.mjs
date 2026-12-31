// How the world is drawn: the choices in the Options window, kept between visits.
//
//   sharp    sprites keep crisp pixels when drawn larger than they are (off: the graphics card's blur)
//   smooth   1 = sprites as they are; 2 or 4 = kept that many times larger with their steps smoothed
//   shadows  a soft shadow under every character and monster
//   glow     the light of skill effects spills over what is around them
//   shake    the picture shakes with the strongest skills; off keeps it still, for whom that is unpleasant
//   hd       map textures the host has made sharper are used where it has them
//   theme    how the windows look: "night" (Bifrost's dark glass, the default) or "original" (built from the
//            game's own interface pictures in the host's install, ui/skin.mjs, laid out like the game client)
//   skin     the name of one of the install's interface skins (skin/<name>/) whose pictures the Original
//            look takes where it has them, or "" for the game's own
import { preferences } from "./preferences.mjs"
const storageKey = "bifrost.display"

export const defaultDisplay = Object.freeze({ sharp: true, smooth: 1, shadows: true, glow: true, weather: true, shake: true, hd: true, effects: "full", theme: "night", skin: "" })
export const smoothings = Object.freeze([1, 2, 4])
export const effectModes = Object.freeze(["full", "clean", "minimal"])
export const themes = Object.freeze(["night", "prerenewal", "original"])

const valid = {
  sharp: value => typeof value === "boolean",
  smooth: value => smoothings.includes(value),
  shadows: value => typeof value === "boolean",
  glow: value => typeof value === "boolean",
  weather: value => typeof value === "boolean",
  shake: value => typeof value === "boolean",
  hd: value => typeof value === "boolean",
  effects: value => effectModes.includes(value),
  theme: value => themes.includes(value),
  skin: value => typeof value === "string" && value.length <= 100 && !value.includes("/") && value !== "." && value !== "..",
}

// Only the settings a player changed are kept, under `version` 2, so that a default changed later reaches
// everyone who never chose otherwise. Saves from before kept every setting, chosen or not; of those, the look
// is not taken when it is the Original look, which was the default until Night became it (93818e8), so a
// browser that only ever had the old default gets the new one.
const version = 2

function read(storage) {
  const settings = { ...defaultDisplay }
  const chosen = new Set()
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null")
    // "classic" was this look's name for a while (and before that a CSS look of its own).
    if (saved?.theme === "classic") saved.theme = "original"
    if (saved && saved.version !== version && saved.theme === "original") delete saved.theme
    for (const key of Object.keys(valid)) {
      if (!valid[key](saved?.[key])) continue
      settings[key] = saved[key]
      chosen.add(key)
    }
  } catch {
    // Nothing saved, or nothing that can be read: the defaults stand.
  }
  return { settings, chosen }
}

export function createDisplay({ storage = preferences } = {}) {
  const { settings, chosen } = read(storage)
  const listeners = new Set()
  storage?.onRestore?.(() => {
    const saved = read(storage)
    Object.assign(settings, saved.settings)
    chosen.clear()
    for (const key of saved.chosen) chosen.add(key)
    for (const listener of listeners) listener({ ...settings })
  })
  return {
    get settings() { return { ...settings } },

    // Changes one setting; a value that makes no sense for it is ignored.
    set(key, value) {
      if (!valid[key]?.(value) || settings[key] === value) return
      settings[key] = value
      chosen.add(key)
      try {
        storage?.setItem(storageKey, JSON.stringify(Object.fromEntries([["version", version], ...[...chosen].map(name => [name, settings[name]])])))
      } catch {
        // A browser that keeps nothing still draws with the new setting.
      }
      for (const listener of listeners) listener({ ...settings })
    },

    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
