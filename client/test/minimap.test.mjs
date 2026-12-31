// The map card (client/ui/minimap.mjs): where a click on it sends the character, what its marks say, and that it is
// folded away with one click.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

// The canvas is 440 pixels square and shown at half that size, 1000 pixels from the left and 20 from the top.
const strokes = []
const context = new Proxy({}, { get: (own, name) => own[name] ?? ((...args) => { strokes.push([name, ...args]) }), set: () => true })
Object.assign(Node.prototype, {
  getContext: () => context,
  getBoundingClientRect: () => ({ left: 1000, top: 20, width: 220, height: 220 }),
  width: 0, height: 0,
})
globalThis.ImageData = class { constructor(width, height) { this.data = new Uint8ClampedArray(width * height * 4) } }
globalThis.OffscreenCanvas = class { getContext() { return context } }

const { GameState } = await import("../state.mjs")
const { createMinimap } = await import("../ui/minimap.mjs")

const me = 2000001
// A map of 20 by 40 cells: 11 pixels of the canvas to a cell, with 110 pixels left empty on both sides.
const cell = (x, y) => ({ clientX: 1000 + (110 + (x + 0.5) * 11) / 2, clientY: 20 + ((39 - y + 0.5) * 11) / 2 })

// The card draws itself on a timer, so each test holds the clock.
function game(t) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 })
  const state = new GameState()
  state.reset(me)
  state.apply({ type: "map", map: "prontera", position: { x: 5, y: 6 } })
  state.position = { x: 5, y: 6 }
  const walks = []
  const scene = {
    gat: { width: 20, height: 40, types: new Uint8Array(800) }, actors: new Map(), selfCell: { x: 5, y: 6 }, camera: { yaw: 0 },
    isWalkable: (x, y) => x >= 0 && y >= 0 && x < 20 && y < 40 && !(x === 3 && y === 4),
  }
  const names = { prontera: "Prontera City", prt_fild08: "Prontera Field 08" }
  const locale = { mapName: map => names[map], warps: map => (map === "prontera" ? [[10, 38, "prt_fild08"]] : []) }
  const { root, render } = createMinimap({ state, locale, scene, onWalk: (x, y) => walks.push([x, y]) })
  render()
  const canvas = root.querySelector("canvas")
  const on = (type, event = {}) => { for (const handler of canvas.listeners[type]) handler({ pointerType: "mouse", ...event }) }
  const tag = root.querySelectorAll("div").find(node => node.className === "minimap-hover")
  const label = at => { on("pointermove", at); return tag.hidden ? undefined : tag.textContent }
  const text = kind => root.querySelectorAll("div").find(node => node.className === kind).textContent
  return { state, scene, walks, root, on, label, text }
}

test("a click on the map walks to the cell under the pointer, and a click on a wall or beside the map to none", t => {
  const { walks, on } = game(t)
  on("click", cell(2, 1))
  on("click", cell(19, 39))
  on("click", cell(3, 4))
  on("click", cell(-4, 10))
  assert.deepEqual(walks, [[2, 1], [19, 39]])
})

test("the card names the place and the cell, and both follow the character", t => {
  const { state, text } = game(t)
  assert.deepEqual([text("place"), text("coords")], ["Prontera City", "prontera · 5, 6"])
  state.position = { x: 7, y: 9 }
  t.mock.timers.tick(250)
  assert.equal(text("coords"), "prontera · 7, 9")
  state.apply({ type: "changeMap", map: "prt_fild08.gat" })
  t.mock.timers.tick(250)
  assert.equal(text("place"), "Prontera Field 08")
})

test("the pointer on a mark says what it is: where a portal leads, and which party member stands there", t => {
  const { state, on, label } = game(t)
  assert.equal(label(cell(10, 38)), "Warp → Prontera Field 08")
  assert.equal(label(cell(15, 10)), undefined)
  const member = { accountId: 2000002, name: "Mint", map: "prontera", online: true }
  state.apply({ type: "party", name: "Fruits", members: [{ accountId: me, name: "Lemon", map: "prontera", online: true }, member] })
  state.apply({ type: "partyPosition", accountId: 2000002, x: 15, y: 10 })
  t.mock.timers.tick(250)
  assert.equal(label(cell(15, 10)), "Party: Mint")
  on("pointerleave")
  // Gone to another map, the member is no longer on this one.
  state.apply({ type: "partyMember", name: "Fruits", member: { ...member, map: "prt_fild08" } })
  t.mock.timers.tick(250)
  assert.equal(label(cell(15, 10)), undefined)
})

test("a folded map is not drawn until it is unfolded, and still says where the character is", t => {
  const { state, root, text } = game(t)
  const toggle = root.querySelector("button")
  toggle.click()
  assert.equal(toggle.attributes["aria-expanded"], "false")
  strokes.length = 0
  state.position = { x: 8, y: 8 }
  t.mock.timers.tick(1000)
  assert.equal(strokes.length, 0)
  assert.equal(text("coords"), "prontera · 8, 8")
  toggle.click()
  t.mock.timers.tick(250)
  assert.ok(strokes.length > 0)
})
