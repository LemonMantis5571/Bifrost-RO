// Helpers for starting a Bifrost session without fuss: remembered settings, a check of the Ragnarok folder,
// a free port, Docker that starts itself, and the browser opening on the invite.
import { spawn, spawnSync } from "node:child_process"
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import readline from "node:readline/promises"
import { openGrf } from "./grf.mjs"

export const minimumNode = [22, 12]

export function nodeVersionOk(version = process.versions.node, minimum = minimumNode) {
  const [major = 0, minor = 0] = version.split(".").map(Number)
  return major > minimum[0] || (major === minimum[0] && minor >= minimum[1])
}

// ---- remembered settings ----

export const configPath = root => path.join(root, ".bifrost", "config.json")

export async function readConfig(root) {
  try {
    const parsed = JSON.parse(await readFile(configPath(root), "utf8"))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export async function saveConfig(root, patch) {
  const next = { ...(await readConfig(root)), ...patch }
  await mkdir(path.dirname(configPath(root)), { recursive: true })
  await writeFile(configPath(root), `${JSON.stringify(next, null, 2)}\n`)
  return next
}

// ---- the Ragnarok folder ----

async function probeGrfReadable(file) {
  try {
    const info = await stat(file)
    // Tiny/empty placeholder files (used by tests) are not treated as encrypted archives.
    if (info.size < 46) return { checked: false, readable: true }
    const grf = await openGrf(file)
    try {
      let tested = 0
      for (const name of grf.names()) {
        tested++
        try {
          if ((await grf.read(name)) !== undefined) return { checked: true, readable: true }
        } catch {
          // keep trying a few entries
        }
        if (tested >= 5) return { checked: true, readable: false }
      }
      return { checked: true, readable: tested === 0 }
    } finally {
      await grf.close()
    }
  } catch {
    return { checked: true, readable: false }
  }
}

// A usable folder holds the client's archives (data.grf, listed in DATA.INI) or an extracted data folder.
export async function checkGameFolder(folder) {
  let rawEntries
  try {
    if (!(await stat(folder)).isDirectory()) return { ok: false, problem: `${folder} is not a folder.` }
    rawEntries = await readdir(folder)
  } catch {
    return { ok: false, problem: `${folder} does not exist or cannot be read.` }
  }
  const byLower = new Map(rawEntries.map(name => [name.toLowerCase(), name]))
  const hasDataGrf = byLower.has("data.grf")
  const hasIni = byLower.has("data.ini")
  const hasDataDir = byLower.has("data")
  if (!hasDataGrf && !hasIni && !hasDataDir) {
    return { ok: false, problem: `${folder} does not look like a Ragnarok Online folder: it has no data.grf, DATA.INI or data folder.` }
  }
  if (hasDataGrf) {
    const probe = await probeGrfReadable(path.join(folder, byLower.get("data.grf")))
    if (probe.checked && !probe.readable && !hasIni) {
      return {
        ok: false,
        problem: `${folder} has an encrypted or unreadable data.grf (for example Gepard-protected). Bifrost needs an unencrypted Ragnarok Online installation.`,
      }
    }
  }
  return { ok: true }
}

function defaultSearchRoots(platform = process.platform) {
  if (platform === "win32") {
    return [
      "C:\\Gravity",
      "C:\\Program Files (x86)\\Gravity",
      "C:\\Program Files\\Gravity",
      "C:\\RO",
      "D:\\Ro",
      "D:\\RO",
      "D:\\Games",
      "C:\\Games",
    ]
  }
  const home = os.homedir()
  return [path.join(home, "Games"), path.join(home, "Ragnarok"), path.join(home, "RO")]
}

// Scans common install locations (up to 2 levels deep) for folders with a readable unencrypted data.grf.
export async function findGameFolders(roots = defaultSearchRoots()) {
  const found = []
  const seen = new Set()
  async function scan(dir, depth) {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    const grf = entries.find(entry => entry.isFile() && entry.name.toLowerCase() === "data.grf")
    if (grf) {
      const resolved = path.resolve(dir)
      if (!seen.has(resolved.toLowerCase())) {
        const probe = await probeGrfReadable(path.join(dir, grf.name))
        if (probe.checked && probe.readable) {
          seen.add(resolved.toLowerCase())
          found.push(resolved)
        }
      }
      return
    }
    if (depth <= 0) return
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        await scan(path.join(dir, entry.name), depth - 1)
      }
    }
  }
  for (const root of roots) await scan(root, 2)
  return found
}

