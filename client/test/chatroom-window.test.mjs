// The Chat Room window (client/ui/chatroom.mjs): opening a room, talking in it, what its owner may do, and leaving.
// The packets and the state behind them are tested in chatroom.test.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createChatRoom } = await import("../ui/chatroom.mjs")

const words = ui.chatRoom
const fire = (node, type) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, clientX: 0, clientY: 0, preventDefault() {}, stopPropagation() {} }) }

function open() {
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me" })
  const sent = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) }
  const win = createChatRoom({ state, session, locale })
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const field = label => win.root.querySelectorAll("input").find(node => node.attributes["aria-label"] === label)
  const submit = () => fire(win.root.querySelector("form"), "submit")
  // "Anyone may come in" has its words beside it, not on it.
  const anyone = checked => { const tick = win.root.querySelectorAll("input").find(node => node.attributes.type === "checkbox"); tick.checked = checked; fire(tick, "change") }
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  // The menu a right click on a member opens.
  const menu = name => {
    document.body.children = []
    fire(win.root.querySelectorAll("li").find(node => node.querySelectorAll("span").some(span => span.textContent === name)), "contextmenu")
    return document.body.querySelectorAll("button")
  }
  // Comes into a room of these members, the first of them its owner.
  const enter = (...names) => {
    state.apply({ type: "chatRoom", id: 5, owner: 2000002, title: "Trade here", limit: 10, users: names.length, kind: 1 })
    state.apply({ type: "chatRoomEntered", id: 5, members: names.map((name, at) => ({ name, owner: at === 0 })) })
  }
  return { state, win, sent, button, field, submit, anyone, texts, menu, enter }
}

test("a room needs a title, holds 2 to 20 people, and has a password only when not everyone may come in", () => {
  const { win, sent, field, submit, anyone } = open()
  win.open()
  submit()
  assert.deepEqual(sent, [], "it has no title")
  field(words.roomTitle).value = " Trade here "
  field(words.limit).value = "99"
  field(words.password).value = "secret"
  submit()
  assert.deepEqual(sent, [["chatRoomCreate", { title: "Trade here", limit: 20, pub: true, password: "" }]])
  assert.ok(field(words.password).disabled)
  anyone(false)
  assert.equal(field(words.password).disabled, false)
  submit()
  assert.deepEqual(sent.at(-1), ["chatRoomCreate", { title: "Trade here", limit: 20, pub: false, password: "secret" }])
})

test("a room with a password keeps it when its owner changes something else, and never goes without one", () => {
  const { state, win, sent, button, field, submit, anyone } = open()
  win.open()
  field(words.roomTitle).value = "Trade here"
  anyone(false)
  submit()
  assert.deepEqual(sent, [], "a closed room needs a password")
  field(words.password).value = "secret"
  submit()
  state.apply({ type: "chatRoomCreated", result: 0 })
  button(words.change).click()
  field(words.roomTitle).value = "Closed soon"
  submit()
  assert.deepEqual(sent.at(-1), ["chatRoomChange", { title: "Closed soon", limit: 20, pub: false, password: "secret" }])
  button(words.change).click()
  field(words.password).value = ""
  const before = sent.length
  submit()
  assert.equal(sent.length, before)
})

test("a room that could not open keeps what was typed, and one that did shows its owner in it", () => {
  const { state, win, field, submit, texts } = open()
  win.open()
  field(words.roomTitle).value = "Trade here"
  submit()
  state.apply({ type: "chatRoomCreated", result: 2 })
  assert.equal(field(words.roomTitle).value, "Trade here")
  submit()
  state.apply({ type: "chatRoomCreated", result: 0 })
  assert.equal(field(words.roomTitle), undefined)
  assert.ok(texts("span").includes(words.count(1, 20)))
  assert.ok(texts("span").includes("Me"))
})

test("what is said goes to the room, and its lines tell who came in", () => {
  const { state, win, sent, field, submit, texts, enter } = open()
  enter("Bob", "Me")
  assert.ok(win.isOpen, "coming into a room opens its window")
  field(words.say).value = "  "
  submit()
  field(words.say).value = " Hello "
  submit()
  assert.deepEqual(sent, [["say", "Me", "Hello"]])
  assert.equal(field(words.say).value, "", "the line is free for the next words")
  field(words.say).value = "How a"
  state.apply({ type: "chatRoomJoined", name: "Eve", users: 3 })
  assert.ok(texts("p").includes(words.notes.memberJoined("Eve")))
  assert.ok(texts("span").includes(words.count(3, 10)))
  assert.equal(field(words.say).value, "How a", "what is being typed stays")
})

test("the owner changes the room, hands it over and kicks a member out, and nobody else can", () => {
  const { state, sent, button, field, submit, menu, enter } = open()
  enter("Bob", "Me", "Eve")
  assert.equal(button(words.change), undefined)
  assert.equal(menu("Eve").length, 0)

  state.apply({ type: "chatRoomRole", name: "Bob", owner: false })
  state.apply({ type: "chatRoomRole", name: "Me", owner: true })
  const [handOver, kick] = menu("Eve")
  assert.deepEqual([handOver, kick].map(node => node.textContent), [words.makeOwner, words.kick])
  handOver.click()
  kick.click()
  assert.deepEqual(sent, [["chatRoomOwner", "Eve"], ["chatRoomKick", "Eve"]])
  assert.equal(menu("Me").length, 0)

  button(words.change).click()
  assert.equal(field(words.roomTitle).value, "Trade here")
  field(words.roomTitle).value = "Closed soon"
  state.apply({ type: "chatRoomLeft", name: "Eve", users: 2, kicked: true })
  assert.equal(field(words.roomTitle).value, "Closed soon", "a member leaving does not undo the settings being changed")
  submit()
  assert.deepEqual(sent.at(-1), ["chatRoomChange", { title: "Closed soon", limit: 10, pub: true, password: "" }])
  assert.ok(field(words.say), "the room itself is shown again")
})

test("closing the window leaves the room once, and being kicked out closes it", () => {
  const { state, win, sent, button, enter } = open()
  enter("Bob", "Me")
  win.close()
  assert.deepEqual(sent, [["chatRoomLeave"]])
  state.apply({ type: "chatRoomLeft", name: "Me", users: 1, kicked: false })
  assert.deepEqual(sent, [["chatRoomLeave"]])

  enter("Bob", "Me")
  button(words.leave).click()
  assert.ok(win.isOpen, "until the server says so")
  state.apply({ type: "chatRoomLeft", name: "Me", users: 1, kicked: false })
  assert.equal(win.isOpen, false)
  assert.deepEqual(sent, [["chatRoomLeave"], ["chatRoomLeave"]])

  enter("Bob", "Me")
  state.apply({ type: "chatRoomLeft", name: "Me", users: 1, kicked: true })
  assert.equal(win.isOpen, false)
  assert.equal(sent.length, 2)
})
