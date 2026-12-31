// The keys that work in the whole page: a window's own key, the macros, Enter for the chat and Print Screen. The keys of
// the world and the skill bar are in client/controls.mjs and client/ui/skillbar.mjs.
import { ui } from "../strings.mjs"

/** The windows with a key of their own (client/keys.mjs). */
const keyedWindows = [
  "inventory", "equipment", "status", "skills", "quests", "party", "guild", "battleground", "leveling", "options", "emotions", "chatroom", "cart",
  "homunculus", "pet", "mercenary", "booking", "worldmap",
]
/** Whether a key goes into a field the player is typing in. */
const typing = target => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement

/** @param {Pick<import("./types.d.ts").Parts, "state" | "keys" | "game" | "windows" | "tell" | "takeScreenshot">} parts */
export function listenToKeys({ state, keys, game, windows, tell, takeScreenshot }) {
  // The windows that have a key say which in their title bar and on their button.
  const showKeys = bindings => {
    for (const name of keyedWindows) windows[name].setHint(bindings[name])
    game.hud.setShortcuts(bindings)
  }
  showKeys(keys.bindings)
  keys.onChange(showKeys)

  addEventListener("keydown", event => {
    if (game.hud.chatFocused || game.hud.root.hidden || typing(event.target) || event.target instanceof HTMLSelectElement) return
    const action = keys.actionFor(event)
    if (keyedWindows.includes(action)) {
      event.preventDefault()
      if (action === "cart" && !state.cart && !windows.cart.isOpen) tell(ui.cart.none)
      else windows[action].toggle()
    } else if (action?.startsWith("macro")) {
      // Alt+1 to Alt+0: the line set for it in the Emotions window, sent as if typed.
      event.preventDefault()
      game.hud.send(windows.emotions.macro(Number(action.slice(5)) - 1))
    } else if (event.key === "Enter") {
      event.preventDefault()
      game.hud.focusChat()
    }
  })

  // The original client saves a picture of the game with Print Screen. Windows hands the page only the key's
  // release, so the picture is taken then; it is the game world, without the page's windows and chat.
  addEventListener("keyup", event => {
    if (game.hud.root.hidden || typing(event.target)) return
    const action = keys.actionFor(event)
    if (action !== "screenshot" && action !== "screenshotWindows") return
    event.preventDefault()
    takeScreenshot(action === "screenshotWindows")
  })
}
