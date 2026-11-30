import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { aimOf, approachCell, cellDistance, createControls } from "../controls.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { PacketStream, act, lengths, pickUpItem, requestAction, restart, useSkillAt, useSkillOn } from "../protocol.mjs"
import { Actor, actionsFor } from "../render/actor.mjs"
import { Scene } from "../render/scene.mjs"
import { GameState } from "../state.mjs"

// A real fight recorded from rAthena (PACKETVER 20220406): a Novice kills two Porings, the second one
// drops a Jellopy, the Novice picks it up and is then refused when it tries to sit down.
const capture = new Uint8Array(readFileSync(new URL("./fixtures/combat.bin", import.meta.url)))
const events = [...new PacketStream(lengths.map).push(capture)].map(frame => decodeMapPacket(frame.id, frame.bytes))
const of = type => events.filter(event => event?.type === type)
const player = of("attack")[0].source
const [firstPoring, secondPoring] = [...new Set(of("vanish").map(event => event.id))]

test("every packet of a recorded fight is understood", () => {
  assert.equal(events.length, 40)
  assert.ok(events.every(Boolean))
})

test("blows carry who hit whom, for how much and how long each animation lasts", () => {
  const dealt = of("attack").filter(event => event.source === player)
  const taken = of("attack").filter(event => event.target === player)
  assert.deepEqual(dealt[0], {
    type: "attack", source: player, target: firstPoring, attackMotion: 590, damageMotion: 480, damage: 12, hits: 1,
    critical: false, lucky: false,
  })
  assert.ok(dealt.some(event => event.damage === 0), "the recording includes a miss")
  assert.ok(taken.length > 0 && taken.every(event => event.source === firstPoring || event.source === secondPoring))
  assert.deepEqual(of("health").filter(event => event.id === firstPoring).map(event => event.hp), [43, 31, 19, 7, 0])
  assert.ok(of("health").every(event => event.maxHp === 55))
})

test("the server says when the target is out of reach, and where both stand", () => {
  assert.deepEqual(of("attackOutOfRange")[0], {
    type: "attackOutOfRange", target: firstPoring, targetPosition: { x: 156, y: 183 }, position: { x: 155, y: 185 }, range: 1,
  })
})

test("a kill is a disappearance with the reason 'died', followed by experience and a level", () => {
  assert.deepEqual(of("vanish"), [{ type: "vanish", id: firstPoring, reason: 1 }, { type: "vanish", id: secondPoring, reason: 1 }])
  assert.deepEqual(of("levelUp")[0], { type: "levelUp", id: player, job: true })
  assert.deepEqual(of("experience").slice(0, 2).map(event => [event.amount, event.kind]), [[150, 1], [40, 2]])
})

test("a drop is placed on its cell, and picking it up reports the item, the gesture and the empty ground", () => {
  const [drop] = of("groundItem")
  assert.deepEqual(drop, { type: "groundItem", id: drop.id, item: 909, identified: true, x: 154, y: 183, offsetX: 12, offsetY: 6, count: 1 })
  assert.equal(of("itemAdded")[0].item.id, 909)
  assert.deepEqual(of("pickUp"), [{ type: "pickUp", id: player, item: drop.id }])
  assert.deepEqual(of("groundItemGone"), [{ type: "groundItemGone", id: drop.id }])
})

test("a Novice without Basic Skill 3 is told why it cannot sit", () => {
  assert.deepEqual(of("skillFailed"), [{ type: "skillFailed", skill: 1, detail: 2, cause: 0 }])
})

const packet = (id, size, fill) => {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  fill(data, bytes)
  return decodeMapPacket(id, bytes)
}

test("poison creation reports separate success and failure effects", () => {
  for (const [result, effect] of [[5, 305], [6, 306]]) {
    assert.deepEqual(packet(0x019b, 10, data => {
      data.setUint32(2, 42, true)
      data.setUint32(6, result, true)
    }), { type: "specialEffect", id: 42, effect })
  }
})

