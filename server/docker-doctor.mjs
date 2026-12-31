// What stands between this computer and a Docker that can run Bifrost's game server, as checklist rows in plain
// words, each with the fix a button can offer. The desktop app (launcher/) shows them and waits until every row
// passes; they build on the launcher's own checks (dockerIsRunning, dockerAccessDenied, dockerAccessProblem in
// launcher.mjs). On Windows they also catch what most often stops Docker Desktop there: WSL missing or out of
// date, virtualization turned off in the firmware, and the engine set to Windows containers.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { dockerAccessDenied, dockerAccessProblem, dockerIsRunning, hasCommand } from "./launcher.mjs"

// Where people get Docker, by system. Docker Desktop on Windows and macOS; on Linux the engine itself.
export const dockerDownloads = Object.freeze({
  win32: "https://docs.docker.com/desktop/setup/install/windows-install/",
  darwin: "https://docs.docker.com/desktop/setup/install/mac-install/",
  linux: "https://docs.docker.com/engine/install/",
})
export const virtualizationHelp = "https://docs.docker.com/desktop/troubleshoot-and-support/troubleshoot/topics/#virtualization"
// Docker Desktop 4.x refuses to start on a WSL older than this; `wsl --update` brings it up to date.
export const minimumWsl = Object.freeze([2, 1, 5])

// Docker Desktop's program, where it installs by default, or undefined on Linux.
export function dockerDesktopPath(platform = process.platform, env = process.env) {
  if (platform === "win32") return path.win32.join(env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe")
  if (platform === "darwin") return "/Applications/Docker.app"
  return undefined
}

// The folders the docker command lives in. A program started from the Start menu, Finder or a desktop file
// does not see a PATH changed after the session began (Docker Desktop installed a minute ago) or set only by a
// shell profile (macOS keeps /usr/local/bin and Homebrew out of an app's PATH), so these are added to it.
export function dockerBinDirs(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === "win32") return [path.win32.join(env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "resources", "bin")]
  if (platform === "darwin") return ["/usr/local/bin", "/opt/homebrew/bin", path.join(home, ".docker", "bin"), "/Applications/Docker.app/Contents/Resources/bin"]
  return ["/usr/local/bin", "/usr/bin", "/snap/bin"]
}

/**
 * A copy of `env` whose PATH also holds the Docker folders that exist and are not on it yet.
 * @param {any} [env]
 * @param {{ platform?: string, exists?: (path: string) => boolean, home?: string }} [options]
 */
export function withDockerOnPath(env = process.env, { platform = process.platform, exists = existsSync, home } = {}) {
  const key = Object.keys(env).find(name => name.toUpperCase() === "PATH") ?? "PATH"
  const separator = platform === "win32" ? ";" : ":"
  const current = String(env[key] ?? "").split(separator).filter(Boolean)
  const known = new Set(current.map(dir => (platform === "win32" ? dir.toLowerCase() : dir)))
  const extra = dockerBinDirs(platform, env, home).filter(dir => exists(dir) && !known.has(platform === "win32" ? dir.toLowerCase() : dir))
  return { ...env, [key]: [...current, ...extra].join(separator) }
}

// wsl.exe writes UTF-16 to a pipe, in the language Windows is set to; other programs write UTF-8.
export function decodeOutput(bytes) {
  if (!bytes?.length) return ""
  const buffer = Buffer.from(bytes)
  const zeros = buffer.subarray(0, 200).filter(byte => byte === 0).length
  return (zeros > 10 ? buffer.toString("utf16le") : buffer.toString("utf8")).replace(/^\uFEFF/, "")
}

// The version `wsl --version` reports on its first line ("WSL version: 2.7.12.0" in English, "Versión de WSL:
// 2.7.12.0" in Spanish): the numbers are the same in every language.
export function parseWslVersion(text) {
  const first = String(text ?? "").split(/\r?\n/).find(line => line.trim())
  return first?.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)
}

export function wslVersionOk(version, minimum = minimumWsl) {
  if (!version) return false
  for (let i = 0; i < 3; i++) if (version[i] !== minimum[i]) return version[i] > minimum[i]
  return true
}

const runCommand = (command, args) => spawnSync(command, args, { windowsHide: true, timeout: 20_000 })

// Windows' own view of virtualization: whether the hypervisor runs (WSL 2 can start) and whether the firmware
// allows it at all. Windows reports the firmware setting as off while its hypervisor runs, so both are read.
export function windowsVirtualization({ run = runCommand } = {}) {
  const script = "$c = Get-CimInstance Win32_ComputerSystem; $p = Get-CimInstance Win32_Processor | Select-Object -First 1; \"$($c.HypervisorPresent) $($p.VirtualizationFirmwareEnabled)\""
  const result = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script])
  const [hypervisor, firmware] = decodeOutput(result.stdout).trim().split(/\s+/).map(word => word.toLowerCase() === "true")
  if (result.status !== 0) return { known: false }
  return { known: true, hypervisor, firmware }
}

