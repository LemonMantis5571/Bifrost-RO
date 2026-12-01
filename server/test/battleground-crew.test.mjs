// The battleground bots' crew follows the host's saved settings, which the admin page and the Battlegrounds window
// both write, and a new gear tier waits until the crew leaves by itself, when no bot is in a match.
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { createAdminBackend, readSavedRates, saveRates } from "../admin.mjs"
import { createBattlegroundCrew } from "../battleground-crew.mjs"

// A host with the bots on in `tier`, whose crews are stand-ins for scripts/bots.mjs: they keep what the host tells
// them, and leave when the test says the last match has ended.
async function host(t, tier = "standard") {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-bg-crew-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const crews = []
  const crew = createBattlegroundCrew({
    root,
    start: wearing => {
      const child = Object.assign(new EventEmitter(), {
        wearing, told: [], killed: false,
        send(message, done) { this.told.push(message); done() },
        kill() { this.killed = true; this.emit("exit", null) },
      })
      crews.push(child)
      return child
    },
  })
  crew.sync(await saveRates(root, { ...(await readSavedRates(root)), battlegroundBots: true, battlegroundTier: tier }))
  const savedTier = async () => JSON.parse(await readFile(path.join(root, ".bifrost", "admin-rates.json"), "utf8")).battlegroundTier
  return { root, crew, crews, savedTier }
}

async function until(check) {
  for (let tries = 0; tries < 400 && !check(); tries++) await new Promise(resolve => setTimeout(resolve, 5))
  assert.ok(check(), "it never happened")
}

test("a new tier is saved at once and pending until the crew leaves; the next crew wears it", async t => {
  const { crew, crews, savedTier } = await host(t)
  assert.deepEqual(crews.map(child => child.wearing), ["standard"])
  assert.deepEqual(await crew.state(), { bots: true, tier: "standard" })

  assert.deepEqual(await crew.choose("bis"), { bots: true, tier: "standard", pending: "bis" })
  assert.equal(await savedTier(), "bis")
  assert.deepEqual(crews[0].told, [{ tier: "bis" }])
  assert.equal(crews[0].killed, false, "a match may be on: the crew is not stopped from outside")
  assert.deepEqual(await crew.state(), { bots: true, tier: "standard", pending: "bis" })

  // The last match ends and the crew signs out by itself (scripts/bots.mjs).
  crews[0].emit("exit", 0)
  await until(() => crews.length === 2)
  assert.deepEqual(crews.map(child => child.wearing), ["standard", "bis"])
  assert.deepEqual(await crew.state(), { bots: true, tier: "bis" })
})

test("picking the tier the bots wear calls off a change that was waiting", async t => {
  const { crew, crews, savedTier } = await host(t)
  assert.deepEqual(await crew.choose("budget"), { bots: true, tier: "standard", pending: "budget" })
  assert.deepEqual(await crew.choose("standard"), { bots: true, tier: "standard" })
  assert.equal(await savedTier(), "standard")
  assert.deepEqual(crews[0].told, [{ tier: "budget" }, { tier: "standard" }])
})

test("a tier the admin page saves is the same pending change the game window shows", async t => {
  const { root, crew, crews } = await host(t)
  const admin = createAdminBackend({ root, onSettings: crew.sync })
  const { rates } = await admin.updateRates({ ...(await readSavedRates(root)), battlegroundTier: "budget", apply: false })
  assert.equal(rates.battlegroundTier, "budget")
  assert.deepEqual(await crew.state(), { bots: true, tier: "standard", pending: "budget" })
  assert.deepEqual(crews[0].told, [{ tier: "budget" }])
})

test("the host turning the bots off stops them at once, and then the window changes nothing", async t => {
  const { root, crew, crews, savedTier } = await host(t)
  crew.sync(await saveRates(root, { ...(await readSavedRates(root)), battlegroundBots: false }))
  assert.equal(crews[0].killed, true)
  assert.deepEqual(await crew.choose("bis"), { bots: false, tier: "standard" })
  assert.equal(await savedTier(), "standard")
  assert.equal(crews.length, 1)
})

test("a crew that fails in its own tier starts again only when the settings next change", async t => {
  const { root, crew, crews } = await host(t)
  crews[0].emit("exit", 1)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(crews.length, 1)
  assert.deepEqual(await crew.state(), { bots: true, tier: "standard" })
  crew.sync(await readSavedRates(root))
  assert.deepEqual(crews.map(child => child.wearing), ["standard", "standard"])
})
