import assert from "node:assert/strict"
import { test } from "node:test"
import { GameSession } from "../session.mjs"

test("the client moves through login, character selection and a split map response", t => {
  const sockets = []
  const previous = globalThis.WebSocket
  globalThis.location = new URL("http://localhost:8099/")
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    sent = []
    constructor(url) {
      this.url = url
      sockets.push(this)
    }
    send(bytes) { this.sent.push(bytes) }
    receive(bytes) { this.onmessage({ data: Uint8Array.from(bytes).buffer }) }
    close() { this.readyState = 3 }
  }
  const events = []
  const session = new GameSession({
    encodeLogin: () => Uint8Array.of(0x64, 0),
    decodeLoginReply: () => ({
      accountId: 42, sex: "Male", loginId1: 3, loginId2: 5, servers: [{ ip: "127.0.0.1", port: 6121 }],
    }),
  }, event => events.push(event))
  t.after(() => {
    session.close()
    globalThis.WebSocket = previous
    delete globalThis.location
  })
  assert.equal(session.idle, true)
  session.connect("invite-token", "test", "password")
  assert.equal(session.idle, false)
  const [login] = sockets
  login.onopen()
  assert.equal(login.url.searchParams.get("token"), "invite-token")
  login.receive([0xc4, 0x0a, 4, 0])
  const [, char] = sockets
  char.onopen()
  const list = new Uint8Array(202)
  list.set([0x6b, 0, 202, 0])
  list.set(new TextEncoder().encode("Tester"), 27 + 108)
  char.receive([42, 0, 0, 0, ...list.subarray(0, 20)])
  char.receive(list.subarray(20))
  assert.equal(events.at(-1).characters[0].name, "Tester")
  session.select(0)
  assert.deepEqual([...char.sent.at(-1)], [0x66, 0, 0])
  const next = new Uint8Array(156)
  next.set([0xc5, 0x0a, 2, 0, 0, 0])
  next.set(new TextEncoder().encode("prontera.gat"), 6)
  next.set([127, 0, 0, 1, 1, 20], 22)
  char.receive(next)
  const map = sockets.at(-1)
  map.onopen()
  assert.equal(map.url.searchParams.get("to"), "127.0.0.1:5121")
  map.receive([0x83, 0x02, 42, 0, 0, 0, 0xeb])
  map.receive([0x02, 0, 0, 0, 0, 0x26, 0xcb, 0x90, 5, 5, 0, 0])
  const entered = new Uint8Array(22)
  entered[0] = 0x91
  entered.set(new TextEncoder().encode("prontera.gat"), 2)
  entered.set([155, 0, 185, 0], 18)
  map.receive(entered)
  assert.deepEqual(events.at(-1), {
    type: "map", accountId: 42, map: "prontera.gat", position: { x: 155, y: 185 },
  })
  assert.deepEqual([...map.sent.at(-1)], [0x7d, 0])
  session.move(156, 185)
  assert.equal(map.sent.at(-1)[0], 0x5f)
  session.battlegroundJoin("KVM (Level 80 and up)", 2)
  assert.equal(new DataView(map.sent.at(-1).buffer).getUint16(2, true), 2)

  const peer = new Uint8Array(114)
  peer.set([0xfd, 0x09, 114, 0, 0, 43, 0, 0, 0])
  peer.set([0x26, 0xcb, 0x92, 0x70, 185, 0x88], 67)
  peer.set(new TextEncoder().encode("Peer"), 90)
  map.receive([0x0f, 0x01, 4, 0, ...peer])
  const peerEvent = events.at(-1)
  assert.equal(peerEvent.type, "entity")
  assert.equal(peerEvent.id, 43)
  assert.equal(peerEvent.name, "Peer")
  assert.equal(peerEvent.walking, true)
  assert.deepEqual(peerEvent.from, { x: 155, y: 185 })
  assert.deepEqual(peerEvent.to, { x: 156, y: 185 })
})
