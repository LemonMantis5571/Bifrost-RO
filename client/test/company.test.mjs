// What the chat says of the party, the guild and the friends (client/game/company.mjs), and what the client asks the
// server for when a guild comes up.
import assert from "node:assert/strict"
import { test } from "node:test"
import { me, parts } from "./support/parts.mjs"

const { createCompany } = await import("../game/company.mjs")
const { ui } = await import("../strings.mjs")

function game({ loginout = true } = {}) {
  const asked = [], emblems = []
  const made = parts({
    toggles: { get: () => loginout }, questions: { ask: (...what) => asked.push(what) }, emblems: { receive: event => emblems.push(event) }, whisperAnswered() {},
  })
  const hears = createCompany(made.parts)
  return { ...made, asked, emblems, hear: event => hears[event.type]?.(event) }
}

test("the friends listed at sign-in are not told one by one, later changes are", t => {
  const clock = { now: 1000 }
  t.mock.method(performance, "now", () => clock.now)
  const { told, hear } = game()
  hear({ type: "friends", friends: [] })
  hear({ type: "friendOnline", name: "Bob", online: true })
  assert.deepEqual(told, [])
  clock.now += 6000
  hear({ type: "friendOnline", name: "Bob", online: false })
  assert.deepEqual(told, [ui.friends.signedOut("Bob")])
})

test("with /loginout off nobody's coming and going is told", t => {
  t.mock.method(performance, "now", () => 60000)
  const { told, hear } = game({ loginout: false })
  hear({ type: "friendOnline", name: "Bob", online: true })
  assert.deepEqual(told, [])
})

test("the guild's members and allies are asked for once a sign-in", () => {
  const { sent, hear } = game()
  hear({ type: "guildBelong" })
  hear({ type: "guildBelong" })
  assert.deepEqual(sent, [["guildPage", 1], ["guildPage", 0]])
  hear({ type: "leftGame" })
  hear({ type: "guildBelong" })
  assert.equal(sent.length, 4)
})

test("an alliance or a hostility that was agreed asks for the allies again; a refused one does not", () => {
  const { sent, told, hear } = game()
  hear({ type: "guildAllyResult", result: 1 })
  hear({ type: "guildOppositionResult", result: 1 })
  assert.deepEqual(sent, [])
  hear({ type: "guildAllyResult", result: 2 })
  hear({ type: "guildOppositionResult", result: 0 })
  assert.deepEqual(sent, [["guildPage", 0], ["guildPage", 0]])
  assert.equal(told.length, 4)
})

test("leaving a party is told by who left and how", () => {
  const { told, hear } = game()
  hear({ type: "partyLeave", accountId: me, name: "Me", result: 0 })
  hear({ type: "partyLeave", accountId: 5, name: "Bob", result: 1 })
  hear({ type: "partyLeave", accountId: 5, name: "Eve", result: 0 })
  hear({ type: "partyLeave", accountId: 5, name: "Eve", result: 2 })
  assert.deepEqual(told, [ui.party.youLeft, ui.party.expelled("Bob"), ui.party.left("Eve")])
})

test("a battleground queue is passed on to the others with who waits", () => {
  const { asked, hear } = game()
  hear({ type: "battlegroundQueue", name: "Tierra Gorge", waiting: 3 })
  hear({ type: "battlegroundQueue", name: "" })
  assert.deepEqual(asked, [["battleground", "queue", "Tierra Gorge", 3]])
})

test("a block or its end names who it was typed for", () => {
  const { parts: made, told, hear } = game()
  made.game.lastBlocked = "Bob"
  hear({ type: "whisperBlock", result: 0, allow: false })
  hear({ type: "whisperBlock", result: 0, allow: true, all: true })
  hear({ type: "whisperBlock", result: 2 })
  assert.deepEqual(told, [ui.commands.blocked("Bob"), ui.commands.unblockedAll, ui.commands.blockFailed[2]])
})

test("everyone in the party hears who leads it now", () => {
  const { state, told, hear } = game()
  const change = to => { const event = { type: "partyLeader", from: 0, to }; state.apply(event); hear(event) }
  change(me)
  assert.deepEqual(told, [], "without a party there is nobody to lead")
  state.apply({ type: "party", name: "Porings", members: [{ accountId: me, name: "Me", leader: true }, { accountId: 7, name: "Bob", leader: false }] })
  change(7)
  change(me)
  assert.deepEqual(told, [ui.party.newLeader("Bob"), ui.party.youLead])
})
