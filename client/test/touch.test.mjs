// Fingers where a mouse would be (client/touch.mjs): a held finger is a right click, and on the world a drag
// turns the camera and a pinch zooms it. Whatever a touch became, the click it ends with is no tap.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createControls } from "../controls.mjs"
import { createExpTracker, formatCompact, formatDuration } from "../exp-tracker.mjs"
import { captureGearSet, createGearSets, planGearSwap } from "../gear-sets.mjs"
import { Camera } from "../render/camera.mjs"
import { createGestures, holdMs, installLongPress, isLongPress } from "../touch.mjs"

globalThis.MouseEvent ??= class extends Event {
  constructor(type, init = {}) {
    super(type, init)
    Object.assign(this, { clientX: init.clientX, clientY: init.clientY, button: init.button })
  }
}

const pointer = (type, fields) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerType: "touch", isPrimary: true, pointerId: 1, ...fields })

// A page with long press installed, a clock the test turns, and what reached the page's own listeners.
function page() {
  const target = new EventTarget()
  let now = 0
  const pending = new Map()
  let next = 0
  const timers = {
    setTimeout: (run, ms) => { pending.set(++next, { run, at: now + ms }); return next },
    clearTimeout: id => pending.delete(id),
  }
  installLongPress(target, { timers })
  const seen = []
  target.addEventListener("contextmenu", event => seen.push({ type: "menu", x: event.clientX, y: event.clientY, held: isLongPress(event) }))
  target.addEventListener("click", () => seen.push({ type: "click" }))
  const wait = ms => {
    now += ms
    for (const [id, timer] of [...pending]) if (timer.at <= now) { pending.delete(id); timer.run() }
  }
  const send = (type, fields) => target.dispatchEvent(pointer(type, fields))
  const click = () => target.dispatchEvent(new Event("click", { bubbles: true, cancelable: true }))
  return { target, seen, wait, send, click }
}

test("a finger held still is a right click where it rests, and its lifting is no tap", () => {
  const { seen, wait, send, click } = page()
  send("pointerdown", { clientX: 40, clientY: 60 })
  wait(holdMs - 1)
  assert.deepEqual(seen, [])
  wait(1)
  send("pointerup", { clientX: 40, clientY: 60 })
  click()
  assert.deepEqual(seen, [{ type: "menu", x: 40, y: 60, held: true }])
  // The next touch is a tap again.
  send("pointerdown", { clientX: 40, clientY: 60 })
  send("pointerup", { clientX: 40, clientY: 60 })
  click()
  assert.deepEqual(seen.at(-1), { type: "click" })
})

test("a finger that moves, or lifts early, or is joined by a second one, is no hold", () => {
  const { seen, wait, send, click } = page()
  send("pointerdown", { clientX: 0, clientY: 0 })
  send("pointermove", { clientX: 11, clientY: 0 })
  wait(holdMs)
  send("pointerdown", { clientX: 0, clientY: 0 })
  wait(holdMs / 2)
  send("pointerup", { clientX: 0, clientY: 0 })
  wait(holdMs)
  send("pointerdown", { clientX: 0, clientY: 0 })
  send("pointerdown", { clientX: 90, clientY: 0, pointerId: 2, isPrimary: false })
  wait(holdMs)
  click()
  assert.deepEqual(seen, [{ type: "click" }])
})

test("the browser's own menu for a hold gives way to one held right click, and a mouse's passes as it is", () => {
  const { target, seen, wait, send } = page()
  send("pointerdown", { clientX: 5, clientY: 7 })
  wait(300)
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 7 }))
  wait(holdMs)
  send("pointerup", { clientX: 5, clientY: 7 })
  assert.deepEqual(seen, [{ type: "menu", x: 5, y: 7, held: true }])
  target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1, clientY: 2 }))
  assert.deepEqual(seen.at(-1), { type: "menu", x: 1, y: 2, held: false })
})