// Use the real Scene and Effects, with the browser surfaces replaced by no-op drawing targets.
function skillScene(t) {
  const noOp = () => {}
  const gradient = { addColorStop: noOp }
  const context = new Proxy({
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    getImageData: () => ({ data: new Uint8Array(4) }),
  }, { get: (target, key) => target[key] ?? noOp })
  globalThis.OffscreenCanvas = class {
    getContext() { return context }
  }
  globalThis.document = {
    createElement: () => ({ append: noOp, prepend: noOp, remove: noOp, querySelector: () => undefined }),
  }
  t.after(() => {
    delete globalThis.OffscreenCanvas
    delete globalThis.document
  })
  const gl = new Proxy({
    getShaderParameter: () => true,
    getProgramParameter: (_, flag) => flag === 1,
    LINK_STATUS: 1,
    ACTIVE_UNIFORMS: 2,
    createTexture: () => ({}),
  }, { get: (target, key) => target[key] ?? noOp })
  const assets = { image: async () => ({ width: 1, height: 1, rgba: new Uint8Array([255, 255, 255, 255]) }), bytes: async () => undefined }
  const scene = new Scene({ getContext: () => gl, addEventListener: noOp }, assets, { weaponKind: () => 0 }, document.createElement("div"))
  scene.map = "skills"
  scene.selfId = 1
  for (const id of [1, 2]) scene.actors.set(id, new Actor({ id, kind: "player", self: id === 1, cell: { x: id, y: 1 } }))
  const sounds = []
  scene.audio = { unlocked: true, play: filename => sounds.push(filename) }
  return { scene, sounds }
}

test("performance and reveal effects follow server unit and option lifetimes", t => {
  const { scene, sounds } = skillScene(t)
  const performer = scene.actors.get(1)
  for (const id of [11, 12]) scene.handle({ type: "skillUnit", id, creator: 1, unit: 0xaf, x: id - 10, y: 1, visible: true }, 100)
  assert.equal(performer.action, "perform")
  assert.equal(sounds.length, 0, "the cells do not play music")
  scene.handle({ type: "skillEffect", skill: 330, source: 1, target: 1, ok: true }, 101)
  scene.handle({ type: "groundSkill", skill: 330, source: 1, x: 1, y: 1 }, 102)
  assert.equal(sounds.length, 1, "one cast plays one track even with both packet forms")
  scene.handle({ type: "skillUnitGone", id: 11 }, 900)
  assert.equal(performer.action, "perform")
  scene.handle({ type: "skillUnitGone", id: 12 }, 1000)
  assert.equal(performer.action, "idle")
  assert.equal(scene.effects.quads(scene.camera, 1001).length, 0)

  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 0, option: 0x2001 }, 2000)
  scene.handle({ type: "specialEffect", id: 1, effect: 22 }, 2001)
  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 1, option: 0x2001 }, 3000)
  assert.deepEqual(sounds.slice(1), ["effect/ef_sight.wav", "effect/ef_ruwach.wav"])
  assert.ok(scene.effects.quads(scene.camera, 3001).length > 0)
  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 0, option: 0 }, 3100)
  assert.equal(scene.effects.quads(scene.camera, 3101).length, 0)
})

test("Sanctuary uses one cast effect and keeps its field until the unit goes away", async t => {
  const { scene, sounds } = skillScene(t)
  scene.handle({ type: "groundSkill", skill: 70, source: 1, x: 1, y: 1 }, 100)
  scene.handle({ type: "skillUnit", id: 11, creator: 1, unit: 0x83, x: 1, y: 1, visible: true }, 101)
  assert.deepEqual(sounds, ["effect/priest_sanctuary.wav"])
  scene.effects.quads(scene.camera, 102)
  await new Promise(resolve => setImmediate(resolve)) // loaded field texture
  assert.equal(scene.effects.quads(scene.camera, 8000).length, 4)
  scene.handle({ type: "skillUnitGone", id: 11 }, 8001)
  assert.equal(scene.effects.quads(scene.camera, 8002).length, 0)
})

