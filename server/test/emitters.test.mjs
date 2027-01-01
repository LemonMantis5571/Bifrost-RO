// What the emitters of a map give off (server/locale/emitters.mjs), read from scripts written by hand in the shape of the
// install's effecttool files, and from a real install when BIFROST_GAME_ASSETS points at one.
import assert from "node:assert/strict"
import { test } from "node:test"
import { openAssets } from "../assets.mjs"
import { buildEmitters } from "../locale/emitters.mjs"

const folder = "data/luafiles514/lua files/effecttool/"
const emitter = (texture, more = "") => `{ ["dir1"] = { -3, -1, -3 }, ["dir2"] = { 5, 0, 5 }, ["gravity"] = { 0.7, -1, 0.7 }, ["pos"] = { 1, 2, 3 },
  ["radius"] = { 0, 0, 0 }, ["color"] = { 60, 45, 30, 50 }, ["rate"] = { 2, 15 }, ["size"] = { 15, 20 }, ["life"] = { 2, 20 },
  ["texture"] = [[${texture}]], ["speed"] = { 9 }, ["srcmode"] = { 10 }, ["destmode"] = { 7 }, ["maxcount"] = { 30 }, ["zenable"] = { 1 }${more} }`

// The tables of `files`, a script for each map, in an install that has these pictures.
async function built(files, pictures = ["smoke2.bmp", "effect/smoke1.bmp"]) {
  const known = new Set([...Object.keys(files).map(map => `${folder}${map}.lub`), ...pictures.map(name => `data/texture/${name}`)])
  const logged = []
  const maps = await buildEmitters({ read: async name => Buffer.from(files[name.slice(folder.length, -4)]), known, log: line => logged.push(line) })
  return { maps, logged }
}

test("emitters that are alike share a style, and those without a picture give off nothing", async () => {
  const { maps } = await built({ morocc: `_morocc_emitterInfo = { [0] = ${emitter("smoke2.bmp")}, [1] = ${emitter("effect\\nowhere.bmp")}, [2] = ${emitter("smoke2.bmp")}, [3] = ${emitter("EFFECT\\\\Smoke1.BMP")} }` })
  const { styles, emitters } = maps.morocc
  assert.deepEqual(emitters, [0, null, 0, 1])
  assert.deepEqual(styles.map(({ picture }) => picture), ["/smoke2.bmp", "smoke1.bmp"])
  assert.deepEqual(styles[0], {
    picture: "/smoke2.bmp", blend: [10, 2], color: [60, 45, 30], most: 30, rate: [2, 15], life: [2, 20], size: [15, 20], spread: [0, 0, 0],
    from: [-3, -1, -3], to: [5, 0, 5], pull: [0.7, -1, 0.7], speed: 9,
  })
})

test("a picture can have another shape and be turned", async () => {
  const more = ', ["scale"] = { 2, 1 }, ["billboard_off"] = { 1 }, ["rotate_angle"] = { 0, -60, 0 }'
  const { maps } = await built({ ra_temple: `_ra_temple_emitterInfo = { [0] = ${emitter("smoke2.bmp", more)}, [1] = ${emitter("smoke2.bmp", ', ["billboard_off"] = { 0 }, ["rotate_angle"] = { 9, 9, 9 }')} }` })
  const [turned, facing] = maps.ra_temple.styles
  assert.deepEqual([turned.shape, turned.turn], [[2, 1], [0, -60, 0]])
  assert.ok(!("shape" in facing) && !("turn" in facing))
})

test("a map's winds are told apart from its emitters", async () => {
  const wind = `{ ["pos"] = { 1, 2, 3 }, ["particleNum"] = 7, ["color"] = { 200, 40, 50, 60 }, ["radius"] = 0, ["thickness"] = 4, ["height"] = 2, ["speed"] = 4,
    ["fullAngle"] = 200, ["rotateVector"] = { 10, 20 }, ["srcMode"] = 5, ["destMode"] = 7, ["texture"] = [[effect\\smoke1.bmp]] }`
  const { maps } = await built({ ra_temple: `_ra_temple_windEffectInfo = { [0] = ${wind} }` })
  assert.deepEqual(maps.ra_temple, {
    styles: [], emitters: [],
    winds: [{ picture: "smoke1.bmp", blend: [5, 2], color: [40, 50, 60], most: 200, rings: 7, radius: 0, height: 2, thick: 4, speed: 4, arc: 200, turn: [10, 0, 20] }],
  })
})

test("an instance's script leaves the @ out of its names, and one that cannot be read is told of and passed over", async () => {
  const { maps, logged } = await built({ "1@tower": `_1tower_emitterInfo = { [0] = ${emitter("smoke2.bmp")} }`, geffen: "_geffen_effect_version = 2" })
  assert.deepEqual(Object.keys(maps), ["1@tower"])
  assert.deepEqual(logged, [])
  const broken = await buildEmitters({ read: async () => { throw new Error("gone") }, known: new Set([`${folder}prontera.lub`]), log: line => logged.push(line) })
  assert.deepEqual([broken, logged.length], [{}, 1])
})

const installed = process.env.BIFROST_GAME_ASSETS
test("the install's own scripts can be read", { skip: !installed }, async () => {
  const assets = await openAssets(installed)
  const known = new Set([...await assets.names()].map(name => name.toLowerCase()))
  const maps = await buildEmitters({ read: name => assets.read(name), known })
  assert.equal(maps.prontera.emitters.length, 3)
  assert.equal(maps.morocc.emitters.length, 81)
  await assets.close()
})