// The project's Compose name, which compose.yml fixes to bifrost unless COMPOSE_PROJECT_NAME says otherwise.
export const composeProject = (env = process.env) => env.COMPOSE_PROJECT_NAME || "bifrost"

// A Bifrost game server of the same Compose project that runs from another folder, as { folder, configFile }, or
// undefined. Starting this one would take its containers over and sign its players out.
export function otherBifrost({ root, project = composeProject(), run = runCommand }) {
  const result = run("docker", ["compose", "ls", "--format", "json"])
  if (result.status !== 0) return undefined
  let listed
  try {
    listed = JSON.parse(decodeOutput(result.stdout) || "[]")
  } catch {
    return undefined
  }
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
  for (const entry of Array.isArray(listed) ? listed : []) {
    if (entry?.Name !== project || !/running/i.test(entry.Status ?? "")) continue
    const files = String(entry.ConfigFiles ?? "").split(",").filter(Boolean)
    if (files.length && !files.some(file => same(path.dirname(file), root))) {
      return { folder: path.dirname(files[0]), configFile: files[0] }
    }
  }
  return undefined
}

// Arguments passed to `docker` to gracefully stop another Bifrost's game server containers so characters are saved.
export function otherBifrostStopArgs(other) {
  return ["compose", "-f", other.configFile, "stop", "--timeout", "30"]
}

// Reads the local invite and admin links from another running Bifrost's `.bifrost/host.json`, if it answers locally.
export async function readOtherHostLinks(folder, { read = file => readFileSync(file, "utf8"), fetchImpl = fetch } = {}) {
  try {
    const info = JSON.parse(read(path.join(folder, ".bifrost", "host.json")))
    const isLocalHttp = value => {
      if (typeof value !== "string") return false
      try {
        const parsed = new URL(value)
        return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
      } catch {
        return false
      }
    }
    const probeOk = async value => {
      if (!isLocalHttp(value)) return false
      const probe = new URL("/", value)
      const response = await fetchImpl(probe, { method: "HEAD", signal: AbortSignal.timeout(1000) }).catch(() => undefined)
      return Boolean(response?.ok)
    }
    const [gameOk, adminOk] = await Promise.all([probeOk(info?.invite), probeOk(info?.admin)])
    if (!gameOk && !adminOk) return undefined
    return {
      ...(gameOk ? { gameUrl: info.invite } : {}),
      ...(adminOk ? { adminUrl: info.admin } : {}),
    }
  } catch {
    return undefined
  }
}

/**
 * The checklist, as rows { id, ok, label, problem, fix, url, waiting }: `fix` names the button that helps (download,
 * open-docker, install-wsl, update-wsl, linux-containers, virtualization-help), `url` is the page a download or
 * help button opens, and `waiting` marks a row that
 * passes by itself given time, such as Docker Desktop starting. Rows after a failed one that they depend on are
 * left out, so the first failing row is the thing to do next.
 * @param {Record<string, any>} [options] the computer it looks at, which a test replaces
 */
