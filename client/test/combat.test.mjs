import { flareCones } from "../render/effects.mjs"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { aimOf, approachCell, cellDistance, createControls } from "../controls.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import { ui } from "../strings.mjs"
import { PacketStream, act, craftArrows, homunAttack, homunFollow, homunMenu, homunMove, lengths, pickUpItem, requestAction, restart, useSkillAt, useSkillAtWith, useSkillOn } from "../protocol.mjs"
import { Actor, actionsFor } from "../render/actor.mjs"
import { Scene } from "../render/scene.mjs"
import { optionEffects, skillEffects, specialEffects, unitEffects } from "../skill-effects.mjs"
import { GameState } from "../state.mjs"
import { Camera } from "../render/camera.mjs"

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
  scene.camera.update(0)
  for (const id of [1, 2]) scene.actors.set(id, new Actor({ id, kind: "player", self: id === 1, cell: { x: id, y: 1 } }))
  const sounds = []
  scene.audio = { unlocked: true, play: filename => sounds.push(filename) }
  return { scene, sounds }
}

test("a monster whose health the server keeps to itself is not shown whole while it is fought", t => {
  const { scene } = skillScene(t)
  scene.actors.set(9, new Actor({ id: 9, kind: "monster", cell: { x: 3, y: 1 }, look: {} }))
  Object.assign(scene.actors.get(9), { job: 1288, fullHp: 68430 })
  scene.targetId = 9
  assert.equal(scene.focus.maxHp, 68430)
  const hit = { type: "attack", source: 1, target: 9, skill: 0, damage: 5171, hits: 1, attackMotion: 300, damageMotion: 300 }
  // Another player's hits say nothing: rAthena tells a monster's health only to those who hit it.
  for (let i = 0; i < 4; i++) scene.handle({ ...hit, source: 2 }, 100 + i)
  assert.equal(scene.focus.maxHp, 68430)
  for (let i = 0; i < 3; i++) scene.handle(hit, 200 + i)
  assert.equal(scene.focus.maxHp, 0)
  // Once the server does tell it, it is shown.
  scene.handle({ type: "health", id: 9, hp: 100, maxHp: 68430 }, 300)
  assert.deepEqual([scene.focus.hp, scene.focus.maxHp], [100, 68430])
})

test("a barricade's gate is closed on arriving, before the map is read, and opens when it falls", t => {
  const { scene } = skillScene(t)
  // ZC_UPDATE_MAPINFO as the pinned rAthena sent it for a gate of a War of Emperium 2 castle: cell 119, 48 closed.
  const packet = Uint8Array.from(Buffer.from("9201770030000100736368675f63617330312e6761740000", "hex"))
  scene.map = "schg_cas01"
  // The standing walls are told while the map is still being read, before there is a grid.
  scene.handle(decodeMapPacket(0x0192, packet))
  scene.serverCells = { width: 200, height: 100, cells: new Uint8Array(20000).fill(1) }
  assert.equal(scene.isWalkable(119, 48), false)
  assert.equal(scene.isWalkable(118, 48), true)
  packet[6] = 0
  scene.handle(decodeMapPacket(0x0192, packet))
  assert.equal(scene.isWalkable(119, 48), true)
})

// A field of 40 by 20 open cells around the player's character at (10, 5), as the host's /cells/ gives it.
function openField(t) {
  const { scene } = skillScene(t)
  const width = 40, height = 20
  scene.map = "prt_fild08"
  scene.gat = { width, height, types: new Uint8Array(width * height), heights: new Float32Array(width * height * 4) }
  scene.serverCells = { width, height, cells: new Uint8Array(width * height).fill(1) }
  scene.actors.set(1, new Actor({ id: 1, kind: "player", self: true, cell: { x: 10, y: 5 } }))
  const change = (x, y, cellType, map = "prt_fild08.gat") => scene.handle({ type: "cellChange", x, y, cellType, map })
  // Ice Walls side by side from the map's west edge to x = 24, at y = 8.
  const wall = type => { for (let x = 0; x <= 24; x++) change(x, 8, type) }
  return { scene, change, wall }
}

test("walks go round an Ice Wall while it stands and straight on when it has ended", t => {
  const { scene, wall } = openField(t)
  const goal = { x: 10, y: 11 }
  const cells = scene.serverCells.cells.slice()
  assert.deepEqual(scene.destinationFor(goal), goal)

  wall(5)
  assert.equal(scene.isWalkable(10, 8), false)
  assert.equal(scene.isWalkable(25, 8), true)
  const leg = scene.destinationFor(goal)
  assert.ok(leg.x >= 20 && leg.y <= 8, `the first leg makes for the end of the wall, not ${leg.x},${leg.y}`)
  assert.notDeepEqual(scene.destinationFor({ x: 10, y: 8 }), { x: 10, y: 8 }, "a click on the ice leads beside it")

  wall(0)
  assert.equal(scene.isWalkable(10, 8), true)
  assert.deepEqual(scene.destinationFor(goal), goal)
  assert.deepEqual(scene.serverCells.cells, cells, "the map's own cells are never written to")
})

test("a changed cell opens only for the cell types rAthena lets one walk on", t => {
  const { scene, change } = openField(t)
  for (const [type, open] of [[0, true], [1, false], [2, true], [3, true], [4, true], [5, false], [6, true], [7, false], [-1, false]]) {
    change(3, 3, type)
    assert.equal(scene.isWalkable(3, 3), open, `type ${type}`)
  }
})

test("a spell can be aimed across an Ice Wall but not across a wall that stops shots", t => {
  const { scene, wall } = openField(t)
  scene.locale.skill = () => ({ area: undefined })
  scene.setAim({ id: 83, level: 1, range: 9 })
  const aimed = (x, y) => {
    scene.setCursorCell({ x, y })
    return scene.effects.cursor.walkable
  }
  for (const [type, open] of [[0, true], [5, true], [1, false]]) {
    wall(type)
    assert.equal(aimed(10, 11), open, `across type ${type}`)
    assert.equal(aimed(10, 8), open, `at type ${type}`)
  }
  scene.setAim(undefined)
  wall(5)
  assert.equal(aimed(10, 8), false, "a walk cannot end on the ice")
})

test("changed cells belong to their map and are forgotten on the next one", async t => {
  const { scene, change } = openField(t)
  change(10, 8, 5, "prontera.gat")
  assert.equal(scene.isWalkable(10, 8), true, "a late packet about the map before changes nothing here")
  change(10, 8, 5)
  // The map files are missing here, so entering stops once the old map is cleared away.
  const enter = map => assert.rejects(scene.enter({ map, position: { x: 1, y: 1 }, character: {}, accountId: 1 }), /missing from the game files/)
  await enter("prt_fild08")
  assert.equal(scene.isWalkable(10, 8), false, "rAthena does not tell the walls again when the same map is loaded again")
  await enter("prontera")
  assert.equal(scene.cellChanges.size, 0)
})

test("performance and reveal effects follow server unit and option lifetimes", t => {
  const { scene, sounds } = skillScene(t)
  const performer = scene.actors.get(1)
  for (const id of [11, 12]) scene.handle({ type: "skillUnit", id, creator: 1, unit: 0xaf, x: id - 10, y: 1, visible: true }, 100)
  assert.equal(performer.action, "perform")
  assert.equal(sounds.length, 0, "the cells do not play music")
  scene.handle({ type: "skillEffect", skill: 330, source: 1, target: 1, ok: true }, 101)
  scene.handle({ type: "groundSkill", skill: 330, source: 1, x: 1, y: 1 }, 102)
  assert.equal(sounds.splice(0).filter(sound => sound !== "effect/ef_beginspell.wav").length, 1, "one cast plays one track even with both packet forms")
  scene.handle({ type: "skillUnitGone", id: 11 }, 900)
  assert.equal(performer.action, "perform")
  scene.handle({ type: "skillUnitGone", id: 12 }, 1000)
  assert.equal(performer.action, "idle")
  assert.equal(scene.effects.quads(scene.camera, 1001).length, 0)

  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 0, option: 0x2001 }, 2000)
  scene.handle({ type: "specialEffect", id: 1, effect: 22 }, 2001)
  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 1, option: 0x2001 }, 3000)
  assert.deepEqual(sounds, ["effect/ef_sight.wav", "effect/ef_sight.wav", "_poison.wav"], "the opt2 of 1 is poison, which has its sound")
  assert.ok(scene.effects.quads(scene.camera, 3001).length > 0)
  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 0, option: 0 }, 3100)
  assert.equal(scene.effects.quads(scene.camera, 3101).length, 0)
})

test("an ailment shows the original client's picture over the head while it lasts, with its sound and no words", t => {
  const { scene, sounds } = skillScene(t)
  const pictures = () => scene.effects.playing.filter(effect => !effect.done).map(effect => effect.name)
  const ail = (opt1, opt2, at) => scene.handle({ type: "stateChange", id: 2, opt1, opt2, option: 0 }, at)
  ail(3, 0, 1000)
  assert.deepEqual([pictures(), sounds, scene.floaters.length], [["status:status-stun"], ["_stun.wav"], 0])
  ail(0, 0x0006, 2000)
  assert.deepEqual(pictures(), ["status:status-curse", "status:emotion:10"], "curse and silence together; the stars have gone")
  assert.deepEqual(sounds.slice(1), ["_curse.wav", "_silence.wav"])
  ail(4, 0x0006, 3000)
  assert.deepEqual([pictures().length, sounds.length], [3, 3], "sleep has no sound, and nothing already shown starts again")
  scene.handle({ type: "vanish", id: 2, reason: 1 }, 4000)
  assert.deepEqual(pictures(), [], "they end with the one who has them")
  assert.equal(scene.floaters.length, 0)
})

test("Heal's light goes by the amount healed", t => {
  const { scene } = skillScene(t)
  const light = amount => {
    scene.effects.playing = []
    scene.handle({ type: "skillEffect", skill: 28, source: 1, target: 1, ok: true, amount }, 1000)
    return scene.effects.playing.map(effect => effect.name)
  }
  assert.deepEqual([199, 200, 1999, 2000, 3999, 4000].map(amount => light(amount).join()), ["food", "heal", "heal", "heal_ring", "heal_ring", "heal_tall"])
})

test("Signum Crucis flashes and sounds half a second after its cross", t => {
  const { scene, sounds } = skillScene(t)
  scene.handle({ type: "skillEffect", skill: 32, source: 1, target: 1, ok: true, amount: 10 }, 1000)
  assert.deepEqual([scene.effects.playing.map(effect => [effect.name, effect.drop]), sounds], [[["cross", 0]], []])
  assert.deepEqual(scene.later.map(entry => entry.at), [1500])
  scene.later[0].run(1500)
  assert.deepEqual([scene.effects.playing.at(-1).name, sounds], ["signum_rays", ["effect/ef_signum.wav", "effect/ef_bash.wav"]])
})

