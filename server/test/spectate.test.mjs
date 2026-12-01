// Spectator links (Bifrost's own): the camera script's answers, whom an unguided camera keeps in view, and the
// hub's refusals before any camera is signed in.
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { createSpectateHub, parseArenas, pickSubject, spectatorArenas } from "../spectate.mjs"

test("the camera script's arena counts are read, and anything else is not", () => {
  assert.deepEqual(parseArenas("bifrost:spectate arenas bat_c01=10,bat_a01=0,bat_b01=-1"), { bat_c01: 10, bat_a01: 0, bat_b01: 0 })
  assert.deepEqual(parseArenas("bifrost:spectate arenas prontera=4,bat_c02=2"), { bat_c02: 2 })
  assert.equal(parseArenas("bifrost:spectate gone Galen"), undefined)
  assert.equal(parseArenas("Welcome!"), undefined)
  assert.ok(spectatorArenas.includes("bat_room"))
})

test("an unguided camera keeps the nearest living fighter of a team in view", () => {
  const units = new Map([
    [1, { id: 1, kind: 0, position: { x: 10, y: 10 } }],
    [2, { id: 2, kind: 0, position: { x: 50, y: 50 } }],
    [3, { id: 3, kind: 0, position: { x: 12, y: 12 }, dead: true }],
    [4, { id: 4, kind: 5, position: { x: 11, y: 11 } }],
    [5, { id: 5, kind: 0, position: { x: 49, y: 49 } }],
  ])
  const camps = new Map([[2, 7], [3, 8], [4, 8], [5, 8]])
  // 1 has no team (a camera or a passer-by), 3 is dead, 4 is a monster: 5 is nearest of the rest.
  assert.equal(pickSubject(units, camps, { x: 12, y: 12 }).id, 5)
  assert.equal(pickSubject(new Map(), camps, { x: 0, y: 0 }), undefined)
})

test("the hub answers nothing until the bridge is up, and orders for unknown viewers are refused", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-spectate-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const hub = createSpectateHub({ root })
  t.after(() => hub.close())
  const reply = () => {
    const response = { status: 0, body: "", writeHead(status) { this.status = status }, end(text = "") { this.body += text } }
    return response
  }
  const request = (method, body) => Object.assign((async function* () { if (body) yield body })(), { method, on() {} })

  const early = reply()
  await hub.handle(request("GET"), early, "stream", new URL("http://x/watch/t/stream"))
  assert.equal(early.status, 503)

  const stranger = reply()
  await hub.handle(request("POST", JSON.stringify({ viewer: "nobody", arena: "bat_c01" })), stranger, "control", new URL("http://x/"))
  assert.equal(stranger.status, 404)

  const unknown = reply()
  await hub.handle(request("GET"), unknown, "elsewhere", new URL("http://x/"))
  assert.equal(unknown.status, 404)
  assert.equal(hub.watching, 0)
})
