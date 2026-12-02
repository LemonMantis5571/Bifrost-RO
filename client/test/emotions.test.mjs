import assert from "node:assert/strict"
import test from "node:test"
import { defaultMacros, emotionAction, emotionCommand, emotionList, macroCount, readMacros, saveMacros } from "../emotions.mjs"
import { defaultKeys } from "../keys.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { sendEmote } from "../protocol.mjs"

const memory = (entries = {}) => {
  const data = new Map(Object.entries(entries))
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) }
}

test("the original client's commands name the emotion the server knows", () => {
  assert.equal(emotionCommand("/!"), 0)
  assert.equal(emotionCommand("/?"), 1)
  assert.equal(emotionCommand("/lv2"), 14)
  assert.equal(emotionCommand("/X"), 25)
  assert.equal(emotionCommand("  /OK "), 33)
  assert.equal(emotionCommand("/..."), 9)
  assert.equal(emotionCommand("/$"), 8)
  assert.equal(emotionCommand("/e22"), 69)
  assert.equal(emotionCommand("/dice"), 58)
})

test("a command is the whole line, and Bifrost's own commands are not emotions", () => {
  assert.equal(emotionCommand("/ok then"), undefined)
  assert.equal(emotionCommand("ok"), undefined)
  assert.equal(emotionCommand("/help"), undefined)
  assert.equal(emotionCommand("/mail"), undefined)
  assert.equal(emotionCommand("/sit"), undefined)
})

test("each emotion is drawn from its own action of the sprite, which differs from its number from 4 on", () => {
  assert.equal(emotionAction(0), 0)
  assert.equal(emotionAction(4), 5)
  assert.equal(emotionAction(14), 4)
  assert.equal(emotionAction(10), 12)
  assert.equal(emotionAction(80), 79)
  // The muted character's mark has no picture of its own in the list.
  assert.equal(emotionAction(34), undefined)
})

test("the list holds every emotion a player can show, once each, with an ASCII command", () => {
  const ids = emotionList.map(entry => entry.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(ids.includes(33) && !ids.includes(34) && !ids.includes(13))
  for (const entry of emotionList) assert.match(entry.command, /^[/][\x21-\x7e]+$/)
})

test("the chat shortcuts start as ten emotions and keep what the player saved", () => {
  assert.equal(defaultMacros.length, macroCount)
  for (const line of defaultMacros) assert.notEqual(emotionCommand(line), undefined)
  assert.deepEqual(readMacros(memory()), [...defaultMacros])
  assert.deepEqual(readMacros(memory({ "bifrost.macros": "{broken" })), [...defaultMacros])
  const storage = memory()
  saveMacros(["/ok", "hello", ""], storage)
  assert.deepEqual(readMacros(storage), ["/ok", "hello", "", "", "", "", "", "", "", ""])
})

test("Alt+1 to Alt+0 send the shortcuts and Alt+M opens the Emotions window", () => {
  assert.equal(defaultKeys.macro1, "Alt+1")
  assert.equal(defaultKeys.macro10, "Alt+0")
  assert.equal(defaultKeys.emotions, "Alt+M")
  const keys = Object.values(defaultKeys).filter(Boolean)
  assert.equal(new Set(keys).size, keys.length)
})

test("CZ_REQ_EMOTION and ZC_EMOTION carry the emotion number", () => {
  assert.deepEqual([...sendEmote(33)], [0xbf, 0x00, 33])
  const packet = Uint8Array.from([0xc0, 0x00, 0x80, 0x84, 0x1e, 0x00, 14])
  assert.deepEqual(decodeMapPacket(0x00c0, packet), { type: "emote", id: 2000000, emote: 14 })
})
