// The world's picture when the browser takes the graphics card away, when the tab is hidden, and when many
// different characters have been seen. The Scene is the real one; the browser is a counting stand-in.
import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { lengths } from "../protocol.mjs"
import { EffectRenderer } from "../render/effects.mjs"
import { Scene } from "../render/scene.mjs"
import { createCostumes } from "../render/costumes.mjs"
import { Glow } from "../render/glow.mjs"
import { SpriteSheet } from "../render/sprites.mjs"
import { WorldMesh } from "../render/terrain.mjs"
import { unitEffects } from "../skill-effects.mjs"

const noOp = () => {}
// What loads needs several turns of the event loop, and on a busy computer one turn can take longer than any fixed
// wait: so it is given the turns, not the time.
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await new Promise(resolve => setTimeout(resolve, 2))
}

// A sprite of one 2x2 picture and an act file that shows it: the smallest files the game's formats allow.
const spr = Uint8Array.from([0x53, 0x50, 0, 2, 0, 0, 1, 0, 2, 0, 2, 0, ...new Array(16).fill(255), ...new Array(1024).fill(0)])
const act = Uint8Array.from([0x41, 0x43, 0, 2, 0, 0, ...new Array(10).fill(0)])

// The files of a map of 8 by 8 cells that is flat, `height` world units up, with one house on it, and of the house: the
// layouts are those of client/formats/.
const int = (...values) => [...new Uint8Array(Int32Array.of(...values).buffer)]
const float = (...values) => [...new Uint8Array(Float32Array.of(...values).buffer)]
const text = (value, width) => Array.from({ length: width }, (_, index) => value.charCodeAt(index) || 0)
const times = (count, bytes) => Array.from({ length: count }, () => bytes).flat()
const land = (name, height, model = "house.rsm") => ({
  [`data/${name}.gat`]: Uint8Array.from([...text("GRAT", 4), 1, 2, ...int(8, 8), ...times(64, [...times(4, float(-5 * height)), ...int(0)])]),
  [`data/${name}.gnd`]: Uint8Array.from([
    ...text("GRGN", 4), 1, 7, ...int(4, 4), ...float(10), ...int(1, 80), ...text("floor.bmp", 80), ...int(0, 8, 8, 1),
    ...int(1), ...float(0, 1, 0, 1, 0, 0, 1, 1), 0, 0, 0, 0, 255, 255, 255, 255,
    ...times(16, [...times(4, float(-5 * height)), ...int(0, -1, -1)]),
  ]),
  [`data/${name}.rsw`]: Uint8Array.from([
    ...text("GRSW", 4), 2, 1, ...text("", 160), ...float(500), ...int(0), ...float(1, 2, 50), ...int(3), ...int(45, 45),
    ...float(1, 1, 1, 0.3, 0.3, 0.3, 1), ...int(-500, 500, -500, 500),
    ...int(1), ...int(1), ...text("house", 40), ...int(0), ...float(1), ...int(0), ...text(model, 80), ...text("", 80),
    ...float(0, 0, 0, 0, 0, 0, 1, 1, 1),
  ]),
})
const house = Uint8Array.from([
  ...text("GRSM", 4), 1, 4, ...int(0, 1), 255, ...text("", 16), ...int(1), ...text("wall.bmp", 40), ...text("main", 40), ...int(1),
  ...text("main", 40), ...text("", 40), ...int(1, 0), ...float(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1),
  ...int(3), ...float(0, 0, 0, 5, 0, 0, 5, -5, 0), ...int(3), ...times(3, [...int(-1), ...float(0, 0)]),
  ...int(1), 0, 0, 1, 0, 2, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0, 0, ...int(0, 0), ...int(0, 0, 0),
])
const [trapUnit, { model: trapModel }] = Object.entries(unitEffects).find(([, look]) => look.model)
const fireWall = 0x7f

