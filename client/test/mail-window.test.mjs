// The Mail window (client/ui/mail.mjs): reading and emptying a mail, and writing one with Zeny and items. The packets
// and the state behind them are tested in mail.test.mjs; how many of an item go along is asked by main.mjs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

const { mailCost } = await import("../mail.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createMail } = await import("../ui/mail.mjs")

const words = ui.mail
// Lets the window finish drawing: it waits for the items' names first.
const drawn = () => new Promise(resolve => setImmediate(resolve))
const fire = (node, type, event = {}) => { for (const handler of node.listeners[type] ?? []) handler({ target: node, preventDefault() {}, stopPropagation() {}, ...event }) }

function open() {
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me", zeny: 10000 })
  const sent = [], attached = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }), jobName: job => `Job ${job}` }
  const win = createMail({ state, locale, assets: undefined, session, onAttach: index => attached.push(index) })
  win.open()
  const button = text => win.root.querySelectorAll("button").find(node => node.textContent === text)
  const field = name => ["input", "textarea"].flatMap(tag => win.root.querySelectorAll(tag)).find(node => node.attributes.name === name)
  const type = (name, value) => { field(name).value = value; fire(field(name), "input") }
  const texts = tag => win.root.querySelectorAll(tag).map(node => node.textContent)
  const slots = () => win.root.querySelectorAll("div").filter(node => node.attributes.role === "listitem")
  const drop = payload => fire(win.root, "drop", { dataTransfer: { types: ["application/x-bifrost"], getData: () => JSON.stringify(payload) } })
  // Turns to the Write tab and waits for the server to let a mail be written.
  const write = async () => {
    button(words.tabs.write).click()
    state.apply({ type: "mailWriting", ok: true })
    await drawn()
    sent.length = 0
  }
  return { state, win, sent, attached, button, field, type, texts, slots, drop, write }
}
const mail = (id, over = {}) => ({ id, inbox: 1, read: false, zeny: false, items: false, npc: false, from: "Bob", expires: 86400 * 3, title: `Mail ${id}`, ...over })

test("a mail is opened from the list, and can be deleted only once its Zeny and items are taken", async () => {
  const { state, sent, win, button, texts } = open()
  assert.deepEqual(sent, [["mailOpen"]])
  state.apply({ type: "mailList", mails: [mail(9, { zeny: true, items: true }), mail(8)] })
  await drawn()
  win.root.querySelectorAll("li")[0].click()
  assert.deepEqual(sent.at(-1), ["mailRead", 9, 1])
  state.apply({ type: "mailRead", inbox: 1, id: 9, text: "For you", zeny: 500, items: [{ id: 501, count: 3, identified: true }] })
  await drawn()
  assert.ok(texts("p").includes("For you"))
  sent.length = 0
  button(words.delete).click()
  button(words.takeZeny).click()
  button(words.takeItems).click()
  assert.deepEqual(sent, [["mailTakeZeny", 9, 1], ["mailTakeItems", 9, 1]])

  state.apply({ type: "mailTaken", what: "zeny", id: 9, result: 0 })
  await drawn()
  assert.ok(button(words.delete).disabled)
  state.apply({ type: "mailTaken", what: "items", id: 9, result: 0 })
  await drawn()
  assert.equal(button(words.takeItems), undefined)
  button(words.delete).click()
  assert.deepEqual(sent.at(-1), ["mailDelete", 9, 1])
  state.apply({ type: "mailDeleted", id: 9 })
  await drawn()
  assert.equal(win.root.querySelectorAll("li").length, 1)
  assert.equal(button(words.delete), undefined)
})

