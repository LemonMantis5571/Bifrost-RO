// Walking after another player (client/following.mjs): how often, how close, and when it ends.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createFollowing } from "../following.mjs"

function follower() {
  const at = { own: { x: 10, y: 10 }, them: /** @type {{ x: number, y: number } | undefined} */ ({ x: 20, y: 10 }), way: "walk" }
  const walked = [], faced = [], lost = []
  const following = createFollowing({
    whereTo: () => at.them, here: () => at.own, can: () => /** @type {any} */ (at.way),
    walk: cell => walked.push([cell.x, cell.y]), face: cell => faced.push([cell.x, cell.y]), onLost: name => lost.push(name),
  })
  return { at, walked, faced, lost, following }
}

test("the way is asked for at once and then every second, to where they are going", () => {
  const { at, walked, following } = follower()
  following.step(0)
  assert.deepEqual(walked, [], "nobody is followed yet")
  following.start(7, "Bob", 0)
  following.step(500)
  assert.deepEqual(walked, [[20, 10]])
  at.them = { x: 25, y: 12 }
  following.step(1000)
  assert.deepEqual(walked, [[20, 10], [25, 12]])
  at.own = { x: 24, y: 11 }
  following.step(2000)
  assert.equal(walked.length, 2, "beside them is close enough")
  following.stop()
  at.own = { x: 1, y: 1 }
  following.step(3000)
  assert.equal(walked.length, 2)
})

test("sitting, the character only turns; while it is busy, it waits without losing its turn", () => {
  const { at, walked, faced, following } = follower()
  at.way = "face"
  following.start(7, "Bob", 0)
  assert.deepEqual([walked, faced], [[], [[20, 10]]])
  at.way = "wait"
  following.step(1000)
  at.way = "walk"
  following.step(1080)
  assert.deepEqual([walked, faced.length], [[[20, 10]], 1])
})

test("whoever vanishes is looked for where they were going, as through a portal, for ten seconds", () => {
  const { at, walked, lost, following } = follower()
  at.own = { x: 19, y: 10 }
  following.start(7, "Bob", 0)
  assert.deepEqual(walked, [])
  at.them = undefined
  following.step(1000)
  assert.deepEqual(walked, [[20, 10]], "onto the very cell")
  // The other side of the portal: another map, and its loading does not count.
  at.own = { x: 90, y: 90 }
  following.moved(9000)
  following.step(12000)
  assert.equal(walked.length, 1, "a cell of the map before means nothing here")
  at.them = { x: 95, y: 90 }
  following.step(13000)
  assert.deepEqual(walked.at(-1), [95, 90])
  at.them = undefined
  following.step(23000)
  assert.deepEqual(lost, [])
  following.step(23080)
  assert.deepEqual(lost, ["Bob"])
  assert.equal(following.target, undefined)
})

