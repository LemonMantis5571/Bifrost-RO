// Preference backups must follow authenticated accounts across browser origins, without exposing other accounts.
import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createPlayerPreferences, validatePreferences } from "../player-preferences.mjs"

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

test("backup validation excludes credentials, arbitrary keys, oversized values and expired tickets", async () => {
  for (const value of [null, [], { "bifrost.invite": "secret" }, { accountId: "1" }, { "__proto__": null, password: "secret" }, { "bifrost.keys": {} }, { "bifrost.macros": "x".repeat(12001) }]) {
    assert.throws(() => validatePreferences(value))
  }
  let clock = 0
  const hub = createPlayerPreferences({ root: "/unused", lookup: async () => 1, now: () => clock })
  const ticket = hub.issue()
  clock = 86400001
  await assert.rejects(hub.read(ticket), { status: 401 })
  await assert.rejects(hub.read("../1"), { status: 401 })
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
