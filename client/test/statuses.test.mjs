// Status effects (the pictures under the map) and whispers: the packets, what the state keeps, and the
// small rules of how they are shown and typed.
import assert from "node:assert/strict"
import { test } from "node:test"
import { classifyChannelMessage, parseChannel, parseWhisper } from "../chat-commands.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { Locale } from "../i18n.mjs"
import { lengths, whisper } from "../protocol.mjs"
import { GameState } from "../state.mjs"

// A very small stand-in for the page, enough to load the modules that draw.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.textContent = ""; this.className = "" }
  setAttribute() {}
  addEventListener() {}
  append(...nodes) { this.children.push(...nodes) }
}
globalThis.document = { createElement: tag => new Node(tag), addEventListener() {}, body: new Node("body") }
const { initials, timeLeft } = await import("../ui/statuses.mjs")
const { statusIconAllowed } = await import("../ui/icons.mjs")

const le32 = value => [value & 255, (value >> 8) & 255, (value >> 16) & 255, (value >>> 24) & 255]

test("a status beginning, ending and seen on someone arriving are decoded", () => {
  // ZC_MSG_STATE_CHANGE3: Blessing (10) on account 2000001, 240 s in all, 180 s left.
  const begins = Uint8Array.of(0x83, 0x09, 10, 0, ...le32(2000001), 1, ...le32(240000), ...le32(180000), ...le32(10), ...le32(0), ...le32(0))
  assert.equal(lengths.map.get(0x0983), begins.length)
  assert.deepEqual(decodeMapPacket(0x0983, begins), { type: "statusEffect", status: 10, id: 2000001, on: true, total: 240000, remaining: 180000, value: 10 })
  const ends = Uint8Array.of(0x96, 0x01, 10, 0, ...le32(2000001), 0)
  assert.equal(lengths.map.get(0x0196), ends.length)
  assert.deepEqual(decodeMapPacket(0x0196, ends), { type: "statusEffect", status: 10, id: 2000001, on: false })
  const arrives = Uint8Array.of(0x84, 0x09, ...le32(2000002), 12, 0, ...le32(60000), ...le32(30000), ...le32(0), ...le32(0), ...le32(0))
  assert.equal(lengths.map.get(0x0984), arrives.length)
  assert.deepEqual(decodeMapPacket(0x0984, arrives), { type: "statusEffect", id: 2000002, status: 12, on: true, total: 60000, remaining: 30000, value: 0 })
})

test("the character keeps its own statuses with the time each ends", () => {
  const state = new GameState()
  state.reset(2000001)
  let told = 0
  state.on("statuses", () => told++)
  const before = Date.now()
  state.apply({ type: "statusEffect", status: 10, id: 2000001, on: true, total: 240000, remaining: 180000 })
  const blessing = state.statuses.get(10)
  assert.ok(blessing.until >= before + 180000 && blessing.until <= Date.now() + 180000)
  assert.equal(blessing.total, 240000)
  // Someone else's status, and the pause after a skill (46), are not the character's to show.
  assert.equal(state.apply({ type: "statusEffect", status: 12, id: 2000002, on: true, total: 60000, remaining: 60000 }), false)
  assert.equal(state.apply({ type: "statusEffect", status: 46, id: 2000001, on: true, total: 1000, remaining: 1000 }), false)
  // The server writes 9999 for a status that does not end by itself: no countdown.
  state.apply({ type: "statusEffect", status: 35, id: 2000001, on: true, total: 9999, remaining: 9999 })
  assert.equal(state.statuses.get(35).until, undefined)
  assert.deepEqual([...state.statuses.keys()], [10, 35])
  state.apply({ type: "statusEffect", status: 10, id: 2000001, on: false })
  assert.deepEqual([...state.statuses.keys()], [35])
  assert.equal(state.apply({ type: "statusEffect", status: 10, id: 2000001, on: false }), false, "ending twice changes nothing")
  assert.equal(told, 3)
})

test("a timed status the server never ends by word is dropped a moment after its time", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "statusEffect", status: 10, id: 1, on: true, total: 1000, remaining: 1000 })
  state.apply({ type: "statusEffect", status: 35, id: 1, on: true, total: 9999, remaining: 9999 })
  const until = state.statuses.get(10).until
  assert.equal(state.expireStatuses(until + 500), false, "still within the grace")
  assert.equal(state.expireStatuses(until + 2500), true)
  assert.deepEqual([...state.statuses.keys()], [35])
})

test("time left reads as seconds, minutes and hours, and a status without a picture gets initials", () => {
  assert.equal(timeLeft(undefined, 0), "")
  assert.equal(timeLeft(45200, 1000), "45")
  assert.equal(timeLeft(725000, 0), "12:05")
  assert.equal(timeLeft(7200000, 0), "2h")
  assert.equal(timeLeft(1000, 5000), "0")
  assert.equal(initials("Weight Over 50"), "WO5")
  assert.equal(initials("Blessing"), "B")
})

