import assert from "node:assert/strict"
import { test } from "node:test"

globalThis.document = { createElement: () => ({ style: {}, setAttribute() {}, append() {}, addEventListener() {} }) }
const { gameIcon, iconAllowed, menuIcon, menuIcons } = await import("../ui/icons.mjs")
const { classIcon } = await import("../ui/class-icons.mjs")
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

test("job figures share one request and fall back to the host's class skill art", async () => {
  const requested = []
  const assets = { async image(path) { requested.push(path); return null } }
  const locale = { skill: id => ({ icon: `data/texture/${folder}/item/skill_${id}.bmp` }) }
  classIcon(assets, locale, "High Priest")
  classIcon(assets, locale, "High Priest")
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requested, [
    `data/texture/${folder}/item/high_priest_figure.bmp`,
    `data/texture/${folder}/item/skill_28.bmp`,
  ])
})

test("recap art loads the host's item table before resolving each bitmap", async () => {
  const loaded = []
  const requested = []
  const assets = { async image(path) { requested.push(path); return null } }
  const locale = {
    async prepareItems(ids) { loaded.push(...ids) },
    item(id) { return loaded.includes(id) ? { icon: `data/texture/${folder}/item/${id}.bmp` } : undefined },
  }
  for (const key of ["clock", "skull", "shield", "home", "token"]) gameIcon(assets, locale, key)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requested, [2717, 7005, 2105, 602, 7621].map(id => `data/texture/${folder}/item/${id}.bmp`))
})
