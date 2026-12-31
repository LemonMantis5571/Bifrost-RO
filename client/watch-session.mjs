// The viewer's side of a spectator link (Bifrost's own; the host's side is server/spectate.mjs). It stands in for
// GameSession: the host's hidden camera receives the game, and this reads what it received from a Server-Sent
// Events stream, decodes each packet with the game's own decoder and hands the events on as a session would.
// A viewer cannot act in the world, so every request a player's session makes (walk, attack, talk...) does
// nothing here; the viewer only chooses what to watch.
import { decodeMapPacket } from "./map-events.mjs"

function bytesOf(base64) {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** One packet frame from the stream: the map server packet's id is its first two bytes, little-endian. */
export function decodeFrame(base64) {
  const bytes = bytesOf(base64)
  if (bytes.length < 2) return undefined
  return decodeMapPacket(bytes[0] | (bytes[1] << 8), bytes)
}

export class WatchSession {
  #notify
  #invite
  #source
  #viewer
  #accountId
  #phase = "idle"
  #EventSource
  #fetch

  /**
   * @param {(event: any) => void} notify
   * @param {{ invite?: string, EventSourceImpl?: any, fetchImpl?: (url: string, options?: any) => Promise<any> }} [options]
   */
  constructor(notify, { invite, EventSourceImpl = globalThis.EventSource, fetchImpl = (url, options) => globalThis.fetch(url, options) } = {}) {
    this.#notify = notify
    this.#invite = invite
    this.#EventSource = EventSourceImpl
    this.#fetch = fetchImpl
    // Whatever a player's session can be asked to do, a viewer's does nothing and says so with false.
    return new Proxy(this, {
      get(target, key) {
        if (key in target) {
          const value = Reflect.get(target, key, target)
          return typeof value === "function" ? value.bind(target) : value
        }
        return typeof key === "string" ? () => false : undefined
      },
    })
  }

  get accountId() { return this.#accountId }
  get characterId() { return 0 }
  get idle() { return this.#phase === "idle" }
  get watching() { return true }

  /**
   * Starts watching an arena (`bat_c01`, ...) or a player by name; with neither, the lobby.
   * @param {{ arena?: string, follow?: string }} [what]
   */
  start({ arena, follow } = {}) {
    this.close()
    this.#phase = "connecting"
    const query = new URLSearchParams()
    if (arena) query.set("arena", arena)
    if (follow) query.set("follow", follow)
    const source = new this.#EventSource(`/watch/${this.#invite}/stream?${query}`)
    this.#source = source
    source.addEventListener("hello", event => { this.#viewer = JSON.parse(event.data).viewer })
    source.addEventListener("map", event => {
      const { map, position, accountId } = JSON.parse(event.data)
      this.#accountId = accountId
      this.#phase = "playing"
      this.#notify({ type: "map", map, position, accountId })
    })
    source.addEventListener("arenas", event => this.#notify({ type: "spectateArenas", arenas: JSON.parse(event.data) }))
    source.addEventListener("failed", event => this.#lose(JSON.parse(event.data).message))
    source.addEventListener("message", event => {
      const decoded = decodeFrame(event.data)
      if (decoded) this.#notify(decoded)
    })
    source.addEventListener("error", () => {
      // The browser retries a dropped stream by itself, which would sign in a new camera; a viewer starts again
      // from the page instead.
      this.#lose("The spectator stream ended.")
    })
  }

  #lose(message) {
    if (this.#phase === "idle") return
    this.close()
    this.#notify({ type: "error", message })
  }

  #order(body) {
    if (!this.#viewer) return Promise.resolve(false)
    return this.#fetch(`/watch/${this.#invite}/control`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewer: this.#viewer, ...body }),
    }).then(response => response.ok, () => false)
  }

  watchArena(arena) { return this.#order({ arena }) }
  follow(name) { return this.#order({ follow: name }) }
  askArenas() { return this.#order({ arenas: true }) }

  close() {
    this.#source?.close()
    this.#source = undefined
    this.#viewer = undefined
    this.#phase = "idle"
  }
}
