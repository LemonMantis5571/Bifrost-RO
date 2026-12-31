// The reader of plain-text Lua tables (server/lua/text.mjs) with files that hold more than tables, or are damaged: a
// player's install may carry a translation somebody edited by hand. lua.test.mjs has whole tables, escapes, encodings
// and the compiled files.
import assert from "node:assert/strict"
import { test } from "node:test"
import { parseLuaText, toJS } from "../lua/index.mjs"

const read = source => {
  const { globals, problems } = parseLuaText(source)
  return { problems, value: name => toJS(globals.get(name)) }
}

test("a damaged table is reported with its place in the file, and the tables around it still read", () => {
  const before = 'First = { [501] = "Red Potion" }\n'
  const damage = 'Second = { [502] = "Orange Potion\n}\n'
  const { problems, value } = read(`${before}${damage}Third = { [503] = "Yellow Potion" }\n`)
  assert.deepEqual(value("First"), { 501: "Red Potion" })
  assert.deepEqual(value("Third"), { 503: "Yellow Potion" })
  assert.equal(value("Second"), null, "half a table is not taken for a whole one")
  assert.equal(problems.length, 1)
  assert.match(problems[0], /^Unterminated string/)
  const at = Number(/offset (\d+)/.exec(problems[0])[1])
  assert.ok(at >= before.length && at < before.length + damage.length, `offset ${at}`)
})

test("a file that ends in the middle of a table, a string or a function is reported, not read for ever", () => {
  for (const cut of ["T = { 1, 2", 'T = { "one', "T = [[one", "T = { a = ", "function f() if x then", "T = f(1, "]) {
    const { problems, value } = read(`Whole = 1\n${cut}`)
    assert.equal(problems.length, 1, cut)
    assert.equal(value("Whole"), 1, cut)
    assert.equal(value("T"), null, cut)
  }
})

test("functions are stepped over whole, however their blocks nest", () => {
  const { problems, value } = read(`
function main()
  for id, desc in pairs(tbl) do
    if desc.slot > 0 then Inside = 1 elseif id == 0 then while true do Inside = 2 end end
    repeat Inside = "end" until id > 5 -- end
  end
  return true, "end"
end
local function helper(a, b) Inside = 3 end
T = { run = function(x) return { x } end, after = 7 }
After = 5
`)
  assert.deepEqual(problems, [])
  assert.equal(value("Inside"), null)
  assert.deepEqual(value("T"), { after: 7 })
  assert.equal(value("After"), 5)
})

test("sums of constants and local names are worked out, and what cannot be is left empty instead of guessed", () => {
  const { problems, value } = read(`
local base = 4000
Job = base + 2 * 4
Rest = -7 % 3
Label = "Lv. " .. 90 + 9
Unknown = missing + 1
Called = GetName(4001) .. "x"
`)
  assert.deepEqual(problems, [])
  assert.deepEqual(["Job", "Rest", "Label", "Unknown", "Called"].map(value), [4008, 2, "Lv. 99", null, null])
  assert.equal(value("base"), null, "a local name stays in its file")
})