test("someone frozen stands in the install's ice, which breaks with its sound when the freeze ends", t => {
  const { scene, sounds } = skillScene(t)
  scene.actors.get(2).sheets = { body: { act: { actions: [], events: [] } } }
  const playing = () => scene.effects.playing.filter(effect => !effect.done).map(effect => effect.name)
  scene.handle({ type: "stateChange", id: 2, opt1: 2, opt2: 0, option: 0 }, 1000)
  assert.deepEqual([playing(), sounds], [["status:\uC5BC\uC74C\uB561"], []])
  scene.handle({ type: "stateChange", id: 2, opt1: 0, opt2: 0, option: 0 }, 2000)
  assert.deepEqual([playing(), sounds], [["sprite:\uC5BC\uC74C\uB561:1"], ["_frozen_explosion.wav"]])
})

test("poison, blindness and stone play the install's sounds when they begin, and stone again when it breaks", t => {
  const { scene, sounds } = skillScene(t)
  const ail = (opt1, opt2, at) => scene.handle({ type: "stateChange", id: 2, opt1, opt2, option: 0 }, at)
  ail(6, 0, 1000)
  ail(1, 0, 2000)
  ail(0, 0, 3000)
  assert.deepEqual(sounds, ["_stonecurse.wav", "_stone_explosion.wav"], "setting, hardened, broken")
  assert.deepEqual(scene.effects.playing.filter(effect => effect.name === "stonecurse").map(effect => effect.start), [1000], "one flash, as it lands")
  sounds.length = 0
  ail(0, 0x0001, 4000)
  ail(0, 0x0011, 5000)
  ail(0, 0x0011, 6000)
  assert.deepEqual(sounds, ["_poison.wav", "_blind.wav"], "each once, when it begins")
})

// A stand-in for the damage numbers' pictures (render/damage.mjs) that records what the scene asks of them.
function recordedDamage(scene) {
  const calls = []
  scene.damage = {
    ready: true, load() {}, update() {}, clear() {},
    hit: (actor, value, colour, critical, now, place, facing) => calls.push(["hit", actor.id, value, colour, critical, now, facing]),
    total: (actor, value, now) => calls.push(["total", actor.id, value, now]),
    miss: (swinger, byPlayer, now) => calls.push(["miss", swinger.id, byPlayer, now]),
    lucky: (actor, now) => calls.push(["lucky", actor.id, now]),
    heal: (actor, value, mana, now) => calls.push(["heal", actor.id, value, mana, now]),
  }
  return calls
}

// Runs everything the scene put off until `until`, in order, as its draw loop does.
function runLater(scene, until) {
  for (;;) {
    const due = scene.later.filter(entry => entry.at <= until).sort((a, b) => a.at - b.at)
    if (!due.length) return
    scene.later = scene.later.filter(entry => !due.includes(entry))
    for (const entry of due) entry.run(entry.at)
  }
}

test("a blow of two hits shows each 192 ms apart in the install's pictures, the total counting up to the whole damage", t => {
  const { scene } = skillScene(t)
  const calls = recordedDamage(scene)
  scene.handle({ type: "attack", source: 1, target: 2, damage: 81, attackMotion: 300, hits: 2 }, 1000)
  runLater(scene, 3000)
  const hits = calls.filter(call => call[0] === "hit"), totals = calls.filter(call => call[0] === "total")
  assert.deepEqual(hits.map(call => [call[2], call[3]]), [[40, "dealt"], [40, "dealt"]])
  assert.equal(hits[1][5] - hits[0][5], 192)
  assert.deepEqual(totals.map(call => call[2]), [40, 81], "the last count is the whole damage")
  assert.equal(scene.floaters.length, 0, "no plain text")
})

test("one hit is a single number, red when the player is hit, and a critical is yellow on its star whoever it lands on", t => {
  const { scene } = skillScene(t)
  const calls = recordedDamage(scene)
  scene.handle({ type: "attack", source: 1, target: 2, damage: 30, attackMotion: 300, hits: 1, critical: true }, 1000)
  scene.handle({ type: "attack", source: 2, target: 1, damage: 12, attackMotion: 300, hits: 1 }, 1000)
  scene.handle({ type: "attack", source: 2, target: 1, damage: 40, attackMotion: 300, hits: 1, critical: true }, 1000)
  runLater(scene, 3000)
  assert.deepEqual(calls.map(call => call.slice(0, 5)), [["hit", 2, 30, "critical", true], ["hit", 1, 12, "taken", undefined], ["hit", 1, 40, "critical", true]])
})

test("a hit is given the facing of the one hit, whatever the camera, since it travels in the world", t => {
  const { scene } = skillScene(t)
  const calls = recordedDamage(scene)
  scene.actors.get(2).direction = 0
  scene.handle({ type: "attack", source: 1, target: 2, damage: 5, attackMotion: 300, hits: 1 }, 1000)
  runLater(scene, 1500)
  scene.camera.yaw = Math.PI / 2
  scene.handle({ type: "attack", source: 1, target: 2, damage: 5, attackMotion: 300, hits: 1 }, 2000)
  runLater(scene, 3000)
  assert.deepEqual(calls.map(call => call[6]), [0, 0])
})

test("damage numbers keep crisp pixels with the Options window's Sharp switch, as the sprites do, and smooth without it", t => {
  const { scene } = skillScene(t)
  assert.equal(scene.damage.crisp, true)
  scene.setDisplay({ ...scene.display, sharp: false })
  assert.equal(scene.damage.crisp, false)
  scene.setDisplay({ ...scene.display, sharp: true })
  assert.equal(scene.damage.crisp, true)
})

test("strong skills shake the picture, and leave it still without the Options window's Screen shake", t => {
  const { scene } = skillScene(t)
  // How far from its place the camera stands 40 milliseconds into the shake of a Storm Gust.
  const moved = now => {
    scene.camera.update(now)
    const still = [...scene.camera.eye]
    scene.handle({ type: "groundSkill", source: 1, skill: 89, level: 10, x: 5, y: 5 }, now)
    scene.camera.update(now + 40)
    return Math.hypot(...scene.camera.eye.map((value, axis) => value - still[axis]))
  }
  assert.ok(moved(1000) > 0.05)
  scene.setDisplay({ ...scene.display, shake: false })
  assert.equal(moved(5000), 0)
  // A player whose settings are from before there was a switch still sees it.
  const { shake, ...older } = scene.display
  scene.setDisplay(older)
  assert.ok(moved(9000) > 0.05)
})

test("the light around a caster is behind the character, apart from the part before the feet", async t => {
  const { scene } = skillScene(t)
  const { effects } = scene
  const { view } = scene.camera
  effects.castAura(() => [1, 0, 1], 1000, "holy", { start: 1000 })
  effects.quads(scene.camera, 1500)
  await new Promise(resolve => setTimeout(resolve))
  const quads = effects.quads(scene.camera, 1500)
  // How far the middle of a piece's lower edge is towards the camera, measured from the character's feet.
  const nearer = ({ corners }) => [0, 2].reduce((sum, axis) => sum + ((corners[6 + axis] + corners[9 + axis]) / 2 - 1) * view[axis * 4 + 2], 0)
  const front = quads.filter(quad => !quad.underfoot)
  assert.ok(front.length > 0 && front.every(quad => nearer(quad) > -0.01))
  assert.ok(quads.some(quad => quad.underfoot && nearer(quad) < -0.5))
})

test("cones of light lean outwards, fade and start again while a cast lasts, and none is left at its end", () => {
  for (const total of [56, 300]) {
    const light = ticks => flareCones(ticks, total).reduce((sum, cone) => sum + cone.seen, 0)
    for (let ticks = 0; ticks < total; ticks++) {
      for (const { foot, lean, seen } of flareCones(ticks, total)) assert.ok(foot > 0.6 && foot < 1.7 && lean >= 10 && lean <= 71 && seen >= 0 && seen < 0.75, `${ticks}: ${foot} ${lean} ${seen}`)
    }
    assert.ok(light(total - 1) < 0.2, `${light(total - 1)} left of ${total}`)
  }
  assert.equal(flareCones(0, 56).reduce((sum, cone) => sum + cone.seen, 0), 0)
  const halfway = Array.from({ length: 60 }, (_, index) => flareCones(120 + index, 300).reduce((sum, cone) => sum + cone.seen, 0))
  assert.ok(Math.min(...halfway) > 0.5, "never dark in between")
})

test("the light of a short cast shows on after the cast, and goes at once when the cast is broken off", t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => undefined }
  const cast = { type: "cast", source: 1, target: 1, skill: 31, duration: 310, element: 0, x: 0, y: 0 }
  const lit = () => scene.effects.playing.some(effect => effect.kind === "aura" && !effect.done)
  scene.handle(cast, 1000)
  scene.handle({ type: "skillEffect", skill: 31, source: 1, target: 1, ok: true, amount: 1 }, 1310)
  assert.equal(lit(), true)
  scene.effects.quads(scene.camera, 1000 + 56 * 1000 / 60 + 1)
  assert.equal(lit(), false)
  scene.handle(cast, 5000)
  scene.handle({ type: "castCancel", id: 1 }, 5100)
  assert.equal(lit(), false)
})

test("spirit spheres are five lights at most, circle the character in six seconds and come up slowly", async t => {
  const { scene } = skillScene(t)
  const { effects } = scene
  const actor = scene.actors.get(1)
  actor.sheets = { body: {} }
  const lights = (count, now) => {
    scene.handle({ type: "spirits", id: 1, count, kind: "spirit" }, 1000)
    const { back, front } = effects.spiritQuads([actor], () => 0, scene.camera, now)
    return [...back, ...front]
  }
  lights(1, 1000)
  await new Promise(resolve => setTimeout(resolve))
  assert.deepEqual([1, 5, 6, 10, 11, 15].map(count => lights(count, 9000).length), [2, 10, 11, 15, 16, 20])
  assert.equal(lights(0, 9000).length, 0)
  const [feet] = [actor.anchorPoint(() => 0, 9000)]
  const east = now => lights(1, now)[0].anchor[0] - feet[0]
  assert.ok(Math.abs(east(1000 + 1500) - 1.4) <= 0.2, "a quarter of the way round after 1.5 seconds")
  assert.ok(Math.abs(east(1000 + 4500) + 1.4) <= 0.2, "on the other side after 4.5")
  assert.ok(lights(1, 1100)[0].color[3] < 0.1 && lights(1, 9000)[0].color[3] > 0.75)
})

