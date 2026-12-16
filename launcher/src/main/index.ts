// The desktop app's main process. One window walks a player from a fresh computer to the Play and Friends links:
// the Docker checklist, the Ragnarok Online folder, Bifrost's five steps, then the links. A tray icon keeps
// Bifrost running when the window closes, and quitting stops the host and its game server cleanly. Bifrost's own
// work runs in a worker process (worker/worker.mjs) from the folder the app copies Bifrost's files to (root.ts).
import { spawn } from "node:child_process"
import { createWriteStream, existsSync, renameSync, type WriteStream } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray } from "electron"
import electronUpdater from "electron-updater"
import type { Action, CheckRow, LauncherState, PlayIn, ShareMode, StartOptions } from "../shared/api"
import { changeOptions, defaultOptions, startParams, type SavedHostOptions } from "../shared/options"
import { withPatience } from "./checks"
import { applyEvent, freshSteps, startingState, type HostEvent } from "./events"
import { releaseUpdate, type ReleaseStatus } from "../shared/release"
import { issueUrl, reportIssueUrl } from "../shared/report"
import { defaultDataRoot, syncRoot } from "./root"
import { Worker } from "./worker"

const { autoUpdater } = electronUpdater

// ---- where things are ----

const appDir = app.getAppPath()
// Packaged, Bifrost's files, the worker and cloudflared are resources beside the app; in development they come
// from launcher/bundle (npm run bundle) and launcher/worker.
const resources = app.isPackaged ? process.resourcesPath : path.join(appDir, "bundle")
const bundleDir = path.join(resources, "bifrost")
const workerScript = app.isPackaged ? path.join(process.resourcesPath, "worker", "worker.mjs") : path.join(appDir, "worker", "worker.mjs")
const iconDir = app.isPackaged ? path.join(process.resourcesPath, "icons") : path.join(appDir, "build")
const bundledCloudflared = path.join(resources, "bin", process.platform === "win32" ? "cloudflared.exe" : "cloudflared")
const root = defaultDataRoot()
// For trying the app on a computer someone is using (tests, screenshots): every window renders offscreen and is
// never shown, and nothing else opens either (no tray, notification, browser or Docker Desktop). The steps and
// buttons work as usual; DevTools (--remote-debugging-port) reads and drives the hidden window.
const hidden = process.env.BIFROST_HIDDEN_TEST === "1"
const settingsFile = () => path.join(app.getPath("userData"), "settings.json")

// ---- state ----

let state: LauncherState = {
  // Packaged, the app's version is Bifrost's (scripts/package.mjs); in development it is read from the bundle.
  version: app.getVersion(),
  platform: process.platform,
  phase: "preparing",
  checklist: [],
  checking: false,
  folderOk: false,
  suggestions: [],
  steps: freshSteps(),
  share: "off",
  playIn: "app",
  problems: [],
  warnings: 0,
  project: "bifrost",
  options: defaultOptions,
}

let window: BrowserWindow | undefined
let gameWindow: BrowserWindow | undefined
let tray: Tray | undefined
let worker: Worker | undefined
let checkTimer: NodeJS.Timeout | undefined
let dockerOpened = false
// When the checklist first saw Docker Desktop starting, to say more if it takes too long.
let waitingSince: number | undefined
let gameServerStarted = false
let quitting = false
let quitDone = false
let toldAboutTray = false
// What Bifrost has saved for helper NPCs and battleground bots, read from its settings by the worker.
let savedHost: SavedHostOptions | undefined

function setState(patch: Partial<LauncherState> | ((current: LauncherState) => LauncherState)) {
  state = typeof patch === "function" ? patch(state) : { ...state, ...patch }
  if (window && !window.isDestroyed()) window.webContents.send("state", state)
  updateTray()
}

async function readSettings() {
  try {
    const saved = JSON.parse(await readFile(settingsFile(), "utf8"))
    const share: ShareMode = ["off", "cloudflare", "lan"].includes(saved.share) ? saved.share : "off"
    const playIn: PlayIn = saved.playIn === "browser" ? "browser" : "app"
    setState({ share, playIn, options: changeOptions(state.options, { bots: saved.bots }) })
  } catch {
    // first run: the defaults
  }
}

async function saveSettings() {
  await mkdir(path.dirname(settingsFile()), { recursive: true })
  await writeFile(settingsFile(), `${JSON.stringify({ share: state.share, playIn: state.playIn, bots: state.options.bots }, null, 2)}\n`)
}

// ---- the log ----