test("only small pictures straight from the effect folder may be shown as status icons", () => {
  assert.equal(statusIconAllowed("data/texture/effect/whistle.tga"), true)
  assert.equal(statusIconAllowed("data/texture/effect/sub/whistle.tga"), false)
  assert.equal(statusIconAllowed("data/texture/effect/../login.tga"), false)
  assert.equal(statusIconAllowed("data/texture/effect/whistle.bmp"), false)
  assert.equal(statusIconAllowed("data/texture/login/win.tga"), false)
  assert.equal(statusIconAllowed(undefined), false)
})

test("legacy stateChange (0x0119) and statusEffect2 (0x043f) packets are decoded", () => {
  const state119 = Uint8Array.of(0x19, 0x01, ...le32(2000001), 2, 0, 0x03, 0x00, 0, 0, 1)
  assert.equal(lengths.map.get(0x0119), state119.length)
  assert.deepEqual(decodeMapPacket(0x0119, state119), {
    type: "stateChange", id: 2000001, opt1: 2, opt2: 3, option: 0,
  })

  const efst43f = Uint8Array.of(0x3f, 0x04, 12, 0, ...le32(2000001), 1, ...le32(120000), ...le32(0), ...le32(0), ...le32(0))
  assert.equal(lengths.map.get(0x043f), efst43f.length)
  assert.deepEqual(decodeMapPacket(0x043f, efst43f), {
    type: "statusEffect", status: 12, id: 2000001, on: true, total: 120000, remaining: 120000, value: 0,
  })
})

test("opt1 and opt2 ailments (Curse, Poison, Silence, Frozen, etc.) sync into character statuses", () => {
  const state = new GameState()
  state.reset(2000001)
  // Curse (0x0002) + Poison (0x0001) + Frozen (opt1=2)
  assert.equal(state.apply({ type: "stateChange", id: 2000001, opt1: 2, opt2: 0x0003, option: 0, on: true }), true)
  assert.deepEqual([...state.statuses.keys()].sort((a, b) => a - b), [-102, -101, -2])
  // Someone else's stateChange does not pollute the character's own statuses.
  assert.equal(state.apply({ type: "stateChange", id: 2000002, opt1: 3, opt2: 0x0004, option: 0, on: true }), false)
  assert.deepEqual([...state.statuses.keys()].sort((a, b) => a - b), [-102, -101, -2])
  // Clearing back to 0 removes all synthetic ailment statuses.
  assert.equal(state.apply({ type: "stateChange", id: 2000001, opt1: 0, opt2: 0, option: 0, on: true }), true)
  assert.deepEqual([...state.statuses.keys()], [])
})

test("Angelus has one icon, whichever of its two messages comes first", () => {
  // rAthena tells it twice: as opt2's 0x20 on the character, and as EFST_ANGELUS (9) with its time.
  const aura = { type: "stateChange", id: 2000001, opt1: 0, opt2: 0x20, option: 0 }
  const timed = { type: "statusEffect", status: 9, id: 2000001, on: true, total: 60000, remaining: 60000 }
  for (const events of [[aura, timed], [timed, aura]]) {
    const state = new GameState()
    state.reset(2000001)
    for (const event of events) state.apply(event)
    assert.deepEqual([...state.statuses.keys()], [9])
  }
})

test("Locale.status reports names, short labels and debuff flags for opt ailments and EFST statuses", () => {
  const locale = new Locale("/", {
    status: {
      10: { id: 10, key: "BLESSING", name: "Blessing", description: ["STR/INT/DEX up"] },
      12: { id: 12, key: "INC_AGI", name: "Increase AGI", description: ["AGI and walk speed up"] },
      13: { id: 13, key: "DEC_AGI", name: "Decrease AGI", description: ["AGI and walk speed down"] },
      14: { id: 14, key: "SLOWPOISON", name: "Slow Poison", description: ["Poison held back"] },
      15: { id: 15, key: "IMPOSITIO", name: "Impositio Manus", description: ["ATK up"] },
      20: { id: 20, key: "MAGNIFICAT", name: "Magnificat", description: ["SP regeneration up"] },
    },
  }, { chunkSize: 500, chunks: {} })
  const curse = locale.status(-102)
  assert.equal(curse.name, "Curse")
  assert.equal(curse.short, "Curse")
  assert.equal(curse.debuff, true)
  const poison = locale.status(-101)
  assert.equal(poison.name, "Poison")
  assert.equal(poison.debuff, true)
  const bless = locale.status(10)
  assert.equal(bless.short, "Bless")
  assert.equal(bless.debuff, false)
  const decAgi = locale.status(13)
  assert.equal(decAgi.short, "AGI Down")
  assert.equal(decAgi.debuff, true)
  // Buffs that were once marked as debuffs, or named like one.
  assert.equal(locale.status(20).short, "Magnificat")
  assert.equal(locale.status(20).debuff, false)
  assert.equal(locale.status(15).debuff, false)
  assert.equal(locale.status(14).debuff, false)
})