test("effect sprites such as emotes keep crisp pixels with the same switch, and effects of plain pictures do not", t => {
  const { scene } = skillScene(t)
  const { effects } = scene
  assert.equal(effects.renderer.sharp, true)
  scene.setDisplay({ ...scene.display, sharp: false })
  assert.equal(effects.renderer.sharp, false)
  const layer = { x: 0, y: 0, sprIndex: 0, sprType: 0, mirrored: false, scaleX: 1, scaleY: 1, rotation: 0, color: [255, 255, 255, 255] }
  const rect = { u0: 0, v0: 0, u1: 1, v1: 1, width: 8, height: 8 }
  const sheet = { texture: {}, frameRect: () => rect, act: { actions: [{ interval: 100, frames: [{ layers: [layer] }] }] } }
  effects.effectSprites.set("data/sprite/\uC774\uD329\uD2B8/emotion", sheet)
  effects.playBuiltin("emotion:0", () => [1, 0, 1], { start: 1000 })
  const quads = effects.quads(scene.camera, 1010)
  assert.deepEqual(quads.map(quad => [quad.texture === sheet.texture, quad.sharp]), [[true, true]])
  effects.playBuiltin("teleport", () => [1, 0, 1], { start: 5000 })
  assert.ok(effects.quads(scene.camera, 5100).every(quad => !quad.sharp))
})

test("blue lightning flickers round a Monk as long as Fury or Steel Body lasts", async t => {
  const { scene } = skillScene(t)
  const monk = scene.actors.get(1)
  monk.sheets = { body: {} }
  const flashes = now => {
    const { back, front } = scene.effects.spiritQuads([monk], () => 0, scene.camera, now)
    return back.length + front.length
  }
  for (const status of [86, 87]) {
    scene.handle({ type: "statusEffect", id: 1, status, on: true }, 1000)
    for (let now = 1000; now < 9000; now += 50) flashes(now)
    await new Promise(resolve => setTimeout(resolve))
    assert.ok(flashes(9000) >= 3, `${status}`)
    scene.handle({ type: "statusEffect", id: 1, status, on: false }, 9100)
    assert.equal(flashes(9200), 0)
  }
})

test("the first swing of Palm Push Strike is a hit without a number or a Miss", t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => undefined, weaponKind: () => 0 }
  scene.damage = { ready: true, miss: () => assert.fail("no Miss"), hit: () => assert.fail("no number") }
  scene.handle({ type: "attack", source: 1, target: 2, damage: -1, hits: 1, attackMotion: 200 }, 1000)
  const due = scene.later.splice(0)
  assert.ok(due.length > 0)
  for (const { at, run } of due) run(at)
  assert.ok(scene.effects.playing.some(effect => effect.name === "blow_hit"))
})

test("Raging Thrust and Tiger Knuckle Fist show the yellow total for one hit, and other single hits do not", t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => undefined, weaponKind: () => 0 }
  const totals = skill => {
    const shown = []
    scene.damage = { ready: true, hit: () => {}, total: (target, amount) => shown.push(amount) }
    scene.later.length = 0
    scene.handle({ type: "attack", source: 1, target: 2, skill, damage: 500, hits: 1, attackMotion: 200 }, 1000)
    for (const { at, run } of scene.later.splice(0)) run(at)
    return shown
  }
  assert.deepEqual([273, 371, 271, 266].map(totals), [[500], [500], [], []])
})

test("Asura Strike, Occult Impaction and Palm Push Strike land with a smack, and the combo skills with the fist", t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => ({ physical: true }), weaponKind: () => 0 }
  const landing = skill => {
    const heard = []
    scene.audio = { unlocked: true, play: file => heard.push(file) }
    scene.later.length = 0
    scene.handle({ type: "attack", source: 1, target: 2, skill, damage: 500, hits: 1, attackMotion: 200 }, 1000)
    for (const { at, run } of scene.later.splice(0)) run(at)
    return [heard.some(file => /^_enemy_hit_normal[1-4]\.wav$/.test(file)), heard.some(file => file.startsWith("_hit_fist"))]
  }
  for (const skill of [266, 271, 370]) assert.deepEqual(landing(skill), [true, false], `${skill}`)
  for (const skill of [263, 267, 272, 273, 371, 372]) assert.deepEqual(landing(skill), [false, true], `${skill}`)
})

test("a skill can make its sound later and more than one, and some make none", t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => undefined, weaponKind: () => 0 }
  const heard = []
  scene.audio = { unlocked: true, play: file => heard.push(file) }
  const use = (skill, now) => {
    heard.length = 0
    scene.handle({ type: "skillEffect", skill, source: 1, target: 1, ok: true, amount: 0 }, now)
    return heard.length
  }
  assert.deepEqual([261, 264, 269, 401].map((skill, index) => use(skill, 1000 + index * 1000)), [0, 0, 0, 0])
  assert.equal(use(268, 6000), 2, "Steel Body")
  heard.length = 0
  scene.handle({ type: "attack", source: 1, target: 2, skill: 371, damage: 0, hits: 1, attackMotion: 200 }, 8000)
  assert.equal(heard.length, 0)
  assert.ok(scene.later.some(each => each.at === 8083), "Tiger Knuckle Fist")
  scene.later.length = 0
  scene.handle({ type: "attack", source: 1, target: 2, skill: 263, damage: 0, hits: 3, attackMotion: 200 }, 9000)
  assert.deepEqual([9167, 9333, 9500].map(at => scene.later.some(each => each.at === at)), [true, true, true], "Raging Trifecta Blow")
})

test("Asura Strike: a cast without a delay shows the characters, they move with the caster, and the fighting stance follows", async t => {
  const { scene } = skillScene(t)
  scene.locale = { skill: () => undefined, weaponKind: () => 0 }
  const monk = scene.actors.get(1)
  monk.kind = "player"
  const cast = duration => ({ type: "cast", source: 1, target: 2, skill: 271, duration, element: 0, x: 0, y: 0 })
  const strikes = () => scene.effects.playing.filter(effect => /^asura_(monk|champ)$/.test(effect.name) && !effect.done)
  for (const [job, name] of [[15, "asura_monk"], [4016, "asura_champ"], [4038, "asura_monk"]]) {
    scene.effects.playing = []
    monk.look = { ...monk.look, job }
    scene.handle(cast(0), 1000)
    assert.deepEqual(strikes().map(effect => effect.name), [name])
  }
  scene.effects.playing = []
  scene.handle(cast(1000), 1000)
  scene.effects.quads(scene.camera, 1100)
  await new Promise(resolve => setTimeout(resolve))
  const written = now => scene.effects.quads(scene.camera, now).filter(quad => quad.blend[1] === 6).map(quad => quad.anchor)
  const before = written(1900)
  assert.ok(before.length > 0)
  scene.handle({ type: "attack", source: 1, target: 2, skill: 271, damage: 100, hits: 1, attackMotion: 400 }, 2000)
  const { x, y } = monk.position(2000)
  scene.handle({ type: "jump", id: 1, position: { x: x + 3, y } }, 2010)
  assert.equal(strikes().length, 1, "the strike does not end them")
  assert.ok(Math.abs(written(2020)[0][0] - before[0][0] - 3) < 0.01, "they follow the slide")
  assert.equal(monk.state, "ready")
  scene.handle(cast(1000), 20000)
  scene.handle({ type: "castCancel", id: 1 }, 20100)
  assert.equal(strikes().filter(effect => effect.start >= 20000).length, 0, "a broken cast ends them")
})

test("every effect the client draws itself keeps whole shapes from its first moment to its last", async t => {
  const { scene } = skillScene(t)
  const { effects } = scene
  // Every picture is a single pixel, and every sprite has this one frame.
  const layer = { x: 0, y: 0, sprIndex: 0, sprType: 0, mirrored: false, scaleX: 1, scaleY: 1, rotation: 0, color: [255, 255, 255, 255] }
  const frame = { layers: [layer] }
  const sheet = {
    texture: {}, frameRect: () => ({ u0: 0, v0: 0, u1: 1, v1: 1, width: 8, height: 8 }),
    act: { actions: [{ interval: 100, frames: [frame, frame, frame, frame] }] },
  }
  effects.effectSprites.get = () => sheet
  effects.effectSprites.has = () => true
  const names = new Map() // the effect, and the row of the table it stands in
  const collect = value => {
    if (!value || typeof value !== "object") return
    for (const [key, inner] of Object.entries(value)) {
      if (/^(builtin|projectile|\w+Builtin)$/.test(key) && typeof inner === "string") names.set(inner, value)
      else if (key === "bySize") for (const [, name] of inner) names.set(name, value)
      else collect(inner)
    }
  }
  for (const table of [skillEffects, optionEffects, specialEffects, unitEffects]) collect(table)
  assert.ok(names.size > 100, `${names.size} effects`)
  // The scene draws Asura Strike as one of two, by who strikes.
  for (const name of ["asura_monk", "asura_champ"]) names.set(name, names.get("asura"))
  names.delete("asura")
  const silent = []
  for (const [name, appearance] of names) {
    let drawn = 0
    // The first run asks for the pictures, and the second one has them.
    for (const run of [1, 2]) {
      effects.playing = []
      effects.playBuiltin(name, () => [2, 0, 1], { start: 1000, to: () => [6, 0, 4], count: 3, ground: () => 0, appearance })
      for (let now = 1000; now <= 5000; now += 20) {
        for (const quad of effects.quads(scene.camera, now)) {
          drawn += run - 1
          for (const field of ["corners", "uv", "uvs", "color", "anchor"]) {
            assert.ok(!quad[field] || [...quad[field]].every(Number.isFinite), `${name} at ${now - 1000} ms: ${field} ${quad[field]}`)
          }
        }
      }
      await new Promise(resolve => setImmediate(resolve))
    }
    if (!drawn) silent.push(name)
  }
  assert.deepEqual(silent, [], "these draw nothing at all")
})

test("Holy Light lands with one of four hit sounds", t => {
  const { scene } = skillScene(t)
  const sounds = []
  scene.audio = { unlocked: true, play: filename => sounds.push(filename) }
  const random = t.mock.method(Math, "random", () => 0.3)
  const cast = at => {
    scene.handle({ type: "attack", skill: 156, source: 1, target: 2, damage: 10, hits: 1, attackMotion: 0, damageMotion: 300 }, at)
    runLater(scene, at + 900)
  }
  cast(1000)
  random.mock.mockImplementation(() => 0.99)
  cast(3000)
  assert.deepEqual(sounds.filter(name => name.startsWith("_enemy_hit")), ["_enemy_hit_normal2.wav", "_enemy_hit_normal4.wav"])
  assert.ok(!sounds.some(name => name.includes("soulstrike")))
})

