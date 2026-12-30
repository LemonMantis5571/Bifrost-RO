// A new tunnel origin restores account preferences; another guest and delayed replies cannot overwrite them.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createPreferenceStorage, createPreferenceSync } from "../preferences.mjs"
import { createKeys } from "../keys.mjs"
import { createDisplay } from "../display.mjs"

function host() {
  const saved = new Map()
  const claims = new Map()
  let counter = 0
  return {
    saved,
    forAccount(accountId, storage, overrides = {}) {
      const sync = createPreferenceSync({ invite: "invite", storage, wait: async () => {}, log: () => {},
        whisper(name, text) { assert.equal(name, "npc:BifrostPreferences"); claims.set(text.split("#")[1], accountId) },
        fetcher: async (url, options = {}) => {
          if (url.endsWith("session")) return { ok: true, json: async () => ({ ticket: (++counter).toString(16).padStart(64, "0") }) }
          const id = claims.get(options.headers.Authorization.slice(7))
          if (!id) return { ok: false, status: 425 }
          if (options.method === "PUT") saved.set(id, JSON.parse(options.body))
          return { ok: true, status: 200, json: async () => ({ accountId: id, values: saved.get(id) ?? null }) }
        }, ...overrides })
      return sync
    },
  }
}

test("new origins restore key bindings, display choices, layouts and macros for the same account", async t => {
  const remote = host()
  const oldOrigin = createPreferenceStorage()
  const keys = createKeys({ storage: oldOrigin })
  keys.set("slot1", "Q")
  oldOrigin.setItem("bifrost.window.inventory", '{"x":100,"y":200}')
  oldOrigin.setItem("bifrost.macros", '["Hello"]')
  createDisplay({ storage: oldOrigin }).set("theme", "original")
  const first = remote.forAccount(1, oldOrigin)
  t.after(() => first.stop())
  await first.start(1)
  const newOrigin = createPreferenceStorage()
  const newKeys = createKeys({ storage: newOrigin })
  const display = createDisplay({ storage: newOrigin })
  let changes = 0
  newKeys.onChange(() => changes++)
  const second = remote.forAccount(1, newOrigin)
  t.after(() => second.stop())
  await second.start(1)
  assert.equal(newKeys.get("slot1"), "Q")
  assert.equal(display.settings.theme, "original")
  assert.equal(newOrigin.getItem("bifrost.window.inventory"), '{"x":100,"y":200}')
  assert.equal(newOrigin.getItem("bifrost.macros"), '["Hello"]')
  assert.equal(changes, 1)
  assert.equal("bifrost.preferences.owner" in remote.saved.get(1), false)
})

test("switching guests in one browser does not copy the previous account's preferences", async t => {
  const remote = host()
  const storage = createPreferenceStorage()
  const keys = createKeys({ storage })
  keys.set("slot1", "Q")
  const first = remote.forAccount(1, storage)
  await first.start(1)
  first.stop()
  const second = remote.forAccount(2, storage)
  t.after(() => second.stop())
  await second.start(2)
  assert.equal(keys.get("slot1"), "F1")
  assert.equal(remote.saved.get(2)["bifrost.keys"], undefined)
  assert.equal(remote.saved.get(1)["bifrost.keys"].includes('"Q"'), true)
})

test("a delayed restore after logout cannot apply another account's settings", async () => {
  const remote = host()
  const storage = createPreferenceStorage()
  let release
  const sync = remote.forAccount(1, storage, { wait: () => new Promise(resolve => { release = resolve }) })
  const restoring = sync.start(1)
  await new Promise(resolve => setImmediate(resolve))
  sync.stop()
  release()
  await restoring
  assert.equal(storage.getItem("bifrost.preferences.owner"), null)
  assert.equal(remote.saved.size, 0)
})

test("settings edited during verification win over an older backup", async t => {
  const remote = host()
  remote.saved.set(1, { "bifrost.keys": '{"slot1":"Q"}', "bifrost.display": '{"version":2,"theme":"original"}' })
  const storage = createPreferenceStorage()
  const keys = createKeys({ storage })
  const sync = remote.forAccount(1, storage, { wait: async () => { keys.set("slot1", "W") } })
  t.after(() => sync.stop())
  await sync.start(1)
  assert.equal(keys.get("slot1"), "W")
  assert.equal(storage.getItem("bifrost.display"), '{"version":2,"theme":"original"}')
})

