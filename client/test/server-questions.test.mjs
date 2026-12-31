// The questions to Bifrost's own scripts (client/game/questions.mjs): on another server nobody answers them, which must
// neither be told to the player nor be taken for the answer to a whisper of theirs.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createServerQuestions } from "../game/questions.mjs"
import { GameState } from "../state.mjs"

function questions() {
  const sent = [], clock = { now: 1000 }
  const asked = createServerQuestions({
    skillGates: () => sent.push("skillGates"), partyVitals: () => sent.push("partyVitals"),
    battleground: (...details) => sent.push(details), broken: () => { throw new Error("between maps") },
  }, { now: () => clock.now })
  return { asked, sent, clock }
}

test("a question nobody answers is not asked again until the next sign-in", () => {
  const { asked, sent } = questions()
  asked.ask("partyVitals")
  assert.equal(asked.refused(), true)
  asked.ask("partyVitals")
  asked.ask("battleground", "queue", "Tierra Gorge", 3)
  assert.deepEqual(sent, ["partyVitals", ["queue", "Tierra Gorge", 3]])
  asked.forget()
  asked.ask("partyVitals")
  assert.equal(sent.length, 3)
})

test("each whisper that found nobody is one question's", () => {
  const { asked } = questions()
  asked.ask("skillGates")
  asked.ask("partyVitals")
  assert.deepEqual([asked.refused(), asked.refused(), asked.refused()], [true, true, false])
})

test("a player's own whisper that found nobody is theirs, and so is one long after the last question", () => {
  const { asked, clock } = questions()
  asked.ask("partyVitals")
  clock.now += 10
  asked.whispered()
  assert.equal(asked.refused(), false)
  asked.ask("skillGates")
  clock.now += 6000
  assert.equal(asked.refused(), false)
})

// In a party the question goes out every second: one asked just after a whisper to someone who is offline took that
// whisper's answer for its own, so the player was told nothing and the party's SP stood still until the next sign-in.
test("once the server has answered a question, a whisper that found nobody is the player's", () => {
  const state = new GameState()
  state.reset(1)
  const sent = []
  const asked = createServerQuestions({ partyVitals: () => sent.push("asked") }, { answered: name => state[name] })
  asked.ask("partyVitals")
  state.apply({ type: "message", channel: "system", text: "bifrost:party 1:40/40:11/11" })
  asked.whispered()
  asked.ask("partyVitals")
  assert.equal(asked.refused(), false)
  asked.ask("partyVitals")
  assert.equal(sent.length, 3)
})

test("a question that could not be sent waits for no answer", () => {
  const { asked } = questions()
  asked.ask("broken")
  assert.equal(asked.refused(), false)
})
