// Whispers and what became of them, the mute, and the emotions over a character's head (client/game/speech.mjs).
import assert from "node:assert/strict"
import { test } from "node:test"

const { createSpeech } = await import("../game/speech.mjs")
const { createServerQuestions } = await import("../game/questions.mjs")
const { GameState } = await import("../state.mjs")
const { ui } = await import("../strings.mjs")

function character({ manner = 0 } = {}) {
  const state = new GameState()
  state.reset(2000001)
  state.chooseCharacter({ name: "Me" })
  state.self.derived.manner = manner
  const sent = [], told = [], noted = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const speech = createSpeech(/** @type {any} */ ({ state, session, questions: createServerQuestions({}), tell: text => told.push(text), windows: { whispers: { note: (...what) => noted.push(what) } } }))
  return { ...speech, state, sent, told, noted }
}

test("a whisper that failed names the one it was for, with the reason", () => {
  const { sendWhisper, whisperAnswered, sent, told, noted } = character()
  sendWhisper("Bob", "hello")
  assert.deepEqual(sent, [["whisper", "Bob", "hello"]])
  whisperAnswered(0)
  assert.deepEqual(told, [])
  whisperAnswered(2)
  whisperAnswered(99)
  assert.deepEqual(told, [ui.chat.whisperFailed[2]("Bob"), ui.chat.whisperFailed[1]("Bob")])
  assert.deepEqual(noted, told.map(why => ["Bob", why]), "in the window of that chat as well")
})

test("nobody whispers to themself, and a muted character is told for how long", () => {
  const free = character(), muted = character({ manner: -7 })
  free.sendWhisper("mE", "hello")
  muted.sendWhisper("Bob", "hello")
  assert.deepEqual([...free.sent, ...muted.sent], [])
  assert.deepEqual(free.told, [ui.chat.whisperSelf])
  assert.deepEqual(muted.told, [ui.manner.cannotChat(7)])
  assert.equal(free.unmuted(), true)
  assert.equal(muted.unmuted(), false)
})

test("a second emotion within the server's pause is not sent", () => {
  const { showEmotion, sent } = character()
  showEmotion(3)
  showEmotion(4)
  assert.deepEqual(sent, [["emote", 3]])
})