test("the action packet also reports critical hits, lucky dodges, sitting and standing", () => {
  const blow = kind => packet(0x08c8, 34, (data, bytes) => {
    data.setUint32(2, 7, true)
    data.setUint32(6, 9, true)
    data.setInt32(22, 30, true)
    data.setUint16(27, 2, true)
    bytes[29] = kind
    data.setInt32(30, 12, true)
  })
  assert.deepEqual([blow(10).critical, blow(10).damage, blow(10).hits], [true, 42, 2])
  assert.equal(blow(11).lucky, true)
  assert.deepEqual(blow(2), { type: "posture", id: 7, sitting: true })
  assert.deepEqual(blow(3), { type: "posture", id: 7, sitting: false })
})

test("casting, skill damage, healing and recovery are decoded", () => {
  assert.deepEqual(packet(0x0b1a, 29, data => {
    data.setUint32(2, 7, true)
    data.setUint32(6, 9, true)
    data.setUint16(14, 19, true)
    data.setUint32(16, 4, true)
    data.setUint32(20, 1400, true)
  }), { type: "cast", source: 7, target: 9, x: 0, y: 0, skill: 19, element: 4, duration: 1400 })
  const bolt = packet(0x01de, 33, data => {
    data.setUint16(2, 19, true)
    data.setUint32(4, 7, true)
    data.setUint32(8, 9, true)
    data.setInt32(16, 500, true)
    data.setInt32(24, 321, true)
    data.setUint16(30, 3, true)
  })
  assert.deepEqual([bolt.type, bolt.skill, bolt.source, bolt.target, bolt.damage, bolt.hits], ["attack", 19, 7, 9, 321, 3])
  assert.deepEqual(packet(0x09cb, 17, (data, bytes) => {
    data.setUint16(2, 28, true)
    data.setInt32(4, 88, true)
    data.setUint32(8, 9, true)
    data.setUint32(12, 7, true)
    bytes[16] = 1
  }), { type: "skillEffect", skill: 28, amount: 88, target: 9, source: 7, ok: true })
  assert.deepEqual(packet(0x0a27, 8, data => { data.setUint16(2, 7, true); data.setInt32(4, 15, true) }), { type: "recovery", stat: "sp", amount: 15 })
  assert.deepEqual(packet(0x0148, 8, data => data.setUint32(2, 7, true)), { type: "revive", id: 7 })
})

test("every packet the decoder handles has a length, so none of them can end the session", () => {
  const source = readFileSync(new URL("../map-events.mjs", import.meta.url), "utf8")
  const ids = [...source.matchAll(/case (0x[0-9a-f]{4}):/g)].map(match => Number(match[1]))
  assert.ok(ids.length > 60)
  assert.deepEqual(ids.filter(id => !lengths.map.has(id)).map(id => id.toString(16)), [])
  // Packets the server builds from structs, which the old table did not list.
  for (const id of [0x009c, 0x0142, 0x01d4, 0x0984, 0x09de, 0x0b1a, 0x080e]) assert.ok(lengths.map.has(id), id.toString(16))
})

test("requests to attack, sit, pick up, come back to life and use skills use the 20220406 layouts", () => {
  assert.deepEqual([...requestAction(0x01020304, act.attack)], [0x37, 0x04, 4, 3, 2, 1, 7])
  assert.deepEqual([...requestAction(0, act.sit)], [0x37, 0x04, 0, 0, 0, 0, 2])
  assert.deepEqual([...pickUpItem(0x01020304)], [0x62, 0x03, 4, 3, 2, 1])
  assert.deepEqual([...restart(0)], [0xb2, 0x00, 0])
  assert.deepEqual([...useSkillOn(19, 10, 0x01020304)], [0x38, 0x04, 10, 0, 19, 0, 4, 3, 2, 1])
  assert.deepEqual([...useSkillAt(18, 5, 150, 200)], [0xf4, 0x0a, 5, 0, 18, 0, 150, 0, 200, 0, 0])
})