// What the worker printed (the same lines npm start shows in a terminal) and what the app did, kept for the Logs
// window and written to a file for support.
const logLines: string[] = []
let logFile: WriteStream | undefined

function log(text: string) {
  // Docker and the bridge colour some lines for a terminal; the Logs window and the file get plain text.
  const plain = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "")
  for (const line of plain.split("\n")) {
    if (!line && logLines.at(-1) === "") continue
    logLines.push(line)
  }
  if (logLines.length > 5000) logLines.splice(0, logLines.length - 5000)
  logFile?.write(text.endsWith("\n") ? text : `${text}\n`)
}

function openLogFile() {
  const dir = app.getPath("logs")
  const file = path.join(dir, "bifrost.log")
  try {
    if (existsSync(file)) renameSync(file, path.join(dir, "bifrost.previous.log"))
  } catch {
    // an old log that cannot move is overwritten
  }
  logFile = createWriteStream(file, { flags: "w" })
}

// ---- the worker ----

function startWorker() {
  const env: NodeJS.ProcessEnv = { ...process.env }
  if (existsSync(bundledCloudflared)) env.BIFROST_CLOUDFLARED = bundledCloudflared
  worker = new Worker({
    script: workerScript,
    root,
    env,
    onOutput: log,
    onEvent: handleEvent,
    onExit: code => {
      log(`Bifrost's worker stopped (status ${code}).`)
      worker = undefined
      if (!quitting && ["starting", "running"].includes(state.phase)) {
        setState({ phase: "failed", error: "Bifrost stopped unexpectedly. The log says why.", links: undefined })
      }
    },
  })
  return worker.start()
}

async function request<T>(method: string, params?: unknown): Promise<T> {
  if (!worker) await startWorker()
  return worker!.request<T>(method, params)
}

function handleEvent(event: HostEvent) {
  if (event.type === "step" && event.number >= 3) gameServerStarted = true
  setState(current => applyEvent(current, event, current.links?.qr))
  if (event.type === "links") {
    if (event.friends && event.share === "lan") {
      request<string>("qr", { text: event.friends })
        .then(qr => setState(current => (current.links ? { ...current, links: { ...current.links, qr } } : current)))
        .catch(() => {})
    } else {
      setState(current => (current.links ? { ...current, links: { ...current.links, qr: undefined } } : current))
    }
  }
  // A host that stops by itself is told without taking the screen from someone who is playing.
  if (event.type === "stopped" && event.code && !quitting) notify("Bifrost stopped", "Open Bifrost from the tray to see why and start it again.")
}

// ---- the screens' flow ----

// Copies Bifrost's files where they run, starts the worker, and goes to the checklist.
async function prepare() {
  setState({ phase: "preparing", error: undefined, problems: [] })
  try {
    if (!app.isPackaged) {
      const stamp = JSON.parse(await readFile(path.join(bundleDir, "bundle.json"), "utf8").catch(() => "{}"))
      if (stamp.version) setState({ version: stamp.version })
    }
    const how = await syncRoot(bundleDir, root)
    log(how === "copied" ? `Bifrost's files are ready in ${root}` : `Bifrost runs from ${root}`)
    await startWorker()
    setState({ project: await request<string>("project") })
    await readHostOptions()
  } catch (error) {
    setState({ phase: "failed", error: (error as Error).message })
    return
  }
  await runChecks()
}

// Checks Docker, and keeps checking every few seconds until every row passes; then the folder.
async function runChecks() {
  clearTimeout(checkTimer)
  if (!["preparing", "checking", "failed", "stopped"].includes(state.phase)) return
  setState({ phase: "checking", checking: true, error: undefined })
  let rows: CheckRow[]
  try {
    rows = await request<CheckRow[]>("checklist")
  } catch (error) {
    setState({ phase: "failed", checking: false, error: (error as Error).message })
    return
  }
  if (!rows.some(row => row.waiting)) waitingSince = undefined
  else waitingSince ??= Date.now()
  setState({ checklist: withPatience(rows, waitingSince), checking: false })
  if (rows.every(row => row.ok)) {
    await afterDocker()
    return
  }
  // Docker Desktop installed but closed: open it once by itself, as npm start does.
  const closed = rows.find(row => row.id === "running" && row.fix === "open-docker" && !row.waiting)
  if (closed && !dockerOpened && !hidden) {
    dockerOpened = true
    await request("openDocker").catch(() => {})
  }
  checkTimer = setTimeout(() => {
    if (state.phase === "checking") runChecks()
  }, 4000)
}