// `files` are what the install has besides the sprites, each its bytes or a function that gives them.
function world(t, { files = {}, image = async () => ({ width: 1, height: 1, rgba: new Uint8Array(4) }) } = {}) {
  const gradient = { addColorStop: noOp }
  const context = new Proxy({
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    getImageData: () => ({ data: new Uint8Array(4) }),
  }, { get: (target, key) => target[key] ?? noOp })
  globalThis.OffscreenCanvas = class {
    getContext() { return context }
  }
  const element = () => ({ style: { setProperty: noOp }, dataset: {}, classList: { toggle: noOp }, append: noOp, prepend: noOp, insertBefore: noOp, setAttribute: noOp, addEventListener: noOp, remove: noOp, querySelector: () => undefined })
  globalThis.document = { hidden: false, createElement: element }
  let next
  globalThis.requestAnimationFrame = run => { next = run; return 1 }
  globalThis.cancelAnimationFrame = noOp
  globalThis.window = { devicePixelRatio: 1 }
  t.after(() => { for (const name of ["OffscreenCanvas", "document", "window", "requestAnimationFrame", "cancelAnimationFrame"]) delete globalThis[name] })
  const textures = new Set()
  let programs = 0, uploads = 0
  const gl = new Proxy({
    getShaderParameter: () => true, getProgramParameter: (_, flag) => flag === 1, LINK_STATUS: 1, ACTIVE_UNIFORMS: 2,
    createProgram: () => ({ id: ++programs }),
    createTexture: () => { const texture = {}; textures.add(texture); return texture },
    deleteTexture: texture => textures.delete(texture),
    isTexture: texture => textures.has(texture),
    isContextLost: () => false,
    bufferSubData: () => { uploads++ },
  }, { get: (target, key) => target[key] ?? noOp })
  const listeners = {}
  const asked = []
  const assets = {
    image: path => { asked.push(path); return image(path) },
    bytes: async path => {
      asked.push(path)
      const file = files[path]
      return (typeof file === "function" ? file() : file) ?? (path.endsWith(".spr") ? spr : path.endsWith(".act") ? act : undefined)
    },
  }
  const locale = {
    weaponKind: () => 0, entity: job => ({ sprite: `monster${job}` }), job: () => undefined, prepareItems: async () => {},
    equipmentSprites: () => ({}), item: () => ({}), skill: () => undefined,
  }
  const canvas = { getContext: () => gl, addEventListener: (type, run) => { listeners[type] = run } }
  const scene = new Scene(canvas, assets, locale, element())
  scene.map = "field"
  scene.selfId = 1
  scene.camera.update(0)
  return {
    scene, gl, textures, asked, programs: () => programs,
    arrive: (id, job = id) => scene.handle({ type: "entity", id, kind: 5, job, name: "", from: { x: id, y: 1 }, to: { x: id, y: 1 }, speed: 200 }),
    lose() {
      let kept = false
      textures.clear()
      listeners.webglcontextlost({ preventDefault: () => { kept = true } })
      return kept
    },
    restore: () => listeners.webglcontextrestored(),
    async enter(map) {
      await scene.enter({ map, position: { x: 1, y: 1 }, character: { id: 1, name: "A", sex: "Male", job: 0 }, accountId: 1 })
      await scene.modelsReady
      await settle()
    },
    // How often anything was sent to the graphics card in one frame.
    frame(now) {
      const before = uploads
      next(now)
      return uploads - before
    },
  }
}

test("an ailment told while the map is still being read is on the character once it stands there", async t => {
  const { scene, enter } = world(t, { files: { ...land("isle", 1), ...land("town", 1), "data/model/house.rsm": house } })
  const pictures = () => scene.effects.playing.filter(effect => !effect.done).map(effect => effect.name)
  const first = enter("isle")
  scene.handle({ type: "stateChange", id: 1, opt1: 0, opt2: 0x0012, option: 0 })
  assert.equal(scene.actors.get(1), undefined, "the character is not there yet")
  await first
  assert.equal(scene.actors.get(1).opt2, 0x0012, "blind and cursed")
  assert.ok(pictures().includes("status:status-curse"))
  await enter("town")
  assert.equal(scene.actors.get(1).opt2, 0, "the server said nothing of it on the next map")
  assert.ok(!pictures().includes("status:status-curse"))
})

