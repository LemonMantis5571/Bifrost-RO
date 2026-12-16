// The desktop app's worker: a Node process (Electron's own, run as Node) that does Bifrost's work for the window,
// so a slow Docker command never freezes it. It loads Bifrost's modules from the folder the app keeps them in (the
// first argument), answers the app's requests over the IPC channel, and passes on the host's events
// (server/host-session.mjs). Its standard output is the app's log: Docker's and the bridge's output land there
// as they would in a terminal.
//
// Requests are { id, method, params }; answers are { id, result } or { id, error }; events are { event }.
import childProcess from "node:child_process"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { hideConsoles } from "./hide-consoles.mjs"

const root = path.resolve(process.argv[2] ?? process.cwd())
const bifrost = file => import(pathToFileURL(path.join(root, file)).href)

// Console programs started from here would each open a window of their own on Windows (hide-consoles.mjs).
if (process.platform === "win32") hideConsoles(childProcess)

const { withDockerOnPath, dockerChecklist, composeProject } = await bifrost("server/docker-doctor.mjs")
// Docker installed a minute ago is not yet on this process's PATH, and on macOS an app never sees /usr/local/bin.
Object.assign(process.env, withDockerOnPath(process.env))

const launcher = await bifrost("server/launcher.mjs")
const session = await bifrost("server/host-session.mjs")
const { qrSvg } = await bifrost("server/qr.mjs")
const admin = await bifrost("server/admin.mjs")

const send = message => process.send?.(message)
const emit = event => {
  // The log reads as the terminal would: the same lines npm start prints.
  // The terminal's QR code is drawn with colour codes; the window draws its own, so the log leaves it out.
  const printed = event.type === "links" ? { ...event, notes: event.notes.filter(note => typeof note === "string") } : event
  for (const [method, text] of session.terminalLines(printed)) (method === "log" ? console.log : console[method])(text)
  send({ event })
}

let host
let starting

// The options Bifrost has saved for helper NPCs and battleground bots (its settings, which the admin page edits too):
// helpers are on or off when all of them are, and "custom" when the admin page picked them one by one.
async function savedOptions() {
  const rates = await admin.readSavedRates(root)
  const npcs = Object.values({ ...admin.defaultNpcs, ...rates.npcs })
  const helpers = npcs.every(Boolean) ? "on" : npcs.some(Boolean) ? "custom" : "off"
  return { helpers, battlegroundBots: rates.battlegroundBots ? rates.battlegroundTier : "off" }
}

// The saved Ragnarok folder when it is still usable, else the folders found on this computer to choose from.
async function gameFolder({ folder } = {}) {
  if (folder) {
    const chosen = await launcher.gameFolderFrom(folder)
    const result = await launcher.checkGameFolder(chosen)
    return { folder: chosen, ok: result.ok, problem: result.problem }
  }
  const saved = (await launcher.readConfig(root)).assets
  if (saved) {
    const result = await launcher.checkGameFolder(saved)
    if (result.ok) return { folder: saved, ok: true }
    return { folder: saved, ok: false, problem: result.problem, suggestions: await launcher.findGameFolders() }
  }
  return { ok: false, suggestions: await launcher.findGameFolders() }
}

const number = value => (value === undefined || value === "" ? undefined : Number(value))

const methods = {
  checklist: () => dockerChecklist({ root }),
  openDocker: () => launcher.launchDockerDesktop(),
  gameFolder,
  async saveGameFolder({ folder }) {
    const result = await gameFolder({ folder })
    if (result.ok) await launcher.saveConfig(root, { assets: result.folder })
    return result
  },
  options: () => savedOptions(),
  // bots, helpers and bgBots are npm start's --bots, --helpers and --bg-bots; helpers and bgBots are left out to
  // keep what Bifrost has saved.
  async start({ share, bots = 0, helpers, bgBots } = {}) {
    if (host || starting) return { started: Boolean(host) }
    starting = session.startHost({
      root,
      chooseGameFolder: async () => {
        const result = await gameFolder()
        return result.ok ? { folder: result.folder } : { problem: result.problem ?? "Choose your Ragnarok Online folder first." }
      },
      share: share === "off" ? undefined : share,
      botCount: bots,
      helpers,
      bgBots,
      port: number(process.env.BIFROST_PORT),
      adminPort: number(process.env.BIFROST_ADMIN_PORT),
      open: false,
      cloudflared: process.env.BIFROST_CLOUDFLARED || "cloudflared",
    }, emit)
    try {
      host = await starting
    } catch (error) {
      console.error(`\n${error.message}`)
      send({ event: { type: "failed", message: error.message } })
      return { started: false }
    } finally {
      starting = undefined
    }
    if (!host) return { started: false }
    host.stopped.then(() => {
      host = undefined
    })
    return { started: true, links: host.links() }
  },
  async share({ mode }) {
    if (!host) return undefined
    return host.share(mode === "off" ? undefined : mode)
  },
  async stop() {
    if (!host) return { stopped: true }
    const running = host
    running.stop()
    await running.stopped
    return { stopped: true }
  },
  // Stops this Bifrost's game server containers, so rAthena saves every character before the app quits.
  stopGameServer: () => new Promise(resolve => {
    const child = childProcess.spawn("docker", ["compose", "stop", "--timeout", "30"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] })
    child.on("error", () => resolve({ stopped: false }))
    child.on("close", code => resolve({ stopped: code === 0 }))
  }),
  gameServerLog: () => new Promise(resolve => {
    const child = childProcess.spawn("docker", ["compose", "logs", "--no-color", "--tail", "300", "game"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] })
    let text = ""
    child.stdout.setEncoding("utf8").on("data", chunk => (text += chunk))
    child.stderr.setEncoding("utf8").on("data", chunk => (text += chunk))
    child.on("error", error => resolve(error.message))
    child.on("close", () => resolve(text))
  }),
  qr: ({ text }) => qrSvg(text, { quiet: 2, moduleSize: 6 }),
  project: () => composeProject(),
}

process.on("message", async message => {
  if (!message || typeof message.id !== "number") return
  const method = methods[message.method]
  try {
    if (!method) throw new Error(`Unknown request ${message.method}`)
    send({ id: message.id, result: await method(message.params ?? {}) })
  } catch (error) {
    send({ id: message.id, error: error?.message ?? String(error) })
  }
})

// The app closed the channel (it quit or crashed): stop the host so nothing is left running.
process.on("disconnect", async () => {
  if (host) {
    host.stop()
    await host.stopped
  }
  process.exit(0)
})

send({ ready: true, project: composeProject() })