async function afterDocker() {
  const found = await request<{ folder?: string; ok: boolean; problem?: string; suggestions?: string[] }>("gameFolder")
  setState({ folder: found.folder ?? found.suggestions?.[0], folderOk: found.ok, folderProblem: found.problem, suggestions: found.suggestions ?? [] })
  // A folder chosen before and still usable: start at once. The first time, the player confirms the folder.
  if (found.ok) await startHost()
  else setState({ phase: "folder" })
}

async function useFolder(folder: string) {
  const result = await request<{ folder: string; ok: boolean; problem?: string }>("saveGameFolder", { folder })
  setState({ folder: result.folder, folderOk: result.ok, folderProblem: result.problem })
}

async function chooseFolder() {
  const options = {
    title: "Choose your Ragnarok Online folder (the one with data.grf)",
    defaultPath: state.folder,
    properties: ["openDirectory" as const],
  }
  const chosen = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
  if (!chosen.canceled && chosen.filePaths[0]) await useFolder(chosen.filePaths[0])
}

// Helper NPCs and battleground bots as Bifrost has saved them; the window shows them until the player changes one.
async function readHostOptions() {
  savedHost = await request<SavedHostOptions>("options")
  setState(current => ({ ...current, options: { ...current.options, ...savedHost } }))
}

async function startHost() {
  if (state.phase === "starting" || state.phase === "running") return
  setState(startingState)
  const options = state.options
  try {
    const result = await request<{ started: boolean }>("start", { share: state.share, ...startParams(options, savedHost) })
    if (result.started) {
      setState({ runningOptions: options })
      await readHostOptions()
    }
  } catch (error) {
    setState({ phase: "failed", error: (error as Error).message })
  }
}

async function stopHost() {
  if (state.phase !== "running" && state.phase !== "starting") return
  setState({ phase: "stopping" })
  await request("stop").catch(() => {})
  setState({ phase: "stopped", links: undefined, runningOptions: undefined })
}

async function changeStartOptions(change: Partial<StartOptions>) {
  setState({ options: changeOptions(state.options, change) })
  await saveSettings()
}

async function changeShare(mode: ShareMode) {
  setState({ share: mode })
  await saveSettings()
  if (state.phase === "running") await request("share", { mode }).catch(error => log(`Could not change sharing: ${(error as Error).message}`))
}

// ---- playing ----

// The player asked to play, so the game's window comes to the front.
function openGameWindow(url: string) {
  if (gameWindow && !gameWindow.isDestroyed()) {
    gameWindow.loadURL(url)
    if (!hidden) {
      gameWindow.show()
      gameWindow.focus()
    }
    return
  }
  gameWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title: "Bifrost",
    icon: path.join(iconDir, "icon.png"),
    backgroundColor: "#0d111a",
    autoHideMenuBar: true,
    show: !hidden,
    webPreferences: { sandbox: true, contextIsolation: true, offscreen: hidden },
  })
  gameWindow.setMenuBarVisibility(false)
  // Links the game opens (a wiki, the admin page) go to the browser, not into the game's window.
  gameWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    openExternal(target)
    return { action: "deny" }
  })
  gameWindow.on("closed", () => {
    gameWindow = undefined
  })
  gameWindow.loadURL(url)
}

function play(where: PlayIn = state.playIn) {
  const url = state.links?.local
  if (!url) return
  if (where === "browser") openExternal(url)
  else openGameWindow(url)
}

// ---- checklist buttons ----

