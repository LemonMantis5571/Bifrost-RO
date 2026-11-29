// The director: an MCP server (over stdin and stdout) that lets an AI assistant play Bifrost and film it, for
// showcase videos. It opens the game in a browser window of its own (Chrome or Edge, at the size of the video),
// signs in a director account, and offers tools to walk, talk, attack, press keys, move the camera smoothly,
// hide the interface, take screenshots and record the tab with its sound. Recordings land in recordings/ as
// WebM, and as MP4 too when ffmpeg is installed.
//
// It needs a running host (npm start, which writes .bifrost/host.json) and Docker for the director's account.
// Claude Code finds it through .mcp.json in the project folder. To use another browser or ffmpeg, set
// BIFROST_BROWSER or BIFROST_FFMPEG to the program's path.
import { spawn, spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { createInterface } from "node:readline"
import { database } from "../server/bots.mjs"

const root = path.resolve(import.meta.dirname, "..")
const log = message => process.stderr.write(`[director] ${message}\n`)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function poll(get, description, ms = 20000) {
  const end = Date.now() + ms
  for (;;) {
    const value = await get()
    if (value) return value
    if (Date.now() > end) throw new Error(`Timed out waiting for ${description}.`)
    await sleep(250)
  }
}

export function findBrowser(env = process.env, platform = process.platform, exists = existsSync) {
  if (env.BIFROST_BROWSER) return env.BIFROST_BROWSER
  const programs = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean)
  const candidates = platform === "win32"
    ? programs.flatMap(folder => [
      path.join(folder, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(folder, "Microsoft", "Edge", "Application", "msedge.exe"),
    ])
    : platform === "darwin"
      ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium"]
      : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge", "/snap/bin/chromium"]
  return candidates.find(file => exists(file))
}

function findFfmpeg() {
  const command = process.env.BIFROST_FFMPEG ?? "ffmpeg"
  return spawnSync(command, ["-version"], { stdio: "ignore" }).status === 0 ? command : undefined
}

// A Chrome DevTools Protocol connection, over the WebSocket that Node has built in.
class Cdp {
  #socket
  #id = 0
  #pending = new Map()
  #listeners = new Set()

  static async connect(url) {
    const socket = new WebSocket(url)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error(`Could not reach the browser at ${url}.`))
    })
    return new Cdp(socket)
  }

  constructor(socket) {
    this.#socket = socket
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.id !== undefined) {
        const waiting = this.#pending.get(message.id)
        this.#pending.delete(message.id)
        if (message.error) waiting?.reject(new Error(message.error.message))
        else waiting?.resolve(message.result)
      } else {
        for (const listener of this.#listeners) listener(message)
      }
    }
    socket.onclose = () => {
      for (const waiting of this.#pending.values()) waiting.reject(new Error("The browser closed."))
      this.#pending.clear()
      this.closed = true
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error("The browser closed."))
    const id = ++this.#id
    this.#socket.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }))
  }

  on(listener) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  close() {
    this.#socket.close()
  }
}

// Key names to what a keyboard sends, for keys that are not a single character.
const keyCodes = {
  Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Insert: 45, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, Space: 32,
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
}

export function keyEvent(key) {
  if (/^F([1-9]|1[0-2])$/.test(key)) return { key, code: key, windowsVirtualKeyCode: 111 + Number(key.slice(1)) }
  if (keyCodes[key]) return { key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: keyCodes[key] }
  if (/^[a-z]$/i.test(key)) return { key: key.toLowerCase(), code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), text: key.toLowerCase() }
  if (/^[0-9]$/.test(key)) return { key, code: `Digit${key}`, windowsVirtualKeyCode: key.charCodeAt(0), text: key }
  throw new Error(`Unknown key ${key}. Use F1 to F12, Enter, Escape, Insert, Tab, an arrow (ArrowLeft) or a letter or digit.`)
}

/** The SQL for the director's account: changed when there, added when not (the name is not a unique key). */
export function accountStatements({ username, password, group }) {
  const quote = value => `'${String(value).replaceAll("'", "''")}'`
  return [
    `UPDATE login SET user_pass=${quote(password)}, group_id=${group} WHERE userid=${quote(username)};`,
    `INSERT INTO login (userid, user_pass, sex, group_id) SELECT ${quote(username)}, ${quote(password)}, 'M', ${group}`
      + ` FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM login WHERE userid=${quote(username)});`,
  ].join("\n")
}

