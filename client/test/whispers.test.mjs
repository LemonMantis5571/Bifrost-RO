// The windows of private chats (client/ui/whispers.mjs): whom each is with, what it shows, and where its lines go.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const media = { matches: false }
globalThis.matchMedia = /** @type {any} */ (() => media)

const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")
const { createWhispers } = await import("../ui/whispers.mjs")

const says = node => (typeof node === "string" ? node : node.textContent + node.children.map(says).join(""))

function game(more = {}) {
  media.matches = false
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me" })
  const sent = [], inChat = []
  const locale = { prepareItems: async () => {}, item: id => ({ id, name: `Item ${id}` }) }
  const whispers = createWhispers({
    state, locale, onSend: (to, text) => { sent.push([to, text]); state.sentWhisper(to, text) }, inChat: name => inChat.push(name), ...more,
  })
  const hears = (from, text) => state.apply({ type: "whisper", from, text })
  const shown = () => whispers.root.children.filter(node => !node.hidden)
  const titled = name => shown().find(node => node.querySelectorAll("span").some(span => span.textContent === ui.whispers.title(name)))
  const lines = name => titled(name).querySelectorAll("p").map(node => [node.className, says(node)])
  const write = (name, text) => {
    titled(name).querySelector("input").value = text
    for (const run of titled(name).querySelector("form").listeners.submit) run({ preventDefault() {} })
  }
  const key = (name, pressed) => { for (const run of titled(name).querySelector("input").listeners.keydown) run({ key: pressed, preventDefault() {}, stopPropagation() {} }) }
  return { state, whispers, sent, inChat, hears, shown, titled, lines, write, key }
}

test("a private chat shows what was said before and goes on in its own window", () => {
  const { whispers, sent, hears, lines, write } = game()
  hears("Mint", "hi")
  hears("Lime", "not this one")
  whispers.open("Mint")
  write("Mint", "  hello!  ")
  write("Mint", "   ")
  hears("Mint", "how are you?")
  assert.deepEqual(sent, [["Mint", "hello!"]])
  assert.deepEqual(lines("Mint"), [["theirs", "Mint: hi"], ["mine", "Me: hello!"], ["theirs", "Mint: how are you?"]])
})

test("each player has a window of their own, and a closed one serves the next player", () => {
  const { whispers, hears, shown, titled, lines, key } = game()
  whispers.open("Mint")
  whispers.open("Lime")
  whispers.open("mint")
  assert.equal(shown().length, 2, "the same player is not opened twice")
  hears("Lime", "sour")
  assert.deepEqual([lines("Mint").length, lines("Lime").length], [0, 1])
  key("Mint", "Escape")
  assert.equal(titled("Mint"), undefined)
  whispers.open("Peach")
  assert.equal(whispers.root.children.length, 2)
  assert.deepEqual(lines("Peach"), [])
  whispers.close()
  assert.equal(whispers.isOpen, false)
})

test("a window keeps the last hundred lines", () => {
  const { whispers, hears, lines } = game()
  whispers.open("Mint")
  for (let n = 1; n <= 105; n++) hears("Mint", String(n))
  assert.equal(lines("Mint").length, 100)
  assert.equal(lines("Mint")[0][1], "Mint: 6")
})

test("on a phone, the chat box takes the answer", () => {
  const { whispers, inChat, shown } = game()
  media.matches = true
  whispers.open("Mint")
  assert.deepEqual([inChat, shown().length], [["Mint"], 0])
})

test("a whisper that comes opens its window, from a friend or from anybody, as the player chose", () => {
  const open = { friend: true, other: false }
  const { state, hears, titled, lines } = game({ opens: friend => (friend ? open.friend : open.other) })
  state.apply({ type: "friends", friends: [{ accountId: 1, charId: 11, name: "Mint" }] })
  document.activeElement = document.body
  hears("Lime", "hi")
  assert.equal(titled("Lime"), undefined)
  hears("Mint", "hi")
  hears("Mint", "there")
  assert.deepEqual(lines("Mint").map(([, text]) => text), ["Mint: hi", "Mint: there"])
  assert.equal(document.activeElement, document.body, "the keys stay with the game")
  open.other = true
  state.sentWhisper("Peach", "hello")
  assert.equal(titled("Peach"), undefined, "what is sent from the chat box opens nothing")
  media.matches = true
  hears("Lime", "again")
  assert.equal(titled("Lime"), undefined, "nor does anything on a phone")
  media.matches = false
  hears("Lime", "again")
  assert.deepEqual(lines("Lime").map(([, text]) => text), ["Lime: hi", "Lime: again", "Lime: again"])
})

test("a whisper that opens its window is heard, and the next ones in it are not", () => {
  let heard = 0
  const { hears, whispers } = game({ opens: () => true, onAlarm: () => heard++ })
  hears("Mint", "hi")
  hears("Mint", "there")
  assert.equal(heard, 1)
  whispers.open("Lime")
  hears("Lime", "hi")
  assert.equal(heard, 1)
})

test("the Up key brings back what was written to this player, and not what another one got", () => {
  const { whispers, titled, write, key } = game()
  whispers.open("Mint")
  write("Mint", "on my way")
  const box = name => titled(name).querySelector("input")
  key("Mint", "ArrowUp")
  assert.equal(box("Mint").value, "on my way")
  key("Mint", "ArrowDown")
  assert.equal(box("Mint").value, "")
  key("Mint", "Escape")
  whispers.open("Lime")
  key("Lime", "ArrowUp")
  assert.equal(box("Lime").value, "")
})

test("why a whisper did not arrive is said in its window, if that is open", () => {
  const { whispers, lines, shown } = game()
  whispers.note("Mint", "Mint is not online.")
  assert.equal(shown().length, 0)
  whispers.open("Mint")
  whispers.note("mint", "Mint is not online.")
  assert.deepEqual(lines("Mint"), [["note", "Mint is not online."]])
})