// Runs a Windows program with administrator rights: Windows asks the player first.
function elevated(file: string, args: string[]) {
  return new Promise<boolean>(resolve => {
    const list = args.map(arg => `'${arg}'`).join(",")
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Start-Process -FilePath '${file}' -ArgumentList ${list} -Verb RunAs -Wait`], { windowsHide: true })
    child.on("error", () => resolve(false))
    child.on("close", code => resolve(code === 0))
  })
}

async function fix(kind: CheckRow["fix"]) {
  const row = state.checklist.find(candidate => candidate.fix === kind && !candidate.ok)
  if ((kind === "download" || kind === "virtualization-help") && row?.url) await openExternal(row.url)
  else if (kind === "open-docker") await request("openDocker").catch(() => {})
  else if (kind === "install-wsl") await elevated("wsl.exe", ["--install", "--no-distribution"])
  else if (kind === "update-wsl") await elevated("wsl.exe", ["--update"])
  else if (kind === "linux-containers") {
    const cli = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "DockerCli.exe")
    spawn(cli, ["-SwitchLinuxEngine"], { windowsHide: true, detached: true, stdio: "ignore" }).on("error", () => {}).unref()
  }
  await runChecks()
}

// ---- actions from the window ----

async function act(action: Action) {
  switch (action.type) {
    case "recheck":
      if (state.phase === "failed" && !worker) return prepare()
      if (state.phase === "failed" || state.phase === "stopped") {
        setState({ phase: "checking" })
      }
      return runChecks()
    case "fix":
      return fix(action.fix)
    case "choose-folder":
      await chooseFolder()
      // From the failure screen, a newly chosen folder goes back to the folder screen to start from there.
      if (state.phase === "failed") setState({ phase: "folder" })
      return
    case "use-folder":
      return useFolder(action.folder)
    case "start":
      // From the folder screen, the folder shown is saved first; one that turns out unusable stays on that screen.
      if (action.folder) {
        await useFolder(action.folder)
        if (!state.folderOk) return
      }
      return startHost()
    case "stop":
      return stopHost()
    case "restart":
      await stopHost()
      return startHost()
    case "options":
      return changeStartOptions(action.options)
    case "share":
      return changeShare(action.mode)
    case "play":
      return play(action.where)
    case "play-in":
      setState({ playIn: action.where })
      return saveSettings()
    case "copy":
      copyText(action.text)
      return
    case "open-admin":
      if (state.links?.admin) await openExternal(state.links.admin)
      return
    case "open-url":
      if (/^https:\/\//.test(action.url)) await openExternal(action.url)
      return
    case "show-logs-folder":
      await shell.openPath(app.getPath("logs"))
      return
    case "show-error-log":
      // Explorer (or Finder) opens on the file, selected, for the player to attach it; a hidden test only logs it.
      if (!state.report) return
      if (hidden) log(`(hidden test) would show ${state.report.file}`)
      else shell.showItemInFolder(state.report.file)
      return
    case "report-issue":
      // The bug form opens with the log filled in when it fits in the address; it goes on the clipboard as well, for
      // a log too long for that.
      if (state.report) copyText(state.report.text)
      await openExternal(state.report ? reportIssueUrl(state.report, app.getVersion()) : issueUrl)
      return
    case "install-update":
      return quit({ install: true })
    case "quit":
      return quit()
  }
}

// ---- window and tray ----

// Opens a page in the browser; in a hidden test it is only logged.
async function openExternal(url: string) {
  if (hidden) log(`(hidden test) would open ${url}`)
  else await shell.openExternal(url)
}

// Puts text on the clipboard; a hidden test leaves the clipboard of the person at the computer alone and logs it.
function copyText(text: string) {
  if (hidden) log(`(hidden test) would copy ${text.length} characters: ${text.split("\n")[0].slice(0, 80)}`)
  else clipboard.writeText(text)
}

// A desktop notification, which never takes the focus from a game.
function notify(title: string, body: string) {
  if (!hidden && Notification.isSupported()) new Notification({ title, body, silent: true }).show()
}

// Brings the window to the front, only ever because the player asked: the app opened, or they clicked the tray.
function showWindow() {
  if (hidden) return
  if (!window || window.isDestroyed()) createWindow()
  else {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
}

function createWindow() {
  window = new BrowserWindow({
    width: 980,
    height: 720,
    minWidth: 820,
    minHeight: 620,
    title: "Bifrost",
    icon: path.join(iconDir, "icon.png"),
    // The page follows the system's light or dark mode (src/renderer/src/main.tsx); so does the first paint.
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(appDir, "out", "preload", "index.js"),
      sandbox: true,
      contextIsolation: true,
      offscreen: hidden,
    },
  })
  window.setMenuBarVisibility(false)
  window.once("ready-to-show", () => !hidden && window?.show())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) openExternal(url)
    return { action: "deny" }
  })
  // While Bifrost runs, closing the window only hides it: the game keeps going for everyone, and the tray icon
  // brings the window back or quits.
  window.on("close", event => {
    if (quitting) return
    if (["starting", "running", "stopping"].includes(state.phase)) {
      event.preventDefault()
      window?.hide()
      if (!toldAboutTray) {
        toldAboutTray = true
        notify("Bifrost is still running", "Your friends can keep playing. Bifrost's icon in the tray opens this window again or quits.")
      }
    }
  })
  window.on("closed", () => {
    window = undefined
    if (!quitting && !["starting", "running", "stopping"].includes(state.phase)) quit()
  })
  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(path.join(appDir, "out", "renderer", "index.html"))
}

function updateTray() {
  if (!tray) return
  const running = state.phase === "running"
  tray.setToolTip(running ? "Bifrost is running" : "Bifrost")
  // Start is there only once Bifrost has been set up (a stopped or failed start); before that the window leads.
  const canStart = state.phase === "stopped" || state.phase === "failed"
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Bifrost", click: showWindow },
    { label: "Play", enabled: running, click: () => play() },
    { label: "Copy the Friends link", enabled: Boolean(state.links?.friends), click: () => state.links?.friends && copyText(state.links.friends) },
    { type: "separator" },
    ...(canStart
      ? [{ label: "Start Bifrost", click: () => void startHost() }]
      : [
          { label: "Restart Bifrost", enabled: running, click: () => void stopHost().then(startHost) },
          { label: "Stop Bifrost", enabled: running || state.phase === "starting", click: () => void stopHost() },
        ]),
    { type: "separator" },
    { label: running ? "Stop Bifrost and quit" : "Quit Bifrost", click: () => quit() },
  ]))
}

function createTray() {
  const image = nativeImage.createFromPath(path.join(iconDir, "tray.png"))
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)
  tray.on("click", showWindow)
  updateTray()
}

// ---- quitting ----

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), ms))])

// Stops the host, then this Bifrost's game server, so rAthena saves every character; installs a downloaded update
// on the way out.
async function quit({ install = false } = {}) {
  if (quitting) return
  quitting = true
  clearTimeout(checkTimer)
  setState({ phase: "stopping" })
  gameWindow?.destroy()
  if (worker) {
    await withTimeout(request("stop").catch(() => {}), 20_000)
    if (gameServerStarted) {
      log("Stopping the game server (it saves every character first)…")
      await withTimeout(request("stopGameServer").catch(() => {}), 60_000)
    }
    await worker.close().catch(() => {})
  }
  logFile?.end()
  quitDone = true
  if ((install || state.update?.state === "ready") && app.isPackaged) {
    autoUpdater.quitAndInstall(!install, install)
    return
  }
  app.exit(0)
}

// ---- updates ----

// How often an app that stays open in the tray looks again for a release it cannot install itself.
const releaseCheckInterval = 6 * 60 * 60 * 1000

// Asks Bifrost whether a newer release is out (the worker's updateStatus, which npm start uses too).
async function lookForRelease() {
  try {
    const status = await request<ReleaseStatus>("updateStatus", { current: app.getVersion() })
    const found = releaseUpdate(status)
    if (found) setState({ update: found })
  } catch (error) {
    log(`Could not check for a newer Bifrost: ${(error as Error).message}`)
  }
}

function watchUpdates() {
  if (!app.isPackaged || process.env.BIFROST_NO_UPDATES) return
  // macOS installs an update only into a signed app (Squirrel.Mac checks the signature), and this one is unsigned
  // until a Developer ID is set up (launcher/README.md), so macOS players download the new dmg themselves. The
  // window tells them when there is one, with a Download button: without it they never learned of a new release.
  if (process.platform === "darwin") {
    void lookForRelease()
    setInterval(() => void lookForRelease(), releaseCheckInterval).unref()
    return
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} } as never
  autoUpdater.on("update-available", info => setState({ update: { state: "downloading", version: info.version, percent: 0 } }))
  autoUpdater.on("download-progress", progress => setState(current => ({ ...current, update: { state: "downloading", version: current.update?.version, percent: progress.percent } })))
  autoUpdater.on("update-downloaded", info => setState({ update: { state: "ready", version: info.version } }))
  autoUpdater.on("error", error => log(`Could not check for a newer Bifrost: ${error.message}`))
  autoUpdater.checkForUpdates().catch(error => log(`Could not check for a newer Bifrost: ${error.message}`))
}

// ---- start ----

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", showWindow)
  app.on("before-quit", event => {
    if (quitDone) return
    event.preventDefault()
    quit()
  })
  app.on("window-all-closed", () => {
    // The tray keeps the app alive; quitting is explicit.
  })
  app.whenReady().then(async () => {
    app.setAppUserModelId("io.github.lemonmantis5571.bifrost")
    Menu.setApplicationMenu(null)
    openLogFile()
    log(`Bifrost ${app.getVersion()} (Electron ${process.versions.electron}, Node ${process.versions.node})`)
    await readSettings()
    ipcMain.handle("state", () => state)
    ipcMain.handle("act", (_event, action: Action) => act(action))
    ipcMain.handle("logs", () => logLines.join("\n"))
    ipcMain.handle("game-server-log", () => request<string>("gameServerLog").catch(error => (error as Error).message))
    createWindow()
    if (!hidden) createTray()
    watchUpdates()
    await prepare()
  })
}