test("/camera leaves the wheel and a pinch without effect, and the camera's reset and turning as they are", () => {
  const camera = new Camera()
  camera.zoom(200)
  const far = camera.distance
  assert.ok(far > 46)
  camera.zooms = false
  camera.zoom(200)
  camera.scale(0.5)
  assert.equal(camera.distance, far)
  camera.turn(100, 0)
  assert.notEqual(camera.yaw, 0)
  camera.reset()
  assert.deepEqual([camera.distance, camera.yaw], [46, 0])
})

test("on the world one finger dragged turns the camera and two fingers pinch it", () => {
  const turns = []
  const zooms = []
  const gestures = createGestures({ onTurn: (dx, dy) => turns.push([dx, dy]), onZoom: ratio => zooms.push(ratio) })
  gestures.down({ pointerId: 1, clientX: 100, clientY: 100 })
  gestures.move({ pointerId: 1, clientX: 105, clientY: 100 })
  assert.equal(gestures.state, "pressing", "a few pixels are still a tap")
  gestures.move({ pointerId: 1, clientX: 130, clientY: 90 })
  gestures.move({ pointerId: 1, clientX: 140, clientY: 90 })
  gestures.up({ pointerId: 1 })
  assert.deepEqual(turns, [[30, -10], [10, 0]])

  gestures.down({ pointerId: 1, clientX: 100, clientY: 100 })
  gestures.down({ pointerId: 2, clientX: 200, clientY: 100 })
  gestures.move({ pointerId: 2, clientX: 250, clientY: 100 })
  gestures.up({ pointerId: 2 })
  // The finger left over after a pinch neither turns nor taps.
  gestures.move({ pointerId: 1, clientX: 160, clientY: 100 })
  gestures.up({ pointerId: 1 })
  assert.deepEqual(zooms, [1.5])
  assert.equal(turns.length, 2)
  assert.equal(gestures.state, "idle")
})

