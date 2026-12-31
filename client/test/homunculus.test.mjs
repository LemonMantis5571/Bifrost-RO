// The Homunculus window (client/ui/homunculus.mjs): its buttons, and the orders it gives by itself while the player
// fights. Which order comes next is pickHomunculusStep's (client/homunculus-ai.mjs); here it reaches the server.
import assert from "node:assert/strict"
import { test } from "node:test"
import "./support/page.mjs"

const { decodeMapPacket } = await import("../map-events.mjs")
const { preferences } = await import("../preferences.mjs")
const { GameState } = await import("../state.mjs")
const { createHomunculus } = await import("../ui/homunculus.mjs")
const { ui } = await import("../strings.mjs")

const gid = 900, poring = 901
const moonlight = { id: 8001, name: "Moonlight", level: 3, kind: 1, sp: 12, range: 1, upgradable: true }
const guard = { id: 8002, name: "Guard", level: 1, kind: 0, sp: 0, range: 0, upgradable: false }

// The window gives its orders on a timer, so each test holds the clock.
function open(t, { homunculus = {}, saved } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 })
  preferences.removeItem("bifrost.homunculus.ai")
  if (saved) preferences.setItem("bifrost.homunculus.ai", JSON.stringify(saved))
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "map", map: "prt_fild08", position: { x: 50, y: 50 } })
  state.position = { x: 50, y: 50 }
  state.apply({ type: "homunState", kind: 0, state: 0, gid, value: 0 })
  state.apply({
    type: "homunInfo", name: "Lif", renamed: false, vaporized: false, alive: true, level: 10, hunger: 60, intimacy: 300,
    hp: 200, maxHp: 200, sp: 40, maxSp: 40, skillPoints: 1, ...homunculus,
  })
  state.apply({ type: "homunSkills", skills: [moonlight, guard] })
  const sent = [], cast = []
  const session = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]) } })
  const win = createHomunculus({ state, session, onCastSkill: skill => cast.push(skill) })
  win.open()
  const buttons = text => win.root.querySelectorAll("button").filter(node => node.textContent === text)
  // One order at a time: the mocked clock stands at the end of a tick for everything that runs in it.
  const wait = orders => { for (let i = 0; i < orders; i++) t.mock.timers.tick(950) }
  return { state, win, sent, cast, buttons, wait, press: text => buttons(text)[0].click() }
}
const monster = { id: poring, kind: 5, job: 1002, name: "Poring", to: { x: 52, y: 50 } }

test("Feed and Follow reach the homunculus that is out, and are off while it is vaporized", t => {
  const { state, sent, buttons, press } = open(t)
  press(ui.homunculus.feed)
  press(ui.homunculus.follow)
  assert.deepEqual(sent, [["homunFeed"], ["homunFollow", gid]])
  state.apply({ type: "homunState", kind: 0, state: 2, gid, value: 0 })
  assert.deepEqual([ui.homunculus.feed, ui.homunculus.follow].map(text => buttons(text)[0].disabled), [true, true])
})

test("its attack speed is shown as players count it, and 0 while it is vaporized", t => {
  const { state, win } = open(t, { homunculus: { aspd: 627 } })
  const speed = () => win.root.querySelectorAll("div").find(node => node.className === "homun-stat" && node.children[0].textContent === "ASPD").children[1].textContent
  assert.equal(speed(), "137")
  state.apply({ type: "homunInfo", name: "Lif", vaporized: true, alive: true, level: 10, hp: 200, maxHp: 200, sp: 40, maxSp: 40, aspd: 0 })
  assert.equal(speed(), "0")
})

test("a skill point raises only a skill the server would raise, and only a learned active skill can be used", t => {
  const { state, sent, cast, buttons, press } = open(t)
  assert.equal(buttons("+").length, 1)
  press("+")
  assert.deepEqual(sent, [["addSkillPoint", moonlight.id]])
  assert.equal(buttons("Use").length, 1)
  press("Use")
  assert.deepEqual(cast.map(({ id, level, kind }) => [id, level, kind]), [[8001, 3, 1]])
  state.apply({ type: "homunParam", stat: 12, value: 0 })
  assert.equal(buttons("+").length, 0, "the last point is spent")
})

test("the homunculus is let go for good only when DELETE is typed", async t => {
  const { sent, press } = open(t)
  const answer = async text => {
    press(ui.homunculus.remove)
    const form = document.body.querySelector("form")
    form.querySelector("input").value = text
    form.listeners.submit[0]({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
  }
  await answer("yes")
  assert.deepEqual(sent, [])
  await answer("delete")
  assert.deepEqual(sent, [["homunDelete"]])
})

test("told to be passive it attacks nothing, told to defend it fights what is near, and the choice is kept", t => {
  const { state, sent, press, wait } = open(t, { saved: { mode: "passive" } })
  state.entities.set(poring, monster)
  wait(1)
  assert.deepEqual(sent, [])
  press("Defensive")
  wait(1)
  assert.deepEqual(sent, [["homunAttack", gid, poring, true]])
  assert.equal(JSON.parse(preferences.getItem("bifrost.homunculus.ai")).mode, "defensive")
  state.apply({ type: "vanish", id: 2000001, reason: 1 })
  wait(10)
  assert.equal(sent.length, 1, "it gets no orders from a player who lies dead")
})

test("a hungry homunculus is fed by itself, not twice in a row, and not at all once auto-feeding is switched off", t => {
  const { state, win, sent, wait } = open(t, { homunculus: { hunger: 25 } })
  wait(6)
  assert.deepEqual(sent, [["homunFeed"]])
  state.apply({ type: "homunParam", stat: 3, value: 35 })
  wait(20)
  assert.equal(sent.length, 1)
  const autoFeed = win.root.querySelector("input")
  autoFeed.checked = false
  autoFeed.listeners.change[0]({ target: autoFeed })
  state.apply({ type: "homunParam", stat: 3, value: 20 })
  wait(20)
  assert.equal(sent.length, 1)
})

test("without its food in the bag a homunculus is not fed over and over, and is fed again once there is some", t => {
  const { state, sent, wait } = open(t, { homunculus: { hunger: 20 } })
  wait(2)
  const answer = new Uint8Array(7)
  new DataView(answer.buffer).setUint32(3, 537, true)
  // ZC_FEED_MER, as clif_hom_food sends it: 0 is no food, then the food's number.
  const refused = decodeMapPacket(0x022f, answer)
  assert.deepEqual(refused, { type: "homunFed", success: false, itemId: 537 })
  state.apply(refused)
  wait(60)
  assert.deepEqual(sent, [["homunFeed"]])
  state.apply({ type: "itemAdded", item: { index: 4, id: 537, count: 5, kind: 0 } })
  wait(2)
  assert.deepEqual(sent, [["homunFeed"], ["homunFeed"]])
})