let browser
let screencast

async function host() {
  const file = path.join(root, ".bifrost", "host.json")
  const info = JSON.parse(await readFile(file, "utf8").catch(() => "null"))
  if (!info) throw new Error("No Bifrost host is running. Start one with npm start (add --bots 8 for a busy town), then try again.")
  return info
}

async function evaluate(expression) {
  if (!browser || browser.page.closed) throw new Error("The game is not open. Use the open tool first.")
  const result = await browser.page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails
    throw new Error((detail.exception?.description ?? detail.text ?? "The page refused.").split("\n")[0])
  }
  return result.result?.value
}

const direct = (method, ...args) => evaluate(`window.bifrostDirector.${method}(...${JSON.stringify(args)})`)

async function launch({ width, height }) {
  const executable = findBrowser()
  if (!executable) throw new Error("Neither Chrome nor Edge was found. Install one, or set BIFROST_BROWSER to a Chromium-based browser.")
  const { invite, url } = await host()
  const profile = path.join(root, ".bifrost", "director-browser")
  await mkdir(profile, { recursive: true })
  await rm(path.join(profile, "DevToolsActivePort"), { force: true })
  const child = spawn(executable, [
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", `--app=${invite}`,
    `--window-size=${width},${height + 40}`, "--window-position=30,30", "--force-device-scale-factor=1",
    "--no-first-run", "--no-default-browser-check", "--disable-sync", "--autoplay-policy=no-user-gesture-required",
    // The recording is of this tab: accepted without asking, as the director's own window.
    "--auto-accept-this-tab-capture", "--auto-select-tab-capture-source-by-title=Bifrost",
    // The game keeps drawing when the window is covered.
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    "--disable-features=CalculateNativeWinOcclusion,Translate",
  ], { stdio: "ignore" })
  child.on("exit", () => {
    if (browser?.child === child) browser = undefined
  })
  const port = await poll(async () => (await readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split(/\r?\n/)[0], "the browser to start")
  const target = await poll(async () => {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json()).catch(() => [])
    return targets.find(item => item.type === "page" && item.url.startsWith(url))
  }, "the game page")
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then(response => response.json())
  const page = await Cdp.connect(target.webSocketDebuggerUrl)
  const shell = await Cdp.connect(version.webSocketDebuggerUrl)
  browser = { child, page, shell, targetId: target.id, width, height }
  await page.send("Page.enable")
  await page.send("Runtime.enable")
  await poll(() => evaluate("Boolean(window.bifrostDirector && window.bifrost)").catch(() => false), "the game to load", 60000)
  await fit(width, height)
}

// Sizes the window so that the page itself is exactly width by height.
async function fit(width, height) {
  const { windowId } = await browser.shell.send("Browser.getWindowForTarget", { targetId: browser.targetId })
  await browser.shell.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } })
  for (let attempt = 0; attempt < 4; attempt++) {
    const inner = await evaluate("({ width: innerWidth, height: innerHeight })")
    if (inner.width === width && inner.height === height) return inner
    const { bounds } = await browser.shell.send("Browser.getWindowBounds", { windowId })
    await browser.shell.send("Browser.setWindowBounds", { windowId, bounds: { width: bounds.width + width - inner.width, height: bounds.height + height - inner.height } })
    await sleep(500)
  }
  const inner = await evaluate("({ width: innerWidth, height: innerHeight })")
  log(`The page is ${inner.width} by ${inner.height}; the screen may be too small for ${width} by ${height}.`)
  return inner
}

async function account({ administrator }) {
  const file = path.join(root, ".bifrost", "director.json")
  let saved = JSON.parse(await readFile(file, "utf8").catch(() => "null"))
  if (!saved) {
    saved = { username: "bifrostdirector", password: randomBytes(10).toString("hex"), character: "Heimdall" }
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, `${JSON.stringify(saved, null, 2)}\n`)
  }
  database(accountStatements({ ...saved, group: administrator ? 99 : 0 }), root)
  return saved
}

async function keyPress(key, { alt = false, ctrl = false, shift = false } = {}) {
  const event = keyEvent(key)
  const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (shift ? 8 : 0)
  await browser.page.send("Input.dispatchKeyEvent", { type: event.text && !modifiers ? "keyDown" : "rawKeyDown", modifiers, ...event })
  await browser.page.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers, ...event, text: undefined })
}