test("an expired capability renews without replacing unsaved local settings", async t => {
  const storage = createPreferenceStorage()
  let sessions = 0, saves = 0
  let values = { "bifrost.keys": '{"slot1":"Q"}' }
  const sync = createPreferenceSync({ invite: "test", storage, delay: 10000, wait: async () => {}, whisper() {}, log: () => {},
    fetcher: async (url, options = {}) => {
      if (url.endsWith("session")) return { ok: true, json: async () => ({ ticket: String(++sessions).padStart(64, "0") }) }
      if (options.method === "PUT") {
        if (++saves === 2) return { ok: false, status: 401 }
        values = JSON.parse(options.body)
      }
      return { ok: true, json: async () => ({ accountId: 1, values }) }
    },
  })
  t.after(() => sync.stop())
  await sync.start(1)
  storage.setItem("bifrost.keys", '{"slot1":"W"}')
  await sync.flush()
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(sessions, 2)
  assert.equal(values["bifrost.keys"], '{"slot1":"W"}')
})

test("a conversation delaying verification is retried without losing edits or needing a map change", { timeout: 1000 }, async t => {
  const storage = createPreferenceStorage()
  let sessions = 0, reads = 0
  let saved
  let finish
  const completed = new Promise(resolve => { finish = resolve })
  const sync = createPreferenceSync({ invite: "test", storage, retryDelay: 1, wait: async () => {}, whisper() {}, log: () => {},
    fetcher: async (url, options = {}) => {
      if (url.endsWith("session")) return { ok: true, json: async () => ({ ticket: String(++sessions).padStart(64, "0") }) }
      if (options.method === "PUT") {
        saved = JSON.parse(options.body)
        finish()
        return { ok: true }
      }
      if (++reads <= 30) {
        if (reads === 1) storage.setItem("bifrost.keys", '{"slot1":"W"}')
        return { ok: false, status: 425 }
      }
      return { ok: true, json: async () => ({ accountId: 1, values: { "bifrost.keys": '{"slot1":"Q"}' } }) }
    },
  })
  t.after(() => sync.stop())
  await sync.start(1)
  await completed
  assert.equal(sessions, 2)
  assert.equal(saved["bifrost.keys"], '{"slot1":"W"}')
})

test("changing characters on the same account renews the native identity capability",async t=>{
 const storage=createPreferenceStorage()
 let issued=0
 const sync=createPreferenceSync({invite:'test',storage,wait:async()=>{},whisper(){},log(){},fetcher:async(url,options={})=>{
  if(url.endsWith('session'))return {ok:true,json:async()=>({ticket:String(++issued).padStart(64,'0')})}
  return {ok:true,json:async()=>({accountId:1,values:null})}
 }})
 t.after(()=>sync.stop())
 await sync.start(1,{characterId:11});await sync.start(1,{characterId:11});assert.equal(issued,1)
 await sync.start(1,{characterId:12});assert.equal(issued,2)
})

test("a setting changed right before leaving is still saved, with gear sets and a companion's orders", async () => {
  const remote = host()
  const storage = createPreferenceStorage()
  const sync = remote.forAccount(1, storage)
  await sync.start(1)
  storage.setItem("bifrost.sound", '{"music":0.2}')
  storage.setItem("bifrost.gearSets.150001", "[[]]")
  storage.setItem("bifrost.homunculus.ai", '{"mode":"passive"}')
  storage.setItem("bifrost.chat", "collapsed")
  sync.stop()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(remote.saved.get(1), {
    "bifrost.sound": '{"music":0.2}', "bifrost.gearSets.150001": "[[]]", "bifrost.homunculus.ai": '{"mode":"passive"}', "bifrost.chat": "collapsed",
  })
  const { validatePreferences } = await import("../../server/player-preferences.mjs")
  assert.deepEqual(validatePreferences(remote.saved.get(1)), remote.saved.get(1), "the host takes what the client sends")
})