test("Heal on the undead shows its light at once and hits afterwards", t => {
  const { scene } = skillScene(t)
  const sounds = []
  scene.audio = { unlocked: true, play: filename => sounds.push(filename) }
  const drawn = () => scene.effects.playing.filter(effect => !effect.done).map(effect => effect.name)
  scene.handle({ type: "attack", skill: 28, source: 1, target: 2, damage: 100, hits: 1, attackMotion: 250, damageMotion: 300 }, 1000)
  assert.ok(drawn().includes("offensive_heal") && !drawn().includes("spell_hit"))
  assert.equal(sounds.filter(name => name === "_heal_effect.wav").length, 1)
  runLater(scene, 1900)
  assert.ok(drawn().includes("spell_hit"))
  assert.equal(sounds.filter(name => name === "effect/ef_hit2.wav").length, 1)
  assert.equal(sounds.filter(name => name.startsWith("_enemy_hit_normal")).length, 1)
})

test("a Warp Portal opens when the server changes its look", t => {
  const { scene } = skillScene(t)
  const sounds = []
  scene.audio = { unlocked: true, play: filename => sounds.push(filename) }
  const drawn = () => scene.effects.playing.filter(effect => !effect.done && effect.name.startsWith("warp_")).map(effect => effect.name)
  scene.handle({ type: "skillUnit", id: 44, creator: 1, unit: 0x81, x: 2, y: 1, visible: true }, 1000)
  assert.deepEqual(drawn(), ["warp_waiting"])
  runLater(scene, 2000)
  assert.equal(sounds.filter(name => name.endsWith("ef_readyportal.wav")).length, 5)
  scene.handle({ type: "look", id: 44, part: 0, value: 0x80, value2: 0 }, 3000)
  assert.deepEqual(drawn(), ["warp_portal"])
  assert.equal(sounds.filter(name => name.endsWith("ef_portal.wav")).length, 1)
  scene.handle({ type: "skillUnitGone", id: 44 }, 3100)
  assert.deepEqual(drawn(), [])
})

test("a Miss goes over the one who swung, and a lucky dodge over the one who dodged", t => {
  const { scene } = skillScene(t)
  const calls = recordedDamage(scene)
  scene.handle({ type: "attack", source: 1, target: 2, damage: 0, attackMotion: 300, hits: 1 }, 1000)
  scene.handle({ type: "attack", source: 2, target: 1, damage: 0, attackMotion: 300, hits: 1 }, 1000)
  scene.handle({ type: "attack", source: 2, target: 1, damage: 0, attackMotion: 300, hits: 1, lucky: true }, 1000)
  runLater(scene, 3000)
  assert.deepEqual(calls.map(call => call.slice(0, call[0] === "lucky" ? 2 : 3)), [["miss", 1, true], ["miss", 2, false], ["lucky", 1]])
  // The original client's /miss takes the word away; a lucky dodge still says so.
  calls.length = 0
  scene.showsMiss = false
  scene.handle({ type: "attack", source: 1, target: 2, damage: 0, attackMotion: 300, hits: 1 }, 3000)
  scene.handle({ type: "attack", source: 2, target: 1, damage: 0, attackMotion: 300, hits: 1, lucky: true }, 3000)
  runLater(scene, 6000)
  assert.deepEqual(calls.map(([way]) => way), ["lucky"])
})

test("without the install's pictures the numbers stay plain text", t => {
  const { scene } = skillScene(t)
  assert.equal(scene.damage.ready, false, "the stand-in install has no damage pictures")
  scene.handle({ type: "attack", source: 1, target: 2, damage: 30, attackMotion: 300, hits: 1 }, 1000)
  runLater(scene, 3000)
  assert.deepEqual(scene.floaters.map(floater => floater.element.textContent), ["30"])
})

test("the picture of an ailment hides with the one who has it", t => {
  const { scene } = skillScene(t)
  scene.handle({ type: "stateChange", id: 2, opt1: 3, opt2: 0, option: 0 }, 1000)
  const [stars] = scene.effects.playing
  assert.equal(stars.seen(), true)
  scene.actors.get(2).option = 0x0002
  assert.equal(stars.seen(), false)
})

test("someone sitting stays seated under a Priest's buffs, and sits down at the end of a walk", t => {
  const { scene } = skillScene(t)
  const self = scene.actors.get(1)
  scene.handle({ type: "posture", id: 1, sitting: true }, 100)
  // rAthena names whoever receives these as their source too: Angelus, Kyrie Eleison, Magnificat, Gloria.
  for (const skill of [33, 73, 74, 75]) {
    scene.handle({ type: "skillEffect", skill, source: 1, target: 1, ok: true }, 200)
    assert.equal(self.action, "sit", `skill ${skill}`)
  }
  scene.handle({ type: "posture", id: 1, sitting: false }, 300)
  assert.equal(self.action, "idle")
  scene.handle({ type: "skillEffect", skill: 73, source: 1, target: 1, ok: true }, 400)
  assert.equal(self.action, "skill", "standing, the motion plays as before")

  // The server stops a walk to sit (pc_setsit), a moment before the walk drawn here is over.
  const other = scene.actors.get(2)
  other.walk([{ x: 2, y: 1 }, { x: 3, y: 1 }], 1000)
  scene.handle({ type: "posture", id: 2, sitting: true }, 1050)
  other.position(1050)
  assert.equal(other.action, "walk")
  other.position(1000 + other.speed)
  assert.equal(other.action, "sit")

  // A fighting stance still held ends when its owner sits down.
  other.sitting = false
  other.attack({ x: 4, y: 1 }, 2000, 400)
  other.position(2450)
  assert.equal(other.action, "ready")
  scene.handle({ type: "posture", id: 2, sitting: true }, 2500)
  assert.equal(other.action, "sit")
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

test("Arrow Shower is hit-driven and secondary victims do not release another bow shot", t => {
  const { scene } = skillScene(t)
  scene.handle({ type: "groundSkill", skill: 47, source: 1, x: 2, y: 1 }, 100)
  assert.equal(scene.effects.quads(scene.camera, 101).length, 0)
  const attack = { type: "attack", skill: 47, source: 1, target: 2, damage: 40, attackMotion: 320, hits: 1 }
  scene.handle({ ...attack, splash: true }, 102)
  assert.equal(scene.actors.get(1).action, "idle")
  assert.equal(scene.effects.quads(scene.camera, 500).length, 0)
  assert.equal(scene.effects.quads(scene.camera, 580).length, 9)
  scene.handle(attack, 800)
  assert.equal(scene.actors.get(1).action, "attack")
  assert.equal(scene.effects.quads(scene.camera, 970).length, 1)
})

test("a physical skill lands with the weapon's hit sound as well as its own, and a spell does not", t => {
  const { scene, sounds } = skillScene(t)
  // Mammonite (42) is Type: Weapon in rAthena's skill_db; Cold Bolt (14) is Type: Magic. The player holds a sword.
  scene.locale = { weaponKind: () => 2, skill: id => ({ id, physical: id === 42 || id === 136 }) }
  const land = (skill, at, hits = 1) => {
    scene.handle({ type: "attack", skill, source: 1, target: 2, damage: 40 * hits, attackMotion: 300, hits }, at)
    while (scene.later.length) for (const job of scene.later.splice(0)) job.run(job.at)
  }
  const clangs = () => sounds.filter(file => file === "_hit_sword.wav").length
  land(42, 100)
  assert.ok(sounds.includes("effect/merch_maemor.wav"), "Mammonite keeps its own sound")
  assert.ok(sounds.includes("_hit_sword.wav"), "and lands like the sword")
  sounds.length = 0
  land(14, 2000)
  assert.ok(!sounds.includes("_hit_sword.wav"), "Cold Bolt does not clang like the sword")
  // Each hit of a multi-hit blow is heard: Sonic Blow (136) lands 8, a Double Attack 2.
  sounds.length = 0
  land(136, 4000, 8)
  assert.equal(clangs(), 8, "Sonic Blow clangs once per hit")
  sounds.length = 0
  land(undefined, 6000, 2)
  assert.equal(clangs(), 2, "a Double Attack clangs twice")
})

test("a legacy trap look update stops its model and triggers Skid Trap once", t => {
  const { scene, sounds } = skillScene(t)
  scene.handle({ type: "skillUnit", id: 41, creator: 1, unit: 0x90, x: 2, y: 1, visible: true }, 100)
  assert.equal(scene.units.size, 1)
  assert.deepEqual(sounds, [])
  const update = packet(0x011f, 16, (data, bytes) => {
    data.setUint32(2, 41, true)
    data.setUint32(6, 1, true)
    data.setUint16(10, 2, true)
    data.setUint16(12, 1, true)
    bytes[14] = 0x8c
    bytes[15] = 1
  })
  scene.handle(update, 200)
  scene.handle(update, 201)
  assert.equal(scene.units.size, 0)
  assert.deepEqual(sounds, ["effect/hunter_skidtrap.wav"])
})

test("Remove Trap and Spring Trap send the selected trap ID, even when the skill flag says ground", t => {
  const oldDoc = globalThis.document, oldAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  t.after(() => { globalThis.document = oldDoc; globalThis.addEventListener = oldAdd })
  const handlers = new Map(), casts = []
  const canvas = { dataset: {}, addEventListener: (type, fn) => handlers.set(type, fn) }
  const scene = {
    selfCell: { x: 1, y: 1 }, map: "skills",
    pick: (_x, _y, options) => options.trapsOnly ? { kind: "trap", id: 30000 } : { kind: "cell", x: 2, y: 1 },
    trapCell: () => ({ x: 2, y: 1 }),
    setAim() {}, setHover() {}, setCursorCell() {}, setTarget() {},
  }
  const controls = createControls({
    canvas, scene, state: { self: { dead: false }, attackRange: 1 },
    session: { useSkill: (...args) => casts.push(args) },
  })
  for (const id of [124, 131]) {
    controls.aim({ id, kind: 32, level: 1, range: 4, name: "Trap skill" })
    handlers.get("click")({ clientX: 20, clientY: 10 })
  }
  assert.deepEqual(casts, [[124, 1, 30000], [131, 1, 30000]])
})

test("I Miss You calls husband or wife by name, over the one who uses it", t => {
  const { scene } = skillScene(t)
  assert.equal(lengths.map.get(0x01e6), 26)
  // ZC_COUPLENAME comes first and names no caller, then the skill (clif_callpartner in unit_skillcastend).
  const named = name => packet(0x01e6, 26, (_data, bytes) => bytes.set(Uint8Array.from(name, letter => letter.charCodeAt(0)), 2))
  const call = now => scene.handle({ type: "skillEffect", skill: 336, source: 2, target: 2, amount: 1, ok: true }, now)
  scene.handle(named("Mint"), 100)
  call(101)
  assert.equal(scene.actors.get(2).speech.text, ui.skills.missYou("Mint"))
  assert.equal(scene.actors.get(1).speech, undefined)
  scene.actors.get(2).speech = undefined
  scene.handle(named(""), 200)
  call(201)
  call(300)
  assert.equal(scene.actors.get(2).speech, undefined, "nobody to call")
})

test("a Talkie Box and a Graffiti ask for their words once the cell is chosen, and are cast with them", async t => {
  const oldDoc = globalThis.document, oldAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  t.after(() => { globalThis.document = oldDoc; globalThis.addEventListener = oldAdd })
  const handlers = new Map(), sent = [], asked = []
  const scene = {
    selfCell: { x: 1, y: 1 }, map: "skills", pick: () => ({ kind: "cell", x: 2, y: 1 }),
    setAim() {}, setHover() {}, setCursorCell() {}, setTarget() {},
  }
  const state = { self: { dead: false }, attackRange: 1 }
  let answer
  const controls = createControls({
    canvas: { dataset: {}, addEventListener: (type, fn) => handlers.set(type, fn) }, scene, state,
    session: { useSkillAt: (...args) => sent.push(["at", ...args]), useSkillAtWith: (...args) => sent.push(["with", ...args]) },
    askWords: name => { asked.push(name); return new Promise(resolve => { answer = resolve }) },
  })
  const cast = (id, name) => {
    controls.aim({ id, kind: 2, level: 1, range: 4, name })
    handlers.get("click")({ clientX: 20, clientY: 10 })
  }
  const say = async words => { answer(words); await Promise.resolve() }
  cast(220, "Graffiti")
  assert.deepEqual(sent, [], "nothing is cast before there are words")
  await say("I was here")
  cast(125, "Talkie Box")
  await say("Boo!")
  assert.deepEqual(asked, ["Graffiti", "Talkie Box"])
  assert.deepEqual(sent, [["with", 220, 1, 2, 1, "I was here"], ["with", 125, 1, 2, 1, "Boo!"]])
  // Put aside, or answered from another map or after a fall: nothing is cast.
  cast(125, "Talkie Box")
  await say(undefined)
  cast(125, "Talkie Box")
  scene.map = "elsewhere"
  await say("late")
  cast(125, "Talkie Box")
  state.self.dead = true
  await say("later")
  assert.equal(sent.length, 2)
  state.self.dead = false
  cast(18, "Fire Wall")
  assert.deepEqual(sent.at(-1), ["at", 18, 1, 2, 1])

  const bytes = useSkillAtWith(125, 1, 150, 200, "a text of more than twenty letters")
  assert.equal(bytes.length, 31)
  assert.deepEqual([...bytes.subarray(0, 10)], [0x67, 0x03, 1, 0, 125, 0, 150, 0, 200, 0])
  assert.equal(String.fromCharCode(...bytes.subarray(10)), "a text of more than \0")
})

test("a click fights an enemy player, but not the Emperium of the character's own castle, and the pointer says so", t => {
  const oldDoc = globalThis.document, oldAdd = globalThis.addEventListener, oldFrame = globalThis.requestAnimationFrame
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  globalThis.requestAnimationFrame = draw => { draw(0); return 0 }
  t.after(() => { globalThis.document = oldDoc; globalThis.addEventListener = oldAdd; globalThis.requestAnimationFrame = oldFrame })
  const canvas = Object.assign(new EventTarget(), { dataset: {} }), attacks = [], hovers = []
  const actor = (id, kind, x) => ({ id, kind, cell: { x, y: 10 }, position: () => ({ x, y: 10 }) })
  const own = actor(1, "monster", 11), theirs = actor(2, "monster", 11), enemy = actor(3, "player", 11), friend = actor(4, "player", 11)
  let under
  const scene = {
    map: "prtg_cas01", selfCell: { x: 10, y: 10 }, selfStanding: { x: 10, y: 10 }, groundItems: new Map(),
    actors: new Map([own, theirs, enemy, friend].map(entry => [entry.id, entry])),
    isWalkable: () => true, destinationFor: cell => cell, pick: () => ({ kind: "actor", actor: under }),
    setAim() {}, setCursorCell() {}, setTarget() {}, markCell() {},
    setHover: (_target, fights) => hovers.push(fights),
  }
  const controls = createControls({
    canvas, scene,
    session: { move() {}, attack: id => attacks.push(id) },
    state: { accountId: 42, self: { dead: false }, attackRange: 1, items: new Map(), isEnemy: id => id === 3, isOwnDefender: id => id === 1 },
  })
  for (under of [own, theirs, enemy, friend]) {
    for (const type of ["pointermove", "click"]) canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 5, clientY: 5 }))
    controls.stop?.()
  }
  assert.deepEqual([...new Set(attacks)], [2, 3])
  assert.deepEqual(hovers, [false, true, true, false])
})

