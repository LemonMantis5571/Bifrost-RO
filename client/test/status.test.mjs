// The Status window (client/ui/status.mjs): spending status points, and the figures the server answers with.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { createStatus } = await import("../ui/status.mjs")
const { ui } = await import("../strings.mjs")

const costs = { str: 2, agi: 3, vit: 2, int: 2, dex: 2, luk: 0 }
function open(stats) {
  const state = new GameState()
  state.reset(2000001)
  const raised = []
  const win = createStatus({ state, session: { addStat: (...args) => { raised.push(args) } }, locale: undefined })
  state.apply({ type: "stats", statusPoints: 2, str: 9, luk: 99, costs, ...stats })
  win.open()
  const rows = () => Object.fromEntries(win.root.querySelectorAll("div").filter(node => node.dataset.stat || node.dataset.derived)
    .map(node => [node.dataset.stat ?? node.dataset.derived, node]))
  const plus = stat => rows()[stat].querySelector("button")
  // What a row says after its label, as it is read across.
  const text = node => (typeof node === "string" ? node : node.textContent + node.children.map(text).join(""))
  const reads = key => rows()[key].children.slice(1).map(text)
  const points = () => text(win.root.querySelectorAll("div").find(node => node.className === "points-banner"))
  return { state, win, raised, plus, reads, points }
}

test("the plus beside a stat asks the server for one more of that stat", () => {
  const { raised, plus } = open()
  plus("str").click()
  plus("dex").click()
  assert.deepEqual(raised, [["str"], ["dex"]])
})

test("the plus is off for a stat that costs more points than are left, and for one at its highest", () => {
  const { state, plus } = open()
  assert.deepEqual(["str", "agi", "luk"].map(stat => plus(stat).disabled), [false, true, true])
  state.apply({ type: "parameter", values: { statusPoints: 3 } })
  assert.deepEqual(["str", "agi", "luk"].map(stat => plus(stat).disabled), [false, false, true])
  state.apply({ type: "parameter", values: { statusPoints: 0 } })
  assert.equal(plus("str").disabled, true)
})

test("the server's answer shows the raised stat with its bonus, the next cost and the points left", () => {
  const { state, reads, points } = open()
  assert.equal(points(), `${ui.status.points}2`)
  assert.equal(reads("str")[0], "9")
  state.apply({ type: "stats", str: 10, bonus: { str: 4 } })
  state.apply({ type: "stats", costs: { str: 3 } })
  state.apply({ type: "parameter", values: { statusPoints: 0 } })
  assert.deepEqual(reads("str").slice(0, 2), ["10 + 4", ui.status.cost(3)])
  assert.equal(points(), `${ui.status.points}0`)
})

test("attack speed is shown as players count it, not as the delay the server sends", () => {
  const { reads } = open({ aspd: 500, atk: 60, atk2: 15 })
  assert.deepEqual(reads("aspd"), ["150"])
  // The fastest attack there is, and one whose delay looks like a speed itself.
  assert.deepEqual(open({ aspd: 100 }).reads("aspd"), ["190"])
  assert.deepEqual(open({ aspd: 150 }).reads("aspd"), ["185"])
  assert.deepEqual(reads("atk"), ["60 + 15"])
})
