// The desktop app's main process. One window walks a player from a fresh computer to the Play and Friends links:
// the Docker checklist, the Ragnarok Online folder, Bifrost's five steps, then the links. A tray icon keeps
// Bifrost running when the window closes, and quitting stops the host and its game server cleanly. Bifrost's own
// work runs in a worker process (worker/worker.mjs) from the folder the app copies Bifrost's files to (root.ts).
import { spawn } from "node:child_process"
import { createWriteStream, existsSync, renameSync, type WriteStream } from "node:fs"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray } from "electron"
import electronUpdater from "electron-updater"
import type { Action, AdminConfig, CheckRow, LauncherState, PlayIn, ServerRates, ShareMode, StartOptions } from "../shared/api"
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
const windowIconPath = () => {
  const ico = path.join(iconDir, "icon.ico")
  return process.platform === "win32" && existsSync(ico) ? ico : path.join(iconDir, "icon.png")
}
const loadWindowIcon = () => nativeImage.createFromPath(windowIconPath())
const darkBg = "#0f141e"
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
  savingConfig: false,
}

let window: BrowserWindow | undefined
let gameWindow: BrowserWindow | undefined
let adminWindow: BrowserWindow | undefined
let tray: Tray | undefined
let worker: Worker | undefined
let checkTimer: NodeJS.Timeout | undefined
let checkInFlight = false
let lifecycleBusy = false
let launcherReloadedAfterCrash = false
let dockerOpened = false
// When the checklist first saw Docker Desktop starting, to say more if it takes too long.
let waitingSince: number | undefined
let gameServerStarted = false
let quitting = false
let quitDone = false
let toldAboutTray = false
let lastTrayKey = ""
let logsDirty = true
let cachedLogs = ""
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
  const file = settingsFile()
  const temp = `${file}.tmp`
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(temp, `${JSON.stringify({ share: state.share, playIn: state.playIn, bots: state.options.bots }, null, 2)}\n`)
  await rename(temp, file)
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
  logsDirty = true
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
  logFile.on("error", () => {
    logFile = undefined
  })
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

async function request<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
  if (!worker) await startWorker()
  return worker!.request<T>(method, params, timeoutMs)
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
    await readAdminConfig()
  } catch (error) {
    setState({ phase: "failed", error: (error as Error).message })
    return
  }
  await runChecks()
}

// Checks Docker, and keeps checking every few seconds until every row passes; then the folder.
async function runChecks() {
  clearTimeout(checkTimer)
  if (checkInFlight || state.busyFix || !["preparing", "checking", "failed", "stopped"].includes(state.phase)) return
  checkInFlight = true
  try {
    setState({ phase: "checking", checking: true, error: undefined })
    let rows: CheckRow[]
    try {
      rows = await request<CheckRow[]>("checklist", undefined, 30_000)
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
      if (state.phase === "checking") void runChecks()
    }, 4000)
  } finally {
    checkInFlight = false
  }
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

async function readAdminConfig() {
  try {
    const adminConfig = await request<AdminConfig>("adminConfig")
    setState({ adminConfig, configError: undefined })
  } catch (error) {
    log(`Could not load server settings: ${(error as Error).message}`)
  }
}

async function saveRates(patch: Partial<ServerRates>, restart = false) {
  setState({ savingConfig: true, configError: undefined, configNotice: undefined })
  try {
    const result = await request<{ config: AdminConfig; options: SavedHostOptions; requiresRestart: boolean; pushedLive: boolean }>(
      "saveRates",
      { patch, restart },
      restart ? 60_000 : 20_000,
    )
    savedHost = result.options
    const notice = state.phase === "running"
      ? (result.pushedLive
          ? (result.requiresRestart ? "Saved and restarted the game server." : "Applied live.")
          : (result.requiresRestart ? "Saved. Restart Bifrost to apply these changes." : "Saved."))
      : "Saved. These apply when Bifrost starts."
    setState(current => ({
      ...current,
      savingConfig: false,
      adminConfig: result.config,
      options: { ...current.options, ...result.options },
      configNotice: notice,
    }))
  } catch (error) {
    setState({ savingConfig: false, configError: (error as Error).message })
  }
}

