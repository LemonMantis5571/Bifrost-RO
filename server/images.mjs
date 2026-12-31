// The game server's Docker images. A fingerprint of rathena/ names them, so a host can download the images
// CI built from that exact source (.github/workflows/images.yml) instead of compiling rAthena, which takes
// 5 to 10 minutes on a first start. A host whose rathena/ differs, or who cannot download, builds as before.
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"

export const registry = "ghcr.io/lemonmantis5571"
// Compose names a built image <project>-<service>; compose.yml fixes the project name to bifrost, unless
// COMPOSE_PROJECT_NAME names another (a second Bifrost on one computer). The registry's names never change.
export const localImages = Object.freeze({ db: "bifrost-db", game: "bifrost-game" })
export const projectImages = (project = "bifrost") => Object.freeze({ db: `${project}-db`, game: `${project}-game` })
export const sourceLabel = "io.bifrost.source"

// A short hash of every file Docker builds from. Line endings are folded, so a Windows checkout (CRLF) names
// the same images as a Linux one; the Dockerfile strips carriage returns from what it copies anyway. `include`
// picks the files that count by their path below `dir` (the bridge counts only its Go sources, bridge.mjs).
/** @param {string} dir @param {{ include?: (rel: string) => boolean }} [options] which files count, all unless given */
export async function sourceFingerprint(dir, { include = (..._) => true } = {}) {
  const files = []
  async function walk(sub) {
    for (const entry of await readdir(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(rel)
      else if (entry.isFile() && include(rel)) files.push(rel)
    }
  }
  await walk("")
  files.sort()
  const hash = createHash("sha256")
  for (const rel of files) {
    const text = (await readFile(path.join(dir, rel))).toString("latin1").replaceAll("\r\n", "\n")
    hash.update(`${rel}\0${text.length}\0`)
    hash.update(text, "latin1")
  }
  return hash.digest("hex").slice(0, 16)
}

const dockerRun = args => spawnSync("docker", args, { encoding: "utf8", windowsHide: true })

// `docker pull` without a terminal prints one line per change of a layer ("<id>: Pulling fs layer", "<id>: Download
// complete", "<id>: Pull complete"), and Docker Desktop's containerd store also lists the manifest's other blobs as
// "Download complete". How far along a pull is, from 0 to 1, as the share of what is listed that is done.
/** @type {[RegExp, number][]} */
const layerSteps = [
  [/pull complete|already exists/i, 1],
  [/extracting/i, 0.75],
  [/download complete|verifying checksum/i, 0.6],
  [/downloading/i, 0.3],
]
export function pullTracker() {
  const layers = new Map()
  return {
    /** @param {any} text one line of `docker pull` */
    line(text) {
      const match = /^([0-9a-f]{12,64}): (.+)$/.exec(String(text).trim())
      if (!match) return
      const score = layerSteps.find(([pattern]) => pattern.test(match[2]))?.[1] ?? 0
      layers.set(match[1], Math.max(layers.get(match[1]) ?? 0, score))
    },
    fraction() {
      if (!layers.size) return 0
      return [...layers.values()].reduce((sum, score) => sum + score, 0) / layers.size
    },
  }
}

// Pulls one image, handing each line of Docker's output to `onLine`; resolves to the exit status. An aborted
// `signal` ends the pull, which then resolves as a failed one.
function dockerPull(image, onLine, signal) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn("docker", ["pull", image], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, signal })
    } catch {
      resolve(1)
      return
    }
    let pending = ""
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", chunk => {
      const lines = (pending + chunk).split(/\r?\n/)
      pending = lines.pop()
      for (const line of lines) onLine(line)
    })
    child.stderr.resume()
    child.on("error", () => resolve(1))
    child.on("close", code => resolve(code ?? 1))
  })
}

// Makes sure the project's db and game images match the source. Returns "current" when they already do, "pulled"
// when they were downloaded, "build" when Compose has to build them from source, or "stopped" when `signal` ended
// the download. `progress` hears how far the download is, from 0 to 1.
export async function prepareImages({ source, project = "bifrost", docker = dockerRun, pull = dockerPull, log = (..._) => {}, progress = (..._) => {}, signal }) {
  const labelOf = image => {
    const result = docker(["image", "inspect", "--format", `{{ index .Config.Labels "${sourceLabel}" }}`, image])
    return result.status === 0 ? result.stdout.trim() : ""
  }
  const local = projectImages(project)
  const services = Object.keys(local)
  if (services.every(service => labelOf(local[service]) === source)) return "current"
  log("Downloading the prebuilt game server (several hundred MB, once; a few minutes on a slow connection)…")
  for (const [index, service] of services.entries()) {
    const tracker = pullTracker()
    const report = () => progress((index + tracker.fraction()) / services.length)
    report()
    const status = await pull(`${registry}/${localImages[service]}:${source}`, line => {
      tracker.line(line)
      report()
    }, signal)
    if (signal?.aborted) return "stopped"
    if (status !== 0) {
      log("No prebuilt game server for this version of rathena/; building it here instead.")
      return "build"
    }
  }
  progress(1)
  for (const service of services) {
    if (docker(["tag", `${registry}/${localImages[service]}:${source}`, local[service]]).status !== 0) return "build"
  }
  return "pulled"
}
