import assert from "node:assert/strict"
import { test } from "node:test"
import { accountRules, checkRegistration, registrationName } from "../accounts.mjs"
import { GameSession } from "../session.mjs"
import { ui } from "../strings.mjs"

test("account names are 6 to 21 letters or digits and passwords at least 6 characters", () => {
  const ok = { name: "Thorgrim", password: "secret1", repeat: "secret1" }
  assert.equal(checkRegistration(ok), undefined)
  assert.equal(checkRegistration({ ...ok, name: "x".repeat(accountRules.nameMin - 1) }), ui.register.errors.name)
  assert.equal(checkRegistration({ ...ok, name: "x".repeat(accountRules.nameMax + 1) }), ui.register.errors.name)
  assert.equal(checkRegistration({ ...ok, name: "x".repeat(accountRules.nameMax) }), undefined)
  // Punctuation would clash with the _M / _F suffix that rAthena reads, and with SQL-ish names.
  assert.equal(checkRegistration({ ...ok, name: "Thor_grim" }), ui.register.errors.name)
  assert.equal(checkRegistration({ ...ok, name: "Thor grim" }), ui.register.errors.name)
  assert.equal(checkRegistration({ ...ok, password: "short", repeat: "short" }), ui.register.errors.password)
  assert.equal(checkRegistration({ ...ok, repeat: "secret2" }), ui.register.errors.mismatch)
})

test("the registration name carries the sex suffix rAthena reads", () => {
  assert.equal(registrationName("Thorgrim", "Male"), "Thorgrim_M")
  assert.equal(registrationName("Freyja", "Female"), "Freyja_F")
})

function fakeNetwork(t) {
  const sockets = []
  const previous = { WebSocket: globalThis.WebSocket, location: globalThis.location }
  globalThis.location = new URL("http://localhost:8099/")
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    sent = []
    constructor(url) { this.url = url; sockets.push(this) }
    send(bytes) { this.sent.push(bytes) }
    receive(bytes) { this.onmessage({ data: Uint8Array.from(bytes).buffer }) }
    close() { this.readyState = 3 }
  }
  t.after(() => { globalThis.WebSocket = previous.WebSocket; globalThis.location = previous.location })
  return sockets
}

test("registering signs in with the suffixed name and explains a taken name", t => {
  const sockets = fakeNetwork(t)
  const names = []
  const events = []
  const session = new GameSession({ encodeLogin: name => { names.push(name); return Uint8Array.of(0x64, 0) }, decodeLoginReply: () => ({}) }, event => events.push(event))
  t.after(() => session.close())

  session.connect("token", "Freyja", "secret1", { register: "Female" })
  assert.deepEqual(names, ["Freyja_F"])
  sockets[0].onopen()
  const refusal = code => [0x3e, 0x08, code, 0, 0, 0, ...new Array(20).fill(0)]
  sockets[0].receive(refusal(1))
  assert.equal(events.at(-1).message, ui.register.taken)

  session.connect("token", "Freyja", "secret1", { register: "Female" })
  sockets[1].onopen()
  sockets[1].receive(refusal(3))
  assert.equal(events.at(-1).message, ui.register.limited)

  // A normal sign-in keeps its own wording for the same refusal code.
  session.connect("token", "Freyja", "secret1")
  assert.deepEqual(names.at(-1), "Freyja")
  sockets[2].onopen()
  sockets[2].receive(refusal(1))
  assert.equal(events.at(-1).message, ui.login.refused)
})

test("every way the login server can turn a player away is explained in plain English", t => {
  const sockets = fakeNetwork(t)
  const events = []
  const session = new GameSession({ encodeLogin: () => Uint8Array.of(0x64, 0), decodeLoginReply: () => ({}) }, event => events.push(event))
  t.after(() => session.close())
  const answer = packet => {
    session.connect("token", "Freyja", "secret1")
    const socket = sockets.at(-1)
    socket.onopen()
    socket.receive(packet)
    return events.at(-1).message
  }
  const long = (code, until = "") => [0x3e, 0x08, code, 0, 0, 0, ...Array.from(new TextEncoder().encode(until.padEnd(20, "\0")))]
  const short = code => [0x81, 0x00, code]

  assert.equal(answer(long(0)), ui.login.refused)
  assert.equal(answer(long(2)), "This account has expired.")
  assert.equal(answer(long(4)), "This account has been blocked by the GM team.")
  assert.equal(answer(long(6, "2030-01-01 10:00:00")), "This account is barred from signing in until 2030-01-01 10:00:00.")
  assert.equal(answer(long(7)), "The server is full. Try again in a few minutes.")
  assert.equal(answer(long(100)), "The server still has your last sign-in on record. Try again in a few minutes.")
  assert.equal(answer(long(77)), "The login server refused the sign-in (reason 77).")
  assert.equal(answer(short(1)), "The server is closed.")
  assert.equal(answer(short(2)), "Someone is already signed in with this account.")
  assert.equal(answer(short(8)), "The server still has your last sign-in on record. Try again in a few minutes.")
  assert.equal(answer(short(9)), "The login server refused the sign-in (reason 9).")
  for (const message of events.filter(event => event.type === "error").map(event => event.message)) {
    assert.doesNotMatch(message, /code \d/, "no raw code is shown without a sentence")
  }
})
