// Account preferences live on the host so a temporary tunnel hostname cannot erase them. A native
// NPC binds a short-lived capability to the signed-in account; HTTP never trusts a supplied account ID.
import { randomBytes } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { spawn } from "node:child_process"

export const preferenceKey = key => /^(?:bifrost\.(?:keys|display|sound|toggles|macros|emblems|menu|questTracker|storage\.order|skillbar(?:\.original|\.rows)?|window\.[a-zA-Z0-9_-]+|quests\.shown\..{1,40}))$/.test(key)
export function validatePreferences(values) {
  if (!values || Array.isArray(values) || typeof values !== "object") throw new Error("Invalid preferences")
  const entries = Object.entries(values)
  if (entries.length > 128 || entries.some(([key, value]) => !preferenceKey(key) || typeof value !== "string" || value.length > 12000)
    || Buffer.byteLength(JSON.stringify(values)) > 65536) throw new Error("Invalid preferences")
  return Object.fromEntries(entries)
}

function lookupAccount(root, ticket) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db", "mariadb", "--user=ragnarok", "-N", "-B", "ragnarok"], { cwd: root, stdio: ["pipe", "pipe", "pipe"], timeout: 10000 })
    let output = ""
    child.stdout.on("data", bytes => { output += bytes })
    child.stderr.resume()
    child.on("error", reject)
    child.on("close", code => code ? reject(new Error("Preference verification unavailable")) : resolve(output.trim() ? (() => { const [accountId, characterId] = output.trim().split(/\s+/).map(Number); return { accountId, characterId } })() : undefined))
    child.stdin.on("error", () => {})
    child.stdin.end(`SELECT account_id,character_id FROM bifrost_preference_sessions WHERE ticket='${ticket}' AND claimed_at > DATE_SUB(NOW(), INTERVAL 1 DAY);`)
  })
}

export function createPlayerPreferences({ root, lookup = ticket => lookupAccount(root, ticket), now = Date.now }) {
  const tickets = new Map()
  const folder = path.join(root, ".bifrost", "player-preferences")
  const duration = 24 * 60 * 60 * 1000
  const writes = new Map()
  const fail = (status, message) => Object.assign(new Error(message), { status })
  function issue() {
    for (const [ticket, session] of tickets) if (session.expires <= now()) tickets.delete(ticket)
    if (tickets.size >= 4096) throw fail(429, "Too many preference sessions")
    const ticket = randomBytes(32).toString("hex")
    tickets.set(ticket, { expires: now() + duration })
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
      session.characterId = identity?.characterId ?? 0
    }
    return session.accountId
  }
  async function read(ticket) {
    const accountId = await account(ticket)
    const pending = writes.get(accountId)
    if (pending) await pending.catch(() => {})
    let values = null
    try { values = validatePreferences(JSON.parse(await readFile(path.join(folder, `${accountId}.json`), "utf8"))) }
    catch (error) { if (error.code !== "ENOENT") throw error }
    return { accountId, values }
  }
  async function save(ticket, values) {
    const accountId = await account(ticket)
    const data = JSON.stringify(validatePreferences(values))
    const previous = writes.get(accountId) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const file = path.join(folder, `${accountId}.json`)
      const temporary = `${file}.${randomBytes(8).toString("hex")}.tmp`
      await writeFile(temporary, data, { mode: 0o600 })
      await rename(temporary, file)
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
