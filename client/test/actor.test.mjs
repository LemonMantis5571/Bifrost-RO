import assert from "node:assert/strict"
import { test } from "node:test"
import { findPath } from "../pathfinding.mjs"
import { layerState } from "../formats/str.mjs"
import { Actor, attackSliceFor, garmentOnTop, layerOrder, layerPriority, lookPriority } from "../render/actor.mjs"
import { Camera } from "../render/camera.mjs"
import { layerQuad } from "../render/sprites.mjs"

const route = (from, to) => findPath(() => true, 32, 32, from, to)
const cell = (x, y = 1) => ({ x, y })
const actorAt = x => new Actor({ id: 1, kind: "player", cell: cell(x), speed: 100 })

test("faint monster effects do not move the HP bar away from the body or shrink targeting", () => {
  const layers = [150, 100].map((alpha, i) => ({ sprIndex:i, x:0, y:-50 - 80 * i, color:[255,255,255,alpha] }))
  const body = { act:{ events:[], actions:[{ frames:[{ layers, eventId:-1 }], interval:100 }] },
    frameRect:() => ({ width:30, height:60, u0:0, v0:0, u1:1, v1:1 }) }
  const actor = new Actor({ id:1, kind:"monster", cell:cell(1), sheets:{ body } })
  const camera = new Camera()
  camera.update()
  const [figure, effect] = actor.quads(camera, () => 0, 0)
  assert.equal(actor.spriteTop, effect.top)
  assert.equal(actor.spriteTop + actor.monsterLabelOffset, figure.top)
})

