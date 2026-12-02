// Asset downloads recover from transient tunnel failures while retaining real missing-file results.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Assets } from "../assets.mjs"

test("concurrent sprite requests share retries after a tunnel failure", async t => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    return calls === 1 ? new Response("busy", { status: 503 }) : new Response(new Uint8Array([83, 80]))
  })
  const assets = new Assets("invite")
  const [a, b] = await Promise.all([assets.bytes("data/body.spr"), assets.bytes("data/body.spr")])
  assert.deepEqual(a, new Uint8Array([83, 80]))
  assert.equal(a, b)
  assert.equal(calls, 2)
})

test("a missing file is cached without retrying, and an invalid invite is refused immediately", async t => {
  const fetcher = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }))
  const assets = new Assets("invite")
  assert.equal(await assets.bytes("data/missing.spr"), undefined)
  assert.equal(await assets.bytes("data/missing.spr"), undefined)
  assert.equal(fetcher.mock.callCount(), 1)
  fetcher.mock.mockImplementation(async () => new Response(null, { status: 403 }))
  await assert.rejects(assets.bytes("data/private.spr"), /403/)
  assert.equal(fetcher.mock.callCount(), 2)
})

test("a broken response body is downloaded again and exhausted failures leave the cache", async t => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    if (calls <= 3) return { ok: true, arrayBuffer: async () => { throw new TypeError("connection closed") } }
    return new Response(new Uint8Array([1, 2]))
  })
  const assets = new Assets("invite")
  await assert.rejects(assets.bytes("data/map.gnd"), /connection closed/)
  assert.equal(calls, 3)
  assert.deepEqual(await assets.bytes("data/map.gnd"), new Uint8Array([1, 2]))
})

test("decoded images can recover after their underlying request failed", async t => {
  let calls = 0
  t.mock.method(globalThis, "fetch", async () => {
    calls++
    if (calls <= 3) throw new TypeError("offline")
    return new Response(null, { status: 404 })
  })
  const assets = new Assets("invite")
  await assert.rejects(assets.image("data/texture/test.bmp"), /offline/)
  assert.equal(await assets.image("data/texture/test.bmp"), undefined)
  assert.equal(calls, 4)
})
