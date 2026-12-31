// The quest list beside the map (client/ui/quest-tracker.mjs): which quests it shows, their hunts as the server
// counts them, and that it stays folded when the player folds it.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createQuestTracking } = await import("../quest-tracking.mjs")
const { GameState } = await import("../state.mjs")
const { createQuestTracker } = await import("../ui/quest-tracker.mjs")
const { ui } = await import("../strings.mjs")

const titles = { 1001: "Poring Hunt", 1002: "A Letter for Kafra", 1003: "Old Business" }
const hunt = { hunt: 1001000, monster: "Poring", count: 0, max: 10 }

// The list looks at the time left on a timer, so each test holds the clock.
function game(t) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_800_000_000_000 })
  const state = new GameState()
  const kept = new Map()
  const tracking = createQuestTracking({ getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) })
  tracking.use("Lemon")
  const opened = []
  const locale = { quest: id => ({ title: titles[id], brief: `Brief of ${id}`, summary: [] }) }
  const show = () => createQuestTracker({ state, locale, tracking, onOpen: id => opened.push(id) }).root
  const root = show()
  state.apply({
    type: "quests", replace: true,
    quests: [
      { id: 1001, active: true, objectives: [{ ...hunt }] },
      { id: 1002, active: true, objectives: [], expires: 1_800_000_000 + 7200 },
      { id: 1003, active: false, objectives: [] },
    ],
  })
  for (const id of [1001, 1003]) tracking.set(id, true)
  const texts = (kind, from = root) => from.querySelectorAll("button").concat(from.querySelectorAll("span")).filter(node => node.className.split(" ")[0] === kind).map(node => node.textContent)
  return { state, tracking, opened, root, show, texts }
}

test("only the active quests the player keeps on screen are listed, and with none left the list goes away", t => {
  const { state, tracking, root, texts } = game(t)
  assert.deepEqual(texts("title"), ["Poring Hunt"])
  tracking.set(1002, true)
  assert.deepEqual(texts("title"), ["Poring Hunt", "A Letter for Kafra"])
  tracking.set(1002, false)
  state.apply({ type: "questRemoved", id: 1001 })
  assert.equal(root.hidden, true)
  state.apply({ type: "questState", id: 1003, active: true })
  assert.equal(root.hidden, false)
  assert.deepEqual(texts("title"), ["Old Business"])
})

test("a hunt's count moves with every kill the server counts, and is marked when it is done", t => {
  const { state, root, texts } = game(t)
  const done = () => root.querySelectorAll("span").some(node => node.className === "hunt done")
  assert.deepEqual(texts("count"), ["0 / 10"])
  state.apply({ type: "questHunts", hunts: [{ quest: 1001, hunt: hunt.hunt, count: 9 }] })
  assert.deepEqual(texts("count"), ["9 / 10"])
  assert.equal(done(), false)
  state.apply({ type: "questHunts", hunts: [{ quest: 1001, hunt: hunt.hunt, count: 10 }] })
  assert.ok(done())
})

test("a click on a quest opens that quest, and a folded list is still folded on the next visit", t => {
  const { opened, root, show } = game(t)
  const [head, title] = root.querySelectorAll("button")
  title.click()
  assert.deepEqual(opened, [1001])
  head.click()
  const list = from => from.querySelector("ol")
  assert.equal(list(root).hidden, true)
  assert.equal(list(show()).hidden, true)
  head.click()
  assert.equal(list(show()).hidden, false)
})

test("a quest with a time limit counts down by itself until its time is up", t => {
  const { tracking, texts } = game(t)
  tracking.set(1002, true)
  assert.deepEqual(texts("time"), [ui.quests.timeLeft("2h 0m")])
  t.mock.timers.tick(30 * 60 * 1000)
  assert.deepEqual(texts("time"), [ui.quests.timeLeft("1h 30m")])
  t.mock.timers.tick(90 * 60 * 1000)
  assert.deepEqual(texts("time"), [ui.quests.timeUp])
})
