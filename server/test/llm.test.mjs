// Tests for optional LLM-backed bot player dialogue, rate limiting, Ollama/OpenAI formats, and Admin testing.
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { buildBotSystemPrompt, createLlmResponder, sanitizeReply } from "../bots/llm.mjs"
import { createAdminBackend, defaultRates, settingsRequireRestart } from "../admin.mjs"

test("sanitizeReply cleans thinking blocks, markdown, quotes, and long output", () => {
  assert.equal(sanitizeReply("<think>hmm</think> \"Aldric: **Sure**, let's go!\nNext line\""), "Sure, let's go! Next line")
  const long = sanitizeReply("word ".repeat(40))
  assert.ok(long.length <= 118 && long.endsWith("..."))
  assert.equal(sanitizeReply("   "), undefined)
})

test("createLlmResponder handles OpenAI-compatible and native Ollama endpoints, rate limits, and falls back safely", async () => {
  const seen = []
  const fakeFetch = async (url, init) => {
    seen.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    const isOllama = url.endsWith("/api/chat")
    return {
      ok: true,
      async json() {
        return isOllama
          ? { message: { content: "Meet you by the Prontera fountain!" } }
          : { choices: [{ message: { content: "On my way to Geffen now." } }] }
      },
    }
  }

  let cfg = { enabled: false, endpoint: "http://127.0.0.1:11434/v1/chat/completions", model: "llama3.2", apiKey: "secret" }
  const responder = createLlmResponder({ getConfig: () => cfg, fetchImpl: fakeFetch, botCooldownMs: 5000, globalCooldownMs: 1000 })

  // Disabled -> returns undefined without calling fetch.
  assert.equal(await responder.ask({ bot: { name: "Aldric", job: "Lord Knight" }, speaker: "Hero", text: "hi", now: 10000 }), undefined)
  assert.equal(seen.length, 0)

  // Enabled OpenAI-compatible request.
  cfg.enabled = true
  const r1 = await responder.ask({ bot: { name: "Aldric", job: "Lord Knight", map: "prontera" }, speaker: "Hero", text: "Where are you?", now: 10000 })
  assert.equal(r1, "On my way to Geffen now.")
  assert.equal(seen[0].headers.Authorization, "Bearer secret")
  assert.match(buildBotSystemPrompt({ name: "Aldric", job: "Lord Knight", map: "bat_c01", inBattleground: true }), /Battleground/)

  // Per-bot cooldown suppresses immediate second call.
  assert.equal(await responder.ask({ bot: { name: "Aldric", job: "Lord Knight" }, speaker: "Hero", text: "Again?", now: 12000 }), undefined)

  // Native Ollama endpoint format works once cooldown passes.
  cfg = { enabled: true, endpoint: "http://127.0.0.1:11434/api/chat", model: "qwen2.5:7b", apiKey: "" }
  const r2 = await responder.ask({ bot: { name: "Aldric", job: "Lord Knight" }, speaker: "Hero", text: "Ready?", now: 20000 })
  assert.equal(r2, "Meet you by the Prontera fountain!")
  assert.equal(seen[1].body.stream, false)
})

test("Admin LLM settings apply live without restarting and testLlmChat returns a live reply", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-llm-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  assert.equal(settingsRequireRestart(defaultRates, { ...defaultRates, llmEnabled: true, llmModel: "qwen2.5:7b" }), false)

  const backend = createAdminBackend({ root, queryDb: () => [], writeGameConfig: () => {}, restartGame: () => {} })
  const res = await backend.testLlmChat(
    { llmEndpoint: "http://127.0.0.1:11434/v1/chat/completions", llmModel: "llama3.2" },
    async () => ({ ok: true, async json() { return { choices: [{ message: { content: "Count me in for ET!" } }] } } }),
  )
  assert.deepEqual(res, { ok: true, reply: "Count me in for ET!" })
})

test("one guest cannot keep the language model busy: a wait per speaker, and a cap for the day", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000000 })
  const logged = []
  let asked = 0
  const llm = createLlmResponder({
    getConfig: () => ({ enabled: true, endpoint: "http://127.0.0.1:9/v1/chat/completions", model: "test", apiKey: "" }),
    fetchImpl: async () => {
      asked++
      return { ok: true, json: async () => ({ choices: [{ message: { content: "Hello there!" } }] }) }
    },
    globalCooldownMs: 0, botCooldownMs: 0, dailyLimit: 3, log: line => logged.push(line),
  })
  const ask = (bot, speaker, extra) => llm.ask({ bot: { name: bot, job: "Priest", level: 90, map: "prontera" }, speaker, text: "hi", channel: "whisper", ...extra })
  assert.equal(await ask("Mira", "Guest"), "Hello there!")
  assert.equal(await ask("Bjorn", "Guest"), undefined, "another bot does not give the same guest another turn")
  assert.equal(await ask("Bjorn", "Friend"), "Hello there!", "someone else is not held up")
  t.mock.timers.tick(5000)
  assert.equal(await ask("Bjorn", "Guest"), "Hello there!")
  assert.equal(logged.length, 1, "the host is told once that the day's limit is reached")
  t.mock.timers.tick(60000)
  assert.equal(await ask("Mira", "Guest"), undefined)
  assert.equal(asked, 3)
  assert.equal(await ask("Mira", "admin", { bypassLimits: true }), "Hello there!", "the admin page's test still answers")
  t.mock.timers.tick(24 * 3600000)
  assert.equal(await ask("Mira", "Guest"), "Hello there!")
  assert.equal(logged.length, 1)
})
