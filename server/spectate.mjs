// Spectator links (Bifrost's own): anyone with the invite can watch the battlegrounds without a character.
//
// A viewer never talks to the game server. For each one the host signs in a camera: a character on an account
// of its own (bifrostcam1, 2, ...) that npc/custom/bifrost_spectate.txt makes invisible and moves on the host's
// word. The camera runs the client's own GameSession here in Node, and every map server packet it receives is
// passed to its viewer unchanged over a Server-Sent Events stream; the viewer's browser decodes and draws them
// with the game's own code (client/watch-session.mjs). The viewer's only say is what to watch: an arena, or one
// player to follow. A camera walks after the player it follows, unseen, and jumps to them when they are out of
// sight. Recording that same stream is what a replay would be.
//
//   GET  /watch/<invite>/stream            the stream: "hello" (the viewer's id), "map" (the camera arrived
//                                          somewhere), "arenas" (players on each arena) and packet frames
//   POST /watch/<invite>/control           { viewer, arena } or { viewer, follow } or { viewer, arenas: true }
import { randomBytes } from "node:crypto"
import path from "node:path"
import { quote } from "./bots/builds.mjs"
import { runSql } from "./docker.mjs"
import { readSettings, writeSettings } from "./files.mjs"

// The arenas a viewer can pick (bifrost_spectate.txt knows where their middle is), and the lobby.
export const spectatorArenas = Object.freeze(["bat_c01", "bat_c02", "bat_c03", "bat_a01", "bat_a02", "bat_b01", "bat_b02", "bat_room"])

// Packets a viewer does not need: the change of map, which comes as its own "map" message, the answers to the
// camera's whispers to its script, and NPC dialogs (text, next, close, menu, number and text input, cut-in
// pictures), which scripts open for the camera at login and which it closes itself.
const unrelayed = new Set([0x0091, 0x0098, 0x09df, 0x00b4, 0x00b5, 0x00b6, 0x00b7, 0x0142, 0x01d4, 0x01b3, 0x0145])
const replyPrefix = "bifrost:spectate"

// How much of the stream may wait in memory for one viewer. A page that has stopped reading (a phone put away with
// the tab open) would otherwise make the host keep every packet of the battle for it.
const maxWaiting = 4 * 1024 * 1024

/** Parses "bifrost:spectate arenas bat_c01=10,bat_a01=0" into { bat_c01: 10, bat_a01: 0 }, or undefined. */
export function parseArenas(text) {
  const match = /^bifrost:spectate arenas (.*)$/.exec(String(text ?? "").trim())
  if (!match) return undefined
  const counts = {}
  for (const pair of match[1].split(",")) {
    const [map, value] = pair.split("=")
    if (spectatorArenas.includes(map) && /^-?\d+$/.test(value ?? "")) counts[map] = Math.max(0, Number(value))
  }
  return counts
}

/**
 * Who a camera should keep in view when its viewer named nobody: on a battleground, a fighter of a team
 * (someone with a camp), the one nearest the camera, alive before dead.
 */
export function pickSubject(units, camps, from) {
  let best
  for (const unit of units.values()) {
    if (unit.kind !== 0 || !unit.position || !camps.get(unit.id)) continue
    const away = Math.hypot(unit.position.x - from.x, unit.position.y - from.y) + (unit.dead ? 1000 : 0)
    if (!best || away < best.away) best = { unit, away }
  }
  return best?.unit
}

/**
 * The hub. `root` is the checkout (for the camera accounts and the database), `maxViewers` how many cameras
 * may be signed in at once. `connect({ url, token })` is called when the bridge is up.
 * @param {{ root: string, maxViewers?: number, log?: (message: string) => void, now?: () => number, provisionCameras?: any, connectCamera?: any }} options
 */
