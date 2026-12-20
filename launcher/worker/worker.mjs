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
const releases = await bifrost("server/releases.mjs")

const send = message => process.send?.(message)
const emit = event => {
  // The log reads as the terminal would: the same lines npm start prints.
  // The terminal's QR code is drawn with colour codes; the window draws its own, so the log leaves it out.
  const printed = event.type === "links" ? { ...event, notes: event.notes.filter(note => typeof note === "string") } : event
  for (const [method, text] of session.terminalLines(printed)) (method === "log" ? console.log : console[method])(text)
  send({ event })
}

let host
// The start under way (the whole of methods.start), and what stops it halfway (Stop or Quit while starting).
let starting
let stopStart

// The options Bifrost has saved for helper NPCs and battleground bots (its settings, which the admin page edits too):
// helpers are on or off when all of them are, and "custom" when the admin page picked them one by one.
// Starts the host with the window's choices: share, and bots, helpers and bgBots (npm start's --bots, --helpers and
// --bg-bots; helpers and bgBots are left out to keep what Bifrost has saved). A start that Stop ended is a stop,
// not a failure.
async function startHost({ share, bots = 0, helpers, bgBots }) {
  const controller = new AbortController()
  stopStart = controller
  let started
  try {
    started = await session.startHost({
      root,
      chooseGameFolder: async () => {
        const result = await gameFolder()
        return result.ok ? { folder: result.folder } : { problem: result.problem ?? "Choose your Ragnarok Online folder first." }
      },
      share: share === "off" ? undefined : share,
      // A share link that fails turns the Share switch off and leaves Bifrost running (whenTunnelCloses).
      shareCanFail: true,
      botCount: bots,
      helpers,
      bgBots,
      port: number(process.env.BIFROST_PORT),
      adminPort: number(process.env.BIFROST_ADMIN_PORT),
      open: false,
      cloudflared: process.env.BIFROST_CLOUDFLARED || "cloudflared",
      signal: controller.signal,
    }, emit)
  } catch (error) {
    if (controller.signal.aborted) {
      console.log("\nStopped before Bifrost was ready.")
      send({ event: { type: "stopped", code: 0 } })
    } else {
      console.error(`\n${error.message}`)
      send({ event: { type: "failed", message: error.message } })
    }
    return { started: false }
  } finally {
    stopStart = undefined
  }
  if (!started) return { started: false }
  host = started
  started.stopped.then(() => {
    if (host === started) host = undefined
  })
  return { started: true, links: started.links() }
}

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
  // Whether a newer Bifrost is out, as npm start says it (server/releases.mjs): the macOS app, which cannot update
  // itself until it is signed, shows it with a Download button.
  updateStatus: ({ current }) => releases.updateStatus({ current }),
  // bots, helpers and bgBots are npm start's --bots, --helpers and --bg-bots; helpers and bgBots are left out to
  // keep what Bifrost has saved.
  async start(params = {}) {
    if (host || starting) return { started: Boolean(host) }
    starting = startHost(params)
    try {
      return await starting
    } finally {
      starting = undefined
    }
  },
  async share({ mode }) {
    if (!host) return undefined
    return host.share(mode === "off" ? undefined : mode)
  },
  async stop() {
    // A start under way ends at its next step, or at once in a download; one that got all the way is stopped below.
    if (starting) {
      stopStart?.abort()
      await starting.catch(() => {})
    }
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
    const maxBytes = 512 * 1024
    let text = ""
    const append = chunk => {
      text += chunk
      if (text.length > maxBytes) text = text.slice(text.length - maxBytes)
    }
    child.stdout.setEncoding("utf8").on("data", append)
    child.stderr.setEncoding("utf8").on("data", append)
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

process.on("uncaughtException", error => {
  console.error(`Worker error: ${error?.stack ?? error?.message ?? error}`)
  process.exit(1)
})

process.on("unhandledRejection", reason => {
  console.error(`Unhandled worker error: ${reason instanceof Error ? (reason.stack ?? reason.message) : reason}`)
})

// The app closed the channel (it quit or crashed): abort any start in flight and stop the host cleanly.
process.on("disconnect", async () => {
  const finish = async () => {
    if (starting) {
      stopStart?.abort()
      await starting.catch(() => {})
    }
    if (host) {
      host.stop()
      await host.stopped
    }
  }
  await Promise.race([finish(), new Promise(resolve => setTimeout(resolve, 10_000))])
  process.exit(0)
})

send({ ready: true, project: composeProject() })
