// Directing the game from a script or an AI agent, for showcase videos: sign in, walk, talk, attack, press
// keys, move the camera smoothly, hide the interface for a clean shot, and record this tab with its sound.
//
// scripts/director.mjs drives these from outside, as an MCP server that opens the game in a browser window of
// its own. A browser that offers WebMCP (navigator.modelContext) gets the same actions as tools for its own
// assistant. Everything here goes through the same controls a player uses; nothing is sent to the server
// that the page would not send itself.
const toRadians = degrees => (degrees * Math.PI) / 180
const toDegrees = radians => (radians * 180) / Math.PI
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

function game() {
  const bifrost = window.bifrost
  if (!bifrost) throw new Error("The game has not finished loading yet.")
  return bifrost
}

async function until(test, description, ms = 20000) {
  const end = performance.now() + ms
  for (;;) {
    const value = test()
    if (value) return value
    if (performance.now() > end) throw new Error(`Timed out waiting for ${description}.`)
    await sleep(150)
  }
}

// Sets an input's value the way typing does, so the page's own listeners see it.
function fill(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.dispatchEvent(new Event("change", { bubbles: true }))
}

const visible = element => element && element.getClientRects().length > 0
const buttons = () => [...document.querySelectorAll("button")].filter(visible)

// One running camera move at a time; a new one replaces it.
let move

function animate(seconds, step) {
  move?.cancel()
  return new Promise(resolve => {
    let cancelled = false
    const start = performance.now()
    const frame = now => {
      if (cancelled) return resolve(false)
      const t = seconds > 0 ? clamp((now - start) / (seconds * 1000), 0, 1) : 1
      step(t)
      if (t < 1) requestAnimationFrame(frame)
      else resolve(true)
    }
    move = { cancel: () => { cancelled = true } }
    requestAnimationFrame(frame)
  })
}

// Eases in and out, so camera moves start and stop gently.
const ease = t => t * t * (3 - 2 * t)

let recording