test("what a status does to the character's look goes along to the next map, until it ends or the game is left", async t => {
  const { scene, enter } = world(t, { files: { ...land("isle", 1), ...land("town", 1), "data/model/house.rsm": house } })
  const status = (number, on) => scene.handle({ type: "statusEffect", id: 1, status: number, on, value: 0 })
  const buffs = () => [...scene.actors.get(1).buffs]
  await enter("isle")
  status(34, true) // EFST_ILLUSION
  status(86, true) // EFST_EXPLOSIONSPIRITS
  const travel = enter("town")
  status(34, false)
  status(31, true) // EFST_ENERGYCOAT
  await travel
  assert.deepEqual(buffs(), [86, 31], "one that ended on the way is gone, one that began on it is there")
  status(86, false)
  assert.deepEqual(buffs(), [31])
  scene.leave()
  await enter("isle")
  assert.deepEqual(buffs(), [], "another character has none of them")
})

test("the weather that the server tells while the map is still being read is there once the map is", async t => {
  const { scene, enter } = world(t, { files: { ...land("isle", 1), "data/model/house.rsm": house } })
  const entered = enter("isle")
  scene.handle({ type: "specialEffect", id: 1, effect: 162 })
  scene.handle({ type: "specialEffect", id: 1, effect: 515 })
  assert.deepEqual(scene.weather.kinds, [])
  await entered
  assert.deepEqual(scene.weather.kinds, ["snow"])
  const fog = () => scene.playedEffects.quads(scene.camera, performance.now() + 500).length
  assert.ok(fog() > 0)
  await enter("isle")
  assert.deepEqual([scene.weather.kinds, fog()], [[], 0], "the next map has none, unless the server says so")
})

// The world's batches as they are now, with the height of the lowest corner of each.
function batches(t) {
  const standing = new Map()
  const { addBatch, removeBatch } = WorldMesh.prototype
  t.mock.method(WorldMesh.prototype, "addBatch", function (group, ...rest) {
    const batch = addBatch.call(this, group, ...rest)
    standing.set(batch, Math.min(...group.positions.filter((_, index) => index % 3 === 1)))
    return batch
  })
  t.mock.method(WorldMesh.prototype, "removeBatch", function (batch) {
    standing.delete(batch)
    return removeBatch.call(this, batch)
  })
  return standing
}

test("a graphics card that was taken away and given back gets its shaders and sprites again", async t => {
  const { scene, textures, programs, arrive, lose, restore } = world(t)
  const told = []
  scene.onGraphics = here => told.push(here)
  arrive(10)
  await settle()
  const { body } = scene.actors.get(10).sheets
  assert.ok(textures.has(body.texture))
  // A warp portal's pictures come from the install when the first one is seen.
  scene.effects.portal(() => [0, 0, 0], { start: 0 })
  const portal = async () => {
    scene.effects.portalQuads(scene.camera, 5000)
    await settle()
    return scene.effects.portalQuads(scene.camera, 5000)
  }
  const pictures = new Set((await portal()).map(quad => quad.texture))
  assert.ok(pictures.size > 0 && !pictures.has(scene.effects.swirl), "drawn with the install's pictures")
  scene.setDisplay({ ...scene.display, sharp: false, effects: "minimal" })
  const [drawn, made] = [scene.sprites, programs()]
  assert.equal(lose(), true, "the browser is told that the page wants it back")
  assert.equal(scene.frame, undefined)
  scene.start()
  assert.equal(scene.frame, undefined, "nothing is drawn while it is away")
  // Someone who arrives meanwhile is drawn once it is back.
  arrive(11)
  await settle()
  restore()
  assert.equal(body.frameRect({ sprType: 1, sprIndex: 0 }).u0, undefined, "nothing is drawn from a sheet without its texture")
  await settle()
  assert.deepEqual(told, [false, true])
  assert.equal(programs(), made * 2, "every shader is there again")
  assert.notEqual(scene.sprites, drawn)
  assert.deepEqual([scene.sprites.sharp, scene.effects.renderer.sharp, scene.weather.enabled], [false, false, false], "the player's choices stay")
  for (const id of [10, 11]) {
    const { sheets } = scene.actors.get(id)
    assert.ok(textures.has(sheets.body.texture))
    assert.equal(sheets.body.frameRect({ sprType: 1, sprIndex: 0 }).u0 >= 0, true)
  }
  assert.equal(scene.actors.get(10).sheets.body, body, "in the sheet they already wear")
  assert.ok(textures.has(scene.effects.glow))
  for (const { texture } of await portal()) assert.ok(textures.has(texture) && !pictures.has(texture), "portals too")
})

