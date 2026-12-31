// The Field Journal's wardrobe (client/ui/wardrobe.mjs): trying outfits on is the player's own affair, and only Wear
// and Remove reach the host. The outfits, the host and the one-pixel character they are drawn on are made up here.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

// What the shared stand-in page lacks for drawing: canvases that take any drawing, on a panel that is on the page.
const brush = new Proxy({}, { get: () => () => {}, set: () => true })
Node.prototype.getContext = () => brush
Node.prototype.getClientRects = () => [{}]
Object.defineProperty(Node.prototype, "isConnected", { get: () => true })
globalThis.ImageData = class {}

const { ui } = await import("../strings.mjs")
const { el } = await import("../ui/dom.mjs")
const { showWardrobe } = await import("../ui/wardrobe.mjs")
const words = ui.world

// The smallest sprite there is: one white pixel, and one action of one frame that shows it.
const int32 = (...values) => [...new Uint8Array(Int32Array.from(values).buffer)]
const files = {
  "data/sprite/body.spr": Uint8Array.from([0x53, 0x50, 0, 2, 0, 0, 1, 0, 1, 0, 1, 0, 255, 255, 255, 255]),
  "data/sprite/body.act": Uint8Array.from([
    0x41, 0x43, 0, 2, 1, 0, ...new Array(10).fill(0), ...int32(1), ...new Array(32).fill(0), ...int32(1),
    ...int32(0, 0, 0, 0), 255, 255, 255, 255, ...new Uint8Array(Float32Array.of(1).buffer), ...int32(0, 1), ...int32(-1),
  ]),
}
const outfits = ["Knight's Rest", "Harvest", "Snowfall"].map((name, n) => ({ id: `pack${n}`, name, layers: [] }))
const settled = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)) }

async function open({ worn, preview = async id => outfits.find(pack => pack.id === id), wear = async () => {}, packs = outfits } = {}) {
  const sent = []
  const state = { characterId: 150001 }
  const content = el("div"), status = el("p")
  const costumes = {
    list: () => packs, selected: () => worn, preview,
    async wear(id) { sent.push(id); await wear(id); worn = id ?? undefined },
  }
  showWardrobe({
    content, status, state, costumes, api: { authenticated: true }, assets: { bytes: async path => files[path] }, selfLook: () => ({ job: 0, sex: "Male" }),
    locale: { job: () => ({ bodySprite: { male: "body" } }), prepareItems: async () => {}, equipmentSprites: () => ({}) },
    button: (label, action) => el("button", { textContent: label, onClick: () => Promise.resolve(action()).catch(error => { status.textContent = error.message }) }),
  })
  await settled()
  const find = label => content.querySelectorAll("button").find(node => node.textContent === label)
  // A browser does not click a button that is disabled.
  const press = async label => { if (!find(label).disabled) find(label).click(); await settled() }
  const shown = () => content.querySelector("strong").textContent
  return { state, sent, status, content, find, press, shown }
}

test("trying outfits on sends nothing, and Wear sends the one on show", async () => {
  const { sent, status, press, shown, find } = await open()
  await press("Harvest")
  await press("Snowfall")
  assert.equal(shown(), "Snowfall")
  assert.deepEqual(sent, [])
  assert.ok(find(words.costumeRemove).disabled, "nothing is worn yet")
  await press(words.costumeWear)
  assert.deepEqual(sent, ["pack2"])
  assert.equal(status.textContent, words.costumeSaved)
  assert.ok(find(words.costumeWear).disabled, "it is worn already")
  await press(words.costumeRemove)
  assert.deepEqual(sent, ["pack2", null])
  assert.equal(status.textContent, words.costumeReset)
})

test("an outfit whose pictures cannot be had is not offered to wear", async () => {
  const { sent, status, press } = await open({ preview: async id => (id === "pack1" ? undefined : outfits[0]) })
  await press("Harvest")
  assert.equal(status.textContent, words.costumeError)
  await press(words.costumeWear)
  assert.deepEqual(sent, [])
})

test("an outfit that loads slowly does not take the place of the one picked after it", async () => {
  const waiting = new Map()
  const { press, shown } = await open({ preview: id => new Promise(resolve => waiting.set(id, () => resolve(outfits.find(pack => pack.id === id)))) })
  await press("Harvest")
  await press("Snowfall")
  waiting.get("pack2")()
  await settled()
  waiting.get("pack1")()
  await settled()
  assert.equal(shown(), "Snowfall")
})

test("a second press waits for the host's answer, and a refusal is told and can be tried again", async () => {
  let refuse
  const { sent, status, press } = await open({ wear: () => new Promise((_, reject) => { refuse = reject }) })
  await press(words.costumeWear)
  await press(words.costumeWear)
  assert.deepEqual(sent, ["pack0"])
  refuse(new Error("The host is away"))
  await settled()
  assert.equal(status.textContent, "The host is away")
  await press(words.costumeWear)
  assert.deepEqual(sent, ["pack0", "pack0"])
})

test("an outfit picked for one character is not put on another who signed in since", async () => {
  const { state, sent, press } = await open()
  state.characterId = 150002
  await press(words.costumeWear)
  assert.deepEqual(sent, [])
})
