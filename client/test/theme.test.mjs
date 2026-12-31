// The look the player chose (client/game/theme.mjs): the pictures of the install come in after the page, and until then
// the game's look must neither show half done nor hide the sign-in screen for good.
import assert from "node:assert/strict"
import { test } from "node:test"
import { turn } from "./support/parts.mjs"

const { createTheme } = await import("../game/theme.mjs")

function page(theme, { skins = async () => [{ name: "Blue" }] } = {}) {
  const listeners = [], used = [], drawn = []
  const display = {
    settings: { theme, skin: "" }, onChange: listener => listeners.push(listener),
    set(name, value) { this.settings = { ...this.settings, [name]: value }; for (const listener of listeners) listener(this.settings) },
  }
  const assets = new Proxy({ skins, useSkin: skin => used.push(skin?.name) }, { get: (own, name) => own[name] ?? (async () => undefined) })
  const root = document.documentElement
  root.dataset = {}
  createTheme(/** @type {any} */ ({ assets, display, scene: { setDisplay: settings => drawn.push(settings.theme) } }))
  return { display, used, drawn, root }
}
const settled = async () => { for (let n = 0; n < 20; n++) await turn() }

test("the game's look waits for its pictures; Bifrost's own waits for nothing", async () => {
  assert.equal(page("night").root.dataset.skinPending, undefined)
  await settled()
  const { root } = page("original")
  assert.deepEqual([root.dataset.skinPending, root.dataset.skin], ["on", "off"])
  await settled()
  assert.equal(root.dataset.skinPending, undefined, "an install without the pictures does not keep the player out")
  assert.equal(root.dataset.skin, "off")
})

test("a skin list that fails does not keep the player out either", async () => {
  const { root } = page("original", { skins: async () => { throw new Error("no list") } })
  await settled()
  assert.equal(root.dataset.skinPending, undefined)
})

test("another skin loads its pictures; another setting does not", async () => {
  const { display, used, drawn, root } = page("original")
  await settled()
  assert.deepEqual(used, [undefined])
  display.set("theme", "prerenewal")
  await settled()
  assert.deepEqual([used.length, root.dataset.skinEra, drawn.at(-1)], [1, "classic", "prerenewal"])
  display.set("skin", "Blue")
  await settled()
  assert.deepEqual(used, [undefined, "Blue"])
})