test("the game state follows death, the way back, sitting and recovery", () => {
  const state = new GameState()
  state.reset(player)
  let changes = 0
  state.on("self", () => changes++)
  Object.assign(state.self, { hp: 10, maxHp: 40, sp: 3, maxSp: 11 })
  state.apply({ type: "posture", id: player, sitting: true })
  assert.equal(state.self.sitting, true)
  state.apply({ type: "selfWalk" })
  assert.equal(state.self.sitting, false)
  state.apply({ type: "vanish", id: player, reason: 1 })
  assert.equal(state.self.dead, true)
  state.apply({ type: "changeMap", map: "prontera.gat" })
  assert.equal(state.self.dead, false)
  state.apply({ type: "recovery", stat: "hp", amount: 45 })
  state.apply({ type: "recovery", stat: "sp", amount: 5 })
  assert.deepEqual([state.self.hp, state.self.sp], [40, 8])
  state.apply({ type: "attackRange", range: 5 })
  assert.equal(state.attackRange, 5)
  state.apply({ type: "look", id: player, part: 0, value: 2 })
  assert.equal(state.self.job, 2)
  assert.ok(changes >= 6)
})

test("someone else vanishing or dying does not touch the player's own state", () => {
  const state = new GameState()
  state.reset(player)
  state.apply({ type: "entity", id: firstPoring, kind: 5, name: "Poring" })
  state.apply({ type: "health", id: firstPoring, hp: 7, maxHp: 55 })
  assert.equal(state.entities.get(firstPoring).hp, 7)
  state.apply({ type: "vanish", id: firstPoring, reason: 1 })
  assert.equal(state.entities.has(firstPoring), false)
  assert.equal(state.self.dead, false)
})

const cell = (x, y) => ({ x, y })

test("an attack faces the target, plays once, and a player keeps the weapon drawn for a while", () => {
  const actor = new Actor({ id: 1, kind: "player", cell: cell(5, 5) })
  actor.attack(cell(6, 5), 1000, 590)
  assert.equal(actor.action, "attack")
  assert.equal(actor.direction, 6) // east
  actor.position(1500)
  assert.equal(actor.action, "attack")
  actor.position(1600)
  assert.equal(actor.action, "ready")
  actor.position(5200)
  assert.equal(actor.action, "idle")
  const monster = new Actor({ id: 2, kind: "monster", cell: cell(5, 5) })
  monster.attack(cell(6, 5), 0, 500)
  monster.position(600)
  assert.equal(monster.action, "idle")
})

test("a spell with a cast time shows the casting pose, then the ready stance", () => {
  const actor = new Actor({ id: 1, kind: "player", cell: cell(5, 5) })
  actor.cast(0, 1500)
  actor.hurt(500, 300)
  assert.equal(actor.action, "cast")
  actor.position(1600)
  assert.equal(actor.action, "ready")
  assert.equal(actionsFor("player").cast, 12)
})

test("a flinch never interrupts a walk or a swing", () => {
  const actor = new Actor({ id: 1, kind: "monster", cell: cell(5, 5), speed: 100 })
  actor.walk([cell(5, 5), cell(8, 5)], 0)
  actor.hurt(50, 300)
  assert.equal(actor.action, "walk")
  actor.position(400)
  actor.attack(cell(9, 5), 400, 500)
  actor.hurt(450, 300)
  assert.equal(actor.action, "attack")
  actor.position(1000)
  actor.hurt(1000, 300)
  assert.equal(actor.action, "hurt")
  actor.position(1400)
  assert.equal(actor.action, "idle")
})

test("the dead stay down, do not walk and get up when revived", () => {
  const actor = new Actor({ id: 1, kind: "player", cell: cell(5, 5), speed: 100 })
  actor.sitting = true
  assert.equal(actor.action, "sit")
  actor.die(100)
  actor.walk([cell(5, 5), cell(9, 5)], 200)
  actor.attack(cell(6, 5), 300, 500)
  assert.deepEqual(actor.position(5000), cell(5, 5))
  assert.equal(actor.action, "die")
  actor.revive(6000)
  assert.equal(actor.action, "idle")
  actor.fade = { start: 0, duration: 700 }
  assert.equal(actor.opacity(350), 0.5)
  assert.equal(actor.opacity(900), 0)
})