test("a map asked for while the graphics card is away is entered once it is back, unless the game was left", async t => {
  const { scene, asked, lose, restore } = world(t)
  const go = map => scene.enter({ map, position: { x: 1, y: 1 }, character: { name: "A" }, accountId: 1 })
  lose()
  let ended
  const entered = go("town").catch(error => { ended = error.message })
  await settle()
  assert.equal(ended, undefined, "it waits: a player is not signed out for it")
  assert.ok(!asked.includes("data/town.gnd"))
  restore()
  await entered
  assert.match(ended, /town is missing/, "it is read now (this stand-in has no maps)")

  lose()
  const left = go("other")
  scene.leave()
  restore()
  await left
  assert.ok(!asked.includes("data/other.gnd"))
  assert.equal(scene.map, undefined)
})

test("costume sheets are built again on a graphics card that came back", async () => {
  const live = new Set()
  const gl = new Proxy({
    createTexture: () => { const texture = {}; live.add(texture); return texture },
    deleteTexture: texture => live.delete(texture), isTexture: texture => live.has(texture), getExtension: () => null,
  }, { get: (target, key) => target[key] ?? noOp })
  const pack = { id: "hat", layers: [{ slot: "head", image: "hat", frames: 1, directions: 1 }] }
  const pixels = { indexedCount: 1, frames: [{ width: 1, height: 1, rgba: new Uint8Array(4) }] }
  const costumes = createCostumes(gl, { request: async () => ({ version: 1, worn: { 7: "hat" }, packs: [pack] }) }, "invite",
    async () => Object.assign(new SpriteSheet(gl, pixels), { spr: pixels }))
  await costumes.sync()
  const { layers: [layer] } = await costumes.preview("hat")
  live.clear()
  costumes.restore()
  await settle()
  assert.ok(live.has(layer.sheet.texture))
})

test("a hidden tab does not save up numbers, effects and blows for the player's return", t => {
  const { scene, arrive } = world(t)
  arrive(10)
  arrive(11)
  const pictures = { digits: [], words: [], lucky: { frames: [], interval: 1 } }
  scene.damage.pictures = pictures
  document.hidden = true
  const blow = now => scene.handle({ type: "attack", source: 10, target: 11, skill: 0, damage: 50, hits: 2, attackMotion: 300, damageMotion: 300 }, now)
  for (let now = 1000; now < 600000; now += 250) {
    blow(now)
    scene.effects.play("hit", () => [0, 0, 0], { start: now })
    scene.effects.castCircle(() => [0, 0, 0], 500, "neutral", { start: now })
  }
  assert.deepEqual([scene.damage.shown.length, scene.floaters.length], [0, 0])
  assert.ok(scene.later.length < 20, `${scene.later.length} blows still to land`)
  const circles = scene.effects.playing.filter(effect => effect.kind === "circle").length
  assert.ok(circles < 20, `${circles} circles still to be drawn`)

  // What changes the page and not only the picture is done however late it is: the bar over a caster goes.
  let gone = 0
  scene.later = [{ at: 600000, run: () => gone++, always: true }, { at: 600000, run: () => assert.fail("a sound of long ago") }]
  blow(900000)
  assert.equal(gone, 1)
})

