// Copies the English rAthena databases out of the running (or stopped) game container so the locale
// build can read them as ordinary files. The copy is cached per container image: starting the same
// image again reuses it, rebuilding the image refreshes it.
//
// Layout produced inside `cacheDir`:
//   db/pre-re/*.yml        Pre-Renewal databases (skills, items, mobs, quests, status, ...)
//   db/map_index.txt       map names the server knows
//   conf/msg_conf/*.conf   server message tables
//   conf/maps_athena.conf  maps the server loads
//   db/map_cache.dat       the server's walkable cells for every map (server/mapcache.mjs reads it, with
//                          pre-renewal overrides in db/pre-re/map_cache.dat)
//   npc/warps, npc/pre-re/warps and the two scripts_warps.conf lists: where every map's warp portals are
//                          (locale/warps.mjs reads them for the dots on the client's map)
//   npc/pre-re/mobs and npc/pre-re/scripts_monsters.conf: which monsters live on which map, for the
//                          leveling guide (locale/leveling.mjs)
//   conf/bifrost.json      { storages } how the Compose game server was set up (compose.yml's environment)
import { execFile } from "node:child_process"
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)

const copies = [
  ["/rathena/db/pre-re", "db/pre-re"],
  ["/rathena/db/import/item_db.yml", "db/import/item_db.yml"],
  ["/rathena/db/map_index.txt", "db/map_index.txt"],
  ["/rathena/db/map_cache.dat", "db/map_cache.dat"],
  ["/rathena/conf/msg_conf", "conf/msg_conf"],
  ["/rathena/conf/maps_athena.conf", "conf/maps_athena.conf"],
  ["/rathena/npc/warps", "npc/warps"],
  ["/rathena/npc/pre-re/warps", "npc/pre-re/warps"],
  ["/rathena/npc/scripts_warps.conf", "npc/scripts_warps.conf"],
  ["/rathena/npc/pre-re/scripts_warps.conf", "npc/pre-re/scripts_warps.conf"],
  ["/rathena/npc/pre-re/mobs", "npc/pre-re/mobs"],
  ["/rathena/npc/pre-re/scripts_monsters.conf", "npc/pre-re/scripts_monsters.conf"],
]

const exists = file => access(file).then(() => true, () => false)

/** How many storages the container's environment asks for (BIFROST_STORAGES); 1 when it says nothing. */
export function storageCount(environment) {
  const line = environment.split(/\r?\n/).find(entry => entry.startsWith("BIFROST_STORAGES="))
  const count = Number.parseInt(line?.slice(line.indexOf("=") + 1) ?? "", 10)
  return Number.isInteger(count) && count >= 1 && count <= 50 ? count : 1
}

async function docker(args, options = {}) {
  try {
    const { stdout } = await run("docker", args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...options })
    return stdout.trim()
  } catch (error) {
    const detail = (error.stderr || error.message || "").toString().trim()
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${detail}`)
  }
}

/**
 * Makes sure `cacheDir` holds the rAthena data of the game container and returns the directory.
 * @param {object} options
 * @param {string} options.cacheDir  where to keep the copy
 * @param {string} [options.projectDir]  folder with compose.yml (default: the current directory)
 * @param {string} [options.service]  compose service that runs rAthena (default "game")
 * @param {string} [options.container]  container name or id; skips the compose lookup when given
 * @param {(message: string) => void} [options.log]
 */
export async function fetchRathenaData({ cacheDir, projectDir = process.cwd(), service = "game", container, log = () => {} }) {
  const id = container ?? (await docker(["compose", "ps", "-a", "-q", service], { cwd: projectDir })).split(/\r?\n/)[0]
  if (!id) {
    throw new Error(`No "${service}" container exists. Start the game server once (docker compose up -d ${service}) so its rAthena data can be copied.`)
  }
  const image = await docker(["inspect", "--format", "{{.Image}}", id])
  // What the container was started with also shapes the tables: how many storages an account has.
  const environment = await docker(["inspect", "--format", "{{range .Config.Env}}{{println .}}{{end}}", id])
  const storages = storageCount(environment)
  const stamp = `${image} storages=${storages} mode=pre-re`
  const marker = path.join(cacheDir, ".image")
  if ((await exists(marker)) && (await readFile(marker, "utf8")).trim() === stamp) {
    const complete = await Promise.all(copies.map(([, relative]) => exists(path.join(cacheDir, relative))))
    if (complete.every(Boolean)) {
      log(`rAthena data is cached for image ${image.slice(0, 19)}`)
      return cacheDir
    }
  }

  log(`Copying rAthena data from container ${id.slice(0, 12)}`)
  const staging = `${cacheDir}.partial`
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  for (const [source, relative] of copies) {
    const target = path.join(staging, relative)
    await mkdir(path.dirname(target), { recursive: true })
    await docker(["cp", `${id}:${source}`, target])
  }
  await writeFile(path.join(staging, "conf", "bifrost.json"), JSON.stringify({ storages }))
  await writeFile(path.join(staging, ".image"), `${stamp}\n`)
  await rm(cacheDir, { recursive: true, force: true })
  await mkdir(path.dirname(cacheDir), { recursive: true })
  await rename(staging, cacheDir)
  return cacheDir
}
