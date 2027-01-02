// The lines typed before in a chat box (client/typed-lines.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import { createTypedLines } from "../typed-lines.mjs"

test("Up goes back through the lines, Down returns to the one being written", () => {
  const lines = createTypedLines()
  assert.equal(lines.take("ArrowUp", "draft"), undefined)
  for (const line of ["one", "two", "two"]) lines.add(line)
  assert.equal(lines.take("ArrowDown", "draft"), undefined)
  assert.equal(lines.take("ArrowUp", "draft"), "two")
  assert.equal(lines.take("ArrowUp", "two"), "one", "the same line twice in a row is kept once")
  assert.equal(lines.take("ArrowUp", "one"), undefined)
  assert.equal(lines.take("a", "one"), undefined, "any other key is none of its business")
  assert.equal(lines.take("ArrowDown", "one"), "two")
  assert.equal(lines.take("ArrowDown", "two"), "draft")
  assert.equal(lines.take("ArrowUp", "draft"), "two")
  lines.add("three")
  assert.equal(lines.take("ArrowUp", ""), "three", "a new line starts from the end again")
})

test("only the last fifty are kept", () => {
  const lines = createTypedLines()
  for (let n = 1; n <= 60; n++) lines.add(n)
  let first
  for (let line; (line = lines.take("ArrowUp", 0)) !== undefined;) first = line
  assert.equal(first, 11)
})
