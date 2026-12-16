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

// Opens Docker Desktop on Windows and macOS without waiting for it. Returns false on Linux, which has no
// Docker Desktop to open.
export function launchDockerDesktop({ platform = process.platform, launch = spawn } = {}) {
  if (platform === "win32") launch(dockerDesktop.win32(), [], { detached: true, stdio: "ignore" }).on("error", () => {}).unref()
  else if (platform === "darwin") launch("open", ["-a", "Docker"], { detached: true, stdio: "ignore" }).on("error", () => {}).unref()
  else return false
  return true
}

// Starts Docker Desktop when it is installed but stopped, then waits for the engine. Returns an error message
// when that is not possible, or undefined once Docker answers.
export async function ensureDocker({ log = console.log, timeoutMs = 240000, running = dockerIsRunning, denied = dockerAccessDenied, platform = process.platform, launch = spawn, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  if (running()) return undefined
  if (platform !== "win32" && platform !== "darwin" && denied()) return dockerAccessProblem
  if (!launchDockerDesktop({ platform, launch })) return "Docker is not running. Start it with: sudo systemctl start docker"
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

// How to start Bifrost, for messages read by someone who started only the containers.
export const howToStart = "In the Bifrost folder, run start.cmd on Windows or ./start.sh on Linux and macOS (or npm start)"

// rAthena writes "[Info]: Closed connection from '127.0.0.1'." when a connection closes before it signs in
// (logclif_parse in src/login/loginclif.cpp and clif_parse in src/map/clif.cpp). Older compose.yml health checks
// made two of them every three seconds, so it is often the only line someone looking at the log can see.
export const closedConnectionNote = "Lines such as [Info]: Closed connection from '127.0.0.1'. in the game server's log are harmless."

// The links, framed, printed when Bifrost is ready and again when the friends' link arrives, so that they are
// the last thing in the window and easy to find among Docker's and the bots' output. `friendsNote` stands in
// for the friends' link while there is none.
export function linksBlock({ local, friends, friendsNote, admin }) {
  const rule = "=".repeat(78)
  return [
    rule,
    "  Bifrost is ready. Keep this window open while you play.",
    "",
    `  Play here:   ${local}`,
    `  Friends:     ${friends ?? friendsNote}`,
    `  Admin panel: ${admin}  (this computer only, never share it)`,
    "",
    "  Everyone signs up on the sign-in screen by choosing \"Create an account\".",
    "  Lost these links? Run npm run invite in this folder. Press Ctrl+C here to stop Bifrost.",
    rule,
  ].join("\n")
}

// `docker compose ps --all --format json` prints one object per line (Compose 2.21 and newer) or one array.
export function parseComposePs(text) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return []
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return trimmed.split(/\r?\n/).flatMap(line => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
  }
}

// The game server's ports, which compose.yml publishes on 127.0.0.1.
export const gamePorts = Object.freeze([6900, 6121, 5121])
export const gamePortVariables = Object.freeze(["BIFROST_LOGIN_PORT", "BIFROST_CHAR_PORT", "BIFROST_MAP_PORT"])

// Where compose.yml publishes the login, char and map servers: rAthena's own ports, unless BIFROST_LOGIN_PORT,
// BIFROST_CHAR_PORT and BIFROST_MAP_PORT move them, as for a second Bifrost on one computer.
export function publishedGamePorts(env = process.env) {
  return gamePortVariables.map((name, index) => {
    const value = Number(env[name])
    return Number.isInteger(value) && value > 0 && value < 65536 ? value : gamePorts[index]
  })
}

// The bridge's -allow list that routes rAthena's own ports to where they are published, or undefined when they
// are published as they are and the bridge's default list fits (so an older bridge keeps working).
export function bridgeAllow(published) {
  if (published.every((port, index) => port === gamePorts[index])) return undefined
  return gamePorts.map((port, index) => `127.0.0.1:${port}=127.0.0.1:${published[index]}`).join(",")
}

// Why `docker compose up --wait` failed, as one problem for describeProblems, from the containers it left
// (`services`, parsed `docker compose ps --all`) and the game ports some other program holds (`busyPorts`,
// looked at only when the game container is not running, since a running one holds them itself).
export function gameServerProblem({ services = [], busyPorts = [], minutes }) {
  const find = name => services.find(row => row.Service === name)
  const db = find("db")
  const game = find("game")
  const logs = name => `docker compose logs --tail 80 ${name}`
  if (busyPorts.length && game?.State !== "running") {
    const ports = busyPorts.join(", ")
    return `Another program on this computer already uses port${busyPorts.length > 1 ? "s" : ""} ${ports}, which the game server needs: perhaps another Ragnarok Online server, or Bifrost started from another folder. Stop it, then start Bifrost again.`
  }
  const slow = `did not finish starting within ${minutes} minutes. A slow computer can need longer the first time: start Bifrost again and it carries on.`
  if (db && (db.State !== "running" || db.Health === "unhealthy")) {
    return `The game server's database did not start. ${logs("db")} shows why. Then start Bifrost again.`
  }
  if (db && db.Health !== "healthy") return `The game server's database ${slow}`
  if (game && game.State !== "running" && game.State !== "created") {
    return `The game server stopped while it was starting${game.ExitCode ? ` (exit code ${game.ExitCode})` : ""}. ${logs("game")} shows why, in a line that starts with [Error]. Then start Bifrost again.`
  }
  if (game?.State === "running" && game.Health !== "healthy") {
    return `The game server ${slow} If this keeps happening, ${logs("game")} shows why, in a line that starts with [Error]. ${closedConnectionNote}`
  }
  return "Docker could not start the game server; its message is above. Check that Docker is running, then start Bifrost again. npm start -- --check checks this computer."
}

// What npm run invite prints, as { ok, text }: the links of the Bifrost running from this folder (`host`, its
// .bifrost/host.json, when its bridge answers), or why there are none and what to do. `gameServerUp` says
// whether this folder's game server containers run without it, which is what `docker compose up` alone leaves.
export function inviteReport({ host, running, gameServerUp }) {
  if (host && running) {
    const lines = [`  Play here:   ${host.invite}`]
    lines.push(host.friends ? `  Friends:     ${host.friends}` : "  Friends:     none; start Bifrost with --share, --share lan or --share tailscale to make one")
    if (host.admin) lines.push(`  Admin panel: ${host.admin}  (this computer only, never share it)`)
    const send = host.friends ? "\n\nSend friends the whole Friends link, with its #invite=... part." : ""
    return { ok: true, text: `Bifrost is running.\n\n${lines.join("\n")}${send}` }
  }
  const start = `${howToStart}. It prints the links when it says "Bifrost is ready."`
  if (gameServerUp) {
    return { ok: false, text: `Bifrost is not running, only its game server in Docker. docker compose up starts the game server alone, which makes no link. ${start} It uses the game server that is already running. ${closedConnectionNote}` }
  }
  return { ok: false, text: `Bifrost is not running. ${start}` }
}