test("player sprites and creature sprites number their actions differently", () => {
  assert.deepEqual([actionsFor("player").attack, actionsFor("player").hurt, actionsFor("player").die, actionsFor("player").sit], [5, 6, 8, 2])
  assert.deepEqual([actionsFor("monster").attack, actionsFor("monster").hurt, actionsFor("monster").die], [2, 3, 4])
  assert.equal(actionsFor("npc").attack, undefined)
})

// rAthena rounds the straight-line distance down after taking a sixteenth of a cell off, so a diagonal
// neighbour is one cell away, and so is a cell two steps off in a straight line; the cell next door is at 0.
test("range counts cells the way the server does for players", () => {
  assert.equal(cellDistance(cell(5, 5), cell(5, 5)), 0)
  assert.equal(cellDistance(cell(5, 5), cell(6, 5)), 0)
  assert.equal(cellDistance(cell(5, 5), cell(6, 6)), 1)
  assert.equal(cellDistance(cell(5, 5), cell(7, 5)), 1)
  assert.equal(cellDistance(cell(5, 5), cell(8, 5)), 2)
  assert.equal(cellDistance(cell(155, 185), cell(156, 183)), 2)
})

test("the walk towards a target stops within range, on a cell that can be stood on", () => {
  // The recorded fight: the Poring at (156, 183) is two cells from (155, 185); one step closes the gap.
  const melee = approachCell(cell(155, 185), cell(156, 183), 1)
  assert.deepEqual(melee, cell(156, 184))
  assert.ok(cellDistance(melee, cell(156, 183)) <= 1)
  const ranged = approachCell(cell(0, 0), cell(20, 0), 9)
  assert.deepEqual(ranged, cell(12, 0))
  // The straight-line cell is a wall: come closer along the same line instead.
  assert.deepEqual(approachCell(cell(0, 0), cell(20, 0), 9, x => x !== 12), cell(13, 0))
  assert.deepEqual(approachCell(cell(5, 5), cell(5, 5), 1), cell(5, 5))
  assert.deepEqual(approachCell(cell(0, 0), cell(3, 0), 1, () => false), cell(3, 0))
})

test("the skill list says how a skill is aimed", () => {
  assert.deepEqual([0, 1, 2, 4, 16, 32].map(aimOf), [undefined, "actor", "ground", "self", "actor", "ground"])
})