export function createSpectateHub({ root, maxViewers = 8, log = (..._) => {}, now = () => Date.now(), provisionCameras, connectCamera }) {
  const file = path.join(root, ".bifrost", "cameras.json")
  const viewers = new Map()
  let bridge
  let accounts
  let modules

  async function load() {
    modules ??= {
      session: await import("../client/session.mjs"),
      codec: await import("../client/login-codec.mjs"),
      events: await import("../client/map-events.mjs"),
    }
    return modules
  }

  // The camera accounts: made the first time they are needed and kept in .bifrost/cameras.json. Each has one
  // level 1 character in the battleground lobby, and #BIFROST_SPECTATOR so the script hides it and obeys it.
  async function cameraAccounts() {
    if (accounts) return accounts
    const saved = await readSettings(file, { warn: log }) ?? []
    const list = Array.from({ length: maxViewers }, (_, i) => saved[i] ?? {
      username: `bifrostcam${i + 1}`, password: randomBytes(10).toString("hex"), name: `Bifrost Camera ${i + 1}`,
    })
    const sql = []
    for (const camera of list) {
      sql.push(`INSERT INTO login (userid, user_pass, sex, group_id) SELECT ${quote(camera.username)}, ${quote(camera.password)}, 'M', 0 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM login WHERE userid=${quote(camera.username)});`)
      sql.push(`UPDATE login SET user_pass=${quote(camera.password)} WHERE userid=${quote(camera.username)};`)
      sql.push(`INSERT INTO \`char\` (account_id, char_num, name, sex, class, base_level, job_level, hp, max_hp, sp, max_sp, last_map, last_x, last_y, save_map, save_x, save_y) SELECT account_id, 0, ${quote(camera.name)}, 'M', 0, 1, 1, 40, 40, 11, 11, 'bat_room', 154, 150, 'bat_room', 154, 150 FROM login WHERE userid=${quote(camera.username)} AND NOT EXISTS (SELECT 1 FROM \`char\` c WHERE c.account_id = login.account_id);`)
      sql.push(`INSERT INTO acc_reg_num (account_id, \`key\`, \`index\`, value) SELECT account_id, '#BIFROST_SPECTATOR', 0, 1 FROM login WHERE userid=${quote(camera.username)} ON DUPLICATE KEY UPDATE value = 1;`)
    }
    await runSql(sql.join("\n"), { cwd: root })
    await writeSettings(file, list)
    accounts = list
    return accounts
  }

  function send(viewer, event, data) {
    if (viewer.closed) return
    viewer.response.write(`${event ? `event: ${event}\n` : ""}data: ${data}\n\n`)
    if (viewer.response.writableLength > maxWaiting) {
      release(viewer)
      viewer.response.destroy()
    }
  }

  // Ends a stream whose camera is gone, and says why, so that the seat is free and the page does not go on showing
  // a battle that stands still.
  function lose(viewer, message) {
    if (viewer.closed) return
    log(`A spectator camera failed: ${message}`)
    send(viewer, "failed", JSON.stringify({ message }))
    release(viewer)
    viewer.response.end()
  }

  // One camera: sign in, enter the world, and pass every packet on.
  async function startCamera(viewer, camera) {
    const { session: { GameSession }, codec, events: { decodeMapPacket } } = await load()
    const units = new Map()
    const camps = new Map()
    let waiting = []
    // rAthena drops a whisper to a script while another script still holds the character (the login scripts
    // do for a moment after every arrival), so orders wait until the camera has settled and go one at a time.
    const orders = []
    let settledAt = Infinity
    let pumping
    let signedIn = false
    const pump = () => {
      if (pumping || viewer.closed) return
      const wait = settledAt - now()
      if (!orders.length || wait === Infinity) return
      pumping = setTimeout(() => {
        pumping = undefined
        if (viewer.closed) return
        if (now() < settledAt) return pump()
        session.whisper("npc:BifrostSpectate", orders.shift())
        settledAt = now() + 600
        pump()
      }, Math.max(0, wait))
    }
    viewer.order = text => {
      orders.push(text)
      pump()
    }
    const until = (predicate, ms = 20000) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The camera could not sign in in time.")), ms)
      waiting.push(event => {
        if (event.type === "error") { clearTimeout(timer); reject(new Error(event.message)); return true }
        if (!predicate(event)) return false
        clearTimeout(timer)
        resolve(event)
        return true
      })
    })
    const onFrame = (id, bytes) => {
      if (unrelayed.has(id)) return
      const event = decodeMapPacket(id, bytes)
      // rAthena tells a character that takes the GM hide "Invisible: On"; a viewer has no use for it.
      if (event?.type === "message" && /^Invisible: (On|Off)\.?$/.test(String(event.text ?? "").trim())) return
      if (event?.type === "message" && String(event.text ?? "").startsWith(replyPrefix)) {
        const arenas = parseArenas(event.text)
        if (arenas) send(viewer, "arenas", JSON.stringify(arenas))
        const woe = /^bifrost:spectate woe ([01])$/.exec(String(event.text).trim())
        if (woe) viewer.onWoe?.(woe[1] === "1")
        return
      }
      send(viewer, "", Buffer.from(bytes).toString("base64"))
    }
    const session = new GameSession(codec, event => {
      waiting = waiting.filter(listen => !listen(event))
      switch (event.type) {
        // The game server let go of the camera, by a restart for example. While it signs in, `until` answers this.
        case "error":
          if (signedIn) lose(viewer, event.message)
          break
        case "map":
          settledAt = now() + 1500
          pump()
          units.clear()
          camps.clear()
          viewer.position = event.position
          viewer.map = String(event.map).replace(/\.gat$/i, "")
          viewer.accountId = event.accountId
          send(viewer, "map", JSON.stringify({ map: event.map, position: event.position, accountId: event.accountId }))
          break
        case "entity": {
          if (event.id === viewer.accountId) break
          const old = units.get(event.id)
          units.set(event.id, { ...old, ...event, position: event.to ?? event.from ?? old?.position, name: event.name || old?.name || "" })
          // Names of players come only when asked; the viewer's page cannot ask, so the camera does.
          if (event.kind === 0 && !old) session.askName(event.id)
          break
        }
        case "name": {
          const unit = units.get(event.id)
          if (unit) unit.name = event.name
          break
        }
        case "vanish":
          if (event.reason === 1) { const unit = units.get(event.id); if (unit) unit.dead = true } else units.delete(event.id)
          break
        case "camp":
          if (event.camp) camps.set(event.id, event.camp)
          else camps.delete(event.id)
          break
        case "selfWalk":
          viewer.position = event.position
          break
        // A script that talks to the camera (at login, say) would hold every later whisper to its own script
        // in rAthena's queue until the talk ends, so the camera ends it at once.
        case "npcNext":
          session.npcContinue(event.id)
          break
        case "npcClose":
          session.npcCancel(event.id)
          settledAt = Math.max(settledAt, now() + 500)
          break
        case "npcMenu":
          session.npcSelect(event.id, 255)
          break
        case "npcInput":
          session.npcInput(event.id, event.kind, event.kind === "number" ? "0" : "")
          break
      }
    }, { onFrame })
    viewer.session = session
    viewer.units = units
    viewer.camps = camps
    session.connect(bridge.token, camera.username, camera.password)
    const list = await until(event => event.type === "characters")
    const mine = list.characters[0]
    if (!mine) throw new Error("The camera has no character.")
    session.select(mine.slot)
    await until(event => event.type === "map")
    signedIn = true
    viewer.order("arenas")
  }

  // Keeps the followed player in view: walk after them, or jump to them when they cannot be seen.
  function steer(viewer) {
    const { session, units, camps, position } = viewer
    if (!session || !position || viewer.closed) return
    const at = now()
    let subject = viewer.follow ? [...units.values()].find(unit => unit.kind === 0 && unit.name === viewer.follow) : undefined
    if (!viewer.follow && viewer.map?.startsWith("bat_") && viewer.map !== "bat_room") {
      const current = viewer.subject && units.get(viewer.subject)
      subject = current && !current.dead ? current : pickSubject(units, camps, position)
      viewer.subject = subject?.id
    }
    if (viewer.follow && !subject) {
      // Out of sight: jump next to them, at most every few seconds.
      if (at - (viewer.jumpedAt ?? 0) > 4000) {
        viewer.jumpedAt = at
        viewer.order(`follow ${viewer.follow}`)
      }
      return
    }
    if (!subject?.position) return
    const away = Math.max(Math.abs(subject.position.x - position.x), Math.abs(subject.position.y - position.y))
    if (away > 4) {
      const step = Math.min(away - 2, 10) / away
      session.move(Math.round(position.x + (subject.position.x - position.x) * step), Math.round(position.y + (subject.position.y - position.y) * step))
    }
  }

  const steering = setInterval(() => { for (const viewer of viewers.values()) steer(viewer) }, 700)
  steering.unref?.()

  function release(viewer) {
    if (viewer.closed) return
    viewer.closed = true
    clearInterval(viewer.heartbeat)
    viewer.session?.close()
    viewers.delete(viewer.id)
  }

  async function stream(request, response, url) {
    if (!bridge) {
      response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" })
      return response.end("The host is still starting.")
    }
    const list = await (provisionCameras ?? cameraAccounts)()
    const busy = new Set([...viewers.values()].map(viewer => viewer.camera.username))
    const camera = list.find(entry => !busy.has(entry.username))
    if (!camera) {
      response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" })
      return response.end("Every spectator seat is taken. Try again in a moment.")
    }
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" })
    const viewer = { id: randomBytes(8).toString("hex"), camera, response, closed: false }
    viewers.set(viewer.id, viewer)
    viewer.heartbeat = setInterval(() => !viewer.closed && response.write(": still here\n\n"), 15000)
    // IncomingMessage can close when the GET has been read while its SSE response is still open.
    // The camera belongs to the response, and is released only when that connection ends.
    response.on("close", () => release(viewer))
    send(viewer, "hello", JSON.stringify({ viewer: viewer.id }))
    const arena = url.searchParams.get("arena")
    const follow = url.searchParams.get("follow")
    try {
      await (connectCamera ?? startCamera)(viewer, camera)
      if (follow) control(viewer, { follow })
      else if (spectatorArenas.includes(arena)) control(viewer, { arena })
    } catch (error) {
      lose(viewer, error.message)
    }
  }

  /** @param {any} viewer @param {{ arena?: string, follow?: string, arenas?: boolean }} wish */
  function control(viewer, { arena, follow, arenas }) {
    if (!viewer.session) return false
    if (arenas) viewer.order("arenas")
    if (typeof follow === "string" && /^[^\0]{1,23}$/.test(follow)) {
      viewer.follow = follow
      viewer.jumpedAt = 0
      steer(viewer)
    }
    if (spectatorArenas.includes(arena)) {
      viewer.follow = undefined
      viewer.subject = undefined
      viewer.order(`map ${arena}`)
    }
    return true
  }

  // Asks the camera script about the War of Emperium, or starts or ends a practice one (the admin page's
  // buttons): a free camera signs in without a viewer, gives the order, hears the answer and signs out.
  // Resolves to whether a War of Emperium is on.
  async function woe(action = "status", minutes = 60) {
    if (!bridge) throw new Error("The host is still starting.")
    const list = await (provisionCameras ?? cameraAccounts)()
    const busy = new Set([...viewers.values()].map(viewer => viewer.camera.username))
    const camera = list.find(entry => !busy.has(entry.username))
    if (!camera) throw new Error("Every camera is in use by a spectator. Try again in a moment.")
    const viewer = { id: `woe-${randomBytes(4).toString("hex")}`, camera, response: { write() {}, end() {} }, closed: false }
    viewers.set(viewer.id, viewer)
    try {
      await (connectCamera ?? startCamera)(viewer, camera)
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("The game server did not answer about the War of Emperium.")), 15000)
        viewer.onWoe = on => { clearTimeout(timer); resolve(on) }
        viewer.order(action === "start" ? `woe start ${Math.round(minutes)}` : action === "stop" ? "woe stop" : "woe")
      })
    } finally {
      release(viewer)
    }
  }

  return {
    woe,
    send,
    connect(address) {
      bridge = address
      // GameSession reaches the bridge through location, as in a browser.
      globalThis.location = /** @type {any} */ (new URL(address.url))
    },
    // Answers /watch/<invite>/... ; `rest` is what follows the invite.
    async handle(request, response, rest, url) {
      if (rest === "stream" && request.method === "GET") return stream(request, response, url)
      if (rest === "control" && request.method === "POST") {
        let body = ""
        for await (const chunk of request) {
          body += chunk
          if (body.length > 512) break
        }
        let order
        try { order = JSON.parse(body) } catch { order = undefined }
        const viewer = viewers.get(order?.viewer)
        response.writeHead(viewer && control(viewer, order) ? 204 : 404)
        return response.end()
      }
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
      response.end("Not found")
    },
    get watching() { return viewers.size },
    close() {
      clearInterval(steering)
      for (const viewer of viewers.values()) {
        viewer.response.end()
        release(viewer)
      }
    },
  }
}