test("Arrow Crafting uses four byte material IDs, and Devotion replaces its active links", t => {
  assert.deepEqual(packet(0x01ad, 12, data => {
    data.setUint16(2, 12, true)
    data.setUint32(4, 909, true)
    data.setUint32(8, 95000, true)
  }), { type: "arrowMaterials", items: [909, 95000] })
  assert.equal(new DataView(craftArrows(95000).buffer).getUint32(2, true), 95000)
  const { scene } = skillScene(t)
  const devotion = target => packet(0x01cf, 28, data => {
    data.setUint32(2, 1, true)
    data.setUint32(6, target, true)
    data.setUint16(26, 7, true)
  })
  const draw = now => scene.effects.devotionQuads(scene.devotions, scene.actors, scene.heightAt, scene.camera, now)
  scene.handle(devotion(2), 100)
  assert.equal(draw(100).length, 1)
  scene.handle(devotion(0), 200)
  assert.equal(draw(200).length, 0)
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

test("a base level up plays the install's angel.str and a job level up its joblvup.str, each with its sound and no words of ours", t => {
  const { scene, sounds } = skillScene(t)
  const played = job => {
    scene.effects.playing = []
    sounds.length = 0
    scene.handle({ type: "levelUp", id: 1, job }, 1000)
    assert.equal(scene.floaters.length, 0)
    return [...scene.effects.playing.map(effect => `${effect.kind} ${effect.name}`), ...sounds]
  }
  assert.deepEqual(played(false), ["str angel", "levelup.wav"])
  assert.deepEqual(played(true), ["str joblvup", "effect/st_job_level_up.wav"])
})

test("someone who teleports or signs out fades in the teleport light, one who walks off without it, and one who hides not at all", t => {
  const { scene, sounds } = skillScene(t)
  const leave = (reason, option = 0) => {
    const actor = new Actor({ id: 2, kind: "player", cell: { x: 2, y: 1 }, sheets: { body: { act: { actions: [], events: [] } } } })
    actor.option = option
    scene.actors.set(2, actor)
    scene.corpses = []
    sounds.length = 0
    scene.handle({ type: "vanish", id: 2, reason }, 1000)
    assert.equal(scene.actors.has(2), false)
    return [scene.corpses.length, sounds.length]
  }
  assert.deepEqual([2, 3].map(reason => leave(reason)), [[1, 1], [1, 1]])
  assert.equal(scene.corpses[0].opacity(1250), 0.5)
  assert.deepEqual(leave(0), [1, 0], "out of sight")
  assert.equal(scene.corpses[0].opacity(1250), 0.5)
  for (const reason of [0, 3]) assert.deepEqual(leave(reason, 0x0002), [0, 0], "hidden: nobody saw them there")
  assert.deepEqual(leave(4), [0, 0], "rAthena takes a unit away and puts it back to redraw it (unit_refresh)")
})

test("only the spawn packet says that someone has just arrived", () => {
  const appeared = id => decodeMapPacket(id, new Uint8Array(120)).appeared
  assert.deepEqual([0x09fe, 0x09fd, 0x09ff].map(appeared), [true, false, false])
})

// Enough of a page and of the locale for a player to come into the scene. Their clothes never finish loading.
function entranceScene(t) {
  const made = skillScene(t)
  const noOp = () => {}
  const element = { classList: { toggle: noOp, add: noOp, remove: noOp }, style: {}, dataset: {} }
  globalThis.document.createElement = () => new Proxy({ ...element }, { get: (target, key) => target[key] ?? noOp })
  Object.assign(made.scene.locale, { job: noOp, entity: noOp, prepareItems: () => new Promise(noOp) })
  return made
}

test("a player who arrives lands in the arrival light, and nobody else does", t => {
  const { scene, sounds } = entranceScene(t)
  const arrive = (more = {}) => {
    scene.effects.playing = []
    sounds.length = 0
    scene.actors.delete(3)
    scene.handle({ type: "entity", id: 3, kind: 0, name: "Guest", from: { x: 4, y: 4 }, to: { x: 4, y: 4 }, job: 0, sex: 1, speed: 150, effect: 0, appeared: true, ...more }, 1000)
    return [...scene.effects.playing.map(effect => effect.name), ...sounds]
  }
  assert.deepEqual(arrive(), ["arrival", "effect/ef_portal.wav"])
  assert.deepEqual(arrive({ appeared: false }), [], "walked into sight, or stood there already")
  assert.deepEqual(arrive({ effect: 0x0002 }), [], "hidden")
  assert.deepEqual(arrive({ kind: 5, job: 1002 }), [], "a monster")
})

test("someone who comes back before they have faded is seen once", t => {
  const { scene } = entranceScene(t)
  scene.actors.get(2).sheets = { body: { act: { actions: [], events: [] } } }
  scene.handle({ type: "vanish", id: 2, reason: 0 }, 1000)
  assert.equal(scene.corpses.length, 1)
  scene.handle({ type: "entity", id: 2, kind: 0, name: "Guest", from: { x: 2, y: 1 }, to: { x: 2, y: 1 }, job: 0, sex: 1, speed: 150, effect: 0 }, 1100)
  assert.deepEqual([scene.corpses.length, scene.actors.has(2)], [0, true])
})

test("a click turns a seated character on the spot, and one with Shift held a standing one", t => {
  t.after(() => {
    delete globalThis.document
    delete globalThis.addEventListener
  })
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  const listeners = {}
  const sent = []
  const cell = { kind: "cell", x: 5, y: 9 }
  const friend = { kind: "actor", actor: { id: 7, kind: "player", cell: { x: 3, y: 4 } } }
  const monster = { kind: "actor", actor: { id: 8, kind: "monster", cell: { x: 2, y: 1 }, position: () => ({ x: 2, y: 1 }) } }
  let target = cell
  const scene = {
    map: undefined, actors: new Map([[8, monster.actor]]), selfCell: { x: 1, y: 1 }, groundItems: new Map(),
    pick: () => target, markCell: () => {}, destinationFor: goal => goal,
    turnSelfTowards: ({ x, y }) => ({ direction: x, headDirection: y }),
  }
  const session = { move: (x, y) => sent.push(["move", x, y]), turn: (...way) => sent.push(["turn", ...way]), attack: id => sent.push(["attack", id]) }
  const state = { accountId: 42, self: { dead: false, sitting: false }, attackRange: 1, items: new Map() }
  createControls({ canvas: { dataset: {}, addEventListener: (type, run) => { listeners[type] = run } }, scene, session, state })
  const click = (on, shiftKey = false) => {
    target = on
    listeners.click({ clientX: 0, clientY: 0, shiftKey })
    return sent.pop()
  }
  assert.deepEqual(click(cell), ["move", 5, 9])
  assert.deepEqual(click(cell, true), ["turn", 5, 9])
  assert.deepEqual(click(monster, true), ["attack", 8], "Shift does not hold back an attack")
  state.self.sitting = true
  assert.deepEqual(click(cell), ["turn", 5, 9])
  assert.deepEqual(click(friend), ["turn", 3, 4])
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

test("Scene shows party HP/SP bars and non-intrusive inline party names for own and other parties", t => {
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase()
      this.className = ""
      this.children = []
      this.dataset = {}
      this.style = { setProperty() {} }
      this.textContent = ""
      this.parentNode = null
      this.classList = {
        toggle: (cls, force) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean))
          if (force === undefined) (set.has(cls) ? set.delete(cls) : set.add(cls))
          else if (force) set.add(cls)
          else set.delete(cls)
          this.className = [...set].join(" ")
        },
        contains: cls => this.className.split(/\s+/).includes(cls),
      }
    }
    get firstChild() { return this.children[0] ?? null }
    append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n) } }
    prepend(...nodes) { for (const n of nodes.reverse()) { n.parentNode = this; this.children.unshift(n) } }
    insertBefore(node, ref) {
      node.parentNode = this
      const idx = ref ? this.children.indexOf(ref) : -1
      if (idx >= 0) this.children.splice(idx, 0, node)
      else this.children.push(node)
    }
    remove() {
      if (!this.parentNode) return
      this.parentNode.children = this.parentNode.children.filter(c => c !== this)
      this.parentNode = null
    }
    matches(sel) {
      return sel.split(",").some(s => {
        s = s.trim()
        return s.startsWith(".") && this.classList.contains(s.slice(1))
      })
    }
    querySelector(sel) {
      for (const c of this.children) {
        if (c.matches(sel)) return c
        const deep = c.querySelector(sel)
        if (deep) return deep
      }
      return null
    }
  }
  const { scene } = skillScene(t)
  globalThis.document = { createElement: tag => new FakeEl(tag) }
  scene.labels = new FakeEl("div")
  scene.actors.get(1).name = "Turquita"
  scene.actors.get(2).name = "Hestia"
  scene.actors.set(3, new Actor({ id: 3, kind: "player", name: "Aldric", cell: { x: 3, y: 1 } }))
  scene.actors.set(4, new Actor({ id: 4, kind: "player", name: "Marek", cell: { x: 4, y: 1 } }))

  scene.setParty({
    name: "XD",
    members: new Map([
      [1, { accountId: 1, name: "Turquita", online: true }],
      [2, { accountId: 2, name: "Hestia", online: true, hp: 22646, maxHp: 22646, sp: 554, maxSp: 739 }],
    ]),
  })
  scene.setSelfHealth(9000, 9000, 2000, 2400)
  scene.handle({ type: "name", id: 3, name: "Aldric", party: "OtherSquad", guild: "" })
  scene.handle({ type: "name", id: 4, name: "Marek", party: "", guild: "" })

  const selfTag = scene.tags.get(1)
  assert.equal(selfTag.querySelector(".label").textContent, "Turquita")
  assert.equal(selfTag.querySelector(".party-name").textContent, "(XD)")
  assert.ok(selfTag.querySelector(".health") && selfTag.querySelector(".mana"))

  const mateTag = scene.tags.get(2)
  assert.ok(mateTag.classList.contains("party"))
  assert.equal(mateTag.querySelector(".label").textContent, "Hestia")
  assert.equal(mateTag.querySelector(".party-name").textContent, "(XD)")
  assert.equal(mateTag.querySelector(".health").firstChild.style.width, "100%")
  assert.equal(Math.round(parseFloat(mateTag.querySelector(".mana").firstChild.style.width)), 75)

  // Health stays above mana, and both stay above any active cast bar.
  const cast = new FakeEl("span")
  cast.className = "cast"
  mateTag.append(cast)
  scene.setParty({
    name: "XD",
    members: new Map([
      [1, { accountId: 1, name: "Turquita", online: true }],
      [2, { accountId: 2, name: "Hestia", online: true, hp: 4000, maxHp: 22646, sp: 300, maxSp: 739 }],
    ]),
  })
  assert.deepEqual(mateTag.children.map(c => c.className.split(" ")[0]), ["name-line", "health", "mana", "cast"])
  assert.ok(mateTag.querySelector(".health").classList.contains("low"))

  // Other-party player shows inline party name with no HP/SP bars; solo player shows neither.
  const otherTag = scene.tags.get(3)
  assert.ok(!otherTag.classList.contains("party"))
  assert.equal(otherTag.querySelector(".party-name").textContent, "(OtherSquad)")
  assert.equal(otherTag.querySelector(".health"), null)
  assert.equal(otherTag.querySelector(".mana"), null)
  const soloTag = scene.tags.get(4)
  assert.equal(soloTag.querySelector(".party-name"), null)
  assert.equal(soloTag.querySelector(".health"), null)

  // Leaving party removes the party badge and bars from self and former teammates.
  scene.setParty(undefined)
  assert.equal(selfTag.querySelector(".party-name"), null)
  assert.equal(mateTag.querySelector(".party-name"), null)
  assert.equal(mateTag.querySelector(".mana"), null)
  assert.ok(!mateTag.classList.contains("party"))
})

