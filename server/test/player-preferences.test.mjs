// Preference backups must follow authenticated accounts across browser origins, without exposing other accounts.
import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createAccountLookup, createPlayerPreferences, validatePreferences } from "../player-preferences.mjs"

test("tickets require a game claim, isolate guests, and survive a host restart as account files", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-preferences-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const claims = new Map()
  const hub = createPlayerPreferences({ root, lookup: async ticket => claims.get(ticket) })
  const host = hub.issue(), guest = hub.issue()
  await assert.rejects(hub.save(host, { "bifrost.keys": "{}" }), { status: 425 })
  claims.set(host, 2000001); claims.set(guest, 2000002)
  await hub.save(host, { "bifrost.keys": '{"slot1":"Q"}', "bifrost.macros": '["Hello 世界"]' })
  assert.equal((await hub.read(guest)).values, null)
  await hub.save(guest, { "bifrost.keys": '{"slot1":"W"}' })
  assert.equal((await hub.read(host)).values["bifrost.keys"], '{"slot1":"Q"}')
  const restarted = createPlayerPreferences({ root, lookup: async () => 2000001 })
  await assert.rejects(restarted.read(host), { status: 401 })
  const renewed = restarted.issue()
  assert.deepEqual(await restarted.read(renewed), await hub.read(host))
})

test("a damaged backup is set aside, so its player can save settings again", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-preferences-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = path.join(root, ".bifrost", "player-preferences")
  await mkdir(folder, { recursive: true })
  const said = []
  const hub = createPlayerPreferences({ root, lookup: async () => 77, warn: text => said.push(text) })
  const ticket = hub.issue()
  // Cut short, and whole but holding what no client saves.
  for (const damaged of ['{"bifrost.keys":"{', '{"password":"secret-word"}']) {
    said.length = 0
    await writeFile(path.join(folder, "77.json"), damaged)
    assert.deepEqual(await hub.read(ticket), { accountId: 77, values: null })
    assert.equal(said.length, 1)
    assert.ok(!said[0].includes("secret-word"))
    const [kept] = await readdir(folder)
    assert.match(kept, /^77\.json\.damaged-/)
    assert.equal(await readFile(path.join(folder, kept), "utf8"), damaged)
    await hub.save(ticket, { "bifrost.keys": "{}" })
    assert.deepEqual((await hub.read(ticket)).values, { "bifrost.keys": "{}" })
    await rm(path.join(folder, kept))
  }
})

test("backup validation excludes credentials, arbitrary keys, oversized values and expired tickets", async () => {
  for (const value of [null, [], { "bifrost.invite": "secret" }, { accountId: "1" }, { "__proto__": null, password: "secret" }, { "bifrost.keys": {} }, { "bifrost.macros": "x".repeat(12001) }]) {
    assert.throws(() => validatePreferences(value))
  }
  let clock = 0
  const hub = createPlayerPreferences({ root: "/unused", lookup: async () => 1, now: () => clock })
  const ticket = hub.issue(), idle = hub.issue()
  await hub.verify(ticket)
  clock = 5 * 60 * 1000 + 1
  await assert.rejects(hub.verify(idle), { status: 401 }, "a ticket nobody claimed ends soon")
  await hub.verify(ticket)
  clock = 86400001
  await assert.rejects(hub.read(ticket), { status: 401 })
  await assert.rejects(hub.read("../1"), { status: 401 })
})

test("however often tickets are asked about, one query runs at a time", async () => {
  let running = 0, most = 0
  const queries = []
  const lookup = createAccountLookup({ rest: 1, query: async sql => {
    queries.push(sql)
    most = Math.max(most, ++running)
    await new Promise(resolve => setTimeout(resolve, 5))
    running--
    return `${"b".repeat(64)}\t2000002\t150002\n`
  } })
  const claimed = "b".repeat(64), other = "c".repeat(64)
  const answers = await Promise.all([...Array(1000).fill(claimed), ...Array(1000).fill(other)].map(ticket => lookup(ticket)))
  assert.deepEqual(answers[0], { accountId: 2000002, characterId: 150002 })
  assert.equal(answers.at(-1), undefined)
  assert.equal(most, 1)
  assert.ok(queries.length <= 3, `${queries.length} queries`)
  await assert.rejects(createAccountLookup({ rest: 1, query: async () => { throw new Error("down") } })(claimed), /down/)
})

test("asking for tickets without playing does not keep players from theirs", async () => {
  const hub = createPlayerPreferences({ root: "/unused", lookup: async () => 1 })
  const playing = hub.issue()
  await hub.verify(playing)
  for (let i = 0; i < 5000; i++) hub.issue()
  await hub.verify(hub.issue())
  await hub.verify(playing)
})

test("HTTP ignores supplied account IDs and preserves Unicode split across request chunks", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-preference-http-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const hub = createPlayerPreferences({ root, lookup: async () => 77 })
  const ticket = hub.issue()
  const reply = () => ({ status: 0, body: "", writeHead(status) { this.status = status }, end(body) { this.body = JSON.parse(body) } })
  const bytes = Buffer.from(JSON.stringify({ "bifrost.macros": "Hello 世界" }))
  const cut = bytes.indexOf(Buffer.from("世")) + 1
  const request = Object.assign((async function* () { yield bytes.subarray(0, cut); yield bytes.subarray(cut) })(), { method: "PUT", headers: { authorization: `Bearer ${ticket}` } })
  const response = reply()
  await hub.handle(request, response, "profile")
  assert.equal(response.status, 200)
  assert.equal((await hub.read(ticket)).values["bifrost.macros"], "Hello 世界")
  const denied = reply()
  await hub.handle({ method: "GET", headers: { accountId: "77" } }, denied, "profile")
  assert.equal(denied.status, 401)
})
