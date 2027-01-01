// Account preferences live on the host so a temporary tunnel hostname cannot erase them. A native
// NPC binds a short-lived capability to the signed-in account; HTTP never trusts a supplied account ID.
import { randomBytes } from "node:crypto"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { runSql } from "./docker.mjs"
import { readSettings, writeWhole } from "./files.mjs"

export const preferenceKey = key => /^(?:bifrost\.(?:keys|display|sound|toggles|macros|emblems|menu|chat|questTracker|homunculus\.ai|mercenary\.ai|gearSets\.\d{1,10}|storage\.order|skillbar(?:\.original|\.rows)?|window\.[a-zA-Z0-9_-]+|quests\.shown\..{1,40}))$/.test(key)
export function validatePreferences(values) {
  if (!values || Array.isArray(values) || typeof values !== "object") throw new Error("Invalid preferences")
  const entries = Object.entries(values)
  if (entries.length > 128 || entries.some(([key, value]) => !preferenceKey(key) || typeof value !== "string" || value.length > 12000)
    || Buffer.byteLength(JSON.stringify(values)) > 65536) throw new Error("Invalid preferences")
  return Object.fromEntries(entries)
}

/**
 * Answers who claimed a ticket. Every question asked while the database is busy goes into the next query together,
 * with a short rest between two, so however many players arrive at once there is one `docker` running and not one
 * for each request. `query` takes SQL and resolves to rows of tab-separated text.
 */
export function createAccountLookup({ query, rest = 250, most = 500 }) {
  let asked = new Map()
  let running = false
  async function run() {
    running = true
    while (asked.size) {
      const batch = [...asked].slice(0, most)
      for (const [ticket] of batch) asked.delete(ticket)
      try {
        const rows = await query(`SELECT ticket,account_id,character_id FROM bifrost_preference_sessions WHERE ticket IN (${batch.map(([ticket]) => `'${ticket}'`).join(",")}) AND claimed_at > DATE_SUB(NOW(), INTERVAL 1 DAY);`)
        const claims = new Map(rows.split(/\r?\n/).filter(Boolean).map(row => {
          const [ticket, accountId, characterId] = row.split("\t")
          return [ticket, { accountId: Number(accountId), characterId: Number(characterId) }]
        }))
        for (const [ticket, question] of batch) question.resolve(claims.get(ticket))
      } catch (error) {
        for (const [, question] of batch) question.reject(error)
      }
      await new Promise(resolve => setTimeout(resolve, rest))
    }
    running = false
  }
  return ticket => {
    let question = asked.get(ticket)
    if (!question) {
      question = {}
      question.answer = new Promise((resolve, reject) => Object.assign(question, { resolve, reject }))
      asked.set(ticket, question)
      if (!running) run()
    }
    return question.answer
  }
}

export function createPlayerPreferences({
  root, now = Date.now, warn = message => console.warn(message),
  lookup = createAccountLookup({ query: sql => runSql(sql, { cwd: root, flags: ["-N", "-B"], timeout: 10_000 }) }),
}) {
  const tickets = new Map()
  const folder = path.join(root, ".bifrost", "player-preferences")
  const duration = 24 * 60 * 60 * 1000
  // The game claims a ticket within seconds (createPreferenceSync in client/preferences.mjs asks again for a minute
  // and then takes a new one), so one nobody claims is dropped soon. When there is no room left, the oldest of those
  // makes place: asking for tickets without playing must not keep players from theirs.
  const unclaimed = 5 * 60 * 1000
  const maxTickets = 4096
  const writes = new Map()
  const fail = (status, message) => Object.assign(new Error(message), { status })
  function issue() {
    for (const [ticket, session] of tickets) if (session.expires <= now()) tickets.delete(ticket)
    if (tickets.size >= maxTickets) {
      const oldest = [...tickets].find(([, session]) => !session.accountId)
      if (!oldest) throw fail(429, "Too many preference sessions")
      tickets.delete(oldest[0])
    }
    const ticket = randomBytes(32).toString("hex")
    tickets.set(ticket, { expires: now() + unclaimed, until: now() + duration })
    return ticket
  }
  async function account(ticket) {
    const session = tickets.get(ticket)
    if (!session || session.expires <= now()) throw fail(401, "Preference session expired")
    if (!session.accountId) {
      const identity = await lookup(ticket)
      const id = typeof identity === "number" ? identity : identity?.accountId
      if (!Number.isSafeInteger(id) || id <= 0) throw fail(425, "Waiting for game account verification")
      session.accountId = id
      session.expires = session.until
      session.characterId = identity?.characterId ?? 0
    }
    return session.accountId
  }
  async function read(ticket) {
    const accountId = await account(ticket)
    const pending = writes.get(accountId)
    if (pending) await pending.catch(() => {})
    // A damaged backup counts as none, so the browser's own copy is saved in its place. Refused, it would keep the
    // player from their settings for good: the client saves only after it has read.
    const values = await readSettings(path.join(folder, `${accountId}.json`), { check: validatePreferences, warn }) ?? null
    return { accountId, values }
  }
  async function save(ticket, values) {
    const accountId = await account(ticket)
    const data = JSON.stringify(validatePreferences(values))
    const previous = writes.get(accountId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      await writeWhole(path.join(folder, `${accountId}.json`), data)
    })
    writes.set(accountId, next)
    try { await next } finally { if (writes.get(accountId) === next) writes.delete(accountId) }
  }
  return {
    issue, read, save,
    async verify(ticket) { const accountId = await account(ticket); return { accountId, characterId: tickets.get(ticket).characterId } },
    async handle(request, response, suffix) {
      const reply = (status, data) => {
        response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        response.end(JSON.stringify(data))
      }
      try {
        if (suffix === "session" && request.method === "POST") return reply(200, { ticket: issue() })
        if (suffix !== "profile" || !["GET", "PUT"].includes(request.method)) return reply(404, { error: "Not found" })
        const ticket = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? "")?.[1]
        if (!ticket) throw fail(401, "Invalid preference session")
        if (request.method === "GET") return reply(200, await read(ticket))
        await account(ticket)
        const chunks = []
        let size = 0
        for await (const chunk of request) {
          size += chunk.length
          if (size > 65536) throw fail(413, "Preferences too large")
          chunks.push(Buffer.from(chunk))
        }
        let values
        try { values = validatePreferences(JSON.parse(Buffer.concat(chunks).toString("utf8"))) } catch { throw fail(400, "Invalid preferences") }
        await save(ticket, values)
        reply(200, { saved: true })
      } catch (error) { reply(error.status ?? 503, { error: error.status ? error.message : "Preferences temporarily unavailable" }) }
    },
  }
}