test("multi-cell ground fields stay cell-bounded and non-glowing so they never wash out into blobs", async t => {
  const { scene } = skillScene(t)
  const units = [
    0x80, 0x81, 0x83, 0x84, 0x87, 0x8d, 0x8e,
    0x9a, 0x9b, 0x9c, 0x9d, 0xb1, 0xb4, 0xb6, 0xb7, 0xb8, 0xc3, 0xc6, 0xc7, 0xfd,
  ]
  for (const kind of units) {
    scene.handle({ type: "skillUnit", id: 1000 + kind, creator: 1, unit: kind, x: 5, y: 5, visible: true }, 100)
    scene.effects.quads(scene.camera, 120)
    await new Promise(resolve => setImmediate(resolve))
    const quads = scene.effects.quads(scene.camera, 400)
    assert.ok(quads.length > 0, `unit 0x${kind.toString(16)} should emit quads`)
    for (const q of quads) {
      assert.equal(q.glow, false, `unit 0x${kind.toString(16)} must not feed into screen glow`)
    }
    // Check that multi-cell ground fields (Volcano, Deluge, Violent Gale, Land Protector, Gravitation) keep floor quads within 1x1 cell.
    if ([0x9a, 0x9b, 0x9c, 0x9d, 0xb8, 0xc7].includes(kind)) {
      const floor = quads.filter(q => q.underfoot)
      assert.ok(floor.length > 0, `unit 0x${kind.toString(16)} should emit underfoot floor tiles`)
      for (const q of floor) {
        const xs = [q.corners[0], q.corners[3], q.corners[6], q.corners[9]]
        const zs = [q.corners[2], q.corners[5], q.corners[8], q.corners[11]]
        assert.ok(Math.max(...xs) - Math.min(...xs) <= 1.05, `unit 0x${kind.toString(16)} tile width stays within 1 cell`)
        assert.ok(Math.max(...zs) - Math.min(...zs) <= 1.05, `unit 0x${kind.toString(16)} tile depth stays within 1 cell`)
      }
    }
    scene.handle({ type: "skillUnitGone", id: 1000 + kind }, 500)
    assert.equal(scene.effects.quads(scene.camera, 501).length, 0, `unit 0x${kind.toString(16)} clears on skillUnitGone`)
  }
})

test("corrected skill mappings match Pre-Renewal skill IDs for Alchemist, Sage, Professor, Paladin, and High Wizard", async t => {
  const { skillEffects } = await import("../skill-effects.mjs")
  assert.equal(skillEffects[229].element, "fire", "229 is AM_DEMONSTRATION (fire bomb)")
  assert.equal(skillEffects[230].hit, "poison", "230 is AM_ACIDTERROR (acid hit)")
  assert.ok(skillEffects[276].self, "276 is SA_MAGICROD")
  assert.equal(skillEffects[277].target, "mentalbreak", "277 is SA_SPELLBREAKER")
  assert.equal(skillEffects[404].area, true, "404 is PF_FOGWALL")
  assert.equal(skillEffects[405].sound, "effect/hun_anklesnare", "405 is PF_SPIDERWEB")
  assert.equal(skillEffects[400].hitBuiltin, "napalm_hit", "400 is HW_NAPALMVULCAN with psychic burst")
  assert.equal(skillEffects[480].projectile, "projectile_shield_chain", "480 is PA_SHIELDCHAIN")
  assert.equal(skillEffects[484].element, "ghost", "484 is HW_GRAVITATION (ghost/gravity, not earth rocks)")
  assert.equal(skillEffects[484].ground, undefined, "484 does not spawn earthhit rocks on cast")
  const { scene } = skillScene(t)
  scene.handle({ type: "attack", skill: 480, source: 1, target: 2, damage: 500, attackMotion: 300, hits: 5 }, 100)
  scene.effects.quads(scene.camera, 105)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(scene.effects.quads(scene.camera, 180).length >= 2, "Shield Chain fires staggered shields")
})

