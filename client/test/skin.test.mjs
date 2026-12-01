// The Original look reads whole window pictures (ui/skin.mjs) and style.css lays the Status, Equipment, Trade, Quest
// and Basic Information windows over them. A rename on one side would silently give a blank window, so the two are
// checked together.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { loadSkin } from "../ui/skin.mjs"

const read = name => readFileSync(new URL(name, import.meta.url), "utf8")
const skin = read("../ui/skin.mjs")
const css = read("../style.css")

const wholeNames = ["basebg", "equipbg", "menubg", "menuclosebg", "menuopenbg", "questbg", "statbg", "tradebg"]

test("every whole-window picture that skin.mjs reads is used by the style sheet, and the other way round", () => {
  const declared = [...skin.matchAll(/^\s+(\w+): \["([^"]+)"\],$/gm)].map(([, name]) => name).filter(name => name.endsWith("bg"))
  assert.deepEqual(declared.sort(), wholeNames)
  for (const name of declared) assert.match(css, new RegExp(`var\\(--skin-${name}\\)`), `${name} is used in style.css`)
  for (const [, name] of css.matchAll(/var\(--skin-(\w+bg)\)/g)) assert.ok(declared.includes(name), `${name} is read by skin.mjs`)
})

test("every whole window has a size that its picture is checked against", () => {
  const sizes = skin.match(/const sizes = \{([^}]*)\}/)?.[1] ?? ""
  for (const name of wholeNames) assert.match(sizes, new RegExp(`${name}: \\[\\d+, \\d+\\]`), `${name} has a size`)
  assert.match(sizes, /questbg: \[350, 375\]/)
  assert.match(sizes, /basebg: \[220, 151\]/)
})

test("the whole-window rules only apply once their own pictures were found", () => {
  const block = css.slice(css.indexOf("the \"Classic\" look, whole windows"))
  assert.ok(block.length > 500, "the block of whole-window rules is there")
  const rules = block.split("\n").filter(line => line.startsWith(":root["))
  assert.ok(rules.length > 30)
  for (const line of rules) {
    assert.match(line, /^:root(?:\[data-theme="classic"\])?\[data-skin="on"\]\[data-skin-(?:stat|equip|trade|quest|base)="on"\]/, `gated: ${line.slice(0, 80)}`)
  }
  for (const flag of ["skinStat", "skinEquip", "skinTrade", "skinQuest", "skinBase", "skinFull"]) {
    assert.match(skin, new RegExp(`dataset\\.${flag} =`), `${flag} is set in skin.mjs`)
  }
})

test("the title bar dot and minimize button, the gauges and the inventory's tab rail are read and used", () => {
  for (const name of ["sysbase", "sysmini", "gzeblue", "gzered", "invrail"]) {
    assert.match(skin, new RegExp(`${name}: \\[`), `${name} is read by skin.mjs`)
    assert.match(css, new RegExp(`var\\(--skin-${name}\\)`), `${name} is used in style.css`)
  }
})

test("each optional picture is used on its own when it is there and the right size", async t => {
  const canvas = () => ({
    getContext: () => ({ putImageData() {}, drawImage() {} }),
    toBlob: callback => callback(new Blob()),
  })
  t.mock.method(URL, "createObjectURL", () => "blob:synthetic")
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {})
  const document = globalThis.document
  const imageData = globalThis.ImageData
  globalThis.document = { createElement: canvas }
  globalThis.ImageData = class {}
  t.after(() => {
    globalThis.document = document
    globalThis.ImageData = imageData
  })

  const styles = new Map()
  const attributes = new Map()
  const root = { style: { setProperty: styles.set.bind(styles) }, setAttribute: attributes.set.bind(attributes), dataset: {} }
  const assets = {
    image: async name => name.endsWith("/synthetic.bmp")
      ? { width: 8, height: 4, rgba: new Uint8Array(8 * 4 * 4) }
      : undefined,
  }
  assert.equal(await loadSkin(assets, root, {
    compatible: { parts: ["synthetic"], size: [8, 4] },
    incompatible: { parts: ["synthetic"], size: [4, 8] },
    missing: ["missing"],
  }), false)
  assert.equal(attributes.get("data-skin-compatible"), "on")
  assert.equal(styles.get("--skin-compatible-w"), "8")
  assert.equal(styles.get("--skin-compatible-h"), "4")
  assert.equal(attributes.has("data-skin-incompatible"), false)
  assert.equal(attributes.has("data-skin-missing"), false)
  assert.equal(revoke.mock.callCount(), 1)
})

// The quest window's picture carries its title in Korean in its top 17 rows, which is where the window's own
// title bar (17 pixels, the piece "title" in skin.mjs) stands. Whatever the style sheet paints from that picture
// has to start below them, and the pieces that make up the rest have to join without a gap or an overlap.
test("the quest picture is laid from its row 17 down, so that its Korean title is never drawn", () => {
  const offsets = [...css.matchAll(/var\(--skin-questbg\) 0 (-\d+)px \/ 350px 375px/g)].map(([, offset]) => Number(offset))
  assert.deepEqual(offsets, [-17, -340, -358], "the sheet, a row of the table and the foot")
  for (const offset of offsets) assert.ok(offset <= -17, `${offset} stays below the title`)
  const height = name => Number(css.match(new RegExp(`[.]quest-${name} \\{[^}]*?height: (\\d+)px`))?.[1])
  assert.equal(17 + height("top"), 340, "the sheet ends where the table row starts")
  assert.equal(340 + height("hunt"), 358, "the table row ends where the foot starts")
  assert.equal(358 + height("end"), 375, "the foot ends at the picture's last row")
})
