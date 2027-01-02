// Switches the original client turns on and off from the chat box, kept between visits:
//   /loginout   guild members and friends signing in and out are told in the chat (on at first);
//   /showname   names over characters in the normal font (type 1) or a thin one (type 2), as the original
//               client's msgstringtable describes its two types (lines 722 and 723);
//   /monsterhp  the health bar under a hurt monster (on at first);
//   /notrade    trade requests are turned down without asking (off at first);
//   /miss       a Miss is shown over whoever swung (on at first);
//   /skillfail  the chat says why a skill failed (on at first);
//   /notalkmsg  what is said out loud stays over the heads and out of the chat window (off at first), and with
//   /notalkmsg2 so does the guild's chat;
//   /camera     the wheel and a pinch bring the camera closer and farther (on at first);
//   /aura       the aura of level 99 is drawn simpler, as only its star on the ground (off at first).
//   /mineffect  some skills play the simpler effect the install has for them (off at first).
//   /window     a window that is dragged near an edge is drawn to it (on at first), or /wi.
//   /snap       the pointer is drawn to a foe it comes near (off at first), and with
//   /itemsnap   to an item on the ground (off at first), and with
//   /skillsnap  while a skill is aimed, to somebody it can be used on (off at first).
// Three more have no command, as in the original client, and are boxes in the friends list: a whisper from a friend, and
// one from anybody else, opens a window of its own (chatFriends and chatStrangers, both on at first), with a sound
// (chatAlarm, on at first).
// The look of names and monster bars is set on the page's root element (data-showname, data-monsterhp) for the
// style sheet; the others are read where they matter, or followed with `watch`.

import { preferences } from "./preferences.mjs"
const storageKey = "bifrost.toggles"

export const defaultToggles = Object.freeze({ loginout: true, showname: 1, monsterhp: true, notrade: false, miss: true, skillfail: true, notalkmsg: false, notalkmsg2: false, camera: true, aura: false, mineffect: false, window: true, snap: false, itemsnap: false, skillsnap: false, chatFriends: true, chatStrangers: true, chatAlarm: true })

export function readToggles(storage = preferences) {
  const toggles = { ...defaultToggles }
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) ?? "null") ?? {}
    for (const name of Object.keys(defaultToggles)) if (name !== "showname" && typeof saved[name] === "boolean") toggles[name] = saved[name]
    if (saved.showname === 1 || saved.showname === 2) toggles.showname = saved.showname
  } catch {
    // Nothing saved, or nothing readable: the switches as the game starts.
  }
  return toggles
}

export function createToggles({ storage = preferences, root = globalThis.document?.documentElement } = {}) {
  const toggles = readToggles(storage)
  const watchers = new Set()
  const show = () => {
    for (const watcher of watchers) watcher(toggles)
    if (!root) return
    root.dataset.showname = String(toggles.showname)
    root.dataset.monsterhp = toggles.monsterhp ? "on" : "off"
  }
  storage?.onRestore?.(() => { Object.assign(toggles, readToggles(storage)); show() })
  show()
  return {
    get: name => toggles[name],
    // Runs `watcher(toggles)` now and after every change, also one that another visit's settings bring.
    watch(watcher) {
      watchers.add(watcher)
      watcher(toggles)
    },
    // Turns a switch over (/showname goes from one type to the other) and answers its new setting.
    flip(name) {
      if (!(name in toggles)) throw new Error(`No switch called ${name}.`)
      toggles[name] = name === "showname" ? 3 - toggles.showname : !toggles[name]
      try {
        storage?.setItem(storageKey, JSON.stringify(toggles))
      } catch {
        // A browser that keeps nothing keeps the switch until the page closes.
      }
      show()
      return toggles[name]
    },
  }
}