const director = {
  /** Where the game is: signed in or not, the map, the position and who is around. */
  status() {
    const bifrost = window.bifrost
    if (!bifrost) return { loaded: false }
    const snapshot = bifrost.snapshot()
    const camera = bifrost.scene.camera
    return {
      loaded: true,
      inGame: Boolean(snapshot.map),
      map: snapshot.map,
      position: snapshot.position,
      character: snapshot.self?.name,
      job: snapshot.self?.job,
      camera: { yaw: Math.round(toDegrees(camera.yaw)), pitch: Math.round(toDegrees(camera.pitch)), distance: Math.round(camera.distance) },
      interfaceHidden: document.documentElement.classList.contains("director-clean"),
      recording: Boolean(recording?.recorder && recording.recorder.state === "recording"),
      nearby: snapshot.actors.filter(actor => actor.kind !== "npc" || actor.name).slice(0, 40)
        .map(actor => ({ id: actor.id, name: actor.name, kind: actor.kind, x: Math.round(actor.cell?.x ?? 0), y: Math.round(actor.cell?.y ?? 0) })),
      chat: snapshot.chat.slice(-5),
    }
  },

  /** Signs in from the sign-in screen and enters the world with `character`, making it when it is not there. */
  async signIn({ username, password, character }) {
    await until(() => window.bifrost, "the game to load")
    if (game().state.map) return director.status()
    const fields = await until(() => {
      const inputs = [...document.querySelectorAll("form input")].filter(visible)
      return inputs.length >= 2 && inputs
    }, "the sign-in screen")
    fill(fields[0], username)
    fill(fields[1], password)
    fields[0].form.requestSubmit()
    // The character list: a button for each character ("Play") and one to make another, which opens the form. An
    // account without characters has the form at once.
    const pick = () => buttons().find(button => button.textContent.includes(character) && /play/i.test(button.textContent))
    const newName = () => [...document.querySelectorAll("form")].filter(visible)
      .find(form => [...form.querySelectorAll("button")].some(button => /create character/i.test(button.textContent)))
      ?.querySelector("input")
    const another = () => buttons().find(button => /^new character$/i.test(button.textContent))
    await until(() => pick() || newName() || another(), "the character list")
    if (!pick()) {
      if (!newName()) another().click()
      fill(newName(), character)
      newName().form.requestSubmit()
      await until(pick, `the new character ${character}`)
    }
    pick().click()
    await until(() => game().state.map, "the map")
    await sleep(1500)
    return director.status()
  },

  walk(x, y) {
    const { controls } = game()
    controls.reset()
    controls.walkTo({ x: Math.round(x), y: Math.round(y) })
    return true
  },

  /** Says a line in the public chat, or sends an @command for an account that may use them. */
  say(text) {
    const form = /** @type {HTMLFormElement | null} */ (document.querySelector(".chat-form"))
    const input = form?.querySelector("input")
    if (!input) throw new Error("The chat is not open; sign in first.")
    fill(input, String(text))
    form.requestSubmit()
    return true
  },

  /** Attacks a monster (or, where that is allowed, a player) by its id or name, the nearest of that name. */
  attack(target) {
    const { scene, controls } = game()
    const self = scene.actors.get(scene.selfId)
    const here = self?.position(performance.now())
    const wanted = String(target).toLowerCase()
    const candidates = [...scene.actors.values()].filter(actor => actor.id !== scene.selfId
      && (String(actor.id) === wanted || (actor.name ?? "").toLowerCase() === wanted))
    if (!candidates.length) throw new Error(`Nothing called ${target} is in sight.`)
    const distance = actor => {
      const cell = actor.position(performance.now())
      return here ? Math.hypot(cell.x - here.x, cell.y - here.y) : 0
    }
    controls.attack(candidates.sort((a, b) => distance(a) - distance(b))[0])
    return true
  },

  /**
   * Uses a skill the character knows (by id or name): on itself, on the nearest monster or player called
   * `target` (or with that id), or on the ground at `x`, `y` for an area skill (or under `target`). It aims the
   * skill and clicks the spot, as a player does, so the game walks into range first when it has to.
   * @param {any} skill
   * @param {{ target?: any, x?: number, y?: number, level?: number }} [options]
   */
  cast(skill, { target, x, y, level } = {}) {
    const { state, scene, controls, locale } = game()
    const wanted = String(skill).toLowerCase()
    const known = [...state.skills.values()].find(entry => entry.level
      && (String(entry.id) === wanted || locale.skill(entry.id).name.toLowerCase() === wanted))
    if (!known) throw new Error(`The character does not know ${skill}.`)
    const now = performance.now()
    let point
    if (target !== undefined) {
      const name = String(target).toLowerCase()
      const self = scene.actors.get(scene.selfId)?.position(now)
      const candidates = [...scene.actors.values()].filter(actor => actor.id !== scene.selfId && !actor.dead
        && (String(actor.id) === name || (actor.name ?? "").toLowerCase() === name))
      if (!candidates.length) throw new Error(`Nothing called ${target} is in sight.`)
      const away = actor => {
        const cell = actor.position(now)
        return self ? Math.hypot(cell.x - self.x, cell.y - self.y) : 0
      }
      const actor = candidates.sort((a, b) => away(a) - away(b))[0]
      point = actor.anchorPoint(scene.heightAt, now)
    } else if (x !== undefined && y !== undefined) {
      point = [Math.round(x) + 0.5, scene.heightAt(Math.round(x), Math.round(y)), -(Math.round(y) + 0.5)]
    }
    controls.reset()
    controls.aim({ id: known.id, level: Math.min(known.level, level ?? known.level), kind: known.kind, range: known.range, name: locale.skill(known.id).name })
    // A skill used on oneself goes off when aimed; the others wait for the click.
    if (!controls.aiming) return true
    if (!point) {
      controls.reset()
      throw new Error(`${locale.skill(known.id).name} needs a target or a cell (x and y).`)
    }
    const rect = scene.canvas.getBoundingClientRect()
    const spot = scene.camera.project(point, rect.width, rect.height)
    if (!spot) {
      controls.reset()
      throw new Error("That spot is not on screen.")
    }
    // Just above the feet, which is on the actor's body and on its cell.
    const options = { bubbles: true, cancelable: true, clientX: rect.left + spot.x, clientY: rect.top + spot.y - 4, button: 0 }
    scene.canvas.dispatchEvent(new MouseEvent("click", options))
    return true
  },

  /** Presses a key as the keyboard would: "F1", "Insert", "Enter", or a letter with alt, ctrl or shift. */
  key(key, { alt = false, ctrl = false, shift = false } = {}) {
    const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^[0-9]$/.test(key) ? `Digit${key}` : key
    const options = { key, code, altKey: alt, ctrlKey: ctrl, shiftKey: shift, bubbles: true, cancelable: true }
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent("keydown", options))
    target.dispatchEvent(new KeyboardEvent("keyup", options))
    return true
  },

  /**
   * Moves the camera to a yaw and pitch (degrees) and a distance (18 to 130), over `seconds`. Leave one out
   * to keep it. The camera keeps following the character.
   * @param {{ yaw?: number, pitch?: number, distance?: number, seconds?: number }} [options]
   */
  camera({ yaw, pitch, distance, seconds = 0 } = {}) {
    const camera = game().scene.camera
    const from = { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance }
    const to = {
      yaw: yaw === undefined ? from.yaw : toRadians(yaw),
      pitch: pitch === undefined ? from.pitch : toRadians(clamp(pitch, 25, 75)),
      distance: distance === undefined ? from.distance : clamp(distance, 18, 130),
    }
    // The shorter way round.
    const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw))
    return animate(seconds, t => {
      const k = ease(t)
      camera.yaw = from.yaw + turn * k
      camera.pitch = from.pitch + (to.pitch - from.pitch) * k
      camera.distance = from.distance + (to.distance - from.distance) * k
    })
  },

  /** Turns the camera round the character by `degrees` (negative turns the other way) over `seconds`. */
  orbit({ degrees = 360, seconds = 20 } = {}) {
    const camera = game().scene.camera
    const start = camera.yaw
    return animate(seconds, t => { camera.yaw = start + toRadians(degrees) * t })
  },

  stopCamera() {
    move?.cancel()
    return true
  },

  /**
   * Hides or shows the windows, chat and bars, for a clean shot. Name tags stay with the characters. While
   * hidden the mouse does not reach the world either, so a pointer resting on the window leaves no ring or
   * highlight in the shot (the director's own actions do not need it).
   */
  setInterface(shown) {
    let style = document.getElementById("director-style")
    if (!style) {
      style = document.createElement("style")
      style.id = "director-style"
      style.textContent = ".director-clean #ui > :not(.name-tags) { visibility: hidden !important; } .director-clean #stage { pointer-events: none; }"
      document.head.append(style)
    }
    document.documentElement.classList.toggle("director-clean", !shown)
    if (!shown) document.getElementById("stage")?.dispatchEvent(new PointerEvent("pointerleave"))
    return true
  },

  /**
   * Records this tab, picture and sound. The browser asks which tab to share unless it was started to allow
   * this tab without asking (scripts/director.mjs does that).
   */
  async startRecording({ fps = 60, audio = true, bitsPerSecond = 16_000_000 } = {}) {
    if (recording?.recorder?.state === "recording") throw new Error("A recording is already running.")
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: fps, max: fps }, displaySurface: "browser", cursor: "never" },
      audio: audio ? { suppressLocalAudioPlayback: false } : false,
      preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude",
    })
    const type = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(item => MediaRecorder.isTypeSupported(item))
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bitsPerSecond, audioBitsPerSecond: 192_000 })
    const chunks = []
    recorder.ondataavailable = event => event.data.size && chunks.push(event.data)
    recorder.start(1000)
    recording = { recorder, stream, chunks, type, started: performance.now(), blob: undefined }
    // The picture is the page at its own size.
    return { type, width: innerWidth, height: innerHeight, frameRate: fps, audio: stream.getAudioTracks().length > 0 }
  },

  async stopRecording() {
    const current = recording
    if (!current?.recorder) throw new Error("Nothing is being recorded.")
    if (current.recorder.state !== "inactive") {
      await new Promise(resolve => {
        current.recorder.onstop = resolve
        current.recorder.stop()
      })
    }
    for (const track of current.stream.getTracks()) track.stop()
    current.blob = new Blob(current.chunks, { type: current.type })
    current.chunks.length = 0
    return { type: current.type, size: current.blob.size, seconds: Math.round((performance.now() - current.started) / 100) / 10 }
  },

  /** A piece of the finished recording as base64, for a script to save. */
  async recordingPart(offset, length) {
    const blob = recording?.blob
    if (!blob) throw new Error("There is no finished recording.")
    const bytes = new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  },

  dropRecording() {
    recording = undefined
    return true
  },
}

