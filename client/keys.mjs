// Which key does what: the keys of the skill bar and of the windows, as the player set them in Options,
// kept between visits.
//
// A key is written the way it is shown: "F1", "Q", "1", "Alt+E", "Ctrl+Shift+Z", "Insert". An action
// without a key has "". No two actions share a key: giving an action a key takes it from whichever had it.

import { preferences } from "./preferences.mjs"
const storageKey = "bifrost.keys"

// Every action that has a key, in the order Options lists them, with the key it starts with.
export const defaultKeys = Object.freeze({
  slot1: "F1", slot2: "F2", slot3: "F3", slot4: "F4", slot5: "F5", slot6: "F6", slot7: "F7", slot8: "F8", slot9: "F9",
  slot10: "1", slot11: "2", slot12: "3", slot13: "4", slot14: "5", slot15: "6", slot16: "7", slot17: "8", slot18: "9",
  slot19: "", slot20: "", slot21: "", slot22: "", slot23: "", slot24: "", slot25: "", slot26: "", slot27: "",
  slot28: "", slot29: "", slot30: "", slot31: "", slot32: "", slot33: "", slot34: "", slot35: "", slot36: "",
  toggleRows: "F12",
  nextRow: "",
  inventory: "Alt+E", equipment: "Alt+Q", status: "Alt+A", skills: "Alt+S", quests: "Alt+U", party: "Alt+Z", guild: "Alt+G", battleground: "Alt+B", leveling: "Alt+L", options: "Alt+O", emotions: "Alt+M", chatroom: "Alt+C", cart: "Alt+W", homunculus: "Alt+R", pet: "Alt+J", mercenary: "Alt+Y", booking: "",
  // Bifrost's own key for the World Map: the original client's Alt+0 is the tenth chat shortcut here.
  worldmap: "Alt+N",
  // The original client saves a picture of the screen with Print Screen.
  screenshot: "PrintScreen",
  // Bifrost's own: the whole page with its windows and chat, as the original client's picture has them. The
  // browser asks each time which tab to take.
  screenshotWindows: "Shift+PrintScreen",
  sit: "Insert",
  // The original client's chat shortcuts: Alt+1 to Alt+0 send the lines set in the Emotions window.
  macro1: "Alt+1", macro2: "Alt+2", macro3: "Alt+3", macro4: "Alt+4", macro5: "Alt+5",
  macro6: "Alt+6", macro7: "Alt+7", macro8: "Alt+8", macro9: "Alt+9", macro10: "Alt+0",
})

// The original client's battle mode (/battlemode, /bm): Q to O press the skill bar's third row and A to L its
// fourth, while the chat waits for Enter. A key the player gave to something else keeps that meaning.
export const battleKeys = Object.freeze(Object.fromEntries([
  ..."QWERTYUIO".split("").map((key, n) => [key, `slot${19 + n}`]),
  ..."ASDFGHJKL".split("").map((key, n) => [key, `slot${28 + n}`]),
]))

// Keys that keep their meaning everywhere and cannot be given to an action.
const reserved = new Set(["Enter", "Escape", "Tab"])
const modifiers = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "NumLock", "ScrollLock", "OS"])
const named = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" }

/**
 * The key of a keyboard event as it is written here, or undefined for a modifier pressed on its own.
 * Letters and digits are named by where they are on the keyboard, so that Shift+1 is "Shift+1" and not
 * "Shift+!", whatever the keyboard's language.
 */
export function keyOf(event) {
  if (modifiers.has(event.key)) return undefined
  const code = event.code ?? ""
  let key
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3)
  else if (/^Digit\d$/.test(code)) key = code.slice(5)
  else if (/^Numpad\d$/.test(code)) key = `Num${code.slice(6)}`
  else key = named[event.key] ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return `${event.ctrlKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${event.shiftKey ? "Shift+" : ""}${key}`
}

/** Whether a key can be given to an action (some keep their meaning everywhere). */
export const bindable = key => typeof key === "string" && key !== "" && !reserved.has(key)

/** A key as short as it can be shown on a slot: "Alt+E" stays, "Ctrl+Shift+Z" becomes "C+S+Z". */
export function shortKey(key) {
  return key.length <= 5 ? key : key.replace("Ctrl+", "C+").replace("Alt+", "A+").replace("Shift+", "S+")
}

function read(storage) {
  const keys = { ...defaultKeys }
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null")
    for (const action of Object.keys(defaultKeys)) {
      const key = saved?.[action]
      if (key === "" || bindable(key)) keys[action] = key
    }
  } catch {
    // Nothing saved, or nothing that can be read: the keys the game starts with.
  }
  // What was saved by hand may give one key to two actions; the first keeps it.
  const taken = new Set()
  for (const action of Object.keys(keys)) {
    if (keys[action] && taken.has(keys[action])) keys[action] = ""
    taken.add(keys[action])
  }
  return keys
}

export function createKeys({ storage = preferences } = {}) {
  let keys = read(storage)
  let battleMode = false
  const taken = key => Object.values(keys).includes(key)
  const listeners = new Set()
  const changed = () => {
    try {
      storage?.setItem(storageKey, JSON.stringify(keys))
    } catch {
      // A browser that keeps nothing still uses the new keys.
    }
    for (const listener of listeners) listener({ ...keys })
  }
  storage?.onRestore?.(() => {
    keys = read(storage)
    for (const listener of listeners) listener({ ...keys })
  })
  return {
    get bindings() { return { ...keys } },
    get(action) {
      if (keys[action]) return keys[action]
      if (!battleMode) return ""
      return Object.keys(battleKeys).find(key => battleKeys[key] === action && !taken(key)) ?? ""
    },

    get battleMode() { return battleMode },
    // Turns battle mode on or off for this visit, and says which it is now.
    setBattleMode(on) {
      battleMode = !!on
      for (const listener of listeners) listener({ ...keys })
      return battleMode
    },

    // Gives `action` the key (or none, with ""). Returns the action that had the key and lost it, if any.
    set(action, key) {
      if (!(action in defaultKeys) || (key !== "" && !bindable(key)) || keys[action] === key) return undefined
      const loser = key ? Object.keys(keys).find(other => other !== action && keys[other] === key) : undefined
      if (loser) keys[loser] = ""
      keys[action] = key
      changed()
      return loser
    },

    // Back to the keys the game starts with.
    reset() {
      keys = { ...defaultKeys }
      changed()
    },

    // The action a key press stands for, or undefined.
    actionFor(event) {
      const key = keyOf(event)
      if (!key) return undefined
      return Object.keys(keys).find(action => keys[action] === key) ?? (battleMode ? battleKeys[key] : undefined)
    },

    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
