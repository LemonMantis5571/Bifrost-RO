// Planning skill points before they are spent (client/skill-plan.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { canPlan, plannedLevels, unplan } from "../skill-plan.mjs"

// A small tree: Bash stands alone, Magnum Break needs Bash 5, Fatal Blow needs Bash 5 and Magnum Break 1.
const tree = {
  5: { id: 5, max: 10, requires: [] },
  7: { id: 7, max: 10, requires: [{ id: 5, level: 5 }] },
  145: { id: 145, max: 1, requires: [{ id: 5, level: 5 }, { id: 7, level: 1 }] },
  9: { id: 9, max: 10, requires: [] },
}
const skillOf = id => tree[id]
// The server has Bash at 3 and would raise Bash and Endure; the others wait for what they need.
const server = { 5: { level: 3, upgradable: true }, 7: { level: 0, upgradable: false }, 145: { level: 0, upgradable: false }, 9: { level: 0, upgradable: true } }
const nowOf = id => server[id] ?? { level: 0, upgradable: false }

test("planned levels are counted by skill", () => {
  assert.deepEqual([...plannedLevels([5, 5, 7, 5])], [[5, 3], [7, 1]])
  assert.equal(plannedLevels([]).size, 0)
})

test("a level can be planned while there are points, room and what the skill needs", () => {
  assert.equal(canPlan(tree[5], [], 10, nowOf), true)
  // No points left, counting the ones the plan already takes.
  assert.equal(canPlan(tree[5], [], 0, nowOf), false)
  assert.equal(canPlan(tree[5], [9, 9], 2, nowOf), false)
  // No room: Bash is 3 of 10 on the server, seven more fill it.
  assert.equal(canPlan(tree[5], [5, 5, 5, 5, 5, 5], 20, nowOf), true)
  assert.equal(canPlan(tree[5], [5, 5, 5, 5, 5, 5, 5], 20, nowOf), false)
  // Magnum Break needs Bash 5: not yet, and then the plan gives it.
  assert.equal(canPlan(tree[7], [], 10, nowOf), false)
  assert.equal(canPlan(tree[7], [5], 10, nowOf), false)
  assert.equal(canPlan(tree[7], [5, 5], 10, nowOf), true)
  // Fatal Blow needs both, the second of them planned.
  assert.equal(canPlan(tree[145], [5, 5], 10, nowOf), false)
  assert.equal(canPlan(tree[145], [5, 5, 7], 10, nowOf), true)
  assert.equal(canPlan(tree[145], [5, 5, 7, 145], 10, nowOf), false)
})

test("a skill the server would not raise and the tree says nothing about stays out of the plan", () => {
  // The server knows rules the tree does not (points owed to an earlier job).
  const lone = { id: 99, max: 5, requires: [] }
  assert.equal(canPlan(lone, [], 10, nowOf), false)
  assert.equal(canPlan(lone, [], 10, id => (id === 99 ? { level: 0, upgradable: true } : nowOf(id))), true)
  // More levels of a skill that is already in the plan follow the first.
  assert.equal(canPlan(tree[7], [5, 5, 7], 10, nowOf), true)
})

test("taking a planned level back takes out what stood on it", () => {
  // The last level of a skill goes; the earlier ones stay.
  assert.deepEqual(unplan([5, 9, 5], 5, skillOf, nowOf), [5, 9])
  assert.deepEqual(unplan([5, 9], 7, skillOf, nowOf), [5, 9])
  // Bash back to 4: Magnum Break and Fatal Blow lose what they needed, Endure does not care.
  assert.deepEqual(unplan([5, 5, 7, 145, 9, 7], 5, skillOf, nowOf), [5, 9])
  // Magnum Break's only level back: Fatal Blow goes with it, the second Bash level stays.
  assert.deepEqual(unplan([5, 5, 7, 145], 7, skillOf, nowOf), [5, 5])
  // With two Magnum Break levels planned, taking one back leaves the other and Fatal Blow.
  assert.deepEqual(unplan([5, 5, 7, 7, 145], 7, skillOf, nowOf), [5, 5, 7, 145])
})

// ---- a level together with what it needs ----
// Earth Spike stands alone; Heaven's Drive needs Earth Spike 3; Quagmire needs Heaven's Drive 1; Sight
// needs something on a tab that is not open.
const deep = {
  90: { id: 90, max: 5, requires: [] },
  91: { id: 91, max: 5, requires: [{ id: 90, level: 3 }] },
  92: { id: 92, max: 5, requires: [{ id: 91, level: 1 }] },
  93: { id: 93, max: 1, requires: [{ id: 400, level: 1 }] },
  400: { id: 400, max: 5, requires: [{ id: 90, level: 1 }] },
}
const deepOf = id => deep[id]
// The server lists Earth Spike alone, at level 1.
const has = { 90: { level: 1, upgradable: true } }
const hasOf = id => has[id] ?? { level: 0, upgradable: false }

test("a level of a skill comes with the levels it needs first, in the order they are applied", async () => {
  const { planFor } = await import("../skill-plan.mjs")
  assert.deepEqual(planFor(deep[90], [], 10, hasOf, deepOf), [90])
  assert.deepEqual(planFor(deep[91], [], 10, hasOf, deepOf), [90, 90, 91])
  // What the plan already holds is not asked for again.
  assert.deepEqual(planFor(deep[91], [90], 10, hasOf, deepOf), [90, 91])
  assert.deepEqual(planFor(deep[91], [90, 90, 91], 10, hasOf, deepOf), [91])
  // Needs of needs come first.
  assert.deepEqual(planFor(deep[92], [], 10, hasOf, deepOf), [90, 90, 91, 92])
})

test("a level that would take more points than there are is not planned", async () => {
  const { planFor } = await import("../skill-plan.mjs")
  assert.equal(planFor(deep[92], [], 3, hasOf, deepOf), undefined)
  assert.deepEqual(planFor(deep[92], [], 4, hasOf, deepOf), [90, 90, 91, 92])
  // Two points are in the plan already: the third is there, a fourth would not be.
  assert.deepEqual(planFor(deep[91], [90, 90], 3, hasOf, deepOf), [91])
  assert.equal(planFor(deep[91], [90, 90], 2, hasOf, deepOf), undefined)
})

test("a skill that cannot be opened, or needs one that cannot, is not planned", async () => {
  const { planFor } = await import("../skill-plan.mjs")
  const open = id => id !== 400
  assert.equal(planFor(deep[93], [], 10, hasOf, deepOf, open), undefined)
  assert.deepEqual(planFor(deep[93], [], 10, hasOf, deepOf), [400, 93])
  // At its highest level, or held back by the server though it is learned.
  assert.equal(planFor(deep[90], [90, 90, 90, 90], 10, hasOf, deepOf), undefined)
  assert.equal(planFor(deep[90], [], 10, id => (id === 90 ? { level: 2, upgradable: false } : hasOf(id)), deepOf), undefined)
  // Nothing the tree names stands in the way of a skill the server does not list: it stays closed.
  assert.equal(planFor({ id: 500, max: 3, requires: [] }, [], 10, hasOf, id => ({ id, max: 3, requires: [] })), undefined)
})