test("sprites nobody on screen wears are let go, and loaded again for the next one who does", async t => {
  const { scene, textures, asked, arrive } = world(t)
  let now = 1000
  t.mock.method(performance, "now", () => now)
  arrive(10)
  arrive(11)
  await settle()
  const [kept, dropped] = [10, 11].map(id => scene.actors.get(id).sheets.body)
  scene.actors.delete(11)
  now += 60000
  // The smoothing chosen anew packs the sheets in use again, and only those.
  scene.setDisplay({ ...scene.display, smooth: 2 })
  await settle()
  assert.ok(textures.has(kept.texture))
  assert.equal(kept.smooth, 2)
  assert.equal(dropped.texture, undefined)
  asked.length = 0
  arrive(12, 11)
  await settle()
  assert.ok(asked.includes("data/sprite/monster11.spr"))
  assert.ok(textures.has(scene.actors.get(12).sheets.body.texture))
})

const settled = () => new Promise(resolve => setImmediate(resolve))
const unit = (id, kind) => ({ type: "skillUnit", id, unit: Number(kind), x: 3, y: 3, visible: true, creator: 5 })

test("what the server tells of before the new map's ground is read stands on that ground", async t => {
  let read
  const hill = land("hill", 10)
  const ground = hill["data/hill.gat"]
  hill["data/hill.gat"] = () => new Promise(resolve => { read = () => resolve(ground) })
  // The fire's own file is still on its way: here only the place where it burns matters.
  hill[`data/texture/effect/${unitEffects[fireWall].loop}.str`] = () => new Promise(noOp)
  const { scene, arrive, enter } = world(t, { files: { ...land("plain", 2), ...hill, "data/model/house.rsm": house, [`data/model/${trapModel}`]: house } })
  await enter("plain")
  const standing = batches(t)
  const entered = enter("hill")
  await settled()
  scene.handle(unit(20, fireWall))
  scene.handle(unit(21, trapUnit))
  arrive(5)
  scene.handle({ type: "cast", source: 5, target: 0, skill: 89, x: 3, y: 3, duration: 60000, element: 0 })
  await settled()
  scene.effects.quads(scene.camera, performance.now()) // the picture goes on meanwhile
  read()
  await entered
  scene.handle(unit(22, trapUnit))
  await settle()
  assert.equal(scene.heightAt(3, 3), 10)
  for (const effect of scene.effects.playing) assert.ok(Math.abs(effect.at()[1] - 10) < 0.2, `${effect.kind} at ${effect.at()[1]}`)
  assert.ok(["str", "target"].every(kind => scene.effects.playing.some(effect => effect.kind === kind)))
  const [early, late] = [...scene.skillModels].map(({ batches: [entry] }) => standing.get(entry.batch))
  assert.equal(early, late, "a trap that was there first stands where a later one does")
  assert.ok(Math.abs(early - 10) < 1, `the trap stands at ${early}`)
})

test("a Rogue's Graffiti lies on the ground as it was written, and is gone with its skill", async t => {
  const { scene, textures, enter } = world(t, { files: land("plain", 2) })
  await enter("plain")
  await settle()
  const before = textures.size
  // ZC_SKILL_ENTRY2 as clif_graffiti fills it in.
  const bytes = new Uint8Array(97), data = new DataView(bytes.buffer)
  data.setUint16(0, 0x01c9, true)
  data.setUint32(2, 30, true)
  data.setUint32(6, 5, true)
  data.setUint16(10, 3, true)
  data.setUint16(12, 2, true)
  bytes.set([0xb0, 1, 1], 14)
  bytes.set(text("I was here", 80), 17)
  const event = decodeMapPacket(0x01c9, bytes)
  assert.deepEqual(event, { type: "skillUnit", id: 30, creator: 5, x: 3, y: 2, unit: 0xb0, visible: true, text: "I was here" })
  assert.equal(lengths.map.get(0x01c9), 97)

  const painted = []
  globalThis.OffscreenCanvas.prototype.getContext = () => ({
    measureText: words => ({ width: words.length * 20 }), strokeText: noOp, fillText: words => painted.push(words),
    getImageData: (_x, _y, width, height) => ({ data: new Uint8Array(width * height * 4) }),
  })
  scene.handle(event)
  scene.handle(event) // coming back into sight
  assert.deepEqual(painted, ["I was here"])
  assert.equal(textures.size, before + 1)
  const quads = scene.effects.quads(scene.camera, performance.now())
  const xs = quads.flatMap(quad => [0, 3, 6, 9].map(at => quad.corners[at]))
  const zs = quads.flatMap(quad => [2, 5, 8, 11].map(at => quad.corners[at]))
  assert.ok(quads.length > 1, "in pieces, each at its own height")
  assert.ok(quads.every(quad => Math.abs(quad.corners[1] - 2) < 0.1))
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 3.5) < 1e-6, "its middle is the middle of the cell")
  assert.ok(Math.abs((Math.min(...zs) + Math.max(...zs)) / 2 + 2.5) < 1e-6)
  assert.deepEqual([quads[0].uvs[0], quads.at(-1).uvs[2]], [0, 1], "the words read from west to east")
  scene.handle({ type: "skillUnitGone", id: 30 })
  assert.equal(scene.effects.quads(scene.camera, performance.now()).length, 0)
  assert.equal(textures.size, before)
})

