// The interface that is always on screen (client/ui/hud.mjs): where a line typed in the chat goes, what the chat
// shows, and the bar an NPC fills while the character works.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"

// What the interface asks of a page beyond the stand-in: the map's canvas, parts found by class, badges that come
// and go, and the size of the screen.
const { querySelector } = Node.prototype
const context = new Proxy({}, { get: () => () => {}, set: () => true })
Object.assign(Node.prototype, {
  getContext: () => context,
  querySelector(what) { return what.startsWith(".") ? this.querySelectorAll("span").find(node => node.className === what.slice(1)) : querySelector.call(this, what) },
  maxLength: 0,
  setRangeText(text, from, to) { this.value = this.value.slice(0, from) + text + this.value.slice(to) },
})
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} })

const { GameState } = await import("../state.mjs")
const { createHud } = await import("../ui/hud.mjs")
const { keptOut } = await import("../chat-commands.mjs")
const { ui } = await import("../strings.mjs")

const me = 2000001
const says = node => (typeof node === "string" ? node : node.textContent + node.children.map(says).join(""))

// The interface draws itself on timers, so each test holds the clock.
function game(t) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1_000_000 })
  const state = new GameState()
  state.reset(me)
  const sent = []
  const told = name => (...args) => { sent.push([name, ...args]) }
  const locale = { jobName: () => "Novice", mapName: map => map, warps: () => [], status: id => ({ id, name: "" }), item: id => ({ id, name: `Item ${id}` }), prepareItems: async () => {} }
  const switches = { notalkmsg: false, notalkmsg2: false }
  const hud = createHud(new Node("div"), {
    state, scene: { actors: new Map() }, locale, assets: { image: async () => undefined }, windows: {}, questTracker: undefined, expTracker: undefined,
    onChat: told("say"), onTeamChat: told("team"), onPartyChat: told("party"), onGuildChat: told("guild"), onChannelChat: told("channel"), onWhisper: told("whisper"),
    onSlash: line => { sent.push(["slash", line]); return line === "/sit" }, onWalk: told("walk"), onProgressDone: told("progressDone"),
    onItemLink: told("link"), keepsOut: entry => keptOut(entry.channel, switches),
  })
  hud.show()
  const form = hud.root.querySelector("form")
  const input = form.querySelector("input")
  const type = line => { input.value = line; form.listeners.submit[0]({ preventDefault() {} }) }
  const key = name => { for (const handler of input.listeners.keydown) handler({ key: name, preventDefault() {}, stopPropagation() {} }) }
  const part = kind => hud.root.querySelectorAll("section").concat(hud.root.querySelectorAll("div")).find(node => node.className.split(" ")[0] === kind)
  const lines = () => part("chat-log").children.map(says)
  const tab = name => part("tabs").children.find(node => node.dataset.tab === name).click()
  const party = () => state.apply({ type: "party", name: "Fruits", members: [{ accountId: me, name: "Lemon", map: "prontera", online: true }] })
  return { state, sent, hud, switches, input, type, key, part, lines, tab, party }
}

test("a typed line goes where it says: a whisper, a channel, the party, a command, or everyone near", t => {
  const { sent, input, type, party } = game(t)
  party()
  type("hello there")
  type("/w Mint are you on?")
  type("%heal please")
  type("/sit")
  type("#trade S> Jur")
  assert.deepEqual(sent, [
    ["say", "hello there"], ["whisper", "Mint", "are you on?"], ["party", "heal please"], ["slash", "/sit"], ["channel", "#trade", "S> Jur"],
  ])
  assert.equal(input.value, "")
  // The last channel typed to stays chosen for the lines after it, and so does the last one whispered to.
  type("3k only")
  type('/w "Red Mint" hi')
  type("still there?")
  assert.deepEqual(sent.slice(5), [["channel", "#trade", "3k only"], ["whisper", "Red Mint", "hi"], ["whisper", "Red Mint", "still there?"]])
})

test("an empty line is sent to nobody, and a whisper without a name says how one is written", t => {
  const { state, sent, type, party } = game(t)
  party()
  type("")
  type("   ")
  type("%")
  type("% ")
  type("/w Mint")
  type("  ")
  type("#lfg")
  type("/w")
  assert.deepEqual(sent, [])
  assert.equal(state.chat.at(-1).text, ui.chat.whisperHelp)
})

test("Tab goes to the party's chat, and leaving the party brings the next line back to everyone near", t => {
  const { state, sent, type, key, party } = game(t)
  party()
  for (let i = 0; i < 5; i++) key("Tab")
  type("for the party")
  state.apply({ type: "partyLeave", accountId: me, name: "Lemon", result: 0 })
  type("for everyone")
  // Without the party five channels are left, so five times Tab is once around.
  for (let i = 0; i < 5; i++) key("Tab")
  type("around again")
  assert.deepEqual(sent, [["party", "for the party"], ["say", "for everyone"], ["say", "around again"]])
})