test("touch quick actions attack nearest enemy, loot nearest item, toggle sit, reset camera, and double-tap quick-cast skills", () => {
  const prevDoc = globalThis.document
  const prevAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  try {
    const sent = []
    const camera = new Camera()
    camera.turn(200, 120)
    camera.scale(1.5)
    const canvas = Object.assign(new EventTarget(), { dataset: {} })
    const actors = new Map([
      [200, { id: 200, kind: "monster", dead: false, cell: { x: 104, y: 100 }, position: () => ({ x: 104, y: 100 }) }],
      [201, { id: 201, kind: "monster", dead: false, cell: { x: 102, y: 100 }, position: () => ({ x: 102, y: 100 }) }],
    ])
    const groundItems = new Map([
      [901, { id: 901, x: 105, y: 100 }],
      [902, { id: 902, x: 101, y: 100 }],
    ])
    const scene = {
      map: "prt_fild08",
      selfCell: { x: 100, y: 100 },
      selfStanding: { x: 100, y: 100 },
      actors,
      groundItems,
      camera,
      isWalkable: () => true,
      destinationFor: goal => goal,
      markCell() {},
      setAim() {},
      setHover() {},
      setCursorCell() {},
      setTarget() {},
      pick() { return undefined },
    }
    const state = { accountId: 1000, attackRange: 3, self: { dead: false, sitting: false }, npc: undefined }
    const session = {
      move: (x, y) => sent.push(["move", x, y]),
      attack: id => sent.push(["attack", id]),
      pickUp: id => sent.push(["pickUp", id]),
      sit: value => { state.self.sitting = value; sent.push(["sit", value]) },
      useSkill: (id, lv, target) => sent.push(["skill", id, lv, target]),
      useSkillAt: (id, lv, x, y) => sent.push(["skillAt", id, lv, x, y]),
    }
    const controls = createControls({ canvas, scene, session, state })

    // Attack nearest picks closest monster (201 at distance 2), then tapping again cycles to 200 (distance 3).
    assert.equal(controls.attackNearest(), true)
    assert.deepEqual(sent.at(-1), ["attack", 201])
    assert.equal(controls.attackNearest(), true)
    assert.deepEqual(sent.at(-1), ["attack", 200])

    // Double-tapping a supportive actor skill (Heal: kind 16) quick-casts on self.
    controls.aim({ id: 28, level: 10, kind: 16, range: 9, name: "Heal" })
    assert.equal(controls.aiming, true)
    controls.aim({ id: 28, level: 10, kind: 16, range: 9, name: "Heal" })
    assert.equal(controls.aiming, false)
    assert.deepEqual(sent.at(-1), ["skill", 28, 10, 1000])

    // Double-tapping an offensive actor skill (Bash: kind 1) quick-casts on locked/nearest monster.
    controls.aim({ id: 5, level: 10, kind: 1, range: 9, name: "Bash" })
    assert.equal(controls.aiming, true)
    controls.aim({ id: 5, level: 10, kind: 1, range: 9, name: "Bash" })
    assert.equal(controls.aiming, false)
    assert.deepEqual(sent.at(-1), ["skill", 5, 10, 200])

    // Double-tapping an offensive ground skill casts on the locked enemy (200 at 104,100); Pneuma (25) casts at own feet.
    controls.aim({ id: 89, level: 10, kind: 2, range: 9, name: "Storm Gust" })
    controls.aim({ id: 89, level: 10, kind: 2, range: 9, name: "Storm Gust" })
    assert.deepEqual(sent.at(-1), ["skillAt", 89, 10, 104, 100])
    controls.aim({ id: 25, level: 1, kind: 2, range: 9, name: "Pneuma" })
    controls.aim({ id: 25, level: 1, kind: 2, range: 9, name: "Pneuma" })
    assert.deepEqual(sent.at(-1), ["skillAt", 25, 1, 100, 100])

    // Loot nearest picks up item 902 (distance 1).
    assert.equal(controls.lootNearest(), true)
    assert.deepEqual(sent.at(-1), ["pickUp", 902])

    // Sit toggle & camera reset.
    assert.equal(controls.toggleSit(), true)
    assert.deepEqual(sent.at(-1), ["sit", true])
    controls.resetCamera()
    assert.equal(camera.yaw, 0)
    assert.equal(camera.distance, 46)

    // Clicking own party row while aiming Heal casts on self; with /ns enabled and a locked enemy, Heal quick-casts on enemy.
    controls.aim({ id: 28, level: 10, kind: 16, range: 9, name: "Heal" })
    assert.equal(controls.selectActor(1000), true)
    assert.deepEqual(sent.at(-1), ["skill", 28, 10, 1000])
    controls.attackNearest()
    assert.equal(controls.setNoShift(true), true)
    controls.aim({ id: 28, level: 10, kind: 16, range: 9, name: "Heal" })
    controls.aim({ id: 28, level: 10, kind: 16, range: 9, name: "Heal" })
    assert.deepEqual(sent.at(-1), ["skill", 28, 10, 201])
    controls.reset()
  } finally {
    globalThis.document = prevDoc
    globalThis.addEventListener = prevAdd
  }
})

