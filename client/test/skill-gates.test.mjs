// When the next tab of the Skill Tree opens (client/skill-gates.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { parseGates, pointsOwed, pointsSpent } from "../skill-gates.mjs"

test("an answer about gates is read in the order the gates open", () => {
  assert.deepEqual(parseGates("bifrost:gates 9 50 70 60"), [
    { opens: "first", points: 9 }, { opens: "second", points: 49 }, { opens: "third", points: 69 }, { opens: "fourth", points: 59 },
  ])
  // A second job has no third or fourth step, and a job that never was a Novice owes the Novice nothing.
  assert.deepEqual(parseGates("bifrost:gates 9 40 - -"), [{ opens: "first", points: 9 }, { opens: "second", points: 39 }])
  assert.deepEqual(parseGates("bifrost:gates 0 - - -"), [])
  assert.deepEqual(parseGates("bifrost:gates off"), [])
})

test("any other line is not an answer about gates", () => {
  assert.equal(parseGates("A storage can only be opened in a town."), undefined)
  assert.equal(parseGates("bifrost:gatesX 9"), undefined)
  assert.equal(parseGates(""), undefined)
})

test("the points owed are those of the first gate not yet passed", () => {
  const gates = parseGates("bifrost:gates 9 50 70 -")
  assert.deepEqual(pointsOwed(gates, 0), { opens: "first", owed: 9 })
  assert.deepEqual(pointsOwed(gates, 8), { opens: "first", owed: 1 })
  assert.deepEqual(pointsOwed(gates, 9), { opens: "second", owed: 49 })
  assert.deepEqual(pointsOwed(gates, 57), { opens: "second", owed: 1 })
  assert.deepEqual(pointsOwed(gates, 58), { opens: "third", owed: 69 })
  assert.deepEqual(pointsOwed(gates, 126), { opens: "third", owed: 1 })
  assert.equal(pointsOwed(gates, 127), undefined)
  assert.equal(pointsOwed([], 0), undefined)
})

test("a job level the server does not know holds nothing back, as on the server", () => {
  // The server counts level 0 as a gate of minus one point: it is passed, and gives a point back.
  const gates = parseGates("bifrost:gates 9 0 50 -")
  assert.deepEqual(pointsOwed(gates, 9), { opens: "third", owed: 48 })
})

test("points spent are the levels of the skills that cost a point", () => {
  const skills = [{ id: 1, level: 9 }, { id: 5, level: 3 }, { id: 142, level: 1 }, { id: 7, level: 0 }]
  assert.equal(pointsSpent(skills), 13)
  assert.equal(pointsSpent(skills, id => id === 142), 12)
  assert.equal(pointsSpent(new Map(skills.map(skill => [skill.id, skill])).values(), id => id === 142), 12)
})