test("/battlechat and Tab reach one's own team, and only for as long as there is one", t => {
  const { state, sent, hud, type, key, lines, tab } = game(t)
  assert.equal(hud.toggleTeamChat(), undefined, "without a battleground there is no team to talk to")
  type("hello")
  state.apply({ type: "camp", id: me, name: "Lemon", camp: 1 })
  assert.equal(hud.toggleTeamChat(), true)
  type("flag is up")
  assert.equal(hud.toggleTeamChat(), false)
  for (let i = 0; i < 5; i++) key("Tab")
  type("wait for me")
  state.apply({ type: "camp", id: me, name: "Lemon", camp: 0 })
  type("good game")
  assert.deepEqual(sent, [["say", "hello"], ["team", "flag is up"], ["team", "wait for me"], ["say", "good game"]])

  state.apply({ type: "teamChat", accountId: 9, text: "Mint : left side" })
  state.apply({ type: "chat", text: "Poring : hi", id: 9 })
  tab("bg")
  assert.deepEqual(lines(), [`[${ui.chat.team}] Mint : left side`])
})

test("a tab shows only its own lines, and a click on a whisper answers the one who wrote it", t => {
  const { state, sent, part, lines, tab, type } = game(t)
  state.apply({ type: "chat", text: "Poring : hi", id: 9 })
  state.apply({ type: "whisper", from: "Mint", text: "psst" })
  const whisper = `${ui.chat.whisperFrom("Mint")}: psst`
  assert.deepEqual(lines(), ["Poring : hi", whisper])
  tab("whisper")
  state.apply({ type: "chat", text: "Poring : bye", id: 9 })
  assert.deepEqual(lines(), [whisper])
  tab("all")
  assert.deepEqual(lines(), ["Poring : hi", whisper, "Poring : bye"])
  type("/w Lime hello")
  part("chat-log").children[1].click()
  type("yes?")
  assert.deepEqual(sent.at(-1), ["whisper", "Mint", "yes?"])
})

test("/notalkmsg keeps what is said out loud out of the chat, /notalkmsg2 the guild's chat too, and both give it back", t => {
  const { state, hud, lines, switches } = game(t)
  const everything = ["Poring : hi", "Me : hello", "[Guild] Mint : siege!", "You found a card."]
  state.addChat({ channel: "public", text: everything[0] })
  state.addChat({ channel: "self", text: everything[1] })
  state.addChat({ channel: "guild", text: "Mint : siege!" })
  state.addChat({ channel: "system", text: everything[3] })
  assert.deepEqual(lines(), everything)
  const shown = on => { Object.assign(switches, { notalkmsg: false, notalkmsg2: false }, on); hud.redrawChat(); return lines() }
  assert.deepEqual(shown({ notalkmsg: true }), everything.slice(2))
  state.addChat({ channel: "public", text: "Poring : bye" })
  assert.deepEqual(lines(), everything.slice(2), "a new line is kept out too")
  assert.deepEqual(shown({ notalkmsg2: true }), everything.slice(3))
  assert.deepEqual(shown({}), [...everything, "Poring : bye"])
})

test("an NPC's progress bar tells the server when it is full, and not when it was broken off", t => {
  const { state, sent, part } = game(t)
  state.apply({ type: "progressStart", duration: 3000, color: 0 })
  t.mock.timers.tick(2000)
  assert.equal(part("quest-progress").hidden, false)
  state.apply({ type: "progressCancel" })
  assert.equal(part("quest-progress").hidden, true)
  t.mock.timers.tick(5000)
  assert.deepEqual(sent, [])
  state.apply({ type: "progressStart", duration: 3000, color: 0 })
  t.mock.timers.tick(3000)
  assert.deepEqual(sent, [["progressDone"]])
  assert.equal(part("quest-progress").hidden, true)
})

test("the Up and Down keys bring back what was typed, with the items it linked to", t => {
  const { sent, hud, input, type, key } = game(t)
  type("hello")
  hud.linkItem({ id: 501, count: 1, index: 2, kind: 0 })
  type(input.value)
  const [, linked] = sent.at(-1)
  input.value = "half a li"
  key("ArrowUp")
  assert.equal(input.value.trim(), ui.chat.itemLink("Item 501"))
  key("ArrowUp")
  assert.equal(input.value, "hello")
  key("ArrowUp")
  assert.equal(input.value, "hello", "there is none before the first")
  key("ArrowDown")
  type(input.value)
  assert.deepEqual(sent.at(-1), ["say", linked])
  input.value = "half a li"
  key("ArrowUp")
  key("ArrowDown")
  assert.equal(input.value, "half a li")
})