test("players of level 99 have the blue aura, unless they hide or have fallen; nobody else does", async t => {
  const { scene, enter } = world(t, { files: land("plain", 2) })
  await enter("plain")
  const arrive = (id, kind, level) => scene.handle({ type: "entity", id, kind, job: kind ? 1002 : 7, name: "", level, from: { x: id, y: 2 }, to: { x: id, y: 2 }, speed: 150 })
  const lit = () => scene.auraFeet(performance.now()).length
  arrive(5, 0, 98)
  arrive(6, 5, 99)
  assert.equal(lit(), 0)
  arrive(7, 0, 99)
  assert.equal(lit(), 1)
  scene.handle({ type: "levelUp", id: 5, job: true })
  assert.equal(lit(), 1)
  scene.handle({ type: "levelUp", id: 5, job: false })
  assert.equal(lit(), 2, "someone who reaches it in sight")
  scene.selfLevel = 99
  assert.equal(lit(), 3)
  scene.actors.get(7).dead = true
  scene.actors.get(5).option = 4 // OPTION_CLOAK
  assert.equal(lit(), 1)

  const feet = scene.auraFeet(performance.now())
  scene.effects.levelAuraQuads(feet, scene.camera, 1000) // asks for the pictures
  await settle()
  const quads = scene.effects.levelAuraQuads(feet, scene.camera, 1000)
  assert.ok(quads.length > 20, "the star, the flames and the rising lights")
  assert.ok(quads.every(quad => quad.corners.every(Number.isFinite)))
  assert.equal(scene.effects.levelAuraQuads(feet, scene.camera, 1000, { simple: true }).length, 1, "/aura leaves the star")
  assert.deepEqual(scene.effects.levelAuraQuads([[1000, 0, 1000]], scene.camera, 1000), [], "nothing is drawn far out of sight")
})

test("choosing sharper textures while the map loads leaves nothing drawn with a texture that is gone", async t => {
  const waiting = []
  let slow = false
  const image = async () => {
    if (slow) await new Promise(resolve => waiting.push(resolve))
    return { width: 1, height: 1, rgba: new Uint8Array(4) }
  }
  const { scene, textures, enter } = world(t, { image, files: { ...land("town", 2), "data/model/house.rsm": house, [`data/model/${trapModel}`]: house } })
  const standing = batches(t)
  const arrived = async () => {
    do {
      waiting.splice(0).forEach(resolve => resolve())
      await settle()
    } while (waiting.length)
  }
  const sharper = () => scene.setDisplay({ ...scene.display, hd: !scene.display.hd })
  slow = true
  const entered = enter("town")
  await settle()
  waiting.splice(0).forEach(resolve => resolve()) // the ground's
  await settle()
  assert.equal(waiting.length, 1, "the house waits for its wall")
  sharper()
  await arrived()
  await entered
  assert.equal(standing.size, 2, "the ground and the house")
  for (const { texture } of standing.keys()) assert.ok(textures.has(texture))

  // A trap that already stands follows the choice too.
  scene.handle(unit(21, trapUnit))
  await arrived()
  assert.equal(standing.size, 3)
  sharper()
  await arrived()
  for (const { texture } of standing.keys()) assert.ok(textures.has(texture))
  scene.handle({ type: "skillUnitGone", id: 21 })
  assert.equal(standing.size, 2)
  assert.equal(scene.worldTextures.size, 2)
})