test("a mail needs a receiver, a title and the Zeny for its postage before it can be sent", async () => {
  const { state, sent, button, field, type, texts, write } = open()
  button(words.tabs.write).click()
  assert.deepEqual(sent.at(-1), ["mailWrite", ""], "the server is asked first")
  await drawn()
  assert.equal(field("receiver"), undefined)
  button(words.tabs.inbox).click()
  await write()
  type("receiver", " Alice ")
  button(words.send).click()
  type("title", "Hello")
  type("zeny", "9900")
  button(words.send).click()
  assert.deepEqual(sent, [], "2% on 9,900 Zeny is more than the player has left")
  assert.ok(texts("span").includes(words.cost(ui.shop.price(mailCost(9900, 0)))))
  type("zeny", "5000")
  type("text", "How are you?")
  button(words.send).click()
  assert.deepEqual(sent, [["mailSend", "Me", { receiver: "Alice", title: "Hello", text: "How are you?", zeny: 5000, receiverId: 0 }]])

  sent.length = 0
  fire(field("receiver"), "change")
  assert.deepEqual(sent, [["mailCheckName", "Alice"]])
  state.apply({ type: "mailReceiver", charId: 150002, job: 7, level: 70, name: "Alice" })
  await drawn()
  assert.ok(texts("span").includes(words.receiverFound(70, "Job 7")))
  assert.equal(field("text").value, "How are you?", "the redraw keeps what was typed")
})

test("an item from the bag goes with a mail being written, and a double click takes it off again", async () => {
  const { state, sent, attached, slots, drop, texts, write } = open()
  drop({ kind: "item", index: 5 })
  assert.deepEqual(attached, [], "the inbox takes nothing")
  await write()
  drop({ kind: "stored", index: 5 })
  drop({ kind: "item", index: 5 })
  assert.deepEqual(attached, [5])
  state.apply({ type: "mailAttached", result: 0, weight: 21, item: { index: 5, id: 501, count: 3, identified: true } })
  await drawn()
  assert.ok(texts("h4").includes(words.attached(1, 5)))
  assert.ok(texts("span").includes(words.cost(ui.shop.price(mailCost(0, 1)))))
  fire(slots()[0], "dblclick")
  assert.deepEqual(sent, [["mailDetach", 5, 3]])
  state.apply({ type: "mailDetached", ok: true, index: 5, count: 3, weight: 0 })
  await drawn()
  assert.deepEqual(slots(), [])
})

test("a mail that could not be sent keeps what was written, and a sent one leaves an empty page for the next", async () => {
  const { state, sent, button, field, type, write } = open()
  await write()
  type("receiver", "Alice")
  type("title", "Hello")
  state.apply({ type: "mailSent", result: 4 })
  await drawn()
  assert.equal(field("title").value, "Hello")
  assert.deepEqual(sent, [])
  state.apply({ type: "mailSent", result: 0 })
  await drawn()
  assert.deepEqual(sent, [["mailCancel"]], "or the character could not walk until the next map")
  assert.ok(button(words.refresh), "the inbox is shown again")
  await write()
  assert.equal(field("receiver").value, "")
  assert.ok(button(words.send).disabled)
})

test("leaving a mail unwritten gives it up on the server, whether by the other tab or by closing the window", async () => {
  const { state, win, sent, button, write } = open()
  await write()
  assert.ok(win.writing)
  button(words.tabs.inbox).click()
  assert.deepEqual(sent, [["mailCancel"]])
  assert.equal(win.writing, false)
  await write()
  win.close()
  assert.deepEqual(sent, [["mailCancel"], ["mailClose"]])
  assert.equal(state.mail.writing, undefined)
})

test("a mail can be written after the window was closed on one, and after the server refused one", async () => {
  const { state, win, button, field, type, write } = open()
  await write()
  type("title", "Hello")
  win.close()
  win.open()
  await drawn()
  assert.ok(button(words.refresh), "the window starts with the inbox")
  await write()
  assert.equal(field("title").value, "Hello", "what was typed is kept")
  button(words.tabs.inbox).click()
  button(words.tabs.write).click()
  state.apply({ type: "mailWriting", ok: false })
  await drawn()
  assert.ok(button(words.refresh), "the inbox is shown rather than a mail that never gets ready")
  await write()
  assert.ok(field("title"))
})