// The controls with a page and a world of their own; `tick` runs what they do many times a second.
async function controlled(t) {
  const { createControls } = await import("../controls.mjs")
  const before = [globalThis.document, globalThis.addEventListener]
  const clock = { now: 1000 }, keys = {}, listeners = {}, sent = [], told = [], menus = []
  /** @type {() => void} */
  let tick = () => {}
  t.mock.method(performance, "now", () => clock.now)
  t.mock.method(globalThis, "setInterval", run => { tick = run; return {} })
  globalThis.document = /** @type {any} */ ({ documentElement: { dataset: {} } })
  globalThis.addEventListener = /** @type {any} */ ((type, run) => { keys[type] = run })
  globalThis.HTMLInputElement ??= /** @type {any} */ (class {})
  globalThis.HTMLTextAreaElement ??= /** @type {any} */ (class {})
  t.after(() => { [globalThis.document, globalThis.addEventListener] = before })
  const bob = { id: 7, kind: "player", name: "Bob", cell: { x: 20, y: 10 }, path: undefined, position: () => bob.cell }
  const scene = {
    map: "prontera", actors: new Map(/** @type {[number, any][]} */ ([[7, bob]])), selfCell: { x: 10, y: 10 }, selfStanding: { x: 10, y: 10 }, groundItems: new Map(),
    pick: () => ({ kind: "actor", actor: bob }), markCell: cell => sent.push(["mark", cell.x, cell.y]), destinationFor: goal => goal,
    turnSelfTowards: () => ({ direction: 6, headDirection: 0 }), setTarget() {}, setHover() {}, setCursorCell() {}, setAim() {}, camera: {},
  }
  const state = { accountId: 42, self: { dead: false, sitting: false }, attackRange: 1, items: new Map() }
  const session = { move: (x, y) => sent.push(["move", x, y]), turn: (...way) => sent.push(["turn", ...way]), sit() {} }
  const canvas = { dataset: {}, addEventListener: (type, run) => { (listeners[type] ??= []).push(run) } }
  const controls = createControls(/** @type {any} */ ({ canvas, scene, session, state, onNotice: text => told.push(text), onContext: target => menus.push(target) }))
  const press = (type, more = {}) => { for (const run of listeners[type] ?? []) run({ clientX: 5, clientY: 5, button: 0, shiftKey: false, ...more }) }
  const rightClick = (shiftKey = false) => { for (const type of ["pointerdown", "pointerup"]) press(type, { button: 2, shiftKey }) }
  const after = ms => { clock.now += ms; tick() }
  return { controls, scene, state, sent, told, menus, bob, press, rightClick, after, key: key => keys.keydown({ key, target: {}, preventDefault() {} }) }
}

test("Shift and a right click walk after a player, where a plain one opens the menu", async t => {
  const { ui } = await import("../strings.mjs")
  const { controls, scene, sent, told, menus, bob, press, rightClick, after } = await controlled(t)
  rightClick()
  assert.deepEqual([menus.length, sent.length, controls.followed], [1, 0, undefined])
  rightClick(true)
  assert.deepEqual([menus.length, sent, told, controls.followed], [1, [["move", 20, 10]], [ui.world.following("Bob")], 7])
  scene.selfStanding = undefined
  after(1000)
  assert.equal(sent.length, 1, "the way being walked is not asked for again")
  bob.path = /** @type {any} */ ([{ x: 21, y: 10 }, { x: 28, y: 10 }])
  after(1000)
  assert.deepEqual(sent.at(-1), ["move", 28, 10], "to where the player is going")
  scene.pick = () => /** @type {any} */ ({ kind: "cell", x: 5, y: 5 })
  press("click")
  assert.equal(controls.followed, undefined, "a click takes the character elsewhere")
})

test("who follows turns while sitting, goes on after a map change, and stops at Esc", async t => {
  const { controls, scene, state, sent, rightClick, after, key } = await controlled(t)
  state.self.sitting = true
  rightClick(true)
  assert.deepEqual(sent, [["turn", 6, 0]])
  state.self.sitting = false
  controls.arrived()
  assert.equal(controls.followed, 7)
  after(1000)
  assert.deepEqual(sent.at(-1), ["move", 20, 10])
  key("Escape")
  assert.equal(controls.followed, undefined)
  rightClick(true)
  controls.reset()
  assert.equal(controls.followed, undefined, "leaving the game ends it")
  rightClick(true)
  controls.walkTo({ x: 3, y: 3 })
  assert.equal(controls.followed, undefined, "so does a place chosen on the map")
  scene.actors.clear()
  assert.equal(controls.follow(7), false, "nobody of that number is here")
})

test("whoever hides is not walked to", async t => {
  const { ui } = await import("../strings.mjs")
  const { controls, sent, told, bob, rightClick, after } = await controlled(t)
  rightClick(true)
  Object.assign(bob, { concealed: true, cell: { x: 40, y: 40 } })
  after(1000)
  assert.ok(sent.every(([, x]) => x === 20), "only where the player was last seen")
  after(9100)
  assert.deepEqual([told.at(-1), controls.followed], [ui.world.followLost("Bob"), undefined])
})
