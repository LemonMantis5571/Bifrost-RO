// The world's picture when the browser takes the graphics card away, when the tab is hidden, and when many
// different characters have been seen. The Scene is the real one; the browser is a counting stand-in.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Scene } from "../render/scene.mjs"
import { createCostumes } from "../render/costumes.mjs"
import { SpriteSheet } from "../render/sprites.mjs"

const noOp = () => {}
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

// A sprite of one 2x2 picture and an act file that shows it: the smallest files the game's formats allow.
const spr = Uint8Array.from([0x53, 0x50, 0, 2, 0, 0, 1, 0, 2, 0, 2, 0, ...new Array(16).fill(255), ...new Array(1024).fill(0)])
const act = Uint8Array.from([0x41, 0x43, 0, 2, 0, 0, ...new Array(10).fill(0)])

function world(t, { files = {} } = {}) {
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
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = noOp
  t.after(() => { for (const name of ["OffscreenCanvas", "document", "requestAnimationFrame", "cancelAnimationFrame"]) delete globalThis[name] })
  const textures = new Set()
  let programs = 0
  const gl = new Proxy({
    getShaderParameter: () => true, getProgramParameter: (_, flag) => flag === 1, LINK_STATUS: 1, ACTIVE_UNIFORMS: 2,
    createProgram: () => ({ id: ++programs }),
    createTexture: () => { const texture = {}; textures.add(texture); return texture },
    deleteTexture: texture => textures.delete(texture),
    isTexture: texture => textures.has(texture),
    isContextLost: () => false,
  }, { get: (target, key) => target[key] ?? noOp })
  const listeners = {}
  const asked = []
  const assets = {
    image: async () => ({ width: 1, height: 1, rgba: new Uint8Array(4) }),
    bytes: async path => { asked.push(path); return files[path] ?? (path.endsWith(".spr") ? spr : path.endsWith(".act") ? act : undefined) },
  }
  const locale = { weaponKind: () => 0, entity: job => ({ sprite: `monster${job}` }) }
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
  }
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
