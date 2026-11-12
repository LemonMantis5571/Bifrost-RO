import assert from "node:assert/strict"
import { test } from "node:test"

globalThis.document = { createElement: () => ({ setAttribute() {}, append() {}, addEventListener() {} }) }
const { iconAllowed } = await import("../ui/icons.mjs")
const folder = String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)

test("only item and skill art is ever shown as an icon", () => {
  assert.equal(iconAllowed(`data/texture/${folder}/item/nv_basic.bmp`), true)
  // Window frames, buttons and banners have Korean text painted into them.
  assert.equal(iconAllowed(`data/texture/${folder}/basic_interface/btn_ok.bmp`), false)
  assert.equal(iconAllowed(`data/texture/${folder}/tipbox/tip07047.bmp`), false)
  assert.equal(iconAllowed(`data/texture/${folder}/item/../tipbox/x.bmp`), false)
  assert.equal(iconAllowed(undefined), false)
})
