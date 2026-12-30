import assert from "node:assert/strict"
import { test } from "node:test"
import { accountRules, checkRegistration, registrationName } from "../accounts.mjs"
import { GameSession } from "../session.mjs"
import { ui } from "../strings.mjs"

// The dialogs the screens use (ui/menu.mjs) make an element as they load, before any test has a document.
globalThis.document = { addEventListener() {}, createElement: () => ({ dataset: {}, style: {}, append() {}, setAttribute() {}, addEventListener() {} }) }
const { createScreens } = await import("../ui/screens.mjs")

// The account screens need only ordinary elements and events until a portrait is drawn.
function accountScreens(t, callbacks) {
  const nodes = []
  class Element extends EventTarget {
    children = []
    dataset = {}
    classes = new Set()
    classList = {
      contains: key => this.classes.has(key),
      toggle: (key, on) => on ? this.classes.add(key) : this.classes.delete(key),
      remove: key => this.classes.delete(key),
    }
    setAttribute(name, value) { this[name] = value }
    append(...children) { this.children.push(...children) }
    replaceChildren(...children) { this.children = children }
    click() { if (!this.disabled) this.dispatchEvent(new Event("click")) }
    focus() {}
    remove() {}
  }
  const previous = globalThis.document
  globalThis.document = {
    documentElement: new Element(),
    body: new Element(),
    createElement(tag) {
      const node = new Element()
      node.tag = tag
      nodes.push(node)
      return node
    },
  }
  t.after(() => { globalThis.document = previous })
  const screens = createScreens(new Element(), callbacks)
  const find = name => nodes.find(node => [node.name, node.className, node.textContent, node.tag].includes(name))
  return { screens, find }
}

test("password visibility resets when changing forms and submitting a sign-in", t => {
  let sent
  const { find } = accountScreens(t, { onLogin: (name, password) => { sent = password } })
  const input = find("password")
  const toggle = find("password-toggle")
  toggle.click()
  assert.equal(input.type, "text")
  find(ui.login.createAccount).click()
  assert.equal(input.type, "password")
  find(ui.register.back).click()
  input.value = "secret1"
  toggle.click()
  find("form").dispatchEvent(new Event("submit"))
  assert.equal(sent, "secret1")
  assert.equal(input.type, "password")
  assert.equal(input.value, "")
})

test("managing a pending deletion targets its own character even when another slot is selected", t => {
  let cancelled
  const { screens, find } = accountScreens(t, { onDeleteCancel: character => { cancelled = character } })
  const pending = { slot: 1, name: "Freyja", map: "prontera", deleteDate: 120 }
  screens.showCharacters([{ slot: 0, name: "Thorgrim", map: "geffen" }, pending], true)
  const manage = find(ui.characters.manage)
  assert.equal(manage["aria-expanded"], "false")
  manage.click()
  assert.equal(manage["aria-expanded"], "true")
  const actions = find("character-list").children[1].children.find(node => node.className === "character-actions")
  actions.children.find(button => button.textContent === ui.characters.cancelDelete).click()
  assert.equal(cancelled, pending)
  screens.showCharacters([], true)
  assert.equal(manage.hidden, true)
  assert.equal(manage["aria-expanded"], "false")
})

test("deleting a character asks in the page, since Electron has no window.prompt", async t => {
  const deleted = []
  const { screens, find } = accountScreens(t, { onDeleteAccept: (character, birthdate) => deleted.push([character, birthdate]) })
  const ready = { slot: 0, name: "Freyja", map: "prontera", deleteDate: 1 }
  screens.showCharacters([ready], true)
  const answer = async act => {
    find("btn danger character-delete").click()
    const dialog = document.body.children.at(-1).children[0]
    act(dialog)
    await new Promise(resolve => setImmediate(resolve))
  }
  // Closing the question deletes nothing.
  await answer(dialog => dialog.children.at(-1).children[0].click())
  assert.deepEqual(deleted, [])
  // Accounts made by Bifrost have no birthdate of their own, so an empty answer is the default one.
  await answer(dialog => { dialog.children[1].value = ""; dialog.dispatchEvent(new Event("submit", { cancelable: true })) })
  await answer(dialog => { dialog.children[1].value = "991231"; dialog.dispatchEvent(new Event("submit", { cancelable: true })) })
  assert.deepEqual(deleted, [[ready, "000000"], [ready, "991231"]])
})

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
