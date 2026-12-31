// The Item History window (client/ui/item-history.mjs) over answers as the host gives them (server/world/items.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createItemHistory, dayText, wayText } = await import("../ui/item-history.mjs")
const { ui } = await import("../strings.mjs")

const locale = {
  prepareItems: async () => {}, mapName: map => (map === "prontera" ? "Prontera City" : map),
  item: id => ({ id, name: { 501: "Red Potion", 1201: "Knife" }[id], slots: id === 1201 ? 3 : 0, description: [] }),
}
const line = (id, over = {}) => ({ id, at: Date.now(), way: "trade", map: "prontera", item: 1201, amount: -1, refine: 0, cards: [0, 0, 0, 0], ...over })
// Lets the window finish: it waits for the answer and then for the items' names.
const drawn = () => new Promise(resolve => setTimeout(resolve, 5))

function open(answer, items = []) {
  const asked = []
  const api = { request: async path => { asked.push(path); return answer(path) } }
  const win = createItemHistory({ state: { items: new Map(items.map(item => [item.index, item])) }, locale, assets: undefined, api })
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  const press = text => win.root.querySelectorAll("button").find(node => node.textContent === text).click()
  const rows = () => win.root.querySelectorAll("button").filter(node => node.className === "ih-row")
  return { win, asked, texts, press, rows }
}

test("a line tells what came or went, how many, how and where", async () => {
  const { win, texts, rows } = open(() => ({ more: false, lines: [line(9, { refine: 7 }), line(8, { item: 501, way: "ground", amount: 1200, map: "" })] }))
  win.show()
  await drawn()
  assert.equal(rows().length, 2)
  assert.deepEqual(texts("strong"), ["+7 Knife [3]", "−1", "Red Potion", "+1,200"])
  assert.ok(texts("span").includes("Given in a trade · Prontera City"))
  assert.ok(texts("span").includes("Picked up"), "a line without a map names none")
})

test("older lines come after the newer ones, asked from the last line shown", async () => {
  const { win, asked, press, rows } = open(path => (path.includes("before=") ? { more: false, lines: [line(3)] } : { more: true, lines: [line(9), line(8)] }))
  win.show()
  await drawn()
  press(ui.itemHistory.older)
  await drawn()
  assert.deepEqual(asked, ["items?", "items?before=8"])
  assert.equal(rows().length, 3)
  assert.ok(!win.root.querySelectorAll("button").some(node => node.textContent === ui.itemHistory.older), "nothing older is left to ask for")
})

test("a line opens its item's own history, and the way back shows everything again", async () => {
  const { win, asked, press, rows, texts } = open(() => ({ more: false, lines: [line(9)] }))
  win.show()
  await drawn()
  press(ui.itemHistory.sides.lost)
  await drawn()
  rows()[0].click()
  await drawn()
  assert.ok(texts("span").includes("Only Knife"))
  press(ui.itemHistory.everything)
  await drawn()
  assert.deepEqual(asked, ["items?", "items?side=lost", "items?item=1201", "items?"])
})

test("an answer that comes late does not replace the one asked for after it", async () => {
  const waiting = []
  const { win, press, texts } = open(() => new Promise(resolve => waiting.push(resolve)))
  win.show()
  press(ui.itemHistory.sides.lost)
  waiting[1]({ more: false, lines: [line(2)] })
  await drawn()
  waiting[0]({ more: false, lines: [line(9, { item: 501, amount: 5 })] })
  await drawn()
  assert.deepEqual(texts("strong"), ["Knife [3]", "−1"])
})

test("a host that cannot answer is said so, and can be asked again", async () => {
  let away = true
  const { win, press, texts, rows } = open(() => { if (away) throw new Error("The item history is unavailable"); return { more: false, lines: [line(9)] } })
  win.show()
  await drawn()
  assert.ok(texts("p").includes(ui.itemHistory.failed))
  away = false
  press(ui.itemHistory.again)
  await drawn()
  assert.equal(rows().length, 1)
})

test("an item that still waits for a Magnifier keeps its name to itself", async () => {
  const { win, texts } = open(() => ({ more: false, lines: [line(9, { way: "ground", amount: 1 })] }), [{ index: 4, id: 1201, identified: false }])
  win.show()
  await drawn()
  assert.equal(texts("strong")[0], ui.tooltip.unidentified)
})

test("days are told as today, yesterday and a date, and a way the client does not know as something else", () => {
  const now = new Date(2026, 5, 15, 0, 30).getTime()
  assert.equal(dayText(new Date(2026, 5, 15, 0, 5).getTime(), now), "Today")
  assert.equal(dayText(new Date(2026, 5, 14, 23, 55).getTime(), now), "Yesterday")
  assert.equal(dayText(new Date(2026, 5, 12, 12, 0).getTime(), now), "Friday, June 12")
  assert.equal(wayText(line(1, { way: "teleported", map: "" }), locale), ui.itemHistory.ways.other.lost)
})

test("every way the host tells has its words, for an item that came and one that went", async () => {
  const { itemHistory } = await import("../../server/world/items.mjs")
  const letters = ["T", "V", "P", "S", "N", "D", "C", "O", "U", "A", "R", "G", "E", "I", "B", "$", "F", "Q", "J", "W"]
  const { lines } = await itemHistory(async () => letters.map((letter, n) => [String(n + 1), "1700000000", letter, "", "501", "1", "0", "0", "0", "0", "0"]), 150000)
  for (const { way } of lines) assert.ok(ui.itemHistory.ways[way]?.gained && ui.itemHistory.ways[way]?.lost, way)
  assert.equal(new Set(lines.map(({ way }) => way)).size, Object.keys(ui.itemHistory.ways).length)
})