function openAdminWindow(url: string) {
  if (!isLocalHttpUrl(url)) return
  if (adminWindow && !adminWindow.isDestroyed()) {
    adminWindow.loadURL(url)
    if (!hidden) {
      adminWindow.show()
      adminWindow.focus()
    }
    return
  }
  adminWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: "Bifrost Admin",
    icon: windowIconPath(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? darkBg : "#ffffff",
    autoHideMenuBar: true,
    show: !hidden,
    webPreferences: { sandbox: true, contextIsolation: true, offscreen: hidden },
  })
  const adminIcon = loadWindowIcon()
  if (!adminIcon.isEmpty()) adminWindow.setIcon(adminIcon)
  adminWindow.setMenuBarVisibility(false)
  const adminOrigin = new URL(url).origin
  adminWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//.test(target)) openExternal(target)
    return { action: "deny" }
  })
  adminWindow.webContents.on("will-navigate", (event, target) => {
    try {
      if (new URL(target).origin === adminOrigin) return
    } catch {
      // block invalid URL
    }
    event.preventDefault()
    if (/^https?:\/\//.test(target)) openExternal(target)
  })
  adminWindow.on("closed", () => {
    adminWindow = undefined
  })
  adminWindow.loadURL(url)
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
      await readAdminConfig()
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

async function restartHost() {
  if (lifecycleBusy) return
  lifecycleBusy = true
  try {
    await stopHost()
    await startHost()
  } finally {
    lifecycleBusy = false
  }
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

// Inline fallback shown in the game window when the local game server page fails to load or crashes.
function gameErrorPage(url: string, reason: string) {
  const safeUrl = url.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
  const safeReason = reason.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Bifrost</title></head>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0d111a;color:#e5e7eb;font-family:system-ui,sans-serif">
<div style="max-width:420px;padding:24px;text-align:center">
<h1 style="font-size:18px;margin:0 0 8px">Could not load the game</h1>
<p style="font-size:14px;color:#9ca3af;margin:0 0 18px">${safeReason}</p>
<button onclick="location.href='${safeUrl}'" style="padding:8px 16px;border-radius:6px;border:1px solid #374151;background:#1f2937;color:#f9fafb;cursor:pointer;font-size:14px">Reload</button>
</div></body></html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

// The player asked to play, so the game's window comes to the front.
function openGameWindow(url: string) {
  if (!/^https?:\/\//.test(url)) return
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
    icon: windowIconPath(),
    backgroundColor: "#0d111a",
    autoHideMenuBar: true,
    show: !hidden,
    webPreferences: { sandbox: true, contextIsolation: true, offscreen: hidden },
  })
  const gameIcon = loadWindowIcon()
  if (!gameIcon.isEmpty()) gameWindow.setIcon(gameIcon)
  gameWindow.setMenuBarVisibility(false)
  const gameOrigin = new URL(url).origin
  // Links the game opens (a wiki, the admin page) go to the browser, not into the game's window.
  gameWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//.test(target)) openExternal(target)
    return { action: "deny" }
  })
  gameWindow.webContents.on("will-navigate", (event, target) => {
    if (target.startsWith("data:")) return
    try {
      if (new URL(target).origin === gameOrigin) return
    } catch {
      // fall through and block malformed navigations
    }
    event.preventDefault()
    if (/^https?:\/\//.test(target)) openExternal(target)
  })
  gameWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || validatedURL.startsWith("data:")) return
    log(`Game window failed to load ${validatedURL}: ${errorDescription} (${errorCode})`)
    const target = state.links?.local ?? url
    if (gameWindow && !gameWindow.isDestroyed()) {
      void gameWindow.loadURL(gameErrorPage(target, errorDescription || "The game page stopped responding."))
    }
  })
  gameWindow.webContents.on("render-process-gone", (_event, details) => {
    log(`Game window renderer exited (${details.reason}).`)
    if (quitting || !gameWindow || gameWindow.isDestroyed()) return
    const target = state.links?.local ?? url
    void gameWindow.loadURL(gameErrorPage(target, "The game window crashed. Click Reload to jump back in."))
  })
  gameWindow.on("closed", () => {
    gameWindow = undefined
  })
  gameWindow.loadURL(url)
}

