// The Field Journal's requests to the host (client/world-api.mjs): what the host is sent, and what a player is told
// when it says no. world.test.mjs has who is let in by the ticket.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createWorldClient } from "../world-api.mjs"

const answering = (value, { ok = true, status = 200 } = {}) => {
  const sent = []
  const client = createWorldClient("invite", { fetcher: async (url, options) => { sent.push({ url, ...options }); return { ok, status, json: async () => value } } })
  return { client, sent }
}

test("a command goes as JSON in the body, and the ticket only in its header, never in the address", async () => {
  const { client, sent } = answering({ id: 7 })
  client.authenticate("secret-ticket")
  assert.deepEqual(await client.request("companions", { bot: "botmira", action: "order", order: "follow" }), { id: 7 })
  await client.request("commands/7")
  assert.deepEqual(JSON.parse(sent[0].body), { bot: "botmira", action: "order", order: "follow" })
  assert.deepEqual([sent[1].method, sent[1].body], ["GET", undefined], "a question carries no body")
  assert.deepEqual(sent.map(request => request.url), ["/world/invite/companions", "/world/invite/commands/7"])
  for (const { url, body = "", headers } of sent) {
    assert.ok(!`${url}${body}`.includes("secret-ticket"))
    assert.equal(headers.Authorization, "Bearer secret-ticket")
  }
})

test("a request the host refuses fails with the host's own reason, or with its status when it gives none", async () => {
  const refused = answering({ error: "This companion belongs to somebody else" }, { ok: false, status: 403 })
  await assert.rejects(refused.client.request("companions", {}), { message: "This companion belongs to somebody else" })
  const silent = answering({}, { ok: false, status: 503 })
  await assert.rejects(silent.client.request("news"), /503/)
})