test("a model that failed to arrive is asked for again on the next map, one the install lacks is not", async t => {
  let failing = true
  const wanted = "data/model/house.rsm", missing = "data/model/lost.rsm"
  const { asked, enter } = world(t, { files: { ...land("one", 2), ...land("two", 2, "lost.rsm"), [wanted]: () => { if (failing) throw new Error("Could not load (502)."); return house } } })
  t.mock.method(console, "warn", noOp)
  const standing = batches(t)
  await enter("one")
  await enter("two")
  assert.equal(standing.size, 2, "two grounds, no house")
  failing = false
  await enter("one")
  await enter("two")
  assert.equal(asked.filter(path => path === wanted).length, 2)
  assert.equal(asked.filter(path => path === missing).length, 1)
  assert.equal(standing.size, 5, "two grounds more, and the house")
})

test("an effect's pictures that failed to arrive are asked for again after ten seconds, not in every frame", async t => {
  const files = { "data/texture/effect/broken.str": () => { throw new Error("Could not load (502).") } }
  let failing = true
  const image = async path => {
    if (path.endsWith("pok1.tga")) return undefined
    if (failing) throw new Error("Could not load (502).")
    return { width: 1, height: 1, rgba: new Uint8Array(4) }
  }
  const { scene, asked } = world(t, { files, image })
  t.mock.method(console, "warn", noOp)
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { effects } = scene
  effects.portal(() => [0, 0, 0], { start: 0 })
  const count = name => asked.filter(path => path.endsWith(name)).length
  const frames = async () => {
    for (let index = 0; index < 50; index++) {
      effects.play("broken", () => [0, 0, 0], { start: 0 })
      effects.portalQuads(scene.camera, 5000)
      await settled()
    }
  }
  await frames()
  assert.deepEqual(["ring_blue.tga", "pok1.tga", "broken.str"].map(count), [1, 1, 1])
  failing = false
  t.mock.timers.tick(10000)
  await frames()
  assert.deepEqual(["ring_blue.tga", "pok1.tga", "broken.str"].map(count), [2, 1, 2], "what the install lacks is not asked for again")
  assert.ok(effects.portalQuads(scene.camera, 5000).some(quad => ![effects.swirl, effects.glow].includes(quad.texture)))
})

test("a crowd goes to the graphics card in one piece, and only those who walk get their shadow laid again", async t => {
  const { scene, arrive, enter, frame } = world(t, { files: { ...land("plain", 2), "data/model/house.rsm": house } })
  let now = 1000
  t.mock.method(performance, "now", () => now)
  await enter("plain")
  scene.start()
  const laid = t.mock.method(scene.effects, "shadowQuads")
  const drawn = () => { laid.mock.resetCalls(); return frame(now += 16) }
  arrive(2)
  await settle()
  drawn()
  const alone = drawn()
  for (const id of [3, 4, 5, 6]) arrive(id)
  await settle()
  drawn()
  assert.equal(drawn(), alone, "five kinds of monster take no more uploads than one")
  assert.equal(laid.mock.callCount(), 0, "nobody moved")
  scene.handle({ type: "walk", id: 4, from: { x: 4, y: 1 }, position: { x: 4, y: 6 } }, now)
  now += 50
  drawn()
  assert.equal(laid.mock.callCount(), 1)
})

test("the world's shader is made once for all maps, and what models have no use for is not sent", async t => {
  const { scene, gl, programs, enter, lose, restore } = world(t, { files: { ...land("one", 2), ...land("two", 2), "data/model/house.rsm": house } })
  await enter("one")
  const made = programs()
  await enter("two")
  assert.equal(programs(), made)
  let buffers = 0
  gl.createBuffer = () => { buffers++; return {} }
  const group = { positions: new Float32Array(9), normals: new Float32Array(9), uvs: new Float32Array(6) }
  scene.world.addBatch(group)
  assert.equal(buffers, 3)
  scene.world.addBatch({ ...group, lightUvs: new Float32Array(6), colors: new Float32Array(12) })
  assert.equal(buffers, 8)
  // A graphics card that came back has none of the shaders.
  lose()
  restore()
  await settle()
  assert.equal(programs(), made * 2)
})

