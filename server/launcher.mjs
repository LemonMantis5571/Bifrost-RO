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

// A usable folder holds the client's archives (data.grf or other GRFs, listed in DATA.INI) or an extracted data folder.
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
  const hasArchive = [...byLower.keys()].some(name => /\.(grf|gpf)$/.test(name))
  const hasIni = byLower.has("data.ini")
  const hasDataDir = byLower.has("data")
  if (!hasArchive && !hasIni && !hasDataDir) {
    return { ok: false, problem: `${folder} does not look like a Ragnarok Online folder: it has no GRF archive, DATA.INI or data folder.` }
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

// People often paste the path of data.grf or DATA.INI rather than the folder that holds it; take its folder.
export async function gameFolderFrom(input) {
  const resolved = path.resolve(input)
  try {
    if ((await stat(resolved)).isFile() && /\.(grf|gpf|ini)$/i.test(resolved)) return path.dirname(resolved)
  } catch {
    // a missing path is reported by checkGameFolder
  }
  return resolved
}

// Asks for the folder in a window, where the desktop offers one: zenity (GNOME and most others), kdialog (KDE) or
// macOS's own chooser. Returns undefined when there is no window to open or the person closes it.
export function pickFolderInWindow({ platform = process.platform, env = process.env, run = spawnSync, available = hasCommand } = {}) {
  const title = "Choose your Ragnarok Online folder (the one with data.grf)"
  let command
  if (platform === "darwin") {
    command = ["osascript", ["-e", `POSIX path of (choose folder with prompt "${title}")`]]
  } else if (platform === "linux" && (env.DISPLAY || env.WAYLAND_DISPLAY)) {
    if (available("zenity")) command = ["zenity", ["--file-selection", "--directory", `--title=${title}`]]
    else if (available("kdialog", ["--version"])) command = ["kdialog", ["--getexistingdirectory", os.homedir(), "--title", title]]
  }
  if (!command) return undefined
  const result = run(command[0], command[1], { encoding: "utf8" })
  const chosen = result.status === 0 ? String(result.stdout).trim() : ""
  return chosen || undefined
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
  const user = os.userInfo().username
  // On Linux the Windows client usually lives in a Wine, Lutris, Bottles or Proton prefix, or on a mounted
  // Windows drive, so those are searched deeper: a Lutris prefix puts drive_c/Program Files (x86)/Gravity/RO
  // five levels below ~/Games.
  return [
    { dir: path.join(home, "Games"), depth: 5 },
    path.join(home, "Ragnarok"),
    path.join(home, "RO"),
    { dir: path.join(home, ".wine", "drive_c"), depth: 4 },
    { dir: path.join(home, ".local", "share", "bottles", "bottles"), depth: 5 },
    { dir: path.join(home, ".local", "share", "Steam", "steamapps", "common"), depth: 2 },
    { dir: path.join(home, ".local", "share", "Steam", "steamapps", "compatdata"), depth: 6 },
    { dir: path.join("/run/media", user), depth: 4 },
    { dir: "/mnt", depth: 4 },
  ]
}

// Folders that never hold a game install but are large inside Wine prefixes and Windows drives.
const skippedFolders = new Set(["windows", "users", "programdata", "node_modules", "$recycle.bin", "system volume information", "shadercache"])

// Scans common install locations for folders with a readable unencrypted data.grf. A root is a folder,
// searched two levels deep, or { dir, depth } for a deeper search.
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
      if (entry.isDirectory() && !entry.name.startsWith(".") && !skippedFolders.has(entry.name.toLowerCase())) {
        await scan(path.join(dir, entry.name), depth - 1)
      }
    }
  }
  for (const root of roots) {
    if (typeof root === "string") await scan(root, 2)
    else await scan(root.dir, root.depth)
  }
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
      const folder = await gameFolderFrom(answer)
      const result = await check(folder)
      if (result.ok) return folder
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
export async function findFreePort(preferred, { host = "127.0.0.1", tries = 50, exclude = [] } = {}) {
  const skip = new Set(exclude)
  for (let port = preferred; port < preferred + tries; port++) {
    if (skip.has(port)) continue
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

// True when the Docker engine answers but refuses this user, which on Linux means the user is not in the
// docker group yet, or joined it after this session started and has not signed in again.
export function dockerAccessDenied() {
  const result = spawnSync("docker", ["info"], { encoding: "utf8" })
  return !result.error && result.status !== 0 && /permission denied/i.test(`${result.stderr}${result.stdout}`)
}

export const dockerAccessProblem = "Docker is running, but this user is not allowed to use it. Add yourself to the docker group with: sudo usermod -aG docker $USER, then sign out and back in (or run newgrp docker in this terminal) and start Bifrost again."

const dockerDesktop = {
  win32: () => [process.env["ProgramFiles"] ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe"].join("\\"),
}

// Starts Docker Desktop when it is installed but stopped, then waits for the engine. Returns an error message
// when that is not possible, or undefined once Docker answers.
export async function ensureDocker({ log = console.log, timeoutMs = 240000, running = dockerIsRunning, denied = dockerAccessDenied, platform = process.platform, launch = spawn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (running()) return undefined
  if (platform !== "win32" && platform !== "darwin" && denied()) return dockerAccessProblem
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
