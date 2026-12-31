// The look the player chose in the Options window: Bifrost's own or the game's, in the Renewal or the Classic layout and
// with one of the install's interface skins (client/ui/skin.mjs), and whether guild emblems show.
import { preferences as localStorage } from "../preferences.mjs"
import { loadSkin } from "../ui/skin.mjs"

/** @param {Pick<import("./types.d.ts").Parts, "assets" | "display" | "scene">} parts */
export function createTheme({ assets, display, scene }) {
  // The window layouts are available immediately. Each compatible host bitmap becomes available
  // once the skin loader has decoded it.
  let skinReady = false
  let renewalBase = false
  let renewalHotbar = false
  const applySkin = settings => {
    const root = document.documentElement
    const usesSkin = (settings.theme === "original" || settings.theme === "prerenewal") && skinReady
    const era = settings.theme === "prerenewal" ? "classic" : "renewal"
    root.dataset.skin = usesSkin ? "on" : "off"
    root.dataset.skinEra = era
    if (document.body) document.body.dataset.skinEra = era
    if (skinReady) {
      // Keep the cleaner Basic Info layout (basewin_bg3 + icon dock) in Classic mode as well;
      // switch the hotkey bar back to the classic 280x29 shortcut_bg strip.
      root.dataset.skinBase = renewalBase ? "on" : "off"
      root.dataset.skinHotbar = settings.theme === "prerenewal" ? "off" : (renewalHotbar ? "on" : "off")
    }
  }
  // The install's interface skins; the one the player chose replaces the game's pictures where it has them.
  const skins = assets.skins().catch(() => [])
  let skinInUse
  const loadArt = settings => {
    skinInUse = settings.skin
    return skins.then(list => {
      assets.useSkin(list.find(skin => skin.name === settings.skin))
      return loadSkin(assets)
    }).then(ready => {
      skinReady = ready
      renewalBase = document.documentElement.dataset.skinBase === "on"
      renewalHotbar = document.documentElement.dataset.skinHotbar === "on"
      applySkin(display.settings)
    })
  }
  const applyDisplay = settings => {
    scene.setDisplay(settings)
    document.documentElement.dataset.theme = settings.theme
    applySkin(settings)
    if (skinInUse !== undefined && settings.skin !== skinInUse) loadArt(settings).catch(() => {})
  }
  applyDisplay(display.settings)
  display.onChange(applyDisplay)
  // /emblem hides or shows the guild emblems on name tags, and is remembered.
  const applyEmblems = () => { document.documentElement.dataset.emblems = localStorage.getItem("bifrost.emblems") === "off" ? "off" : "on" }
  localStorage.onRestore(applyEmblems)
  try { applyEmblems() } catch { /* private mode */ }
  // In the Original or Classic look the screens before the game wait for the art, so the login window does not show
  // in Bifrost's look first and then change.
  if (display.settings.theme !== "night") document.documentElement.dataset.skinPending = "on"
  loadArt(display.settings).catch(() => {}).finally(() => { delete document.documentElement.dataset.skinPending })

  return { skins }
}