// ---- whispers ----

test("a whisper is sent to a name and decoded with who sent it", () => {
  const sent = whisper("Friend One", "psst")
  assert.equal(sent.length, 28 + 4 + 1)
  assert.deepEqual([...sent.subarray(0, 4)], [0x96, 0x00, 33, 0])
  assert.equal(Buffer.from(sent.subarray(4, 14)).toString(), "Friend One")
  assert.equal(sent[14], 0)
  assert.equal(Buffer.from(sent.subarray(28, 32)).toString(), "psst")
  assert.throws(() => whisper("", "hello"), /name/)
  assert.throws(() => whisper("x".repeat(24), "hello"), /name/)

  const name = new Uint8Array(24)
  name.set(Buffer.from("Friend One"))
  const received = Uint8Array.of(0xde, 0x09, 0, 0, ...le32(150001), ...name, 0, ...Buffer.from("over here"), 0)
  assert.deepEqual(decodeMapPacket(0x09de, received), { type: "whisper", from: "Friend One", text: "over here" })
  assert.equal(lengths.map.get(0x09df), 7)
  assert.deepEqual(decodeMapPacket(0x09df, Uint8Array.of(0xdf, 0x09, 1, 0, 0, 0, 0)), { type: "whisperResult", result: 1 })
})

test("/w names who a whisper is for, with quotes around a name of several words", () => {
  assert.deepEqual(parseWhisper("/w Friend hello there"), { to: "Friend", text: "hello there" })
  assert.deepEqual(parseWhisper('/w "Friend One" hello'), { to: "Friend One", text: "hello" })
  assert.deepEqual(parseWhisper("/whisper Friend hi"), { to: "Friend", text: "hi" })
  assert.deepEqual(parseWhisper("/w Friend"), { to: "Friend", text: "" })
  assert.equal(parseWhisper("/w"), undefined)
  assert.equal(parseWhisper("/wave Friend"), undefined)
  assert.equal(parseWhisper("hello /w Friend"), undefined)
})

test("whispers are kept in the chat with who they came from or went to", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "whisper", from: "Friend", text: "over here" })
  assert.equal(state.whisperPartner, "Friend")
  state.sentWhisper("Other", "coming")
  assert.equal(state.whisperPartner, "Other")
  assert.deepEqual(state.chat.map(({ channel, text, from, to }) => ({ channel, text, from, to })), [
    { channel: "whisper", text: "over here", from: "Friend", to: undefined },
    { channel: "whisper", text: "coming", from: undefined, to: "Other" },
  ])
})

test("global chat channels parse #prefixes and classify incoming 0x02c1 channel packets", () => {
  assert.deepEqual(parseChannel("#g hello world"), { channel: "general", target: "#general", text: "hello world" })
  assert.deepEqual(parseChannel("#trade S> +7 Jur [3]"), { channel: "trade", target: "#trade", text: "S> +7 Jur [3]" })
  assert.deepEqual(parseChannel("#t"), { channel: "trade", target: "#trade", text: "" })
  assert.deepEqual(parseChannel("#lfg LF High Priest"), { channel: "lfg", target: "#lfg", text: "LF High Priest" })
  assert.deepEqual(parseChannel("#bg KVM 9/10!"), { channel: "bg", target: "#bg", text: "KVM 9/10!" })
  assert.equal(parseChannel("#unknown hi"), undefined)
  assert.equal(parseChannel("hello #trade"), undefined)

  assert.equal(classifyChannelMessage("[General] Alice : hi"), "general")
  assert.equal(classifyChannelMessage("[Trade] Bob : S> Elunium"), "trade")
  assert.equal(classifyChannelMessage("[LFG] Cara : ET run?"), "lfg")
  assert.equal(classifyChannelMessage("[BG] Dan : join KVM"), "bg")
  assert.equal(classifyChannelMessage("Some system notice"), "system")

  const chat02c1 = text => {
    const body = Buffer.from(`${text}\0`)
    const bytes = new Uint8Array(12 + body.length)
    bytes[0] = 0xc1
    bytes[1] = 0x02
    bytes.set(body, 12)
    return decodeMapPacket(0x02c1, bytes)
  }
  assert.deepEqual(chat02c1("[Trade] Bob : S> Hydra Card"), { type: "message", channel: "trade", text: "[Trade] Bob : S> Hydra Card" })
  assert.deepEqual(chat02c1("Welcome!"), { type: "message", channel: "system", text: "Welcome!" })
})