async function click({ x, y, button = "left", double = false }) {
  const send = (type, clickCount) => browser.page.send("Input.dispatchMouseEvent", { type, x, y, button, clickCount })
  await browser.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
  for (let count = 1; count <= (double ? 2 : 1); count++) {
    await send("mousePressed", count)
    await send("mouseReleased", count)
  }
}

async function finishRecording(name) {
  const folder = path.join(root, "recordings")
  await mkdir(folder, { recursive: true })
  const base = (name ?? `bifrost-${new Date().toISOString().replace(/[:.]/g, "-")}`).replace(/[^a-z0-9_-]+/gi, "-")
  if (screencast) {
    const { ffmpeg, stop, file } = screencast
    screencast = undefined
    stop()
    ffmpeg.stdin.end()
    await new Promise(resolve => ffmpeg.once("exit", resolve))
    const mp4 = path.join(folder, `${base}.mp4`)
    await rm(mp4, { force: true })
    await writeFile(mp4, await readFile(file))
    await rm(file, { force: true })
    return { mp4, note: "Recorded from screenshots of the page, without sound." }
  }
  const info = await direct("stopRecording")
  const parts = []
  const piece = 2 * 1024 * 1024
  for (let offset = 0; offset < info.size; offset += piece) parts.push(Buffer.from(await direct("recordingPart", offset, piece), "base64"))
  await direct("dropRecording")
  const webm = path.join(folder, `${base}.webm`)
  await writeFile(webm, Buffer.concat(parts))
  const result = { webm, seconds: info.seconds, bytes: info.size }
  const ffmpeg = findFfmpeg()
  if (!ffmpeg) return { ...result, note: "Install ffmpeg to get an MP4 as well." }
  const mp4 = path.join(folder, `${base}.mp4`)
  const exit = await new Promise(resolve => {
    const child = spawn(ffmpeg, ["-y", "-loglevel", "error", "-i", webm, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
      "-fps_mode", "cfr", "-r", String(browser?.fps ?? 60), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", mp4], { stdio: ["ignore", "ignore", "pipe"] })
    let errors = ""
    child.stderr.on("data", chunk => { errors += chunk })
    child.on("exit", code => resolve({ code, errors }))
  })
  return exit.code === 0 ? { ...result, mp4 } : { ...result, note: `ffmpeg could not make an MP4: ${exit.errors.trim().slice(0, 300)}` }
}

// Records with screenshots streamed from the browser into ffmpeg, for a browser that will not share its tab.
async function startScreencast(fps) {
  const ffmpeg = findFfmpeg()
  if (!ffmpeg) throw new Error("This browser would not share its tab, and ffmpeg (needed to record otherwise) is not installed.")
  const file = path.join(root, "recordings", `.screencast-${Date.now()}.mp4`)
  await mkdir(path.dirname(file), { recursive: true })
  const child = spawn(ffmpeg, ["-y", "-loglevel", "error", "-f", "image2pipe", "-use_wallclock_as_timestamps", "1", "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-fps_mode", "cfr", "-r", String(Math.min(fps, 30)), "-movflags", "+faststart", file], { stdio: ["pipe", "ignore", "ignore"] })
  const off = browser.page.on(message => {
    if (message.method !== "Page.screencastFrame") return
    child.stdin.write(Buffer.from(message.params.data, "base64"))
    browser.page.send("Page.screencastFrameAck", { sessionId: message.params.sessionId }).catch(() => {})
  })
  await browser.page.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: browser.width, maxHeight: browser.height, everyNthFrame: 1 })
  screencast = {
    ffmpeg: child, file,
    stop: () => {
      off()
      browser?.page.send("Page.stopScreencast").catch(() => {})
    },
  }
}

const number = (description, extra = {}) => ({ type: "number", description, ...extra })
const text = (description, extra = {}) => ({ type: "string", description, ...extra })
const flag = (description, extra = {}) => ({ type: "boolean", description, ...extra })
const schema = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false })