test("the target button goes through the foes in order, and its choice holds until it is dropped or gone", t => {
  const prevDoc = globalThis.document
  const prevAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  t.mock.timers.enable({ apis: ["setInterval"] })
  try {
    const sent = []
    const foe = (id, x) => ({ id, kind: "monster", dead: false, cell: { x, y: 100 }, position: () => ({ x, y: 100 }) })
    const actors = new Map([foe(200, 104), foe(201, 102), foe(202, 103)].map(actor => [actor.id, actor]))
    let ring
    const scene = {
      map: "prt_fild08", selfCell: { x: 100, y: 100 }, selfStanding: { x: 100, y: 100 }, actors, groundItems: new Map(), camera: new Camera(),
      isWalkable: () => true, destinationFor: goal => goal, markCell() {}, setAim() {}, setHover() {}, setCursorCell() {},
      setTarget(id) { ring = id }, pick() { return undefined },
    }
    const state = { accountId: 1000, attackRange: 5, self: { dead: false, sitting: false }, npc: undefined }
    const session = { move() {}, attack: id => sent.push(["attack", id]), useSkill: (id, level, target) => sent.push(["skill", id, level, target]) }
    const controls = createControls({ canvas: Object.assign(new EventTarget(), { dataset: {} }), scene, session, state })

    const seen = []
    for (let i = 0; i < 4; i++) { controls.cycleTarget(); seen.push(ring) }
    assert.deepEqual(seen, [201, 202, 200, 201], "nearest first, every foe, and around again")
    assert.deepEqual(sent, [], "choosing is not attacking")

    // The ring stays through the controls' own clock, and the attack button and a quick cast take the chosen foe.
    controls.cycleTarget()
    t.mock.timers.tick(400)
    assert.equal(ring, 202)
    controls.aim({ id: 5, level: 10, kind: 1, range: 9, name: "Bash" })
    controls.aim({ id: 5, level: 10, kind: 1, range: 9, name: "Bash" })
    assert.deepEqual(sent.at(-1), ["skill", 5, 10, 202])
    controls.attackNearest()
    assert.deepEqual(sent.at(-1), ["attack", 202])

    // A foe that died gives the ring up.
    controls.reset()
    controls.cycleTarget()
    assert.equal(ring, 201)
    actors.get(201).dead = true
    t.mock.timers.tick(400)
    assert.equal(ring, undefined)
    controls.reset()
  } finally {
    globalThis.document = prevDoc
    globalThis.addEventListener = prevAdd
  }
})

test("equipment swap sets save per character and plan exact refine/card matches without re-equipping worn items", () => {
  const store = new Map()
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  const gearSets = createGearSets({ storage })
  const initial = [
    { index: 2, id: 2317, equipped: 16, location: 16, refine: 7, cards: [4105, 0, 0, 0] }, // +7 Marc armor
    { index: 3, id: 2104, equipped: 32, location: 32, refine: 7, cards: [4058, 0, 0, 0] }, // +7 Thara shield
    { index: 4, id: 2317, equipped: 0, location: 16, refine: 4, cards: [4099, 0, 0, 0] },  // +4 Pasana armor in bag
  ]
  const saved = gearSets.save(42, 0, initial)
  assert.equal(saved.length, 2)
  assert.deepEqual(captureGearSet(initial), saved)

  // Swap after switching to Pasana armor: should equip only the +7 Marc armor (index 2), skipping worn Thara shield.
  const later = [
    { index: 2, id: 2317, equipped: 0, location: 16, refine: 7, cards: [4105, 0, 0, 0] },
    { index: 3, id: 2104, equipped: 32, location: 32, refine: 7, cards: [4058, 0, 0, 0] },
    { index: 4, id: 2317, equipped: 16, location: 16, refine: 4, cards: [4099, 0, 0, 0] },
  ]
  assert.deepEqual(planGearSwap(gearSets.list(42)[0], later), { equip: [{ index: 2, location: 16 }], missing: 0 })
  gearSets.clear(42, 0)
  assert.equal(gearSets.list(42)[0], null)
})

test("session EXP tracker accumulates gains across level-ups and formats hourly rate and ETA", () => {
  let now = 1_000_000
  const tracker = createExpTracker({ clock: () => now })
  tracker.observe({ level: 50, jobLevel: 30, baseExp: 8000, nextBaseExp: 10000, jobExp: 1000, nextJobExp: 5000 })
  now += 600_000 // 10 minutes
  tracker.observe({ level: 51, jobLevel: 30, baseExp: 3000, nextBaseExp: 15000, jobExp: 4000, nextJobExp: 5000 })
  const s = tracker.stats()
  assert.equal(s.baseGained, 5000) // 2000 carry + 3000 after level-up
  assert.equal(s.jobGained, 3000)
  assert.equal(Math.round(s.basePerHour), 30000)
  assert.equal(Math.round(s.jobPerHour), 18000)
  assert.equal(formatCompact(30000), "30.0k")
  assert.equal(formatDuration(s.etaMs), "24m")
  assert.match(tracker.summary(), /30\.0k Base\/hr, 18\.0k Job\/hr · Next Lv: 24m/)
})
