// The Quest Log window (client/ui/quests.mjs) over the real game state: its two lists, the one quest on the Original
// look's sheet, and what its buttons ask the server. quests.test.mjs has the packets and which quests stay on screen.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { createPreferenceStorage } = await import("../preferences.mjs")
const { createQuestTracking } = await import("../quest-tracking.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createQuests } = await import("../ui/quests.mjs")
const words = ui.quests

const now = 1_700_000_000_000
const quest = (id, over = {}) => ({ id, active: true, expires: 0, objectives: [], ...over })
const hunt = (id, count) => ({ hunt: id * 1000, monster: "Poring", count, max: 10 })

function open(t, quests) {
  // The window looks at the clock every 30 seconds.
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now })
  const state = new GameState()
  state.reset(1)
  const sent = []
  const session = { questActive: (id, active) => sent.push([id, active]) }
  const tracking = createQuestTracking(createPreferenceStorage())
  tracking.use("Tester")
  const win = createQuests({ state, session, tracking, locale: { quest: id => ({ title: `Quest ${id}`, summary: [] }) }, assets: undefined })
  state.apply({ type: "quests", replace: true, quests })
  win.open()
  const inside = (node, tag) => node.querySelectorAll(tag)
  const cards = () => inside(win.root, "section").filter(node => node.dataset.quest)
  // A button by its words, which the cards hold in a span beside its picture.
  const press = (label, within = win.root) => inside(within, "button").find(node => !node.hidden && [node, ...inside(node, "span")].some(each => each.textContent === label))?.click()
  const has = (label, within) => inside(within, "span").some(node => node.textContent === label)
  const texts = tag => inside(win.root, tag).map(node => node.textContent)
  return { win, state, sent, tracking, press, has, texts, cards, listed: () => cards().map(node => node.dataset.quest), place: () => texts("span").find(text => /^Quest \d+ of/.test(text)) }
}

test("a quest is put on hold by the server, not by the button alone", t => {
  const { state, sent, press, listed, cards } = open(t, [quest(1), quest(2), quest(3, { active: false })])
  assert.deepEqual(listed(), [1, 2])
  press(words.hold, cards()[1])
  assert.deepEqual(sent, [[2, false]])
  assert.deepEqual(listed(), [1, 2], "the server has not answered yet")
  state.apply({ type: "questState", id: 2, active: false })
  assert.deepEqual(listed(), [1])
  press(words.holdTab(2))
  assert.deepEqual(listed(), [2, 3])
  press(words.resume, cards()[1])
  assert.deepEqual(sent.at(-1), [3, true])
})

test("a quest can be shown on screen and hidden again, but not one on hold", t => {
  const { tracking, press, has, cards } = open(t, [quest(1), quest(2, { active: false })])
  press(words.track, cards()[0])
  assert.ok(tracking.has(1))
  press(words.untrack, cards()[0])
  assert.ok(!tracking.has(1))
  press(words.holdTab(1))
  assert.ok(has(words.resume, cards()[0]) && !has(words.track, cards()[0]))
})

test("the sheet keeps its quest while hunts move and quests come and go, and turns round at the end", t => {
  const { win, state, press, texts, place } = open(t, [quest(1), quest(2, { objectives: [hunt(2, 3)] }), quest(3)])
  win.show(2)
  assert.equal(place(), words.place(2, 3))
  state.apply({ type: "questHunts", hunts: [{ hunt: 2000, count: 4, max: 10 }] })
  state.apply({ type: "questRemoved", id: 1 })
  assert.equal(place(), words.place(1, 2))
  assert.ok(texts("span").includes("4 / 10"))
  press(words.previous)
  assert.equal(place(), words.place(2, 2), "before the first comes the last")
  state.apply({ type: "questRemoved", id: 3 })
  assert.equal(place(), words.place(1, 1), "a quest that is gone gives way to the first")
})

test("a quest opened from elsewhere is shown in whichever list holds it", t => {
  const { win, sent, press, listed } = open(t, [quest(1), quest(2, { active: false })])
  win.close()
  win.show(2)
  assert.ok(win.isOpen)
  assert.deepEqual(listed(), [2])
  press(words.resume, win.root.querySelectorAll("div").find(node => node.className === "quest-pager"))
  assert.deepEqual(sent, [[2, true]], "the sheet's button is about the same quest")
})

test("a quest with a time limit counts down while the window is open", t => {
  const { win, texts } = open(t, [quest(1, { expires: now / 1000 + 120 })])
  const looksOver = () => win.root.querySelectorAll("section").some(node => / expired/.test(node.className))
  assert.ok(texts("span").includes(words.timeLeft("2m")))
  assert.equal(looksOver(), false)
  t.mock.timers.tick(90_000)
  assert.ok(texts("span").includes(words.timeLeft("30s")))
  t.mock.timers.tick(30_000)
  assert.ok(texts("span").includes(words.timeUp))
  assert.ok(looksOver())
})