test("a figure that the server makes small shrinks to half its size in place, and can be selected where it is drawn", () => {
  const body = { act: { events: [], actions: [{ frames: [{ layers: [{ sprIndex: 0, x: 0, y: -30 }], eventId: -1 }], interval: 100 }] },
    frameRect: () => ({ width: 30, height: 60, u0: 0, v0: 0, u1: 1, v1: 1 }) }
  const actor = new Actor({ id: 1, kind: "player", cell: cell(1), sheets: { body } })
  const camera = new Camera()
  camera.update()
  const figure = now => {
    const [{ corners, anchor }] = actor.quads(camera, () => 0, now)
    const from = [0, 3].map(at => Math.hypot(...corners.slice(at, at + 3).map((value, axis) => value - anchor[axis])))
    return { from: from[0], top: actor.spriteTop, reach: actor.spriteReach }
  }
  const whole = figure(0)
  actor.resize(0.5, 1000, 750)
  assert.deepEqual(figure(1000), whole)
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`)
  close(figure(1375).top, whole.top * 0.75)
  for (const part of ["from", "top", "reach"]) close(figure(1750)[part], whole[part] / 2)
  actor.resize(1)
  assert.deepEqual(figure(5000), whole, "and at once when no time is given")
})

test("an actor joins the server's route at its next cell, in the server's time, without jumping", () => {
  const actor = actorAt(1)
  actor.followWalk(cell(1), cell(10), 0, route)
  assert.deepEqual(actor.position(450), cell(5.5))
  // The server, which is at cell 5, turns for cell 12. The actor on screen is half a cell on; it carries on
  // from where it is and reaches cell 6 when the server does, one step later.
  actor.followWalk(cell(5), cell(12), 450, route)
  assert.deepEqual(actor.position(450), cell(5.5))
  assert.deepEqual(actor.position(550), cell(6))
  assert.deepEqual(actor.position(650), cell(7))
  assert.deepEqual(actor.position(1150), cell(12))
  assert.equal(actor.state, "idle")
})

test("an actor that lags behind catches up within a step, and one far off is put where the server has it", () => {
  const behind = actorAt(1)
  behind.followWalk(cell(1), cell(4), 0, route)
  // At 120 ms it is at cell 2.2 when the server says it is leaving cell 4 for cell 9.
  behind.followWalk(cell(4), cell(9), 120, route)
  assert.deepEqual(behind.position(120), cell(2.2))
  assert.deepEqual(behind.position(220), cell(5)) // the server's next cell, at the server's time
  assert.deepEqual(behind.position(320), cell(6))

  const lost = actorAt(1)
  lost.followWalk(cell(20), cell(25), 0, route)
  assert.deepEqual(lost.position(0), cell(20))
  assert.deepEqual(lost.position(100), cell(21))
})

test("a diagonal step takes 1.4 times a straight one, as on the server", () => {
  const actor = new Actor({ id: 2, kind: "player", cell: { x: 5, y: 5 }, speed: 100 })
  actor.followWalk({ x: 5, y: 5 }, { x: 8, y: 7 }, 0, route)
  // The route is two diagonals and one straight: 140 + 140 + 100 ms.
  assert.deepEqual(actor.position(140), { x: 6, y: 6 })
  assert.deepEqual(actor.position(280), { x: 7, y: 7 })
  assert.deepEqual(actor.position(380), { x: 8, y: 7 })
})

test("settles a nearby server correction smoothly and applies a distant reposition immediately", () => {
  const actor = actorAt(1)
  actor.followWalk(cell(1), cell(6), 0, route)
  actor.stopAt(cell(3), 150)
  assert.deepEqual(actor.position(150), cell(2.5))
  assert.deepEqual(actor.position(200), cell(3))
  assert.equal(actor.state, "idle")
  actor.stopAt(cell(15), 250)
  assert.deepEqual(actor.position(250), cell(15))
})

test("a sprite uses the classic scale and keeps its origin when the camera rotates", () => {
  const camera = new Camera()
  const rect = { width: 35, height: 70, u0: 0, v0: 0, u1: 1, v1: 1 }
  const sheet = { frameRect: () => rect }
  const layer = { x: 0, y: -35 }
  const origin = [8, 2, -10]
  for (const yaw of [0, Math.PI / 2]) {
    camera.yaw = yaw
    camera.update()
    const { corners, top } = layerQuad(sheet, layer, origin, camera)
    assert.equal(top, 2)
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(Math.abs((corners[axis] + corners[axis + 3]) / 2 - origin[axis]) < 1e-6)
    }
    assert.ok(Math.abs(Math.hypot(...corners.slice(0, 3).map((point, axis) => corners[axis + 3] - point)) - 1) < 1e-6)
  }
})

test("a sprite layer rotates around its center when ACT rotation is set", () => {
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const rect = { width: 35, height: 70, u0: 0, v0: 0, u1: 1, v1: 1 }
  const sheet = { frameRect: () => rect }
  const upright = layerQuad(sheet, { x: 0, y: 0, rotation: 0 }, [0, 0, 0], camera)
  const rotated = layerQuad(sheet, { x: 0, y: 0, rotation: 90 }, [0, 0, 0], camera)
  // Upright height is 2 (width 1); rotated 90 degrees clockwise swaps visual width and height.
  assert.ok(Math.abs(upright.top - 1) < 1e-6)
  assert.ok(Math.abs(rotated.top - 0.5) < 1e-6)
  assert.ok(Math.abs(rotated.reach - 1) < 1e-6)
})

test("casting holds its final frame instead of looping, and attached parts sync to body frames", () => {
  const mkFrames = (count, tag) => Array.from({ length: count }, (_, i) => ({
    layers: [{ x: 0, y: 0, sprIndex: i, sprType: 0 }],
    anchors: [{ x: 0, y: 0 }],
    eventId: -1,
    tag: `${tag}-${i}`,
  }))
  const bodyActions = Array.from({ length: 104 }, () => ({ frames: mkFrames(6, "b"), interval: 100 }))
  // Head has a mismatched interval (72ms vs body's 100ms) just like real RO head ACT files.
  const headActions = Array.from({ length: 104 }, () => ({ frames: mkFrames(6, "h"), interval: 72 }))
  // Headgear only has 8 directional idle actions (0..7).
  const hatActions = Array.from({ length: 8 }, (_, d) => ({ frames: mkFrames(3, `hat-${d}`), interval: 100 }))
  const makeSheet = actions => ({
    act: { actions, events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  })
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const actor = new Actor({
    id: 1, kind: "player", cell: { x: 0, y: 0 }, direction: 2, speed: 150,
    sheets: { body: makeSheet(bodyActions), head: makeSheet(headActions), headTop: makeSheet(hatActions) },
  })
  actor.cast(0, 2000)
  // Official RO casting holds ACTION.SKILL frame 0 (channeling pose) until release, then skillMotion plays 0..5.
  const castQuads = actor.quads(camera, () => 0, 1500)
  const bodyQuad = castQuads.find(q => q.sheet === actor.sheets.body)
  const headQuad = castQuads.find(q => q.sheet === actor.sheets.head)
  const hatQuad = castQuads.find(q => q.sheet === actor.sheets.headTop)
  assert.equal(bodyQuad.rect.idx, 0)
  assert.equal(headQuad.rect.idx, 0)
  // 8-action headgear stays on frame 0 (front-facing angle) instead of spinning.
  assert.equal(hatQuad.rect.idx, 0)
  // Upon release, skillMotion plays through frames 0..5 with body & head synchronized.
  actor.skillMotion(2000, { duration: 600 })
  const relQuads = actor.quads(camera, () => 0, 2550)
  assert.equal(relQuads.find(q => q.sheet === actor.sheets.body).rect.idx, 5)
  assert.equal(relQuads.find(q => q.sheet === actor.sheets.head).rect.idx, 5)
})

test("cloaking reduces opacity and frozen/fury states tint and freeze the actor sprite", () => {
  const mkFrames = count => Array.from({ length: count }, (_, i) => ({
    layers: [{ x: 0, y: 0, sprIndex: i, sprType: 0 }],
    anchors: [{ x: 0, y: 0 }],
    eventId: -1,
  }))
  const body = {
    act: { actions: Array.from({ length: 104 }, () => ({ frames: mkFrames(4), interval: 100 })), events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  }
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const actor = new Actor({ id: 1, kind: "player", cell: { x: 0, y: 0 }, sheets: { body } })
  actor.option = 0x0004 // Cloaking
  assert.ok(actor.opacity(0) < 0.5)
  actor.option = 0
  actor.opt1 = 2 // Frozen
  const frozenQuads = actor.quads(camera, () => 0, 350)
  assert.equal(actor.quads(camera, () => 0, 990)[0].rect.idx, frozenQuads[0].rect.idx, "held on the frame it had reached")
  assert.ok(frozenQuads[0].color[2] > frozenQuads[0].color[0], "frozen tint is icy blue")
  actor.opt1 = 0
  actor.buffs.add(86) // Fury / Critical Explosion
  const furyQuads = actor.quads(camera, () => 0, 0)
  assert.ok(furyQuads[0].color[0] > furyQuads[0].color[2], "fury tint is warm red-orange")
  actor.buffs.clear()
  actor.opt2 = 0x0002 // Curse (opt2 bit 0x0002, not Blind 0x0010)
  const curseQuads = actor.quads(camera, () => 0, 0)
  assert.ok(curseQuads[0].color[0] > curseQuads[0].color[1], "curse tint is crimson")
  actor.opt2 = 0x0001 // Poison
  const poisonQuads = actor.quads(camera, () => 0, 0)
  assert.ok(poisonQuads[0].color[2] > poisonQuads[0].color[1], "poison tint is purple")
})

test("animated headgears and robes keep playing while idle or sitting, while static headgears stay on frame 0", () => {
  const mkFrames = count => Array.from({ length: count }, (_, i) => ({
    layers: [{ x: 0, y: 0, sprIndex: i, sprType: 0 }],
    anchors: [{ x: 0, y: 0 }],
    eventId: -1,
  }))
  const makeSheet = actions => ({
    act: { actions, events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  })
  // Real RO body has 3 static head-turn frames in idle (action 0..7) and sit (action 16..23).
  const body = makeSheet(Array.from({ length: 104 }, () => ({ frames: mkFrames(3), interval: 150 })))
  // Animated headgear (e.g. 24-frame headgear with 96ms interval) and animated robe (12 frames, 100ms).
  const animatedHat = makeSheet(Array.from({ length: 8 }, () => ({ frames: mkFrames(24), interval: 96 })))
  const staticMid = makeSheet(Array.from({ length: 8 }, () => ({ frames: mkFrames(3), interval: 150 })))
  const animatedRobe = makeSheet(Array.from({ length: 104 }, () => ({ frames: mkFrames(12), interval: 100 })))
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const actor = new Actor({
    id: 1, kind: "player", cell: { x: 0, y: 0 }, direction: 0,
    sheets: { body, headTop: animatedHat, headMid: staticMid, robe: animatedRobe },
  })
  const idxOf = (quads, sheet) => quads.find(q => q.sheet === sheet).rect.idx
  // Standing idle: body and static headgear hold frame 0, while animated headgear loops only its
  // straight-facing doridori segment (24 / 3 = 8 frames, 0..7) so it never shifts sideways into head-turn frames.
  const idle0 = actor.quads(camera, () => 0, 0)
  const idle500 = actor.quads(camera, () => 0, 500)
  const idle1200 = actor.quads(camera, () => 0, 1200)
  assert.equal(idxOf(idle500, body), 0)
  assert.equal(idxOf(idle500, staticMid), 0)
  assert.equal(idxOf(idle0, animatedHat), 0)
  assert.equal(idxOf(idle500, animatedHat), Math.floor(500 / 96) % 8)
  assert.ok(idxOf(idle1200, animatedHat) < 8, "animated headgear stays in straight headDir segment 0..7")
  assert.equal(idxOf(idle500, animatedRobe), Math.floor(500 / 100) % 12)
  // Sitting: animated headgear stays in 0..7 and robe advances smoothly.
  actor.sitting = true
  const sit900 = actor.quads(camera, () => 0, 900)
  assert.equal(idxOf(sit900, body), 0)
  assert.equal(idxOf(sit900, animatedHat), Math.floor(900 / 96) % 8)
  assert.equal(idxOf(sit900, animatedRobe), Math.floor(900 / 100) % 12)
  // Stone and Freeze hold animated attachments on the frame they had reached, in the same pose.
  actor.opt1 = 2
  const frozen = actor.quads(camera, () => 0, 900)
  const later = actor.quads(camera, () => 0, 1700)
  assert.equal(idxOf(later, body), idxOf(frozen, body))
  assert.equal(idxOf(later, animatedHat), idxOf(frozen, animatedHat))
  assert.equal(idxOf(later, animatedRobe), idxOf(frozen, animatedRobe))
  assert.equal(idxOf(frozen, animatedRobe), Math.floor(900 / 100) % 12)
})

test("Stone Curse and Freeze keep the pose a character is in, held still, rather than forcing one of their own", () => {
  // Each action of this body draws its own picture, so the picture says which action is shown.
  const body = {
    act: { actions: Array.from({ length: 104 }, (_, index) => ({ frames: [0, 1, 2, 3].map(frame => ({ layers: [{ x: 0, y: 0, sprIndex: index * 4 + frame, sprType: 0 }], anchors: [{ x: 0, y: 0 }], eventId: -1 })), interval: 100 })), events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  }
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const shownAction = (actor, now) => Math.floor(actor.quads(camera, () => 0, now)[0].rect.idx / 4 / 8)
  for (const opt1 of [1, 2]) {
    const actor = new Actor({ id: 1, kind: "player", cell: { x: 0, y: 0 }, direction: 0, sheets: { body } })
    actor.sitting = true
    const seated = shownAction(actor, 0)
    actor.opt1 = opt1
    assert.equal(shownAction(actor, 100), seated, `opt1 ${opt1}: still seated`)
  }
})

test("dashTo rapidly relocates an actor for Body Relocation (Snap) and settles at the destination", () => {
  const actor = actorAt(10)
  actor.dashTo({ x: 20, y: 1 }, 0, 100)
  assert.deepEqual(actor.position(50), { x: 15, y: 1 })
  assert.deepEqual(actor.position(100), { x: 20, y: 1 })
  assert.equal(actor.state, "idle")
})

test("Monk/Champion normal attacks slice frames 0..4 instead of playing all 15 combo frames, and Zen keeps idle stance", () => {
  const mkFrames = count => Array.from({ length: count }, (_, i) => ({
    layers: [{ x: 0, y: 0, sprIndex: i, sprType: 0 }],
    anchors: [{ x: 0, y: 0 }],
    eventId: -1,
  }))
  const body = {
    act: { actions: Array.from({ length: 104 }, () => ({ frames: mkFrames(15), interval: 60 })), events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  }
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const champ = new Actor({ id: 1, kind: "player", cell: { x: 0, y: 0 }, sheets: { body } })
  champ.look = { job: 4016 }
  champ.weaponKind = 12 // Knuckle
  assert.deepEqual(attackSliceFor(4016, 12, undefined), { frame: 0, length: 5 })
  assert.deepEqual(attackSliceFor(4016, 12, 271), { frame: 13, length: 2 }) // Asura Strike

  // Normal punch stays within frames 0..4 and never bleeds into Triple Attack / Combo Finish frames 5..14.
  champ.attack({ x: 1, y: 0 }, 0, 480)
  const latePunch = champ.quads(camera, () => 0, 450)
  assert.equal(latePunch[0].rect.idx, 4)

  // A skill with its own pose shows those pictures, holds the last one, and ends at ease or in the fighting stance.
  const shown = (skill, after) => {
    champ.attack({ x: 1, y: 0 }, 500, 200, skill)
    champ.position(500 + after)
    return [champ.action, champ.quads(camera, () => 0, 500 + after)[0].rect.idx]
  }
  assert.deepEqual(shown(272, 10), ["skill", 5]) // Raging Quadruple Blow
  assert.deepEqual([shown(267, 10), shown(267, 1000)], [["skill", 3], ["skill", 4]]) // Throw Spirit Sphere
  assert.deepEqual([shown(263, 10), shown(263, 370)], [["attack3", 0], ["attack3", 7]]) // Raging Trifecta Blow
  assert.deepEqual([shown(273, 400)[0], shown(266, 1200)[0]], ["idle", "ready"])
  assert.deepEqual(shown(undefined, 10), ["attack", 0], "a plain blow has no pose left over")

  // Blade Stop shows one picture, and keeps it, dark, while the two hold each other.
  champ.setState("idle", 600)
  champ.skillMotion(600, { skill: 269 })
  champ.lock(true, 700)
  champ.position(9000)
  const [held] = champ.quads(camera, () => 0, 9000)
  assert.deepEqual([champ.action, held.rect.idx, held.color[0]], ["skill", 3, 0.25])
  champ.lock(false, 9100)
  assert.equal(champ.action, "idle")

  // Snap leaves two afterimages that fade, and nothing of them stays.
  champ.setState("idle", 9200)
  const figures = now => { champ.position(now); return champ.quads(camera, () => 0, now).length }
  champ.dashTo({ x: 6, y: 0 }, 9300)
  assert.deepEqual([9310, 9340, 9420, 9600, 10000].map(figures), [1, 2, 3, 3, 1])
  // Under a Soul Link the figure keeps its bright edge, two more pictures of it, and the afterimages have none.
  champ.buffs.add(149)
  champ.teleport({ x: 0, y: 0 }, 10000)
  champ.dashTo({ x: 6, y: 0 }, 19300)
  assert.deepEqual([19310, 19340, 19420, 20000].map(figures), [3, 4, 5, 3])
  champ.buffs.delete(149)
  champ.teleport({ x: 0, y: 0 }, 20000)

  // Chain Crush Combo turns the figure golden for a while.
  champ.setState("idle", 900)
  champ.tintBody(900, { from: 10, until: 50, tint: [1, 1, 0.5] })
  assert.deepEqual([900, 920, 960].map(now => champ.quads(camera, () => 0, now)[0].color[2]), [1, 0.5, 1])

  // Casting Zen (401) enters ACTION.SKILL channeling pose, turns the figure into light for a second, and has no pose when it ends.
  champ.setState("idle", 1000)
  champ.cast(1000, 1200)
  champ.flashBody(1000)
  assert.equal(champ.action, "cast")
  const flashQuads = champ.quads(camera, () => 0, 1100)
  assert.equal(flashQuads[0].rect.idx, 0)
  const [red, , blue, seen] = flashQuads[0].color
  assert.ok(seen <= 0.06 && red * seen > 0.9 && blue < red, "added as light, a little yellow")
  assert.equal(champ.quads(camera, () => 0, 2300)[0].color[3], 1)
  champ.setState("idle", 2200)
  champ.skillMotion(2200, { skill: 401, duration: 560 })
  assert.equal(champ.action, "idle")
  // After Summon Spirit Sphere the fighting stance stays, without a punch.
  champ.skillMotion(2300, { skill: 261, duration: 560 })
  assert.equal(champ.action, "ready")

  // Shield draws behind on directions 2..5, and headgear renders Mid -> Top -> Bottom.
  assert.equal(layerOrder(2)[0], "shield")
  assert.equal(layerOrder(0).at(-1), "shield")
  const headIdx = layerOrder(0)
  assert.ok(headIdx.indexOf("headMid") < headIdx.indexOf("headTop"))
  assert.ok(headIdx.indexOf("headTop") < headIdx.indexOf("headBottom"))
})

test("STR layerState interpolates smoothly on fractional frames and stops finished layers cleanly", () => {
  const layer = {
    textures: ["a.bmp", "b.bmp"],
    keys: [
      { frame: 0, type: 0, position: [320, 320], xy: [0, 0, 0, 0, 0, 0, 0, 0], color: [255, 255, 255, 255], angle: 0, aniframe: 0, anitype: 0, delay: 0, srcBlend: 5, dstBlend: 2 },
      { frame: 0, type: 1, position: [10, 0], xy: [0, 0, 0, 0, 0, 0, 0, 0], color: [0, 0, 0, -25], angle: 10, aniframe: 0, anitype: 1, delay: 0, srcBlend: 5, dstBlend: 2 },
      { frame: 10, type: 0, position: [420, 320], xy: [0, 0, 0, 0, 0, 0, 0, 0], color: [255, 255, 255, 0], angle: 100, aniframe: 0, anitype: 0, delay: 0, srcBlend: 5, dstBlend: 2 },
    ],
  }
  const mid = layerState(layer, 2.5)
  assert.equal(mid.position[0], 345)
  assert.equal(mid.angle, 25)
  // After frame 10 (the last source key with no paired morph key), the layer stops rendering instead of freezing.
  assert.equal(layerState(layer, 12), undefined)
})

test("someone hiding or cloaked is invisible to others and faint only to themselves", () => {
  const monster = new Actor({ id: 9, kind: "monster", cell: { x: 1, y: 1 } })
  const me = new Actor({ id: 1, kind: "player", self: true, cell: { x: 2, y: 2 } })
  assert.equal(monster.opacity(0), 1)
  for (const option of [0x0002, 0x0004, 0x4000]) {
    monster.option = option
    me.option = option
    assert.equal(monster.concealed, true)
    assert.equal(monster.opacity(0), 0)
    assert.equal(me.opacity(0), 0.42)
  }
  monster.option = 0
  assert.equal(monster.concealed, false)
  monster.option = 0x400000 // Mado Gear
  assert.equal(monster.opacity(0), 1)
  monster.option = 0x0004
  monster.intravision = true
  assert.equal(monster.opacity(0), 1)
  monster.option = me.option = 0x0040
  assert.equal(monster.opacity(0), 0)
  assert.equal(me.opacity(0), 0)
})

test("performers loop the three playing frames and Sonic Blow restarts each swing", () => {
  const frames = Array.from({ length: 6 }, (_, i) => ({
    layers: [{ sprIndex: i, sprType: 0, x: 0, y: 0 }],
  }))
  const body = {
    act: { actions: Array.from({ length: 104 }, () => ({ frames, interval: 60 })), events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  }
  const actor = new Actor({ id: 1, kind: "player", cell: cell(1), sheets: { body } })
  const camera = new Camera()
  const frame = now => actor.quads(camera, () => 0, now)[0].rect.idx

  actor.startPerformance(0)
  assert.deepEqual([0, 250, 500, 750, 1750].map(frame), [1, 2, 3, 1, 2])
  actor.stopPerformance()
  assert.equal(actor.action, "idle")

  actor.attack(cell(2), 2000, 360, 136)
  assert.equal(frame(2330), 5)
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => frame(2360 + 180 * i)), Array(7).fill(0))
  assert.equal(frame(3590), 5)
  frame(3620)
  assert.equal(actor.action, "ready")
})

test("stride follows the entire route even when rendering skips corners or whole walk legs", () => {
  const actor = actorAt(0)
  actor.walk([{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 }], 0)
  actor.position(150)
  assert.equal(actor.walkDist, 1.5)
  const sampled = actor.walkDist
  actor.position(150)
  assert.equal(actor.walkDist, sampled, "labels and input do not add extra animation distance")
  actor.position(200)
  assert.equal(actor.walkDist, 2)
  actor.walk([{ x: 1, y: 2 }, { x: 2, y: 2 }], 200)
  actor.position(300)
  assert.equal(actor.walkDist, 3, "an entire leg between rendered frames still contributes its stride")
})

test("a player's head turns right or left while standing or sitting, as the original client shows head_dir", () => {
  const mkFrames = count => Array.from({ length: count }, (_, i) => ({
    layers: [{ x: 0, y: 0, sprIndex: i, sprType: 0 }],
    anchors: [{ x: 0, y: 0 }],
    eventId: -1,
  }))
  const makeSheet = actions => ({
    act: { actions, events: [] },
    frameRect: layer => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1, idx: layer.sprIndex }),
  })
  // Idle and sit keep three poses each: straight, right, left. An animated headgear packs 8 frames per pose.
  const body = makeSheet(Array.from({ length: 104 }, () => ({ frames: mkFrames(3), interval: 150 })))
  const head = makeSheet(Array.from({ length: 104 }, () => ({ frames: mkFrames(3), interval: 150 })))
  const animatedHat = makeSheet(Array.from({ length: 8 }, () => ({ frames: mkFrames(24), interval: 96 })))
  const camera = new Camera()
  camera.yaw = 0
  camera.update()
  const actor = new Actor({ id: 1, kind: "player", cell: { x: 0, y: 0 }, direction: 0, sheets: { body, head, headTop: animatedHat } })
  const idxOf = (quads, sheet) => quads.find(q => q.sheet === sheet).rect.idx
  actor.headDir = 2
  const left = actor.quads(camera, () => 0, 500)
  assert.equal(idxOf(left, body), 2)
  assert.equal(idxOf(left, head), 2)
  assert.equal(idxOf(left, animatedHat), 16 + Math.floor(500 / 96) % 8)
  actor.sitting = true
  actor.headDir = 1
  const sitting = actor.quads(camera, () => 0, 0)
  assert.equal(idxOf(sitting, body), 1)
  assert.equal(idxOf(sitting, head), 1)
  // A walk looks straight ahead again.
  actor.walk([{ x: 0, y: 0 }, { x: 1, y: 0 }], 0)
  assert.equal(actor.headDir, 0)
})

test("looking aside turns the head first and then the body, the way the original client does", () => {
  const actor = new Actor({ id: 1, kind: "player", cell: { x: 10, y: 10 } })
  const look = (x, y) => (actor.lookTowards({ x, y }, 0) ? [actor.direction, actor.headDir] : false)
  // Sprite directions run clockwise from 0, south; the head is 1 turned clockwise and 2 counter-clockwise.
  assert.deepEqual(look(5, 5), [0, 1], "south-west: the head alone")
  assert.deepEqual(look(5, 5), [1, 0], "again: the body, with the head straight")
  assert.deepEqual(look(10, 5), [1, 2], "back south: the head to the other side")
  assert.deepEqual(look(10, 5), [0, 0])
  // Farther round, the body turns until one eighth is left to the head.
  assert.deepEqual(look(5, 10), [1, 1], "west")
  assert.deepEqual(look(5, 10), [2, 0])
  assert.deepEqual(look(15, 5), [0, 2], "south-east, the short way round")
  assert.deepEqual(look(15, 5), [7, 0])
  assert.deepEqual(look(5, 15), [3, 0], "straight behind: the body alone")
  assert.equal(look(10, 10), false, "its own cell is no direction")
  actor.walk([{ x: 10, y: 10 }, { x: 11, y: 10 }], 0)
  assert.equal(look(5, 5), false, "a walk decides where it faces")
})

test("a garment's side follows the client's tables frame by frame, and the facing without them", () => {
  // Male Knight (7): standing facing 0, frames 0-2 listed (under); walking facing 2, frames 0 and 5-7 listed.
  const layers = { sizes: { 9: "small" }, borrows: { 4014: 7 }, under: { big: { male: { 7: { 0: 0b111, 10: [0, 5, 6, 7] } }, female: {} }, small: { male: {}, female: {} } } }
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 7, act: 0, frame: 1 }), false)
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 7, act: 0, frame: 3 }), true, "a frame not listed is on top")
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 7, act: 10, frame: 5 }), false)
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 7, act: 4, frame: 0 }), true, "an action not listed is on top")
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 4014, act: 0, frame: 0 }), false, "a job uses the lists of the job it borrows from")
  assert.equal(garmentOnTop(layers, { robe: 1, sex: "Male", job: 9, act: 0, frame: 0 }), true, "a job with no list is always on top")
  assert.equal(garmentOnTop(layers, { robe: 9, sex: "Male", job: 7, act: 0, frame: 0 }), true, "a small garment uses the small tables")
  assert.equal(garmentOnTop(undefined, { robe: 1, sex: "Male", job: 7, act: 0, frame: 0 }), undefined)
  assert.deepEqual(layerOrder(0, true).slice(-4), ["headBottom", "robe", "weapon", "shield"])
  assert.equal(layerOrder(0)[0], "robe", "without the tables, facing the camera puts the garment behind")
  assert.equal(layerOrder(4).at(-2), "robe", "and facing away puts it over the back")
})

test("headgear is ordered by the client's layer priority, larger in front and negative behind the body", () => {
  // Defaults and the order they give, the same as without a table.
  assert.deepEqual(layerOrder(0, false), ["robe", "body", "head", "headMid", "headTop", "headBottom", "weapon", "shield"])
  assert.deepEqual(layerOrder(4, true), ["shield", "body", "head", "headMid", "headTop", "headBottom", "robe", "weapon"])
  const table = { defaults: { headMid: 100, headTop: 200, headBottom: 300, robe: 400 }, items: { 2299: { d: 301 }, 2669: { d: 304, dir: { 0: -100 } }, 2803: { d: -300 }, 1812: { d: 404 } } }
  assert.equal(layerPriority(table, "headMid", 2299, 0), 301)
  assert.equal(layerPriority(table, "headTop", 2669, 0), -100, "a facing's own number wins")
  assert.equal(layerPriority(table, "headTop", 2669, 4), 304, "then the look's default")
  assert.equal(layerPriority(table, "headBottom", 9999, 0), 300, "then the slot's")
  assert.equal(layerPriority(table, "robe", 2299, 0), 400, "the garment takes the slot default, not a headgear look's number")
  // A middle headgear at 301 comes in front of a plain lower one (300).
  const front = layerOrder(0, false, lookPriority(table, { headMid: 2299, headBottom: 2396 }, 0))
  assert.ok(front.indexOf("headMid") > front.indexOf("headBottom"))
  // Negative numbers go behind the body, the more negative further back, after a garment drawn under the body.
  const back = layerOrder(0, false, lookPriority(table, { headTop: 2669, headBottom: 2803 }, 0))
  assert.deepEqual(back.slice(0, 5), ["robe", "headBottom", "headTop", "body", "head"])
  // 4xx comes in front of a garment drawn on top (400).
  const over = layerOrder(4, true, lookPriority(table, { headBottom: 1812, robe: 1 }, 4))
  assert.ok(over.indexOf("headBottom") > over.indexOf("robe"))
})

test("an effect gives a figure a colour that flickers or goes over to another, and then it has its own again", () => {
  const body = {
    act: { actions: Array.from({ length: 8 }, () => ({ frames: [{ layers: [{ x: 0, y: 0, sprIndex: 0, sprType: 0 }], anchors: [], eventId: -1 }], interval: 100 })), events: [] },
    frameRect: () => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1 }),
  }
  const camera = new Camera()
  camera.update()
  const actor = new Actor({ id: 1, kind: "player", cell: cell(0, 0), sheets: { body } })
  const at = ticks => actor.quads(camera, () => 0, 1000 + ticks * 1000 / 60 + 0.01)[0].color.slice(0, 3).map(value => Math.round(value * 255))
  const own = at(0)
  actor.colour({ color: [255, 0, 0], after: 500, lasts: 500, every: 2 }, 1000)
  assert.deepEqual([at(29), at(30), at(31), at(32), at(60)], [own, [own[0], 0, 0], own, [own[0], 0, 0], own])
  assert.equal(actor.tints.length, 0)
  actor.colour({ color: [255, 255, 255], to: [0, 0, 255], lasts: 1000 }, 1000)
  assert.deepEqual([at(0), at(30), at(60)], [own, [127, 127, 255], own])
})

test("a Soul Link gives a figure a bright edge for as long as it lasts", () => {
  const body = {
    act: { actions: Array.from({ length: 8 }, () => ({ frames: [{ layers: [{ x: 0, y: 0, sprIndex: 0, sprType: 0 }], anchors: [], eventId: -1 }], interval: 100 })), events: [] },
    frameRect: () => ({ width: 35, height: 35, u0: 0, v0: 0, u1: 1, v1: 1 }),
  }
  const camera = new Camera()
  camera.update()
  const actor = new Actor({ id: 1, kind: "player", cell: cell(0, 0), sheets: { body } })
  const drawn = () => actor.quads(camera, () => 0, 1000).length
  const plain = drawn()
  actor.buffs.add(149)
  assert.equal(drawn(), plain * 3)
  actor.buffs.delete(149)
  assert.equal(drawn(), plain)
})

test("a colour that stays is kept until it is taken away, and is there only once", () => {
  const actor = actorAt(1), tint = { color: [255, 255, 255], to: [255, 184, 184], lasts: 100, stays: true }
  actor.colour(tint, 0)
  actor.colour(tint, 50)
  actor.quads(new Camera(), () => 0, 90000)
  assert.equal(actor.tints.length, 1)
  actor.uncolour(tint)
  assert.equal(actor.tints.length, 0)
})