window.bifrostDirector = director

// WebMCP: a browser that lets pages offer tools to its assistant gets the director's actions.
const modelContext = navigator.modelContext
if (modelContext) {
  const text = value => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] })
  const number = description => ({ type: "number", description })
  const tools = [
    { name: "bifrost_status", description: "Where the player is in Ragnarok Online: map, position, camera and who is nearby.", inputSchema: { type: "object", properties: {} }, execute: async () => text(director.status()) },
    { name: "bifrost_walk", description: "Walks the character to a cell of the current map.", inputSchema: { type: "object", properties: { x: number("Cell x"), y: number("Cell y") }, required: ["x", "y"] }, execute: async ({ x, y }) => text(director.walk(x, y)) },
    { name: "bifrost_say", description: "Says a line in the public chat.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, execute: async ({ text: line }) => text(director.say(line)) },
    { name: "bifrost_attack", description: "Attacks the nearest monster with this name or id.", inputSchema: { type: "object", properties: { target: { type: "string" } }, required: ["target"] }, execute: async ({ target }) => text(director.attack(target)) },
    {
      name: "bifrost_camera", description: "Moves the camera: yaw and pitch in degrees, distance from 18 to 130, over some seconds.",
      inputSchema: { type: "object", properties: { yaw: number("Degrees round the character"), pitch: number("Degrees above the ground, 25 to 75"), distance: number("18 to 130"), seconds: number("How long the move takes") } },
      execute: async options => text(await director.camera(options)),
    },
    { name: "bifrost_interface", description: "Shows or hides the windows and bars.", inputSchema: { type: "object", properties: { shown: { type: "boolean" } }, required: ["shown"] }, execute: async ({ shown }) => text(director.setInterface(shown)) },
  ]
  try {
    if (typeof modelContext.registerTool === "function") for (const tool of tools) modelContext.registerTool(tool)
    else if (typeof modelContext.provideContext === "function") modelContext.provideContext({ tools })
  } catch (error) {
    console.warn(`WebMCP tools were not offered: ${error.message}`)
  }
}
