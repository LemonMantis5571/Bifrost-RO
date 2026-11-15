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
