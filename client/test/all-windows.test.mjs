// Every window of the game made at once, as the page does (client/game/windows.mjs): each has what it needs, opens on a
// character who has just come in, and hears the state being emptied without falling over.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Node } from "./support/page.mjs"
import { parts, turn } from "./support/parts.mjs"

// The windows' clocks run for as long as the page does; here they must not keep the test from ending.
for (const name of ["setTimeout", "setInterval"]) {
  const start = globalThis[name]
  globalThis[name] = (...what) => start(...what).unref()
}

const { createWindows } = await import("../game/windows.mjs")
const { createKeys } = await import("../keys.mjs")
const { createDisplay } = await import("../display.mjs")
const { Locale } = await import("../i18n.mjs")
const { ui } = await import("../strings.mjs")

const anything = () => new Proxy({}, { get: (_, name) => (name === "then" ? undefined : (..._) => undefined) })

// The real text tables' code over tables with nothing in them, as for a thing the host's install does not know.
const locale = new Locale("/", {
  skills: {}, skilltree: {}, jobs: {}, entities: {}, maps: {}, messages: { table: [], server: {} }, quests: {}, sound: { music: {} }, status: {},
  server: { storages: 1 }, skillfx: {}, warps: {}, appearance: { hairStyles: {}, equipment: {} },
}, { chunkSize: 1000, chunks: {} })
// What is fetched when a window opens (the guide's places, the world's picture) is not there either.
globalThis.fetch = /** @type {any} */ (async () => ({ ok: false, status: 404, json: async () => ({}) }))

function game({ guide = false } = {}) {
  const windows = {}
  const made = parts({
    windows, locale, keys: createKeys(), display: createDisplay(), skins: Promise.resolve([]), invite: "0".repeat(32), watching: false, canvas: new Node("canvas"),
    assets: new Proxy({}, { get: (_, name) => (name === "then" ? undefined : async () => undefined) }), scene: { costumes: anything(), selfLook: undefined },
    cardWindow: { open() {} }, worldApi: { request: async () => ({}) }, questions: { ask() {} }, emblems: { url: () => undefined, onChange() {} },
    tracking: { has: () => false, onChange() {}, set() {} }, showEmotion() {}, worldNavigation: anything(), skillbar: anything(), itemActions: anything(),
    audio: { volumes: { music: 0.5, effects: 0.5 }, onChange() {}, play() {}, set() {} },
  })
  made.parts.game.hud = { linkItem() {}, whisperTo() {} }
  made.state.leveling = /** @type {any} */ ({ guide })
  createWindows(made.parts)
  return { ...made, windows }
}

test("every window is made, opens and closes", async t => {
  const failed = t.mock.method(console, "error", () => {})
  const { state, windows } = game({ guide: true })
  assert.ok(Object.keys(windows).length >= 40)
  for (const [name, window] of Object.entries(windows)) {
    assert.ok(window.root instanceof Node, `${name} has something to show`)
    window.open?.()
    window.close()
    assert.equal(window.isOpen ?? false, false, `${name} closes`)
  }
  state.reset(1)
  await turn()
  assert.deepEqual(failed.mock.calls.map(call => call.arguments).filter(([text]) => String(text).startsWith("Bifrost could not")), [])
})

test("the leveling guide opens only when the host has it on, and says so otherwise", () => {
  const off = game(), on = game({ guide: true })
  off.windows.leveling.open()
  on.windows.leveling.open()
  assert.deepEqual([off.windows.leveling.isOpen, off.told], [false, [ui.leveling.off]])
  assert.deepEqual([on.windows.leveling.isOpen, on.told], [true, []])
})
