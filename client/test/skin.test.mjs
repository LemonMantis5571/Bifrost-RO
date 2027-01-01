// The Original look reads whole window pictures (ui/skin.mjs) and style.css lays the Status, Equipment, Trade, Quest
// and Basic Information windows over them. A rename on one side would silently give a blank window, so the two are
// checked together.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { fitScreens, loadSkin } from "../ui/skin.mjs"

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
  const block = css.slice(css.indexOf("the \"Original\" look, whole windows"))
  assert.ok(block.length > 500, "the block of whole-window rules is there")
  const rules = block.split("\n").filter(line => line.startsWith(":root["))
  assert.ok(rules.length > 30)
  for (const line of rules) {
    assert.match(line, /^:root\[data-skin="on"\]\[data-skin-(?:stat|equip|trade|quest|base)="on"\]/, `gated: ${line.slice(0, 80)}`)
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
  const root = {
    style: { setProperty: styles.set.bind(styles), getPropertyValue: name => styles.get(name) ?? "", removeProperty: name => styles.delete(name) },
    setAttribute: attributes.set.bind(attributes), removeAttribute: name => attributes.delete(name), dataset: {},
  }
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

  // Another skin is picked and the art loaded again: a piece it cannot make is gone, not left from before,
  // and the picture it had is let go.
  await loadSkin({ image: async () => undefined }, root, { compatible: { parts: ["synthetic"], size: [8, 4] } })
  assert.equal(attributes.has("data-skin-compatible"), false)
  assert.equal(styles.has("--skin-compatible"), false)
  assert.equal(revoke.mock.callCount(), 2)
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

test("the screens before the game take the later client's windows only once all of their own pictures were found", () => {
  const needs = skin.slice(skin.indexOf("const screenNeeds = {"), skin.indexOf("export function interfaceArt"))
  for (const screen of ["login", "select", "make"]) assert.ok(needs.includes(`${screen}: [`), `${screen} lists its pictures`)
  assert.ok(skin.includes("Art`] = needs.every(name => loaded.has(name))"), "a screen's art waits for all of its pictures")
  // Every rule that lays out those windows waits for its own screen's flag; the only other one hides the
  // screens while the art loads.
  const parts = ["#screen-login", "#screen-characters", ".make-window", ".character-info", ".login-save"]
  const rules = css.split("\n").filter(line => line.startsWith(":root[") && parts.some(part => line.includes(part)))
  assert.ok(rules.length > 60)
  const gates = ["login", "select", "make"].map(screen => `:root[data-skin="on"][data-skin-${screen}-screen="on"] `)
  for (const line of rules) assert.ok(gates.some(gate => line.startsWith(gate)), `gated: ${line.slice(0, 90)}`)
  // The pictures with Korean words on them are never read: the old login window, the select screen's OK, Make
  // and Delete buttons, Apply and Reset, and the save box beyond its tick.
  for (const picture of ["win_login", "btn_ok_out", "btn_create_out", "btn_delete_out", "btn_apply", "btn_reset"]) {
    assert.ok(!skin.includes(`${picture}"`) && !skin.includes(`${picture}.bmp"`), `${picture} is not read`)
  }
  assert.ok(skin.includes(`[["login_interface/chk_saveon", 0, 10]]`), "only the tick of the save box")
})

// The shared field rule gives every input a min-height of 30px, which beats a smaller height: an Original-look
// box drawn 18px tall would type its text below the picture and over the field under it.
test("an Original-look input drawn smaller than the shared field also lets go of the shared min-height", () => {
  const blocks = [...css.matchAll(/^(:root\[data-skin="on"\][^{]*(?:\.field input|\.input\b)[^{]*)\{([^}]*)\}/gm)]
  const heightOf = (body, name) => body.match(new RegExp(`(?:^|[;\\s])${name}: (\\d+)(?:px)?;`))?.[1]
  const sized = blocks.filter(([, , body]) => Number(heightOf(body, "height")) < 30)
  assert.ok(sized.length >= 3, "the login, sign-up and NPC boxes are among them")
  for (const [, selector, body] of sized) {
    const floor = heightOf(body, "min-height")
    assert.ok(floor !== undefined && Number(floor) <= Number(heightOf(body, "height")), `${selector.trim().slice(-60)} lifts the min-height`)
  }
})

test("the Skill Tree takes the game's list frame and Lv UP button only once all of those pictures were found", () => {
  for (const piece of ["skilltop", "skillfoot", "skillup"]) {
    assert.ok(skin.includes(`  ${piece}: [`), `${piece} is read`)
    assert.ok(css.includes(`var(--skin-${piece})`), `${piece} is used`)
  }
  assert.ok(skin.includes("root.dataset.skinSkilltree = "), "the Skill Tree has its own flag")
  // Every Original-look rule for the tree waits for that flag; Bifrost's own look keeps its panel out of the way.
  const parts = [".skill-", ".win-skills"]
  const rules = css.split("\n").filter(line => line.startsWith(":root[data-skin=") && parts.some(part => line.includes(part)))
  assert.ok(rules.length > 25)
  for (const line of rules) assert.ok(line.startsWith(`:root[data-skin="on"][data-skin-skilltree="on"] `), `gated: ${line.slice(0, 90)}`)
  assert.ok(css.includes(".skill-panel { display: contents; }"))
})

// A phone held sideways is 844 by 390 and one held upright 375 by 812: the make window (794 by 422) is zoomed
// to fit the first and too small to read on the second, where the screen keeps Bifrost's own look.
test("a screen takes the later client's window only where it fits at three quarters of its size or more", () => {
  const styles = new Map()
  const root = { style: { setProperty: styles.set.bind(styles) }, dataset: { skinLoginArt: "on", skinSelectArt: "on", skinMakeArt: "on" } }
  const looks = () => [root.dataset.skinLoginScreen, root.dataset.skinSelectScreen, root.dataset.skinMakeScreen]
  fitScreens(root, 1280, 800)
  assert.deepEqual(looks(), ["on", "on", "on"])
  assert.deepEqual([...styles.values()], ["1", "1", "1"])
  fitScreens(root, 844, 390)
  assert.deepEqual(looks(), ["on", "on", "on"])
  assert.equal(styles.get("--fit-make"), String(374 / 422))
  assert.equal(styles.get("--fit-select"), "1")
  fitScreens(root, 375, 812)
  assert.deepEqual(looks(), ["on", "off", "off"])
  // The select window would fit here, but its Make button opens a window that does not.
  fitScreens(root, 500, 700)
  assert.deepEqual(looks(), ["on", "off", "off"])
  // Without its pictures a screen keeps Bifrost's look however large the browser window is, and the select window
  // does without those of the make window.
  root.dataset.skinMakeArt = "off"
  fitScreens(root, 1920, 1080)
  assert.deepEqual(looks(), ["on", "off", "off"])
})