export const tools = [
  {
    name: "open",
    description: "Opens Bifrost in a browser window of its own, sized to the video (the page itself is width by height), signs in the director's account and enters the world. The account may use @commands (such as @warp prontera 156 185, @monster 1002 3 or @hide) unless administrator is false. Needs a running host (npm start).",
    inputSchema: schema({
      width: number("Width of the page in pixels", { default: 1920 }), height: number("Height of the page in pixels", { default: 1080 }),
      character: text("The director's character name (made when it does not exist)"), administrator: flag("Allow @commands", { default: true }),
    }),
    async run({ width = 1920, height = 1080, character, administrator = true }) {
      if (!browser || browser.page.closed) await launch({ width, height })
      else await fit(width, height)
      const saved = await account({ administrator })
      return direct("signIn", { username: saved.username, password: saved.password, character: character ?? saved.character })
    },
  },
  {
    name: "status",
    description: "Where the director is: map, cell, camera, whether the interface is hidden and recording is on, and who is nearby.",
    inputSchema: schema(),
    run: () => direct("status"),
  },
  {
    name: "screenshot",
    description: "A picture of the game as it is now, to see what the camera sees.",
    inputSchema: schema({ scale: number("Size of the picture, 0.2 to 1 of the page", { default: 0.5 }) }),
    async run({ scale = 0.5 }) {
      if (!browser) throw new Error("The game is not open. Use the open tool first.")
      const size = await evaluate("({ width: innerWidth, height: innerHeight })")
      const { data } = await browser.page.send("Page.captureScreenshot", {
        format: "jpeg", quality: 82, clip: { x: 0, y: 0, width: size.width, height: size.height, scale: Math.min(1, Math.max(0.2, scale)) },
      })
      return { image: data, mimeType: "image/jpeg" }
    },
  },
  {
    name: "walk",
    description: "Walks the character to a cell of the current map (status shows the current cell).",
    inputSchema: schema({ x: number("Cell x"), y: number("Cell y") }, ["x", "y"]),
    run: ({ x, y }) => direct("walk", x, y),
  },
  {
    name: "say",
    description: "Says a line in the public chat, or sends an @command.",
    inputSchema: schema({ text: text("What to say") }, ["text"]),
    run: ({ text: line }) => direct("say", line),
  },
  {
    name: "attack",
    description: "Attacks the nearest monster with this name (such as Poring) or this id.",
    inputSchema: schema({ target: text("Name or id") }, ["target"]),
    run: ({ target }) => direct("attack", target),
  },
  {
    name: "cast",
    description: "Uses a skill the character knows, by name (Storm Gust) or id: on itself, on the nearest monster or player called target, or on the ground at x and y (or under target) for an area skill. The game walks into range first when it has to.",
    inputSchema: schema({
      skill: text("Skill name or id"), target: text("Name or id of a monster or player"),
      x: number("Cell x, for an area skill"), y: number("Cell y, for an area skill"), level: number("Level to use (the highest known by default)"),
    }, ["skill"]),
    run: ({ skill, ...options }) => direct("cast", skill, options),
  },
  {
    name: "key",
    description: "Presses a key as the keyboard does: F1 to F9 use the skill bar, Insert sits down or stands up, alt with a letter opens a window (alt+S the skills, alt+E the inventory).",
    inputSchema: schema({ key: text("F1, Insert, Enter, Escape, a letter..."), alt: flag("Hold alt"), ctrl: flag("Hold ctrl"), shift: flag("Hold shift") }, ["key"]),
    async run({ key, alt, ctrl, shift }) {
      await keyPress(key, { alt, ctrl, shift })
      return true
    },
  },
  {
    name: "click",
    description: "Clicks a point of the page, in pixels from its top left corner (as seen in a screenshot at scale 1).",
    inputSchema: schema({ x: number("Pixels from the left"), y: number("Pixels from the top"), button: text("left or right", { enum: ["left", "right"] }), double: flag("A double click") }, ["x", "y"]),
    async run(options) {
      await click(options)
      return true
    },
  },
  {
    name: "camera",
    description: "Moves the camera smoothly: yaw is the angle round the character in degrees, pitch the angle above the ground (25 to 75), distance how far away (18 to 130, the game starts at 46). Leave one out to keep it. Returns when the move is done.",
    inputSchema: schema({ yaw: number("Degrees round the character"), pitch: number("Degrees above the ground"), distance: number("18 to 130"), seconds: number("How long the move takes", { default: 2 }) }),
    run: ({ seconds = 2, ...rest }) => direct("camera", { ...rest, seconds }),
  },
  {
    name: "orbit",
    description: "Circles the camera round the character, for an establishing shot. Returns when it is done.",
    inputSchema: schema({ degrees: number("How far to turn; negative turns the other way", { default: 360 }), seconds: number("How long it takes", { default: 20 }) }),
    run: options => direct("orbit", options),
  },
  {
    name: "interface",
    description: "Hides the windows, chat and bars for a clean shot, or shows them again. Name tags stay. While hidden the mouse does not reach the world, so a pointer resting on the window leaves no ring in the shot; click does not work then either.",
    inputSchema: schema({ shown: flag("Show the interface") }, ["shown"]),
    run: ({ shown }) => direct("setInterface", shown),
  },
  {
    name: "wait",
    description: "Waits, for a shot to play out.",
    inputSchema: schema({ seconds: number("Seconds, up to 120") }, ["seconds"]),
    async run({ seconds }) {
      await sleep(Math.min(120, Math.max(0, seconds)) * 1000)
      return true
    },
  },
  {
    name: "record_start",
    description: "Starts recording the game window, picture and sound.",
    inputSchema: schema({ fps: number("Frames per second", { default: 60 }), audio: flag("Record the game's sound", { default: true }) }),
    async run({ fps = 60, audio = true }) {
      if (!browser) throw new Error("The game is not open. Use the open tool first.")
      browser.fps = fps
      try {
        return await direct("startRecording", { fps, audio })
      } catch (error) {
        log(`Tab capture failed (${error.message}); recording from screenshots instead.`)
        await startScreencast(fps)
        return { mode: "screenshots", note: "This browser would not share its tab, so the recording has no sound and at most 30 frames a second." }
      }
    },
  },
  {
    name: "record_stop",
    description: "Stops recording and saves it in the project's recordings folder (WebM, and MP4 when ffmpeg is installed).",
    inputSchema: schema({ name: text("File name without extension") }),
    run: ({ name }) => finishRecording(name),
  },
  {
    name: "evaluate",
    description: "Runs JavaScript in the game page and gives back the result. window.bifrost holds the game (state, scene, controls) and window.bifrostDirector these tools.",
    inputSchema: schema({ expression: text("JavaScript") }, ["expression"]),
    run: ({ expression }) => evaluate(expression),
  },
  {
    name: "close",
    description: "Closes the director's browser window (the director's character signs out).",
    inputSchema: schema(),
    async run() {
      closeBrowser()
      return true
    },
  },
]

