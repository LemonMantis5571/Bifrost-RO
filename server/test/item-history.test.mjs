// The item history a player reads about their own character (server/world/items.mjs), over rows as the mariadb client
// prints them.
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { itemHistory, pageSize } from "../world/items.mjs"
import { createWorldService } from "../world/service.mjs"

const row = (id, over = {}) => Object.values({
  id, at: 1700000000 + id, type: "T", map: "prontera", nameid: 1201, amount: -1, refine: 7, card0: 4001, card1: 0, card2: 0, card3: 0, ...over,
}).map(String)

async function service(t, query, identity = { accountId: 7, characterId: 150041 }) {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-items-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const world = createWorldService({ root, preferences: { verify: async () => identity }, query })
  return async (search = "", signedIn = true) => {
    const response = { writeHead(status) { this.status = status }, end(text) { this.value = JSON.parse(text) } }
    const request = { method: "GET", headers: signedIn ? { authorization: "Bearer " + "a".repeat(64) } : {} }
    await world.handle(request, response, "items", new URL(`http://localhost/${search}`))
    return response
  }
}

test("a line says what, how many, how, where and when", async () => {
  const { lines, more } = await itemHistory(async () => [row(9), row(8, { type: "P", amount: 3, map: "", refine: 0, card0: 0 })], 150041)
  assert.deepEqual(lines, [
    { id: 9, at: 1700000009000, way: "trade", map: "prontera", item: 1201, amount: -1, refine: 7, cards: [4001, 0, 0, 0] },
    { id: 8, at: 1700000008000, way: "ground", map: "", item: 1201, amount: 3, refine: 0, cards: [0, 0, 0, 0] },
  ])
  assert.equal(more, false)
})

test("a kind of record that is not known, or that the table could not hold, is still shown", async () => {
  const { lines } = await itemHistory(async () => [row(2, { type: "W" }), row(1, { type: "" })], 150041)
  assert.deepEqual(lines.map(line => line.way), ["other", "other"])
})

test("the history comes a page at a time, and says whether there is more", async () => {
  const asked = []
  const query = async sql => { asked.push(sql); return Array.from({ length: pageSize + 1 }, (_, n) => row(500 - n)) }
  const page = await itemHistory(query, 150041, { before: "501", item: "1201", side: "lost" })
  assert.equal(page.more, true)
  assert.equal(page.lines.length, pageSize)
  assert.match(asked[0], /WHERE char_id=150041 AND id<501 AND nameid=1201 AND amount < 0 ORDER BY id DESC LIMIT 51;$/)
})

test("a player reads their own character's history and nobody else's", async t => {
  const asked = []
  const ask = await service(t, async sql => { asked.push(sql); return [row(1)] })
  assert.equal((await ask("", false)).status, 401)
  assert.equal(asked.length, 0)
  const answer = await ask("?characterId=150099&char_id=150099")
  assert.equal(answer.status, 200)
  assert.equal(answer.value.lines[0].item, 1201)
  assert.match(asked[0], /char_id=150041 /)
  assert.doesNotMatch(asked[0], /150099/)
})

test("only numbers and the two sides reach the query", async t => {
  const asked = []
  const ask = await service(t, async sql => { asked.push(sql); return [] })
  for (const search of ["?before=1%20OR%201=1", "?item=1;DROP", "?item=-5", "?before=99999999999", "?before=2147483648", "?side=both", "?side=constructor"]) {
    assert.equal((await ask(search)).status, 400, search)
  }
  assert.deepEqual(asked, [])
})

test("a database that is away is said to be away", async t => {
  const ask = await service(t, async () => { throw new Error("Game receipt verification is unavailable") })
  const answer = await ask()
  assert.equal(answer.status, 503)
  assert.equal(answer.value.error, "The item history is unavailable")
})

test("asking over and over is refused for a while", async t => {
  const ask = await service(t, async () => [])
  const answers = []
  for (let turn = 0; turn < 25; turn++) answers.push((await ask()).status)
  assert.equal(answers.filter(status => status === 200).length, 20)
  assert.equal(answers.at(-1), 429)
})
