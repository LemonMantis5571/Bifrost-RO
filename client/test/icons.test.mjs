import assert from "node:assert/strict"
import { test } from "node:test"

globalThis.document = { createElement: () => ({ setAttribute() {}, append() {}, addEventListener() {} }) }
const { iconAllowed, menuIcon, menuIcons } = await import("../ui/icons.mjs")
const folder = String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)

test("only item and skill art is ever shown as an icon", () => {
  assert.equal(iconAllowed(`data/texture/${folder}/item/nv_basic.bmp`), true)
  // Window frames, buttons and banners have Korean text painted into them.
  assert.equal(iconAllowed(`data/texture/${folder}/basic_interface/btn_ok.bmp`), false)
  assert.equal(iconAllowed(`data/texture/${folder}/tipbox/tip07047.bmp`), false)
  assert.equal(iconAllowed(`data/texture/${folder}/item/../tipbox/x.bmp`), false)
  assert.equal(iconAllowed(undefined), false)
})

test("every HUD dock window including the Field Journal maps to a menu icon bitmap", async () => {
  for (const key of ["status", "equipment", "inventory", "skills", "quests", "party", "guild", "battleground", "leveling", "options", "world"]) {
    assert.ok(menuIcons[key], `expected menuIcons.${key} to be defined`)
  }
  const requested = []
  const assets = { async image(path) { requested.push(path); return null } }
  menuIcon(assets, "world", "World")
  assert.deepEqual(requested, [`data/texture/${folder}/menu_icon/bt_navigation.bmp`])
})
