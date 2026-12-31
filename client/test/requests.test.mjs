// What other players ask of this one (client/game/requests.mjs): what each answer sends, /notrade, and that a question
// can be withdrawn.
import assert from "node:assert/strict"
import { test } from "node:test"
import { parts } from "./support/parts.mjs"

const { createRequests } = await import("../game/requests.mjs")
const { createChoices } = await import("../game/choices.mjs")
const { ui } = await import("../strings.mjs")

/** The questions at the edge of the screen, first to last: what each asks and its two buttons. */
const asked = () => document.body.querySelectorAll("div").filter(card => card.className === "notice panel").map(card => {
  const [no, yes] = card.querySelectorAll("button")
  return { text: card.querySelector("p").textContent, no, yes }
})

function game({ notrade = false } = {}) {
  const made = parts({ toggles: { get: name => name === "notrade" && notrade } })
  const hears = createRequests(made.parts)
  return { ...made, hear: event => hears[event.type]?.(event) }
}

test("each request sends the player's answer with what it was about", () => {
  const { sent, hear } = game()
  hear({ type: "partyInvite", partyId: 5, name: "Bob" })
  hear({ type: "guildInvite", guildId: 7, name: "Odin" })
  hear({ type: "friendRequest", accountId: 1, charId: 2, name: "Eve" })
  hear({ type: "guildAllyRequest", accountId: 3, name: "Thor" })
  const questions = asked()
  assert.deepEqual(questions.map(question => question.text), [ui.party.asks("Bob"), ui.guild.asks("Odin"), ui.friends.asks("Eve"), ui.guild.allyAsks("Thor")])
  questions[0].yes.click()
  questions[1].no.click()
  questions[2].yes.click()
  questions[3].no.click()
  assert.deepEqual(sent, [["partyReply", 5, true], ["guildReply", 7, false], ["friendReply", 1, 2, true], ["guildAllyReply", 3, false]])
  assert.deepEqual(asked(), [])
})

test("every question goes when the character it was asked of leaves the game", () => {
  const { parts: made, sent, hear } = game()
  hear({ type: "tradeRequest", name: "Bob", level: 10 })
  hear({ type: "adoptAsk", name: "Bob", account: 1, partner: 2 })
  createChoices(made).starPlaceAsk({ type: "starPlaceAsk", star: 0 })
  assert.equal(asked().length, 3)
  for (const request of made.requests.splice(0)) request.dismiss()
  assert.deepEqual(asked(), [])
  assert.deepEqual(sent, [])
})

test("with /notrade a trade is refused without a question, and that is said once", () => {
  const { state, sent, told, hear } = game({ notrade: true })
  state.apply({ type: "tradeRequest", name: "Bob", level: 10 })
  hear({ type: "tradeRequest", name: "Bob", level: 10 })
  hear({ type: "tradeReply", result: 4 })
  assert.deepEqual(asked(), [])
  assert.deepEqual(sent, [["tradeReply", false]])
  assert.deepEqual(told, [ui.commands.tradeRefused("Bob")])
  assert.equal(state.trade, undefined)
  hear({ type: "tradeReply", result: 4 })
  assert.equal(told.length, 2, "the next refusal is somebody's own")
})
