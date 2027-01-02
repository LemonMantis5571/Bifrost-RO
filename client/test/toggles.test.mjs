import assert from "node:assert/strict"
import test from "node:test"
import { createToggles, defaultToggles, readToggles } from "../toggles.mjs"
import { ui } from "../strings.mjs"

const memory = (entries = {}) => {
  const data = new Map(Object.entries(entries))
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), data }
}

test("the switches start as the original game has them", () => {
  assert.deepEqual(readToggles(memory()), { loginout: true, showname: 1, monsterhp: true, notrade: false, miss: true, skillfail: true, notalkmsg: false, notalkmsg2: false, camera: true, aura: false, mineffect: false, window: true, snap: false, itemsnap: false, skillsnap: false, chatFriends: true, chatStrangers: true, chatAlarm: true })
  assert.deepEqual(readToggles(memory({ "bifrost.toggles": "{broken" })), { ...defaultToggles })
  assert.deepEqual(readToggles(memory({ "bifrost.toggles": JSON.stringify({ notrade: "yes", showname: 7 }) })), { ...defaultToggles })
})

test("a switch turns over, is kept and shows on the page's root element", () => {
  const storage = memory()
  const root = { dataset: {} }
  const toggles = createToggles({ storage, root })
  assert.equal(root.dataset.showname, "1")
  assert.equal(root.dataset.monsterhp, "on")
  assert.equal(toggles.flip("showname"), 2)
  assert.equal(toggles.flip("monsterhp"), false)
  assert.equal(toggles.flip("notrade"), true)
  assert.equal(toggles.flip("loginout"), false)
  assert.equal(root.dataset.showname, "2")
  assert.equal(root.dataset.monsterhp, "off")
  assert.deepEqual(readToggles(storage), { loginout: false, showname: 2, monsterhp: false, notrade: true, miss: true, skillfail: true, notalkmsg: false, notalkmsg2: false, camera: true, aura: false, mineffect: false, window: true, snap: false, itemsnap: false, skillsnap: false, chatFriends: true, chatStrangers: true, chatAlarm: true })
  assert.equal(toggles.flip("showname"), 1)
  assert.throws(() => toggles.flip("nothing"))
})

test("who watches the switches hears how they stand, and every change", () => {
  const toggles = createToggles({ storage: memory({ "bifrost.toggles": JSON.stringify({ miss: false }) }), root: undefined })
  const heard = []
  toggles.watch(({ miss }) => heard.push(miss))
  toggles.flip("miss")
  toggles.flip("miss")
  assert.deepEqual(heard, [false, true, false])
})

test("each switch says what it now does", () => {
  for (const name of Object.keys(defaultToggles).filter(name => name !== "showname" && !(name in ui.whispers.options))) {
    assert.match(ui.commands[name](true), new RegExp(`/${name} ON`))
    assert.match(ui.commands[name](false), new RegExp(`/${name} OFF`))
  }
  assert.match(ui.commands.showname(2), /type 2/)
  assert.match(ui.commands.help, /[/]notrade/)
})