function isLocalHttpUrl(value: string) {
  try {
    const parsed = new URL(value)
    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
  } catch {
    return false
  }
}

function play(where: PlayIn = state.playIn, target = state.links?.local) {
  if (!target) return
  if (where === "browser") openExternal(target)
  else openGameWindow(target)
}

// ---- checklist buttons ----

// Runs a Windows program with administrator rights: Windows asks the player first.
function elevated(file: string, args: string[]) {
  return new Promise<boolean>(resolve => {
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`
    const list = args.map(quote).join(",")
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Start-Process -FilePath ${quote(file)} -ArgumentList ${list} -Verb RunAs -Wait`], { windowsHide: true })
    child.on("error", () => resolve(false))
    child.on("close", code => resolve(code === 0))
  })
}

async function fix(kind: CheckRow["fix"]) {
  if (state.busyFix) return
  const row = state.checklist.find(candidate => candidate.fix === kind && !candidate.ok)
  if (kind === "stop-other-bifrost") {
    clearTimeout(checkTimer)
    setState({ busyFix: kind })
    try {
      const result = await request<{ stopped: boolean; folder?: string }>("stopOtherBifrost", undefined, 45_000)
      log(result.stopped
        ? `Stopped the running Bifrost${result.folder ? ` from ${result.folder}` : ""}.`
        : `Could not stop the running Bifrost${result.folder ? ` from ${result.folder}` : ""}.`)
    } catch (error) {
      log(`Could not stop the running Bifrost: ${(error as Error).message}`)
    } finally {
      setState({ busyFix: undefined })
    }
    await runChecks()
    return
  }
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
      return restartHost()
    case "options":
      return changeStartOptions(action.options)
    case "save-rates":
      return saveRates(action.patch, Boolean(action.restart))
    case "apply-preset": {
      const preset = state.adminConfig?.serverPresets.find(candidate => candidate.id === action.presetId)
      if (preset) return saveRates(preset.patch, false)
      return
    }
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
    case "open-admin-window":
      if (state.links?.admin) openAdminWindow(state.links.admin)
      return
    case "open-other-game":
      if (isLocalHttpUrl(action.url)) play(state.playIn, action.url)
      return
    case "open-other-admin":
      if (isLocalHttpUrl(action.url)) await openExternal(action.url)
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
  else {
    try {
      clipboard.writeText(text)
    } catch (error) {
      log(`Could not copy to clipboard: ${(error as Error).message}`)
    }
  }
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
    width: 1160,
    height: 760,
    minWidth: 920,
    minHeight: 640,
    title: "Bifrost",
    icon: windowIconPath(),
    // The page follows the system's light or dark mode (src/renderer/src/main.tsx); so does the first paint.
    backgroundColor: nativeTheme.shouldUseDarkColors ? darkBg : "#ffffff",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(appDir, "out", "preload", "index.js"),
      sandbox: true,
      contextIsolation: true,
      offscreen: hidden,
    },
  })
  const mainIcon = loadWindowIcon()
  if (!mainIcon.isEmpty()) window.setIcon(mainIcon)
  window.setMenuBarVisibility(false)
  window.once("ready-to-show", () => !hidden && window?.show())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) openExternal(url)
    return { action: "deny" }
  })
  // Never let a stray drop or link navigate the privileged launcher window away from its UI. A dropped HTML file is a
  // file: address too, and would get this window's bridge to the host.
  const launcherPage = pathToFileURL(path.join(appDir, "out", "renderer", "index.html")).href
  window.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.split(/[?#]/)[0] === launcherPage) return
    event.preventDefault()
    if (/^https?:\/\//.test(url)) openExternal(url)
  })
  window.webContents.on("render-process-gone", (_event, details) => {
    log(`Launcher window renderer exited (${details.reason}).`)
    if (quitting || launcherReloadedAfterCrash || !window || window.isDestroyed()) return
    launcherReloadedAfterCrash = true
    window.reload()
  })
  window.on("unresponsive", () => log("Launcher window stopped responding briefly."))
  window.on("responsive", () => log("Launcher window is responding again."))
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
  const hasFriends = Boolean(state.links?.friends)
  const key = `${state.phase}|${hasFriends}`
  if (key === lastTrayKey) return
  lastTrayKey = key
  const tooltip = running
    ? "Bifrost is running"
    : state.phase === "starting"
      ? "Bifrost is starting…"
      : state.phase === "stopping"
        ? "Bifrost is stopping…"
        : "Bifrost"
  tray.setToolTip(tooltip)
  // Start is there only once Bifrost has been set up (a stopped or failed start); before that the window leads.
  const canStart = state.phase === "stopped" || state.phase === "failed"
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Bifrost", click: showWindow },
    { label: "Play", enabled: running, click: () => play() },
    { label: "Copy the Friends link", enabled: hasFriends, click: () => state.links?.friends && copyText(state.links.friends) },
    { type: "separator" },
    ...(canStart
      ? [{ label: "Start Bifrost", click: () => void startHost() }]
      : [
          { label: "Restart Bifrost", enabled: running, click: () => void restartHost() },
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
  adminWindow?.destroy()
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
  const check = () => autoUpdater.checkForUpdates().catch(error => log(`Could not check for a newer Bifrost: ${error.message}`))
  void check()
  setInterval(() => void check(), releaseCheckInterval).unref()
}

process.on("uncaughtException", error => {
  log(`Unexpected app error: ${error.stack ?? error.message}`)
})

process.on("unhandledRejection", reason => {
  log(`Unhandled app promise rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`)
})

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
    // Only bind the production AppUserModelID when packaged; in dev mode Windows has no Start Menu entry for it
    // and falls back to electron.exe's embedded atom icon on the taskbar.
    if (app.isPackaged) app.setAppUserModelId("io.github.lemonmantis5571.bifrost")
    Menu.setApplicationMenu(null)
    openLogFile()
    log(`Bifrost ${app.getVersion()} (Electron ${process.versions.electron}, Node ${process.versions.node})`)
    await readSettings()
    ipcMain.handle("state", () => state)
    ipcMain.handle("act", (_event, action: Action) => act(action))
    ipcMain.handle("logs", () => {
      if (logsDirty) {
        cachedLogs = logLines.join("\n")
        logsDirty = false
      }
      return cachedLogs
    })
    ipcMain.handle("game-server-log", () => request<string>("gameServerLog").catch(error => (error as Error).message))
    ipcMain.handle("admin-api", (_event, method: string, apiPath: string, body?: unknown) =>
      request("adminApi", { method, apiPath, body }, 35_000))
    ipcMain.handle("backup-database", async () => {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
      const saveOpts = {
        title: "Save SQL database backup",
        defaultPath: `bifrost-backup-${stamp}.sql`,
        filters: [{ name: "SQL Backup", extensions: ["sql"] }],
      }
      const chosen = window ? await dialog.showSaveDialog(window, saveOpts) : await dialog.showSaveDialog(saveOpts)
      if (chosen.canceled || !chosen.filePath) return { canceled: true }
      const { sql } = await request<{ sql: string }>("backupDatabase", undefined, 125_000)
      await writeFile(chosen.filePath, sql, "utf8")
      return { saved: chosen.filePath }
    })
    createWindow()
    if (!hidden) createTray()
    watchUpdates()
    await prepare()
  })
}
