// The World Map window (client/ui/worldmap.mjs): what it marks and names, also when its picture cannot be had. Where
// the boxes go and how a place is named are tested in notices.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createWorldMap } = await import("../ui/worldmap.mjs")

const settled = () => new Promise(resolve => setImmediate(resolve))
const fire = (node, type) => { for (const handler of node.listeners[type] ?? []) handler({ target: node }) }
const table = {
  image: "worldmap.jpg",
  fields: [{ map: "prontera", box: [0, 0, 10, 10] }, { map: "prt_fild08", box: [0, 10, 10, 20], levels: "1-5" }],
  dungeons: [{ box: [20, 20, 24, 24], levels: "20-30", maps: [{ map: "pay_dun00", levels: "20-25" }, { map: "pay_dun01", levels: "25-30" }] }],
}

async function open({ has = table } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "map", map: "prontera", position: { x: 1, y: 1 } })
  const locale = { worldMap: async () => has, mapName: map => map.toUpperCase() }
  const win = createWorldMap({ state, locale, assets: { url: file => `/assets/${file}` } })
  win.open()
  await settled()
  const picture = win.root.querySelector("img")
  const marks = () => win.root.querySelectorAll("button").filter(node => /^worldmap-/.test(node.className))
  const caption = () => win.root.querySelectorAll("p")[0].textContent
  return { state, win, picture, marks, caption }
}

test("the map marks where the player stands, follows them to the next map, and names a place pointed at", async () => {
  const { state, picture, marks, caption } = await open()
  assert.equal(marks().length, 0, "the boxes need the picture's size")
  fire(picture, "load")
  await settled()
  assert.deepEqual(marks().map(node => node.className), ["worldmap-field here", "worldmap-field", "worldmap-dungeon"])
  assert.equal(caption(), ui.worldMap.here("PRONTERA"))
  fire(marks()[1], "pointerenter")
  assert.equal(caption(), "PRT_FILD08 (Lv. 1-5)")
  marks()[2].click()
  assert.ok(caption().endsWith("PAY_DUN00 (Lv. 20-25), PAY_DUN01 (Lv. 25-30)"))

  state.apply({ type: "changeMap", map: "pay_dun01", position: { x: 1, y: 1 } })
  await settled()
  fire(picture, "load")
  await settled()
  assert.deepEqual(marks().map(node => node.className), ["worldmap-field", "worldmap-field", "worldmap-dungeon here"])
  assert.equal(caption(), ui.worldMap.here("PAY_DUN01"))
})

test("the places are there to read when the picture cannot be had", async () => {
  const { picture, marks, caption } = await open()
  fire(picture, "error")
  await settled()
  assert.equal(marks().length, 3)
  assert.equal(caption(), ui.worldMap.here("PRONTERA"))
})

test("a host without the table says so instead of showing an empty map", async () => {
  const { win, marks } = await open({ has: null })
  assert.equal(marks().length, 0)
  const text = node => (node instanceof Node ? node.textContent + node.children.map(text).join("") : String(node))
  assert.ok(text(win.root).includes(ui.worldMap.missing))
})
