// npm run invite: prints the links of the Bifrost running from this folder again, for a host whose launch window
// scrolled them away. They come from .bifrost/host.json, which the launcher writes while it runs (scripts/host.mjs).
// When Bifrost is not running it says what to do, and tells apart the case where only the game server's containers
// run, which is what `docker compose up` alone leaves: a game server and no link (server/launcher.mjs inviteReport).
import { spawnSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { inviteReport } from "../server/launcher.mjs"

const root = path.resolve(import.meta.dirname, "..")

async function readHost() {
  try {
    return JSON.parse(await readFile(path.join(root, ".bifrost", "host.json"), "utf8"))
  } catch {
    return undefined
  }
}

// A host.json left behind by a launcher that was killed names a bridge that no longer answers.
async function answers(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) })
    return true
  } catch {
    return false
  }
}

const host = await readHost()
const running = Boolean(host?.url && host?.invite) && (await answers(host.url))
const listed = running ? undefined : spawnSync("docker", ["compose", "ps", "--status", "running", "--quiet", "game"], { cwd: root, encoding: "utf8" })
const gameServerUp = Boolean(listed && listed.status === 0 && listed.stdout.trim())
const report = inviteReport({ host, running, gameServerUp })
console.log(report.text)
process.exitCode = report.ok ? 0 : 1