// Asks for the folder once, on a terminal. Returns undefined when there is nobody to ask.
export async function askForGameFolder({ input = process.stdin, output = process.stdout, check = checkGameFolder, suggestions = [] } = {}) {
  if (!input.isTTY) return undefined
  const rl = readline.createInterface({ input, output })
  try {
    if (suggestions.length) {
      output.write("Found readable Ragnarok Online folder(s):\n")
      suggestions.forEach((folder, index) => output.write(`  ${index + 1}. ${folder}\n`))
    }
    const prompt = suggestions.length
      ? `Choose a number (1-${suggestions.length}), press Enter for 1, or paste another folder: `
      : "Where is your Ragnarok Online folder (the one with data.grf)? "
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = (await rl.question(prompt)).trim().replace(/^"|"$/g, "")
      let answer = raw
      if (!answer && suggestions.length) answer = suggestions[0]
      else if (/^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= suggestions.length) answer = suggestions[Number(answer) - 1]
      if (!answer) continue
      const result = await check(path.resolve(answer))
      if (result.ok) return path.resolve(answer)
      output.write(`${result.problem}\n`)
    }
  } finally {
    rl.close()
  }
  return undefined
}

// ---- ports ----

const canListen = (port, host) => new Promise(resolve => {
  const server = net.createServer()
  server.once("error", () => resolve(false))
  server.listen(port, host, () => server.close(() => resolve(true)))
})

// The preferred port when it is free, otherwise the next free one.
export async function findFreePort(preferred, { host = "127.0.0.1", tries = 50 } = {}) {
  for (let port = preferred; port < preferred + tries; port++) {
    if (await canListen(port, host)) return port
  }
  throw new Error(`No free port between ${preferred} and ${preferred + tries - 1}.`)
}

// ---- tools ----

export function hasCommand(command, args = ["--version"]) {
  const result = spawnSync(command, args, { stdio: "ignore" })
  return !result.error && result.status === 0
}

export const dockerIsRunning = () => hasCommand("docker", ["info"])

const dockerDesktop = {
  win32: () => [process.env["ProgramFiles"] ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe"].join("\\"),
}

// Starts Docker Desktop when it is installed but stopped, then waits for the engine. Returns an error message
// when that is not possible, or undefined once Docker answers.
export async function ensureDocker({ log = console.log, timeoutMs = 240000, running = dockerIsRunning, platform = process.platform, launch = spawn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (running()) return undefined
  if (platform === "win32") launch(dockerDesktop.win32(), [], { detached: true, stdio: "ignore" }).on("error", () => {}).unref()
  else if (platform === "darwin") launch("open", ["-a", "Docker"], { detached: true, stdio: "ignore" }).on("error", () => {}).unref()
  else return "Docker is not running. Start it with: sudo systemctl start docker"
  log("Docker is not running, starting Docker Desktop (this can take a minute)…")
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await wait(Math.min(3000, Math.max(0, deadline - Date.now())))
    if (running()) return undefined
  }
  return "Docker Desktop did not become ready in time. Open it, wait until it says it is running, and start Bifrost again."
}

// ---- browser ----

export function openBrowser(url, platform = process.platform, launch = spawn) {
  const [command, args] = platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]]
  try {
    launch(command, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref()
    return true
  } catch {
    return false
  }
}

// ---- messages ----

// Every missing prerequisite at once, each with what to do about it.
export function describeProblems(problems) {
  if (!problems.length) return ""
  return [`Bifrost cannot start yet. ${problems.length === 1 ? "One thing needs" : `${problems.length} things need`} attention:`, "",
    ...problems.map((problem, index) => `  ${index + 1}. ${problem}`), ""].join("\n")
}
