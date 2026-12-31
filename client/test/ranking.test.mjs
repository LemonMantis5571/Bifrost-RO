// The Ranking window (client/ui/ranking.mjs) over a stand-in for the server, which names each place by character
// number only. rankings.test.mjs has the packets.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { rankings } = await import("../protocol.mjs")
const { ui } = await import("../strings.mjs")
const { createRanking } = await import("../ui/ranking.mjs")

function open(kind) {
  const sent = []
  const session = { requestRanking: which => sent.push(["ranking", which]), requestCharacterName: id => sent.push(["name", id]) }
  const win = createRanking({ session })
  win.show(kind)
  const texts = (tag, className) => win.root.querySelectorAll(tag).filter(node => !className || node.className === className).map(node => node.textContent)
  const press = text => win.root.querySelectorAll("button").find(node => node.textContent === text).click()
  const answer = (which, ranks, own = 0) => win.handle({ type: "ranking", ranking: rankings.indexOf(which), ranks, own })
  return { win, sent, texts, press, answer }
}
const names = texts => texts("span", "rank-name")

test("a ranking asks for each name once and fills it in when it comes", () => {
  const { win, sent, texts, answer } = open("alchemist")
  assert.deepEqual(sent, [["ranking", "alchemist"]])
  assert.ok(texts("li").includes(ui.ranking.asking))
  const ranks = [{ charId: 150001, points: 1200 }, { charId: 150002, points: 30 }]
  answer("alchemist", ranks)
  assert.deepEqual(names(texts), [ui.ranking.unknownName, ui.ranking.unknownName])
  win.handle({ type: "characterName", charId: 150002, name: "Brewer" })
  win.handle({ type: "characterName", charId: 999999, name: "Somebody else" })
  assert.deepEqual(names(texts), [ui.ranking.unknownName, "Brewer"], "each name goes to its own place")
  assert.deepEqual(texts("span", "rank-points"), [ui.ranking.points(1200), ui.ranking.points(30)])
  answer("alchemist", ranks)
  assert.deepEqual(sent.filter(([what]) => what === "name"), [["name", 150001], ["name", 150002]])
})

test("an answer for another ranking waits for its tab and does not take the place of the one on show", () => {
  const { sent, texts, press, answer } = open("blacksmith")
  answer("blacksmith", [{ charId: 1, points: 10 }])
  answer("pk", [{ charId: 2, points: 99 }])
  assert.deepEqual(texts("span", "rank-points"), [ui.ranking.points(10)])
  press(ui.ranking.tabs.pk)
  assert.deepEqual(texts("span", "rank-points"), [ui.ranking.points(99)])
  assert.deepEqual(sent.filter(([what]) => what === "ranking"), [["ranking", "blacksmith"], ["ranking", "pk"]], "and it is asked for afresh")
})

test("the player's own points are shown only where the server says there are any", () => {
  const { texts, press, answer } = open("taekwon")
  answer("taekwon", [], 45)
  assert.ok(texts("li").includes(ui.ranking.empty))
  assert.ok(texts("p").includes(ui.ranking.own(45)))
  answer("pk", [], 0)
  press(ui.ranking.tabs.pk)
  assert.deepEqual(texts("p"), [""], "0 is what rAthena sends to everyone who is not of that job")
})

test("rankings change while the window is shut, so opening it asks again", () => {
  const { win, sent, answer } = open("pk")
  answer("pk", [])
  win.close()
  win.open()
  assert.deepEqual(sent, [["ranking", "pk"], ["ranking", "pk"]])
})