test("Taekwon, Soul Linker, Gunslinger and Ninja effects sit on the skill ids rAthena gives them", async t => {
  const { skillEffects } = await import("../skill-effects.mjs")
  // rAthena's skill_db numbers each kick after its stance (TK_READYSTORM 412, TK_STORMKICK 413, ...).
  for (const kick of [413, 415, 417, 419]) assert.equal(skillEffects[kick].hit, "hit", `${kick} is a kick`)
  for (const stance of [412, 414, 416, 418]) assert.equal(skillEffects[stance], undefined, `${stance} is a stance`)
  assert.ok(skillEffects[420].sound, "420 is TK_DODGE")
  assert.equal(skillEffects[446].targetBuiltin, "heal", "446 is AM_BERSERKPITCHER")
  assert.equal(skillEffects[459].self, "adrenaline", "459 is BS_ADRENALINE2")
  assert.equal(skillEffects[494].targetShows, 503, "494 is SL_HIGH")
  assert.equal(skillEffects[466], undefined, "466 is SL_KAINA, a passive")
  assert.equal(skillEffects[468].hit, "stun", "468 is SL_STUN")
  assert.equal(skillEffects[470].target, "slowp", "470 is SL_SWOO")
  assert.equal(skillEffects[501].sound, "effect/ef_coin1", "501 is GS_FLING")
  assert.equal(skillEffects[504].selfShows, 625, "504 is GS_MADNESSCANCEL")
  assert.equal(skillEffects[522], undefined, "522 is NJ_TOBIDOUGU, a passive")
  assert.match(skillEffects[524].projectile, /^thrown:/, "524 is NJ_KUNAI")
  assert.match(skillEffects[527].selfBuiltin, /^sprite:/, "527 is NJ_TATAMIGAESHI")
  assert.match(skillEffects[544].hitBuiltin, /^sprite:/, "544 is NJ_ISSEN")
  assert.equal(skillEffects[390].self, "sword", "390 is ST_REJECTSWORD")
  assert.equal(skillEffects[392], undefined, "392 is CR_ALCHEMY")

  const { scene, sounds } = skillScene(t)
  const playing = name => scene.effects.playing.some(effect => effect.name === name && !effect.done)
  scene.handle({ type: "attack", skill: 524, source: 1, target: 2, damage: 50, attackMotion: 300, hits: 1 }, 100)
  scene.effects.quads(scene.camera, 101)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(playing(skillEffects[524].projectile), "a Kunai is thrown")
  assert.ok(scene.effects.quads(scene.camera, 200).length > 0, "the Kunai is drawn in flight")
  scene.effects.quads(scene.camera, 400)
  assert.ok(!playing(skillEffects[524].projectile), "the Kunai is gone once it lands")

  // Pang Voice's notes only show when it works, as in the original client.
  sounds.length = 0
  scene.handle({ type: "skillEffect", skill: 1010, source: 1, target: 2, ok: false }, 500)
  assert.ok(!playing("sprite:fvoice"), "a failed Pang Voice shows nothing")
  assert.deepEqual(sounds, [], "and makes no sound")
  scene.handle({ type: "skillEffect", skill: 1010, source: 1, target: 2, ok: true }, 600)
  assert.ok(playing("sprite:fvoice"), "a Pang Voice that works shows its notes")
  assert.deepEqual(sounds, ["amon_ra_die01.wav"])
})

test("Homunculus packets encode commands and decode stats, GID, params, and skill lists", async () => {
  // Encoders: 0x0232 move (9B), 0x0233 attack (11B), 0x0234 follow (6B), 0x022d menu (5B).
  const mv = homunMove(0x01020304, 150, 200)
  assert.equal(mv.length, 9)
  assert.deepEqual([...mv.slice(0, 6)], [0x32, 0x02, 4, 3, 2, 1])
  assert.deepEqual([...homunAttack(0x01020304, 0x05060708, true)], [0x33, 0x02, 4, 3, 2, 1, 8, 7, 6, 5, 1])
  assert.deepEqual([...homunFollow(0x01020304)], [0x34, 0x02, 4, 3, 2, 1])
  assert.deepEqual([...homunMenu(1)], [0x2d, 0x02, 0, 0, 1])

  // Decoders: 0x0ba4 homunInfo (85B), 0x0ba5 homunParam (12B), 0x0230 homunState (12B), 0x0235 homunSkills.
  const info = packet(0x0ba4, 85, (data, bytes) => {
    bytes.set(new TextEncoder().encode("Flan"), 2)
    bytes[26] = 0x04 // alive flag
    data.setUint16(27, 99, true)
    data.setUint16(29, 90, true)
    data.setUint16(31, 911, true)
    data.setUint32(49, 11500, true)
    data.setUint32(53, 11500, true)
    data.setUint32(57, 950, true)
    data.setUint32(61, 950, true)
  })
  assert.deepEqual(info, {
    type: "homunInfo", name: "Flan", renamed: false, vaporized: false, alive: true, level: 99, hunger: 90, intimacy: 911,
    atk: 0, matk: 0, hit: 0, crit: 0, def: 0, mdef: 0, flee: 0, aspd: 0,
    hp: 11500, maxHp: 11500, sp: 950, maxSp: 950, exp: 0, nextExp: 0, skillPoints: 0, attackRange: 0,
  })
  assert.deepEqual(packet(0x0ba5, 12, data => {
    data.setUint16(2, 5, true)
    data.setBigUint64(4, 8400n, true)
  }), { type: "homunParam", stat: 5, value: 8400 })
  assert.deepEqual(packet(0x0230, 12, (data, bytes) => {
    bytes[2] = 0
    bytes[3] = 2
    data.setUint32(4, 110055, true)
    data.setUint32(8, 90, true)
  }), { type: "homunState", kind: 0, state: 2, gid: 110055, value: 90 })

  const skillList = packet(0x0235, 4 + 37, (data, bytes) => {
    data.setUint16(2, 4 + 37, true)
    data.setUint16(4, 8013, true)
    data.setUint16(6, 1, true)
    data.setUint16(10, 5, true)
    data.setUint16(12, 30, true)
    data.setUint16(14, 9, true)
    bytes.set(new TextEncoder().encode("HVAN_CAPRICE"), 16)
  })
  assert.deepEqual(skillList, {
    type: "homunSkills",
    skills: [{ id: 8013, kind: 1, level: 5, sp: 30, range: 9, name: "HVAN_CAPRICE", upgradable: false }],
  })

  // Creator & Homunculus visual mappings are wired up cleanly.
  const { skillEffects } = await import("../skill-effects.mjs")
  for (const id of [231, 243, 247, 478, 479, 8001, 8006, 8009, 8013, 8014]) {
    assert.ok(skillEffects[id], `skillEffects[${id}] should be defined`)
  }
})

test("distant NPC clicks finish walking before talking and conversation packets end pursuit", t => {
  const oldDoc = globalThis.document, oldAdd = globalThis.addEventListener
  globalThis.document = { documentElement: { dataset: {} } }
  globalThis.addEventListener = () => {}
  t.after(() => { globalThis.document = oldDoc; globalThis.addEventListener = oldAdd })
  const timers = []
  t.mock.method(globalThis, "setInterval", fn => { timers.push(fn); return { unref() {} } })
  const handlers = new Map(), moves = [], talks = []
  let here = { x: 1, y: 1 }, standing = true
  const npc = { id: 77, kind: "npc", position: () => ({ x: 20, y: 1 }) }
  const canvas = { dataset: {}, addEventListener: (type, fn) => handlers.set(type, fn) }
  const scene = {
    map: "prontera", actors: new Map([[77, npc]]),
    get selfCell() { return here }, get selfStanding() { return standing ? here : undefined },
    isWalkable: () => true, destinationFor: cell => cell, pick: () => ({ kind: "actor", actor: npc }),
    setAim() {}, setHover() {}, setCursorCell() {}, setTarget() {}, markCell() {},
  }
  const state = { self: { dead: false }, attackRange: 1 }
  const controls = createControls({ canvas, scene, state, session: { move: (x, y) => moves.push({ x, y }), talkToNpc: id => talks.push(id) } })
  handlers.get("click")({ clientX: 1, clientY: 1 })
  assert.deepEqual(moves, [{ x: 18, y: 1 }])
  assert.deepEqual(talks, [])
  here = { x: 18, y: 1 }; standing = false
  timers[0]()
  assert.deepEqual(talks, [], "walking within range does not start the dialogue early")
  standing = true
  timers[0]()
  assert.deepEqual(talks, [77])
  assert.equal(controls.pursuing, false)
  state.npc = { id: 77 }
  handlers.get("click")({ clientX: 1, clientY: 1 })
  assert.deepEqual(talks, [77], "repeated world clicks cannot restart the conversation")
  controls.handle({ type: "npcMenu", id: 77, options: ["Yes", "No"] })
  assert.equal(controls.journeying, false)
})

// The numbered effects that a scene shows, each with the character it is on.
function numberedEffects(scene) {
  const shown = []
  scene.playedEffects.play = (id, place, { on }) => shown.push([id, on?.id])
  return shown
}

// The builtin effects a scene shows from now on.
function builtinEffects(scene) {
  const shown = []
  scene.effects.playBuiltin = (name, at, { to }) => shown.push({ name, at, to })
  return shown
}

test("Frost Nova shows its ice on everyone it reaches, once", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene)
  for (const target of [1, 2]) {
    scene.handle({ type: "skillEffect", skill: 88, source: 1, target, ok: true }, 100)
    scene.handle({ type: "skillEffect", skill: 88, source: 1, target, ok: true }, 110)
  }
  assert.deepEqual(shown, [[28, 1], [28, 2]])
})

test("Plant Cultivation shows a white circle about the Creator, not where the plant grows", t => {
  const { scene, sounds } = skillScene(t)
  const shown = numberedEffects(scene)
  scene.handle({ type: "groundSkill", skill: 491, source: 2, level: 1, x: 5, y: 5 }, 100)
  assert.deepEqual([shown, sounds], [[[58, 2]], ["effect/ef_beginspell.wav"]])
})

test("Ganbantein shows its rings on the cell it is aimed at", t => {
  const { scene, sounds } = skillScene(t)
  const places = []
  scene.playedEffects.play = (id, place, { on }) => places.push([id, on, place(0)[0], place(0)[2]])
  scene.handle({ type: "groundSkill", skill: 483, source: 1, level: 1, x: 5, y: 7 }, 100)
  assert.deepEqual([places, sounds], [[[223, undefined, 5.5, -7.5]], ["effect/ef_firewall.wav"]])
})

test("Sand Attack throws its sand over the one it strikes", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene)
  scene.handle({ type: "attack", skill: 149, source: 1, target: 2, damage: 40, hits: 1, attackMotion: 300, damageMotion: 300 }, 100)
  assert.deepEqual(shown, [[310, 2]])
})