function closeBrowser() {
  if (!browser) return
  const { child, page, shell } = browser
  browser = undefined
  page.close()
  shell.close()
  child.kill()
}

function content(value) {
  if (value && typeof value === "object" && value.image) return { content: [{ type: "image", data: value.image, mimeType: value.mimeType }] }
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2) }] }
}

const write = message => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)

async function handle(message) {
  const { id, method, params = {} } = message
  try {
    if (method === "initialize") {
      return write({
        id,
        result: {
          protocolVersion: params.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "bifrost-director", version: "1.0.0" },
          instructions: "Directs and films Bifrost (Ragnarok Online in the browser) for showcase videos. Start with open, look with screenshot, frame shots with camera, orbit and interface, and wrap them in record_start and record_stop.",
        },
      })
    }
    if (method === "ping") return write({ id, result: {} })
    if (method === "tools/list") return write({ id, result: { tools: tools.map(({ run, ...tool }) => tool) } })
    if (method === "tools/call") {
      const tool = tools.find(item => item.name === params.name)
      if (!tool) return write({ id, result: { ...content(`There is no tool called ${params.name}.`), isError: true } })
      try {
        return write({ id, result: content(await tool.run(params.arguments ?? {})) })
      } catch (error) {
        return write({ id, result: { ...content(error.message), isError: true } })
      }
    }
    if (id !== undefined && !method?.startsWith("notifications/")) write({ id, error: { code: -32601, message: `Unknown method ${method}` } })
  } catch (error) {
    if (id !== undefined) write({ id, error: { code: -32603, message: error.message } })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const lines = createInterface({ input: process.stdin })
  lines.on("line", line => {
    if (!line.trim()) return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return write({ id: null, error: { code: -32700, message: "Could not read the message." } })
    }
    handle(message)
  })
  lines.on("close", () => {
    closeBrowser()
    process.exit(0)
  })
}
