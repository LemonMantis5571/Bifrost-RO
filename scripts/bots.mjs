// Bot players for a running Bifrost host (see server/bots.mjs).
//
//   npm start -- --bots 8          the host starts them with itself
//   npm run bots -- --count 8      adds them to a host that is already running
//
// They join through the host's bridge with its invite, read from the environment (BIFROST_URL and
// BIFROST_TOKEN, which `npm start` sets) or from .bifrost/host.json, which a running host writes.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { runBots } from "../server/bots.mjs"
import { openMapCache } from "../server/mapcache.mjs"

const root = path.resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const log = message => console.log(`[bots] ${message}`)

async function main() {
  const count = Number(flag("--count") ?? process.env.BIFROST_BOTS ?? 6)
  if (!Number.isInteger(count) || count < 1 || count > 500) throw new Error("Give a number of bots from 1 to 500: --count 500")
  let url = process.env.BIFROST_URL
  let token = process.env.BIFROST_TOKEN
  if (!url || !token) {
    const host = JSON.parse(await readFile(path.join(root, ".bifrost", "host.json"), "utf8").catch(() => "null"))
    if (!host) throw new Error("No Bifrost host is running. Start one with npm start, or with npm start -- --bots 8.")
    ;({ url, token } = host)
  }
  const rathena = path.join(root, ".bifrost", "rathena")
  const mapCache = await openMapCache(["db/import/map_cache.dat", "db/pre-re/map_cache.dat", "db/map_cache.dat"].map(file => path.join(rathena, file)))
  const crew = await runBots({ url, token, count, root, log, cells: name => mapCache.cells(name) })

  const stop = () => {
    crew.stop()
    log("The bots have signed out.")
    setTimeout(() => process.exit(0), 300)
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  // Started by the host: leave with it, even when it did not get the chance to say so.
  const parent = Number(process.env.BIFROST_PARENT)
  if (parent) {
    setInterval(() => {
      try {
        process.kill(parent, 0)
      } catch {
        stop()
      }
    }, 3000).unref()
  }
}

main().catch(error => {
  console.error(`[bots] ${error.message}`)
  process.exitCode = 1
})