export function dockerChecklist({
  platform = process.platform, env = process.env, root, run = runCommand, exists = existsSync,
  has = hasCommand, running = dockerIsRunning, denied = dockerAccessDenied, desktopRunning = () => dockerDesktopRunning({ platform, run }),
  virtualization = () => windowsVirtualization({ run }),
} = {}) {
  const rows = []
  const add = row => rows.push({ ok: false, ...row })
  const desktop = dockerDesktopPath(platform, env)
  const cli = has("docker", ["--version"])
  const installed = cli || Boolean(desktop && exists(desktop))
  const name = platform === "linux" ? "Docker" : "Docker Desktop"

  add(installed
    ? { id: "installed", ok: true, label: `${name} is installed` }
    : {
        id: "installed", label: `${name} is installed`, fix: "download", url: dockerDownloads[platform] ?? dockerDownloads.linux,
        problem: platform === "linux"
          ? "Docker is not installed. Bifrost runs its game server in Docker. Install Docker Engine for your Linux distribution, then press Check again."
          : `Docker Desktop is not installed. Bifrost runs its game server in Docker Desktop, a free program. Download it, install it with the options it suggests, restart the computer if it asks, and come back here.`,
      })

  const engine = installed && running()
  if (platform === "win32" && !engine) rows.push(...windowsPrerequisites({ run, virtualization }))
  if (!installed) return rows

  if (!engine) {
    if (platform !== "win32" && platform !== "darwin" && denied()) {
      add({ id: "running", label: "Docker is running and this user can use it", problem: dockerAccessProblem })
    } else if (platform === "linux") {
      add({ id: "running", label: "Docker is running", problem: "Docker is installed but not running. Start it with: sudo systemctl start docker, then press Check again." })
    } else if (desktopRunning()) {
      add({
        id: "running", label: "Docker Desktop is running", waiting: true, fix: "open-docker",
        problem: "Docker Desktop is starting. This takes a minute or two. If its window asks you to accept its terms, accept them; signing in to Docker is not needed.",
      })
    } else {
      add({ id: "running", label: "Docker Desktop is running", fix: "open-docker", problem: "Docker Desktop is installed but not running. Open it and wait until it says Engine running." })
    }
    return rows
  }
  add({ id: "running", ok: true, label: `${name} is running` })

  if (platform === "win32") {
    const info = run("docker", ["info", "--format", "{{.OSType}}"])
    const type = decodeOutput(info.stdout).trim()
    add(type && type !== "linux"
      ? { id: "linux-containers", label: "Docker runs Linux containers", fix: "linux-containers", problem: "Docker Desktop is set to Windows containers, and Bifrost's game server is a Linux container. Switch Docker Desktop to Linux containers." }
      : { id: "linux-containers", ok: true, label: "Docker runs Linux containers" })
  }
  const compose = has("docker", ["compose", "version"])
  add(compose
    ? { id: "compose", ok: true, label: "Docker Compose v2" }
    : {
        id: "compose", label: "Docker Compose v2", fix: platform === "linux" ? undefined : "download", url: dockerDownloads[platform],
        problem: platform === "linux"
          ? "Docker Compose v2 is not installed. Install the Docker Compose plugin (docker-compose-plugin), then press Check again."
          : "This Docker Desktop has no Docker Compose v2. Update Docker Desktop to a current version.",
      })
  if (compose && root) {
    const other = otherBifrost({ root, project: composeProject(env), run })
    add(other
      ? {
          id: "other-bifrost",
          label: "No other Bifrost is running",
          fix: "stop-other-bifrost",
          folder: other.folder,
          problem: `Bifrost is already running from ${other.folder}. Open that running game directly, or stop it here so this app can take over (characters are saved before stopping).`,
        }
      : { id: "other-bifrost", ok: true, label: "No other Bifrost is running" })
  }
  return rows
}

// WSL 2 and virtualization, which Docker Desktop on Windows needs before its engine can start.
function windowsPrerequisites({ run, virtualization }) {
  const rows = []
  const wsl = run("wsl.exe", ["--version"])
  const version = wsl.status === 0 ? parseWslVersion(decodeOutput(wsl.stdout)) : undefined
  if (wslVersionOk(version)) {
    rows.push({ id: "wsl", ok: true, label: "Windows Subsystem for Linux (WSL 2)" })
  } else {
    rows.push({
      id: "wsl", ok: false, label: "Windows Subsystem for Linux (WSL 2)", fix: version ? "update-wsl" : "install-wsl",
      problem: version
        ? `WSL ${version.join(".")} is too old for Docker Desktop. Update it (Windows asks for permission), then restart Docker Desktop.`
        : "Windows Subsystem for Linux (WSL 2), which Docker Desktop needs, is not installed. Install it (Windows asks for permission), then restart the computer.",
    })
  }
  const state = virtualization()
  if (state.known && !state.hypervisor) {
    rows.push(state.firmware
      ? { id: "virtualization", ok: false, label: "Virtualization is turned on", fix: "install-wsl", problem: "Windows' Virtual Machine Platform is turned off. Installing WSL turns it on (Windows asks for permission); then restart the computer." }
      : { id: "virtualization", ok: false, label: "Virtualization is turned on", fix: "virtualization-help", url: virtualizationHelp, problem: "Virtualization is turned off in this computer's firmware (BIOS or UEFI). Restart into the firmware settings, turn on Intel VT-x, AMD-V or SVM, save, and start Windows again." })
  } else if (state.known) {
    rows.push({ id: "virtualization", ok: true, label: "Virtualization is turned on" })
  }
  return rows
}

// Whether Docker Desktop's own program runs, which tells "starting" from "closed" while the engine is not up.
export function dockerDesktopRunning({ platform = process.platform, run = runCommand } = {}) {
  if (platform === "win32") {
    const result = run("tasklist.exe", ["/FI", "IMAGENAME eq Docker Desktop.exe", "/FO", "CSV", "/NH"])
    return /docker desktop\.exe/i.test(decodeOutput(result.stdout))
  }
  if (platform === "darwin") return run("pgrep", ["-x", "Docker Desktop"]).status === 0 || run("pgrep", ["-f", "Docker.app"]).status === 0
  return false
}