test("the glow of an effect lights dark ground up and never burns light ground out", () => {
  let blend, painted
  const names = { ONE: "one", ZERO: "zero", ONE_MINUS_DST_COLOR: "room" }
  const gl = new Proxy({
    ...names, getShaderParameter: () => true, getProgramParameter: (_, flag) => flag === 1, LINK_STATUS: 1, ACTIVE_UNIFORMS: 2,
    FRAMEBUFFER: "framebuffer", checkFramebufferStatus: () => "whole", FRAMEBUFFER_COMPLETE: "whole",
    createProgram: () => ({}), createTexture: () => ({}), createFramebuffer: () => ({}), createVertexArray: () => ({}),
    blendFunc: (source, target) => { blend = [source, target] },
    // The last piece drawn is the glow over the picture itself.
    drawArrays: () => { painted = blend },
  }, { get: (target, key) => target[key] ?? noOp })
  const glow = new Glow(gl)
  glow.begin(64, 64)
  glow.end()
  const factor = (name, picture) => ({ one: 1, zero: 0, room: 1 - picture })[name]
  const shown = (picture, light) => light * factor(painted[0], picture) + picture * factor(painted[1], picture)
  assert.ok(shown(0.15, 0.3) > 0.4, "a dark floor takes nearly all of it")
  assert.ok(shown(0.85, 0.3) < 0.9, "sand in daylight only a little")
  assert.ok(shown(0.95, 1) <= 1)
})

test("specks of one picture are drawn in one call however each is coloured, and a crisp one apart", () => {
  const calls = []
  let sent
  const gl = new Proxy({
    getShaderParameter: () => true, getProgramParameter: (_, flag) => flag === 1, LINK_STATUS: 1, ACTIVE_UNIFORMS: 2,
    bufferSubData: (target, at, data, from, length) => { sent = data.slice(from, from + length) },
    drawArrays: (mode, first, count) => calls.push([first, count]),
  }, { get: (target, key) => target[key] ?? noOp })
  const speck = (color, more = {}) => ({ texture: "speck", corners: new Array(12).fill(0), anchor: [0, 0, 0], flat: true, blend: [5, 2], color, ...more })
  const camera = { viewProjection: [], eye: [0, 1, 0], target: [0, 0, 0] }
  new EffectRenderer(gl).draw(camera, [speck([1, 0, 0, 1]), speck([0, 1, 0, 0.5]), speck([0, 0, 1, 1], { sharp: true })])
  assert.deepEqual(calls, [[0, 12], [12, 6]])
  // Nine numbers a corner, the colour last, and six corners a speck.
  assert.deepEqual([...sent.subarray(5, 9)], [1, 0, 0, 1])
  assert.deepEqual([...sent.subarray(54 + 5, 54 + 9)], [0, 1, 0, 0.5])
})

test("a monster that changes its shape keeps the new one, however late the first arrives", async t => {
  let read
  const { scene, arrive } = world(t, { files: { "data/sprite/monster10.spr": () => new Promise(resolve => { read = () => resolve(spr) }) } })
  arrive(10)
  await settle()
  scene.handle({ type: "spriteChange", id: 10, kind: 0, job: 11, value: 11 })
  await settle()
  const { body } = scene.actors.get(10).sheets
  assert.ok(body)
  read()
  await settle()
  assert.equal(scene.actors.get(10).sheets.body, body)
})

test("a cast ends with the one who casts and with the map", async t => {
  const { scene, arrive, enter } = world(t, { files: { ...land("one", 2), "data/model/house.rsm": house } })
  for (const id of [10, 11]) {
    arrive(id)
    scene.handle({ type: "cast", source: id, target: 1, skill: 19, duration: 60000, element: 3 })
  }
  assert.equal(scene.casts.size, 2)
  scene.handle({ type: "vanish", id: 10, reason: 0 })
  assert.deepEqual([...scene.casts.keys()], [11])
  await enter("one")
  assert.equal(scene.casts.size, 0)
})
