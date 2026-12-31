// The "Where to Level" window (client/ui/leveling.mjs) over a small made-up table of places. leveling.test.mjs has
// how the places are chosen, and the host's own line that Rested EXP comes from.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createLeveling } = await import("../ui/leveling.mjs")
const words = ui.leveling

// Five fields and a dungeon with monsters of level 40, and one field for level 90.
const monster = level => ({ name: `Monster ${level}`, level, hp: 1000, baseExp: level * level, element: "Fire", race: "Brute", size: "Medium", aggressive: false })
const place = (map, kind, id) => ({ map, kind, monsters: [[id, 30]], route: [{ by: "walk", to: map }] })
const table = {
  monsters: { 40: monster(40), 90: monster(90) },
  spots: [...["f1", "f2", "f3", "f4", "f5"].map(map => place(map, "field", 40)), place("d1", "dungeon", 40), place("far", "field", 90)],
}

function open({ level = 40, data = table } = {}) {
  const state = new GameState()
  state.reset(1)
  Object.assign(state.self, { level })
  let asked = 0
  const win = createLeveling({ state, locale: { mapName: name => `Map ${name}`, leveling: async () => { asked++; return data } } })
  win.open()
  const button = label => win.root.querySelectorAll("button").find(node => [node.textContent, node.attributes["aria-label"]].includes(label))
  const places = () => win.root.querySelectorAll("article").map(node => node.dataset.map)
  const heading = () => win.root.querySelector("h3").textContent
  const texts = () => win.root.querySelectorAll("p").filter(node => !node.hidden).map(node => node.textContent)
  const grow = to => state.apply({ type: "parameter", values: { baseLevel: to } })
  return { win, state, button, places, heading, texts, grow, asked: () => asked }
}
const drawn = () => new Promise(resolve => setImmediate(resolve))

test("the guide opens on three places for the character's level, and shows the rest when asked", async () => {
  const { win, button, places, heading, asked } = open()
  await drawn()
  assert.equal(heading(), words.intro(40))
  assert.equal(places().length, 3)
  button(words.more).click()
  assert.deepEqual(places().sort(), ["d1", "f1", "f2", "f3", "f4", "f5"])
  button(words.kinds.dungeon).click()
  assert.deepEqual(places(), ["d1"])
  win.close()
  win.open()
  await drawn()
  assert.equal(asked(), 1, "the table is fetched once")
})

test("the arrows look at other levels, from 1 to 99 and no further", async () => {
  const { button, heading, places } = open({ level: 98 })
  await drawn()
  button(words.higher).click()
  assert.equal(heading(), words.intro(99))
  assert.equal(button(words.higher).disabled, true)
  button(words.higher).click()
  assert.equal(heading(), words.intro(99))
  assert.ok(places().includes("far"))
  for (let i = 0; i < 120; i++) button(words.lower).click()
  assert.equal(heading(), words.intro(1))
  assert.equal(button(words.lower).disabled, true)
})

test("a level gained moves the open guide along, but not while the player looks at another level", async () => {
  const { button, heading, grow } = open()
  await drawn()
  grow(41)
  assert.equal(heading(), words.intro(41))
  button(words.higher).click()
  button(words.higher).click()
  grow(42)
  assert.equal(heading(), words.intro(43), "the player is reading about level 43")
})

test("a host whose tables are older than the guide is told what to do", async () => {
  const { texts, places } = open({ data: { monsters: {}, spots: [] } })
  await drawn()
  assert.deepEqual(places(), [])
  assert.ok(texts().includes(words.missing))
})

test("Rested EXP shows as the host tells of it, and goes when it is used up", async () => {
  const { state, texts } = open()
  await drawn()
  const told = rested => state.apply({ type: "message", channel: "system", text: `bifrost:leveling guide=1 rested=${rested}` })
  const banner = words.rested.banner("12,500")
  told("12500/90000")
  assert.ok(texts().includes(banner))
  told("0/90000")
  assert.ok(!texts().includes(banner))
})
