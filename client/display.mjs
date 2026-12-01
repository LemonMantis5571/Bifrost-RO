// How the world is drawn: the choices in the Options window, kept between visits.
//
//   sharp    sprites keep crisp pixels when drawn larger than they are (off: the graphics card's blur)
//   smooth   1 = sprites as they are; 2 or 4 = kept that many times larger with their steps smoothed
//   shadows  a soft shadow under every character and monster
//   glow     the light of skill effects spills over what is around them
//   hd       map textures the host has made sharper are used where it has them
//   theme    how the windows look: "night" (Bifrost's dark glass, the default) or "original" (built from the
//            game's own interface pictures in the host's install, ui/skin.mjs, laid out like the game client)
//   skin     the name of one of the install's interface skins (skin/<name>/) whose pictures the Original
//            look takes where it has them, or "" for the game's own
const storageKey = "bifrost.display"

export const defaultDisplay = Object.freeze({ sharp: true, smooth: 1, shadows: true, glow: true, hd: true, theme: "night", skin: "" })
export const smoothings = Object.freeze([1, 2, 4])
export const themes = Object.freeze(["night", "original"])

const valid = {
  sharp: value => typeof value === "boolean",
  smooth: value => smoothings.includes(value),
  shadows: value => typeof value === "boolean",
  glow: value => typeof value === "boolean",
  hd: value => typeof value === "boolean",
  theme: value => themes.includes(value),
  skin: value => typeof value === "string" && value.length <= 100 && !value.includes("/") && value !== "." && value !== "..",
}

function read(storage) {
  const settings = { ...defaultDisplay }
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null")
    // "classic" was this look's name for a while (and before that a CSS look of its own).
    if (saved?.theme === "classic") saved.theme = "original"
    for (const key of Object.keys(valid)) if (valid[key](saved?.[key])) settings[key] = saved[key]
  } catch {
    // Nothing saved, or nothing that can be read: the defaults stand.
  }
  return settings
}

export function createDisplay({ storage = globalThis.localStorage } = {}) {
  const settings = read(storage)
  const listeners = new Set()
  return {
    get settings() { return { ...settings } },

    // Changes one setting; a value that makes no sense for it is ignored.
    set(key, value) {
      if (!valid[key]?.(value) || settings[key] === value) return
      settings[key] = value
      try {
        storage?.setItem(storageKey, JSON.stringify(settings))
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
