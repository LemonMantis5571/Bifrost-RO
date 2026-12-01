// The battleground bots' gear in the Battlegrounds window: what the selector shows for each answer of the host,
// and the requests that ask and choose. The route itself is tested in server/test/web.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { askBotMode, botModeView, chooseBotMode } from "../battleground-mode.mjs"

const token = "0123456789abcdef0123456789abcdef"
const flags = (view, key) => view.options.map(option => option[key])

test("the selector names the host's tiers Noob, Normal and BIS and marks the one the bots wear", () => {
  const view = botModeView({ bots: true, tier: "standard" })
  assert.deepEqual(view.options.map(option => [option.tier, option.name]), [["budget", "Noob"], ["standard", "Normal"], ["bis", "BIS"]])
  assert.deepEqual(flags(view, "chosen"), [false, true, false])
  assert.deepEqual(flags(view, "pending"), [false, false, false])
  assert.equal(view.disabled, false)
  assert.equal(view.note, "+7 gear with Hydra, Thara Frog, Marc and Raydric cards.")
  assert.equal(view.status, "Bots play in Normal gear.")
  assert.equal(view.options[0].note, "+4 gear, no cards.")
})

test("a tier that waits for the bots' matches to end is marked and explained", () => {
  const view = botModeView({ bots: true, tier: "standard", pending: "bis" })
  assert.deepEqual(flags(view, "chosen"), [false, true, false])
  assert.deepEqual(flags(view, "pending"), [false, false, true])
  assert.equal(view.note, "+10 weapons and +9 gear, fully carded.")
  assert.equal(view.status, "Changing to BIS once no bot is in a match.")
})

test("with the host's bots off, or no answer, the selector cannot be used", () => {
  const off = botModeView({ bots: false, tier: "budget" })
  assert.equal(off.disabled, true)
  assert.equal(off.status, "The host has battleground bots turned off.")
  assert.equal(off.note, "")
  assert.deepEqual(flags(off, "chosen"), [true, false, false])
  const unknown = botModeView(undefined)
  assert.equal(unknown.disabled, true)
  assert.equal(unknown.status, "")
  assert.deepEqual(flags(unknown, "chosen"), [false, false, false])
})

test("the window asks with GET and chooses with a POST of the tier; a refusal still says how things stand", async () => {
  const asked = []
  const fetcher = reply => async (url, options) => {
    asked.push({ url, method: options.method ?? "GET", body: options.body })
    if (reply instanceof Error) throw reply
    return { ok: reply.status === 200, status: reply.status, json: async () => reply.body }
  }
  assert.deepEqual(await askBotMode(token, { fetcher: fetcher({ status: 200, body: { bots: true, tier: "bis" } }) }), { bots: true, tier: "bis" })
  assert.deepEqual(await chooseBotMode(token, "budget", { fetcher: fetcher({ status: 409, body: { bots: false, tier: "bis" } }) }), { bots: false, tier: "bis" })
  assert.deepEqual(asked, [
    { url: `/battleground/${token}/mode`, method: "GET", body: undefined },
    { url: `/battleground/${token}/mode`, method: "POST", body: '{"tier":"budget"}' },
  ])
  assert.equal(await askBotMode(token, { fetcher: fetcher({ status: 403 }) }), undefined)
  assert.equal(await chooseBotMode(token, "bis", { fetcher: fetcher(new TypeError("Failed to fetch")) }), undefined)
})