test("a song begins in its swirl of light, once, on whoever plays it", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene)
  scene.handle({ type: "skillEffect", skill: 321, source: 2, target: 2, ok: true }, 100)
  scene.handle({ type: "groundSkill", skill: 321, source: 2, x: 1, y: 1 }, 101)
  assert.deepEqual(shown, [[843, 2]])
})

test("Comfort of the Sun gives the Star Gladiator a bright edge that lasts longer than its petals", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene)
  scene.handle({ type: "skillEffect", skill: 431, source: 1, target: 1, ok: true }, 100)
  assert.deepEqual(shown, [[488, 1], [543, 1]])
  assert.equal(scene.actors.get(1).edgeUntil, 100 + 6667)
})

test("Mild Wind shows the sign of its level", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene)
  scene.handle({ type: "skillEffect", skill: 425, source: 1, target: 1, amount: 4, ok: true }, 100)
  assert.deepEqual(shown, [[461, 1], [470, 1]])
})

test("Eske gives its target a bright edge for two seconds and a half", t => {
  const { scene } = skillScene(t)
  scene.handle({ type: "skillEffect", skill: 471, source: 1, target: 2, ok: true }, 100)
  assert.equal(scene.actors.get(2).edgeUntil, 2600)
  assert.equal(scene.actors.get(1).edgeUntil, undefined)
})

test("Soul Drain streams from whoever it killed to the Wizard", t => {
  const { scene } = skillScene(t)
  const shown = builtinEffects(scene)
  scene.handle({ type: "skillEffect", skill: 364, source: 1, target: 2, amount: 3, ok: true }, 100)
  assert.deepEqual(shown.map(({ name }) => name), ["energydrain"])
  assert.deepEqual(shown[0].to(), scene.actors.get(2).anchorPoint(scene.heightAt, 100))
  assert.equal(scene.actors.get(2).tints.length, 1)
})

test("Stealth leaves a puff of smoke where the Stalker is", t => {
  const { scene } = skillScene(t)
  const shown = builtinEffects(scene)
  scene.handle({ type: "skillEffect", skill: 389, source: 2, target: 2, amount: 1, ok: true }, 100)
  assert.deepEqual(shown.map(({ name }) => name), ["sprite:smoke"])
  assert.deepEqual(shown[0].at(), scene.actors.get(2).anchorPoint(scene.heightAt, 100))
})

test("I Will Protect You shows how much it healed", t => {
  const { scene, sounds } = skillScene(t)
  const healed = []
  scene.damage = { ready: true, heal: (actor, amount, mana) => healed.push([actor.id, amount, mana]) }
  scene.handle({ type: "skillEffect", skill: 334, source: 1, target: 2, amount: 350, ok: true }, 100)
  assert.deepEqual(healed, [[2, 350, false]])
  assert.deepEqual(sounds, ["_heal_effect.wav"])
})

test("I Look up to You shows how much SP it gave", t => {
  const { scene } = skillScene(t)
  const given = []
  scene.damage = { ready: true, heal: (actor, amount, mana) => given.push([actor.id, amount, mana]) }
  scene.handle({ type: "skillEffect", skill: 335, source: 1, target: 2, amount: 42, ok: true }, 100)
  assert.deepEqual(given, [[2, 42, true]])
})

// Where the picture of a thrown thing is, in cells from whoever threw it at somebody, by the time since.
async function flight(t, skill) {
  const { scene } = skillScene(t)
  const from = scene.actors.get(1).anchorPoint(scene.heightAt, 100), to = scene.actors.get(2).anchorPoint(scene.heightAt, 100)
  scene.handle({ type: "attack", skill, source: 1, target: 2, damage: 50, attackMotion: 300, hits: 1 }, 100)
  scene.effects.quads(scene.camera, 101)
  await new Promise(resolve => setImmediate(resolve))
  const { projectile } = skillEffects[skill]
  const thrown = scene.effects.playing.find(effect => effect.name === projectile)
  const far = Math.hypot(to[0] - from[0], to[2] - from[2])
  return { far, thrown, at: since => {
    const quads = []
    scene.effects.playing = [thrown]
    quads.push(...scene.effects.quads(scene.camera, 100 + since))
    return quads.map(({ corners, color }) => ({ out: Math.hypot((corners[0] + corners[9]) / 2 - from[0], (corners[2] + corners[11]) / 2 - from[2]), alpha: color[3] }))
  } }
}

test("a thrown shield flies to its target, comes back and fades on its way", async t => {
  const { far, thrown, at } = await flight(t, 251)
  const [[going], [there], [coming]] = [at(70), at(139), at(210)]
  assert.ok(Math.abs(going.out - far / 2) < 0.1 && Math.abs(there.out - far) < 0.1 && Math.abs(coming.out - far / 2) < 0.1)
  assert.ok(going.alpha === 1 && coming.alpha < 0.9)
  at(281)
  assert.ok(thrown.done)
})

test("a thrown tomahawk flies to its target and comes back", async t => {
  const { far, at } = await flight(t, 337)
  assert.ok(Math.abs(at(139)[0].out - far) < 0.1)
  assert.ok(Math.abs(at(210)[0].out - far / 2) < 0.1)
})

test("Warmth of the Sun shows its light when it begins and keeps its bubbles until it ends", t => {
  const { scene } = skillScene(t)
  const shown = numberedEffects(scene), ended = []
  scene.playedEffects.end = (id, on) => ended.push([id, on.id])
  scene.handle({ type: "statusEffect", id: 1, status: 165, on: true }, 100)
  assert.deepEqual(shown, [[572, 1], [418, 1]])
  const { tints } = scene.actors.get(1)
  assert.deepEqual(tints.map(({ to }) => to), [[255, 184, 184]])
  scene.handle({ type: "statusEffect", id: 1, status: 165, on: false }, 5000)
  assert.deepEqual(ended, [[418, 1], [544, 1]])
  assert.equal(scene.actors.get(1).tints.length, 0)
})

test("snow that the server lets fall stays until the next map", t => {
  const { scene } = skillScene(t)
  scene.weather.setMap("prontera")
  scene.handle({ type: "specialEffect", id: 1, effect: 162 }, 100)
  assert.deepEqual(scene.weather.kinds, ["snow"])
  scene.weather.setMap("prt_fild08")
  assert.deepEqual(scene.weather.kinds, [])
})

test("fireworks are heard after five seconds and again every half minute", t => {
  const { scene, sounds } = skillScene(t)
  const due = now => {
    const run = scene.later.filter(({ at }) => at <= now)
    scene.later = scene.later.filter(({ at }) => at > now)
    for (const entry of run) entry.run(now)
  }
  scene.handle({ type: "specialEffect", id: 1, effect: 301 }, 100)
  scene.handle({ type: "specialEffect", id: 1, effect: 301 }, 900)
  due(5000)
  assert.equal(sounds.length, 0)
  due(5100)
  due(38000)
  assert.equal(sounds.length, 1)
  due(38467)
  assert.deepEqual(sounds, Array(2).fill("effect/\uD3ED\uC8FD.wav"))
})

test("the dark of a blinded player is drawn with the pictures of the scene's own effects", t => {
  const { scene } = skillScene(t)
  const asked = []
  t.mock.method(scene.effects, "picture", file => { asked.push(file) })
  scene.camera.update(0)
  scene.darkness.quads(scene.camera, [0, 0, 0], 0, true)
  scene.darkness.quads(scene.camera, [0, 0, 0], 1000, true)
  assert.deepEqual([...new Set(asked)], ["fullb.tga", "white02.bmp"])
})

test("the picture sways while the player hallucinates, and comes to rest after it", () => {
  const camera = new Camera()
  const now = 60_000
  camera.update(now)
  const still = [...camera.view]
  const away = at => { camera.update(at); return Math.hypot(...[...camera.view].map((value, index) => value - still[index])) }
  camera.sway(true, now)
  assert.equal(away(now), 0, "it comes on softly")
  assert.ok(Math.max(...[1000, 1500, 2000, 2500].map(ms => away(now + ms))) > 0.5)
  // The point under the pointer is found through the swaying picture as well.
  const spot = camera.project([2, 0, 3], 800, 600)
  const { origin, direction } = camera.ray(spot.x / 400 - 1, 1 - spot.y / 300)
  const down = -origin[1] / direction[1]
  assert.ok(Math.hypot(origin[0] + direction[0] * down - 2, origin[2] + direction[2] * down - 3) < 0.05)
  camera.shakes = false
  assert.equal(away(now + 2500), 0, "the Options window's Screen shake stills it")
  camera.shakes = true
  camera.sway(false, now + 3000)
  assert.equal(away(now + 4100), 0)
})

test("/mineffect plays the install's simpler effect for a skill that has one", t => {
  const { scene } = skillScene(t)
  const asked = []
  t.mock.method(scene.effects.assets, "bytes", async path => { asked.push(path.split("/").at(-1)) })
  for (const simple of [false, true]) {
    scene.effects.simple = simple
    scene.effects.play("gloria", () => [0, 0, 0])
    scene.effects.play("blessing", () => [0, 0, 0])
  }
  assert.deepEqual(asked, ["gloria.str", "blessing.str", "gloria_min.str"])
})

test("the nearest of those wanted is found within reach of its picture on the screen", t => {
  const { scene } = skillScene(t)
  scene.canvas.getBoundingClientRect = () => /** @type {any} */ ({ left: 10, top: 20, width: 800, height: 600 })
  scene.camera.target = [5, 0, -5]
  scene.camera.update(0)
  const spot = {}
  for (const [id, x] of [[9, 5], [10, 9]]) {
    const actor = new Actor({ id, kind: "monster", cell: { x, y: 5 }, look: {} })
    actor.sheets = /** @type {any} */ ({ body: {} })
    scene.actors.set(id, actor)
    const feet = scene.camera.project(actor.anchorPoint(scene.heightAt, 0), 800, 600)
    spot[id] = { x: feet.x + 10, y: feet.y + 20 }
  }
  const near = (x, y, reach = 30, wanted = (..._) => true) => scene.nearActor(x, y, reach, wanted)?.actor.id
  assert.equal(near(spot[9].x, spot[9].y), 9)
  assert.equal(near(spot[9].x, spot[9].y + 30), 9, "a little below its feet")
  assert.equal(near(spot[9].x, spot[9].y + 60), undefined)
  assert.equal(near(spot[10].x + 20, spot[10].y, 300), 10, "the nearer of two")
  assert.equal(near(spot[10].x, spot[10].y, 300, actor => actor.id === 9), 9, "of those that are wanted")
  assert.equal(near(0, 0), undefined)
})
