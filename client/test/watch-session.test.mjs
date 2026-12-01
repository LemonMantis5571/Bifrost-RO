// The viewer's side of a spectator link: the stream's packets become the game's own events, a viewer's
// session does nothing a player's would, and its choices go to the host.
import assert from "node:assert/strict"
import { test } from "node:test"
import { WatchSession, decodeFrame } from "../watch-session.mjs"

const base64 = bytes => Buffer.from(bytes).toString("base64")

// A stand-in for the browser's EventSource that the test feeds by hand.
class FakeSource {
  static last
  constructor(url) {
    this.url = url
    this.readyState = 1
    this.listeners = new Map()
    FakeSource.last = this
  }
  addEventListener(type, listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]) }
  emit(type, data) { for (const listener of this.listeners.get(type) ?? []) listener({ data }) }
  close() { this.readyState = 2 }
}

test("a packet frame decodes with the game's own decoder", () => {
  // ZC_BATTLEFIELD_NOTIFY_POINT: 0x02de, Guillaume 4, Croix 5.
  assert.deepEqual(decodeFrame(base64([0xde, 0x02, 4, 0, 5, 0])), { type: "battlegroundScore", lion: 4, eagle: 5 })
  assert.equal(decodeFrame(base64([0x01])), undefined)
})

test("a watch session hands on the camera's arrival and packets, and lets the viewer choose", async () => {
  const events = []
  const orders = []
  const session = new WatchSession(event => events.push(event), {
    invite: "a".repeat(32),
    EventSourceImpl: FakeSource,
    fetchImpl: async (url, init) => { orders.push({ url, body: JSON.parse(init.body) }); return { ok: true } },
  })
  assert.equal(session.idle, true)
  session.start({ arena: "bat_c01" })
  const source = FakeSource.last
  assert.match(source.url, /^\/watch\/a{32}\/stream\?arena=bat_c01$/)

  source.emit("hello", JSON.stringify({ viewer: "v1" }))
  source.emit("map", JSON.stringify({ map: "bat_c01.gat", position: { x: 100, y: 92 }, accountId: 2000012 }))
  source.emit("message", base64([0xde, 0x02, 4, 0, 5, 0]))
  source.emit("arenas", JSON.stringify({ bat_c01: 10 }))
  assert.deepEqual(events.map(event => event.type), ["map", "battlegroundScore", "spectateArenas"])
  assert.equal(session.accountId, 2000012)
  assert.equal(session.idle, false)

  // A viewer cannot act: whatever a player's session could be asked, this one answers false.
  assert.equal(session.move(1, 2), false)
  assert.equal(session.attack(5), false)
  assert.equal(session.battlegroundJoin("KVM (Level 80 and up)"), false)

  await session.follow("Galen")
  await session.watchArena("bat_a01")
  assert.deepEqual(orders.map(order => order.body), [{ viewer: "v1", follow: "Galen" }, { viewer: "v1", arena: "bat_a01" }])
  assert.match(orders[0].url, /\/watch\/a{32}\/control$/)

  // The host failing a camera ends the watch with an error for the page to show.
  source.emit("failed", JSON.stringify({ message: "Every spectator seat is taken." }))
  assert.equal(events.at(-1).type, "error")
  assert.equal(session.idle, true)
})
