// What the chat says when something the player asked for has happened or was refused (client/game/feedback.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { tellFeedback } = await import("../game/feedback.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

const me = 150001, bob = 150002

function game({ mailOpen = false, loginout = true } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.characterId = me
  const told = [], lines = []
  tellFeedback(/** @type {any} */ ({
    state, tell: text => told.push(text), scene: { setSelfGuild: line => lines.push(line) },
    toggles: { get: name => name === "loginout" && loginout }, windows: { mail: { isOpen: mailOpen }, leveling: { close() {} } },
  }))
  return { state, told, lines }
}

test("every refusal has its reason, and one the client does not know still says that it failed", () => {
  const { state, told } = game()
  const say = event => { told.length = 0; state.apply(event); return told }
  assert.deepEqual(say({ type: "searchStoreFailed", reason: 2 }), [ui.searchStore.failed[2]])
  assert.deepEqual(say({ type: "bookingPosted", result: 0 }), [ui.booking.posted])
  assert.deepEqual(say({ type: "bookingPosted", result: 99 }), [ui.booking.postFailed[1]])
  assert.deepEqual(say({ type: "mailSent", result: 0 }), [ui.mail.sent])
  assert.deepEqual(say({ type: "mailSent", result: 99 }), [ui.mail.sendFailed[1]])
  assert.deepEqual(say({ type: "auctionResult", result: 8 }), [ui.auction.results[8]])
})

test("new mail is told only while the mailbox is closed", () => {
  const closed = game(), open = game({ mailOpen: true })
  for (const { state } of [closed, open]) state.apply({ type: "mailUnread", unread: true })
  assert.deepEqual(closed.told, [ui.mail.unread])
  assert.deepEqual(open.told, [])
})

test("a guild tells who signs in, unless /loginout is off, and its line under the character follows it", () => {
  for (const loginout of [true, false]) {
    const { state, told, lines } = game({ loginout })
    state.apply({ type: "guildBelong", guildId: 7, name: "Odin", emblem: 0, mode: 0, master: false, masterCharId: bob })
    state.apply({ type: "guildMembers", members: [{ accountId: 2000002, charId: bob, name: "Bob", position: 0, online: false }] })
    told.length = 0
    state.apply({ type: "guildMemberOnline", accountId: 2000002, charId: bob, online: true })
    assert.deepEqual(told, loginout ? [ui.guild.signedIn("Bob")] : [])
    assert.equal(lines.at(-1).guildName, "Odin")
    state.reset(2000001)
    assert.equal(lines.at(-1), undefined)
  }
})

test("Rested EXP is told as it begins and as it runs out, not at every kill", () => {
  const { state, told } = game()
  const say = pool => state.apply({ type: "message", channel: "system", text: `bifrost:leveling guide=1 rested=${pool}/1000` })
  say(500)
  assert.ok(state.leveling, "the line is the leveling script's")
  say(300)
  assert.deepEqual(told, [ui.leveling.rested.start("500")])
  say(0)
  say(0)
  assert.deepEqual(told, [ui.leveling.rested.start("500"), ui.leveling.rested.ended])
})
