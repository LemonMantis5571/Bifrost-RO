// Optional LLM-backed conversational replies for Bifrost bot players (Ollama or any OpenAI-compatible API).
// Strictly opt-in via Admin settings, rate-limited so crowds of bots never overload a local model, and always
// falls back silently to scripted dialogue (social.mjs) when disabled, offline, or slow.

/** @type {Readonly<{ enabled: boolean, endpoint: string, model: string, apiKey: string }>} */
export const defaultLlmConfig = Object.freeze({
  enabled: false,
  endpoint: "http://127.0.0.1:11434/v1/chat/completions",
  model: "llama3.2",
  apiKey: "",
})

/** Strips thinking tags, markdown, quotes and newlines so a reply fits cleanly in one RO chat bubble. */
export function sanitizeReply(raw, maxLen = 115) {
  if (!raw || typeof raw !== "string") return undefined
  let line = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(/[*_`~]/g, "")
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  // Drop accidental wrapping quotes and "BotName: ..." prefixes.
  line = line.replace(/^["']+|["']+$/g, "").trim()
  line = line.replace(/^[A-Za-z0-9_ ]{2,20}:\s+/, "").replace(/^["']+|["']+$/g, "").trim()
  if (!line) return undefined
  if (line.length > maxLen) {
    const cut = line.slice(0, maxLen)
    const lastSpace = cut.lastIndexOf(" ")
    line = (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:!?-]+$/, "") + "..."
  }
  return line || undefined
}

/** Builds a compact, Pre-Renewal in-character system prompt using live game state. */
export function buildBotSystemPrompt({ name, job, level, map, channel, role, inParty, inBattleground, summary }) {
  const details = [
    `You are ${name}, a Lv.${level ?? 85} ${job || "Adventurer"} playing Pre-Renewal Ragnarok Online.`,
    map ? `Current map: ${map}.` : "",
    inBattleground ? "You are currently fighting in a Battleground match." : inParty ? "You are currently in a party with this player." : role ? `Your usual activity: ${role}.` : "",
    summary ? `Recent context: ${summary}.` : "",
    `Channel: ${channel || "whisper"}.`,
    "Reply in ONE short, casual MMO player message (under 18 words, plain English, no markdown, no roleplay asterisks, no quotes). Stay grounded in Pre-Renewal Ragnarok Online.",
  ].filter(Boolean)
  return details.join(" ")
}

/**
 * Rate-limited LLM responder shared across all bots in a host process.
 * Supports OpenAI-compatible `/v1/chat/completions` and native Ollama `/api/chat`.
 *
 * The cooldowns alone let one guest who whispers to bot after bot keep up 40 requests a minute all day, which a paid
 * API key pays for. So each speaker waits `speakerCooldownMs` whichever bot they ask, about as long as a player takes
 * to read a reply and type the next line, and `dailyLimit` requests is the most in 24 hours, however many ask.
 */
export function createLlmResponder({
  getConfig = () => defaultLlmConfig,
  fetchImpl = globalThis.fetch,
  maxConcurrent = 2,
  botCooldownMs = 6000,
  globalCooldownMs = 1500,
  speakerCooldownMs = 5000,
  dailyLimit = 2000,
  timeoutMs = 7000,
  log = (..._) => {},
} = {}) {
  let active = 0
  let lastGlobalAt = 0
  const lastBotAt = new Map()
  const lastSpeakerAt = new Map()
  // The 24 hours being counted, from the first request in them.
  let day = { since: -Infinity, asked: 0 }
  const history = new Map() // `${botName}:${speaker}` -> [{ role, content }]

  function rememberTurn(key, userText, assistantText) {
    const turns = history.get(key) ?? []
    turns.push({ role: "user", content: userText }, { role: "assistant", content: assistantText })
    if (turns.length > 8) turns.splice(0, turns.length - 8)
    history.set(key, turns)
    if (history.size > 60) history.delete(history.keys().next().value)
  }

  async function ask({ bot, speaker, text, channel = "whisper", now = Date.now(), bypassLimits = false }) {
    const cfg = { ...defaultLlmConfig, ...(getConfig?.() ?? {}) }
    if (!bypassLimits && !cfg.enabled) return undefined
    if (!cfg.endpoint || !cfg.model || typeof fetchImpl !== "function") return undefined
    const cleanText = String(text ?? "").trim()
    if (!cleanText) return undefined

    if (!bypassLimits) {
      if (active >= maxConcurrent) return undefined
      if (now - lastGlobalAt < globalCooldownMs) return undefined
      if (now - (lastBotAt.get(bot.name) ?? 0) < botCooldownMs) return undefined
      if (now - (lastSpeakerAt.get(speaker) ?? 0) < speakerCooldownMs) return undefined
      if (now - day.since >= 24 * 3600000) day = { since: now, asked: 0 }
      if (day.asked >= dailyLimit) return undefined
      if (++day.asked === dailyLimit) log(`The bots have asked the language model ${dailyLimit} times in a day, the most they may. They answer with scripted lines until the day is over.`)
      lastGlobalAt = now
      lastBotAt.set(bot.name, now)
      // Only speakers still waiting need to be kept.
      for (const [name, at] of lastSpeakerAt) if (now - at >= speakerCooldownMs) lastSpeakerAt.delete(name)
      lastSpeakerAt.set(speaker, now)
    }

    const key = `${bot.name}:${speaker || "player"}`
    const prev = bypassLimits ? [] : (history.get(key) ?? [])
    const messages = [
      { role: "system", content: buildBotSystemPrompt({ ...bot, channel }) },
      ...prev,
      { role: "user", content: `${speaker || "Player"}: ${cleanText}` },
    ]
    const isOllamaNative = /\/api\/chat\/?$/i.test(cfg.endpoint)
    const headers = { "Content-Type": "application/json" }
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
    const body = isOllamaNative
      ? { model: cfg.model, messages, stream: false, options: { temperature: 0.8, num_predict: 64 } }
      : { model: cfg.model, messages, temperature: 0.8, max_tokens: 64 }

    active++
    try {
      const response = await fetchImpl(cfg.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) {
        if (bypassLimits) throw new Error(`LLM endpoint returned HTTP ${response.status}.`)
        return undefined
      }
      const data = await response.json()
      const raw = data?.choices?.[0]?.message?.content ?? data?.message?.content ?? ""
      const reply = sanitizeReply(raw)
      if (reply && !bypassLimits) rememberTurn(key, `${speaker || "Player"}: ${cleanText}`, reply)
      return reply
    } catch (error) {
      if (bypassLimits) throw error
      return undefined
    } finally {
      active = Math.max(0, active - 1)
    }
  }

  return { ask }
}