test("skill pursuit intercepts a moving MVP and keeps retrying until server confirms cast or hard failure", async () => {
  const prevDoc = globalThis.document
  const prevAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  try {
    const moves = []
    const casts = []
    let selfPos = { x: 10, y: 10 }
    let bossPos = { x: 16, y: 10 }
    let bossPath = [{ x: 16, y: 10 }, { x: 18, y: 10 }]
    const boss = {
      id: 999, kind: "monster", dead: false,
      get path() { return bossPath },
      position: () => bossPos,
    }
    const scene = {
      map: "tur_dun04",
      actors: new Map([[999, boss]]),
      groundItems: new Map(),
      get selfCell() { return selfPos },
      get selfStanding() { return selfPos },
      isWalkable: () => true,
      destinationFor: c => c,
      pick: () => undefined,
      setHover: () => {},
      setCursorCell: () => {},
      setAim: () => {},
      setTarget: () => {},
      markCell: () => {},
    }
    const canvas = { dataset: {}, addEventListener: () => {} }
    const session = {
      move: (x, y) => moves.push({ x, y }),
      useSkill: (id, lv, target) => casts.push({ id, lv, target }),
      attack: () => {},
    }
    const state = { accountId: 42, self: { dead: false, sitting: false }, attackRange: 1, items: new Map() }
    const controls = createControls({ canvas, scene, session, state })

    // Aim Asura Strike (271, range 2) and click the MVP Boss Bar -> selectActor(999).
    controls.aim({ id: 271, level: 5, kind: 1, range: 2, name: "Asura Strike" })
    assert.equal(controls.aiming, true)
    controls.selectActor(999)
    assert.equal(controls.aiming, false)
    assert.equal(controls.pursuing, true)
    // Walks to intercept the boss's destination (18, 10) -> cell (17, 10), not its old cell (16, 10)!
    assert.deepEqual(moves.at(-1), { x: 17, y: 10 })

    // Boss moves south to (18, 15); after brief walk throttle, handle("walk") redirects immediately.
    bossPos = { x: 18, y: 12 }
    bossPath = [{ x: 18, y: 12 }, { x: 18, y: 15 }]
    await new Promise(r => setTimeout(r, 220))
    controls.handle({ type: "walk", id: 999 })
    assert.equal(moves.at(-1).y > 12, true, "redirects toward boss's new destination")

    // Character catches up within range 2 -> fires Asura Strike, and keeps pursuing until server confirms!
    selfPos = { x: 18, y: 13 }
    bossPos = { x: 18, y: 15 }
    bossPath = undefined
    controls.handle({ type: "stop", id: 999 })
    assert.equal(casts.length, 1)
    assert.deepEqual(casts[0], { id: 271, lv: 5, target: 999 })
    assert.equal(controls.pursuing, true, "does not forget Asura Strike before server confirms cast")

    // Server confirms cast started -> pursuit ends cleanly!
    controls.handle({ type: "cast", source: 42, skill: 271 })
    assert.equal(controls.pursuing, false)

    // Hard skill failure (cause 1 = insufficient SP) stops pursuit immediately.
    controls.aim({ id: 271, level: 5, kind: 1, range: 2, name: "Asura Strike" })
    controls.selectActor(999)
    assert.equal(controls.pursuing, true)
    controls.handle({ type: "skillFailed", skill: 271, cause: 1 })
    assert.equal(controls.pursuing, false)
  } finally {
    globalThis.document = prevDoc
    globalThis.addEventListener = prevAdd
  }
})

test("0x0147 itemSkill decodes Butterfly Wing / scrolls and controls auto-casts self item skills", () => {
  const raw = new Uint8Array(39)
  const data = new DataView(raw.buffer)
  data.setUint16(0, 0x0147, true)
  data.setUint16(2, 26, true) // AL_TELEPORT
  data.setUint32(4, 4, true)  // INF_SELF_SKILL
  data.setUint16(8, 3, true)  // level 3 (Butterfly Wing)
  data.setUint16(10, 8, true)
  data.setInt16(12, 0, true)
  raw.set(new TextEncoder().encode("AL_TELEPORT"), 14)

  const event = decodeMapPacket(0x0147, raw)
  assert.deepEqual(event, {
    type: "itemSkill",
    skill: { id: 26, kind: 4, level: 3, sp: 8, range: 0, name: "AL_TELEPORT", upgradable: false },
  })

  const prevDoc = globalThis.document
  const prevAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  try {
    const casts = []
    const controls = createControls({
      canvas: { dataset: {}, addEventListener: () => {} },
      scene: { actors: new Map(), groundItems: new Map(), setAim: () => {}, setHover: () => {}, setCursorCell: () => {}, setTarget: () => {}, markCell: () => {}, pick: () => undefined },
      session: { useSkill: (id, lv, target) => casts.push({ id, lv, target }) },
      state: { accountId: 42, self: { dead: false, sitting: false }, attackRange: 1, items: new Map() },
    })
    controls.handle(event)
    assert.deepEqual(casts, [{ id: 26, lv: 3, target: 42 }])

    // Targeted item skill (e.g. Yggdrasil Leaf -> ALL_RESURRECTION, kind 16) enters aiming mode instead of self-casting.
    controls.handle({ type: "itemSkill", skill: { id: 54, kind: 16, level: 1, sp: 0, range: 9, name: "ALL_RESURRECTION" } })
    assert.equal(controls.aiming, true)
    assert.equal(casts.length, 1)
  } finally {
    globalThis.document = prevDoc
    globalThis.addEventListener = prevAdd
  }
})
