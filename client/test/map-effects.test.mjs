// The effects a map places itself (client/render/map-effects.mjs): which pictures each draws, where and for how long, and
// (with BIFROST_GAME_ASSETS set to a Ragnarok installation) that the files are really there.
import assert from "node:assert/strict"
import test from "node:test"
import { openAssets } from "../../server/assets.mjs"
import { MapEffects, mapEffects } from "../render/map-effects.mjs"

const tick = 1000 / 60
// A moment past a tick, so that rounding does not put it before.
const justAfter = 0.01
// A camera that looks straight north, so that right is east and up is up: a square's corners are easy to read.
const camera = (x = 0, z = 0) => ({ target: [x, 0, z], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] })

// Numbers by chance that are the same in every run.
function seeded(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
}

// These numbers by chance, and then zeros.
const chances = (...numbers) => () => numbers.shift() ?? 0

// One effect at the middle of the world, unless `more` says otherwise. `at(ticks)` gives what is drawn so many ticks after
// the map was entered, and `random` always gives the same number.
function placed(id, more = {}, random = () => 0) {
  const used = new Set()
  const effects = {
    picture: file => { used.add(file.startsWith("/") ? `texture${file}` : `texture/effect/${file}`); return file },
    readyFilm: name => used.add(`texture/effect/${name}.str`),
    film: (quads, name, at, view, age) => quads.push({ texture: name, anchor: at, age }),
    sprite: (quads, name, at, view, look) => { used.add(`sprite/\uC774\uD329\uD2B8/${name}.spr`); quads.push({ texture: name, anchor: at, ...look }) },
  }
  const map = new MapEffects(effects, { random })
  const { table, ...spot } = more
  map.place([{ id, position: [0, 0, 0], delay: 9999999, params: [0, 0, 0, 0], ...spot }], table)
  return { map, used, at: (ticks, view = camera()) => map.quads(view, 1000 + (ticks && ticks * tick + justAfter)) }
}

const installed = process.env.BIFROST_GAME_ASSETS
test("the install has every picture and sprite the map effects are drawn with", { skip: !installed }, async () => {
  const source = await openAssets(installed)
  try {
    for (const id of Object.keys(mapEffects).map(Number)) {
      const table = { ...script(), winds: [{ ...script().styles[0], picture: "cloud11.tga", rings: 1, most: 9, height: 1, radius: 1, thick: 1, arc: 200, turn: [0, 0, 0] }] }
      const { at, used } = placed(id, { delay: 100, table }, Math.random)
      for (let tick = 0; tick < 300; tick++) at(tick)
      assert.ok(used.size, `effect ${id} draws something`)
      for (const file of used) assert.ok(await source.read(`data/${file}`), `${file} of effect ${id}`)
    }
  } finally {
    await source.close()
  }
})

test("an effect is lit when the player comes near, and put out when they are well away", () => {
  const { at } = placed(47, { delay: 100 })
  assert.equal(at(0, camera(27)).length, 0)
  assert.equal(at(1, camera(25)).length, 1)
  const { map } = placed(1)
  assert.equal(map.quads(camera(), 1000).length, 0, "an effect there is no drawing for")
})

test("a torch burns for 250 ticks, and its spot lights the next one when the map says", () => {
  const { at } = placed(47, { delay: 125, params: [0.6, 2, 0, 0] })
  const [flame, ...more] = at(0)
  assert.equal(more.length, 0)
  assert.equal(flame.texture, "torch_01")
  assert.deepEqual(flame.anchor, [0, 2, 0]) // ten units above its place
  assert.equal(flame.scale, 0.6)
  assert.deepEqual([at(1)[0].frame, at(2)[0].frame, at(4)[0].frame], [1, 2, 3])
  assert.deepEqual([at(124).length, at(125).length, at(249).length, at(251).length], [1, 2, 2, 2])
})

test("a red torch is a film of thirteen pictures on a square that faces the camera", () => {
  const { at } = placed(690, { params: [5 * Math.SQRT2, 0, 0, 0] })
  const [flame, ...more] = at(0)
  assert.equal(more.length, 0)
  assert.equal(flame.texture, "torch_red01.bmp")
  // One cell to each side of a middle that is two cells above its place.
  assert.deepEqual(flame.corners.map(value => Math.round(value * 1000) / 1000), [-1, 3, 0, 1, 3, 0, -1, 1, 0, 1, 1, 0])
  assert.deepEqual(flame.blend, [5, 2], "light that adds to what is behind it")
  assert.deepEqual([at(5), at(6), at(77), at(78)].map(([quad]) => quad.texture), ["torch_red01.bmp", "torch_red02.bmp", "torch_red13.bmp", "torch_red01.bmp"])
})

test("a torch of another colour has its own film, and 20 units to a corner when the map gives no size", () => {
  assert.equal(placed(696).at(0)[0].texture, "torch_violet01.bmp")
  const { at } = placed(691)
  at(0)
  assert.equal(at(6)[0].texture, "torch_green02.bmp")
  assert.ok(Math.abs(at(6)[0].corners[3] - 20 / Math.SQRT2 / 5) < 1e-9)
})

test("the burning stones are a slower film of nine pictures, and fainter than fire", () => {
  const { at } = placed(689)
  at(0)
  assert.deepEqual([at(7), at(8), at(72)].map(([quad]) => quad.texture), ["dust01.bmp", "dust02.bmp", "dust01.bmp"])
  assert.ok(at(0)[0].color[0] < placed(690).at(0)[0].color[0])
})

test("smoke begins after fifty ticks, rises above its chimney, fades and starts again", () => {
  const { at } = placed(44, {}, () => 0.5)
  const run = ticks => { let quads; for (let tick = ticks - 10; tick <= ticks; tick++) quads = at(tick); return quads }
  assert.equal(at(0).length, 0)
  assert.equal(run(45).length, 0)
  const young = run(55)
  assert.equal(young.length, 2, "one to three puffs show")
  const old = run(95)
  assert.ok(old[0].anchor[1] > young[0].anchor[1] && young[0].anchor[1] > 9 / 5)
  assert.ok(old[0].alpha < young[0].alpha)
  assert.ok(run(105)[0].anchor[1] < old[0].anchor[1], "it starts at the chimney again")
})

test("a firefly is lit at a time of its own, flies about its spot and glimmers", () => {
  const fixed = placed(45, { delay: 200 }, () => 0.5)
  assert.equal(fixed.at(0).length + fixed.at(99).length, 0, "half its delay has still to pass")
  assert.equal(fixed.at(100).length + fixed.at(102).length, 1)
  const numbers = [0, 0]
  const { at } = placed(45, {}, () => numbers.shift() ?? Math.random())
  const alphas = [], far = []
  for (let tick = 0; tick < 140; tick++) {
    const [spark] = at(tick)
    alphas.push(spark ? Math.round(spark.alpha * 255) : 0)
    if (spark) far.push(Math.hypot(...spark.anchor))
  }
  assert.ok(Math.max(...alphas.slice(0, 40)) <= 80)
  assert.ok(Math.max(...alphas.slice(41, 100)) > 120 && Math.max(...alphas) <= 200)
  assert.ok(Math.max(...alphas.slice(101)) <= 80)
  assert.ok(far.every(distance => distance < 18), "no more than half a unit a tick from where it began")
  assert.equal(at(141).length, 0)
})

test("yellow lights brighten over two seconds, drift about their spot and never get far", () => {
  const { at } = placed(713, {}, seeded(7))
  assert.equal(at(0).length, 0, "they start unseen")
  const look = (from, to) => { let quads; for (let tick = from; tick <= to; tick++) quads = at(tick); return quads }
  const early = look(1, 30)
  assert.equal(early.length, 16)
  assert.ok(early.every(quad => quad.texture === "whitelight.tga" && Math.abs(quad.color[3] - 60 / 255) < 0.02))
  const late = look(31, 119)
  assert.ok(late.some(quad => quad.color[3] > 230 / 255))
  for (const quad of look(120, 6000)) assert.ok(Math.hypot(quad.anchor[0], quad.anchor[2]) < 10 && quad.anchor[1] === 0)
})

test("the lights of the Laphine are white", () => {
  const { at } = placed(946)
  at(0)
  assert.ok(at(20).every(({ color: [red, green, blue] }) => red === green && green === blue && red > 0.9))
})

test("a single light only goes up and down, and starts again at its spot after 3000 ticks", () => {
  const { at } = placed(714, {}, seeded(3))
  const heights = []
  for (let tick = 0; tick <= 3200; tick++) for (const { anchor } of at(tick)) {
    assert.deepEqual([anchor[0], Math.abs(anchor[2])], [0, 0])
    heights.push(anchor[1])
  }
  assert.ok(heights.length > 1000 && Math.max(...heights) - Math.min(...heights) > 0.2)
  assert.ok(Math.abs(heights.at(-1)) < 0.6, "it is near its spot again")
})

test("an ornament shows one of five pictures by chance, and now and then none", () => {
  const shown = chance => { const numbers = [0, chance / 10]; return placed(165, {}, () => numbers.shift() ?? 0).at(0).map(({ action }) => action) }
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(chance => shown(chance + 0.5)), [[0], [], [1], [1], [], [2], [3], [], [4], [4]])
  const { at } = placed(165, { delay: 126 })
  at(0)
  assert.deepEqual([at(124).length, at(125.5).length, at(126).length], [1, 0, 1])
})

test("ghosts circle their spot with a tail of fainter ones, turn to where they fly and fade in the end", () => {
  const { at } = placed(358)
  const look = (from, to) => { let quads; for (let tick = from; tick <= to; tick++) quads = at(tick); return quads }
  const flock = look(0, 90)
  assert.equal(flock.length, 10)
  assert.ok(flock.every(({ anchor }) => Math.abs(Math.hypot(anchor[0], anchor[2]) - 16 / 5) < 1e-9 && Math.abs(anchor[1]) <= 0.8 + 1e-9))
  assert.deepEqual(flock.map(({ alpha }) => Math.round(alpha * 255)).sort((a, b) => b - a), [30, 27, 24, 21, 18, 15, 12, 9, 6, 3])
  assert.equal(flock.find(({ alpha }) => alpha * 255 > 26).action, 0)
  assert.equal(look(91, 270).find(({ alpha }) => alpha * 255 > 26).action, 6)
  assert.ok(look(271, 2900).every(({ alpha }) => alpha * 255 < 20))
  assert.equal(look(2901, 3100).length, 0)
})

test("a bat flaps its wings once in a while, each of them on its own", () => {
  const { at } = placed(359, {}, seeded(5))
  const actions = new Set()
  for (let tick = 0; tick <= 2000; tick++) for (const { action } of at(tick)) actions.add(action)
  assert.deepEqual([...actions].sort(), [0, 1])
})

test("the other bat flies a figure of eight, and its first is almost solid", () => {
  const { at } = placed(360)
  let first
  const sides = new Set()
  for (let tick = 0; tick <= 480; tick++) {
    first = at(tick).reduce((best, quad) => (!best || quad.alpha > best.alpha ? quad : best), undefined)
    if (tick > 260) sides.add(`${first.anchor[0] > 0 ? "east" : "west"} ${first.anchor[2] > 0 ? "south" : "north"}`)
  }
  assert.equal(Math.round(first.alpha * 255), 250)
  assert.equal(sides.size, 4, "it crosses the middle from one side to the other")
})

test("a glow turns by a degree every other tick and breathes", () => {
  const { at } = placed(693, { params: [10, 0, 0, 0] })
  const [first] = at(0)
  const reach = ([quad]) => Math.hypot(quad.corners[0], quad.corners[1], quad.corners[2]) * 5
  const angle = ([quad]) => Math.round(Math.atan2(quad.corners[1], quad.corners[0]) * 180 / Math.PI)
  assert.equal(first.texture, "glow01.bmp")
  assert.ok(Math.abs(reach([first]) - 10) < 1e-9)
  assert.equal(angle([first]), 135)
  assert.equal(angle(at(20)), 145)
  assert.ok(Math.abs(reach(at(45)) - 10.5) < 0.01)
  assert.ok(Math.abs(reach(at(135)) - 9.5) < 0.01)
})

test("each glow has a picture of its own, and 30 units to a corner when the map gives no size", () => {
  const [lamp] = placed(694).at(0)
  assert.equal(lamp.texture, "glow02.bmp")
  assert.equal(placed(702).at(0)[0].texture, "glow12b .bmp")
  assert.ok(Math.abs(Math.hypot(...lamp.corners.slice(0, 3)) - 6) < 1e-9)
})

test("the glow of the Fire Basin's plants is teal alone", () => {
  const [{ texture, color: [red, green, blue] }] = placed(701).at(0)
  assert.equal(texture, "glow11.bmp")
  assert.ok(green > 2.9 * red && green === blue)
})

test("a sphere of light is four glows, the largest three times as large as the map says", () => {
  const sizes = quads => quads.map(({ corners }) => Math.round(Math.hypot(...corners.slice(0, 3)) * 5)).sort((a, b) => a - b)
  assert.deepEqual(sizes(placed(681, { params: [100, 0, 0, 0] }).at(0)), [70, 70, 120, 300])
  assert.deepEqual(sizes(placed(681).at(0)), [70, 70, 120, 300])
  assert.deepEqual(placed(681).at(0).map(({ texture }) => texture.at(-5)), ["2", "3", "4", "5"])
  assert.deepEqual(placed(700).at(0).map(({ texture }) => texture.slice(2, -4)), ["12", "3", "14", "15"])
})

test("a spot of bubbles plays one of four files by chance, and the next when the map says", () => {
  const files = [0, 0.3, 0.6, 0.9].map(chance => placed(109, {}, chances(0, chance)).at(0)[0].texture)
  assert.deepEqual(files, ["bubble1", "bubble2", "bubble3", "bubble4"])
  assert.equal(placed(110).at(0)[0].texture, "gaspush")
  assert.equal(placed(199, {}, chances(0, 0.99)).at(0)[0].texture, "pong3")
  const { at } = placed(109, { delay: 200 })
  at(0)
  const [bubble] = at(60)
  assert.ok(Math.abs(bubble.age - 1000) < 1)
  assert.equal(at(200).length, 2)
})

test("a shaft of light is four tubes of five sides that lean back, far over the trees", () => {
  const quads = placed(307).at(0)
  assert.equal(quads.length, 20)
  assert.ok(quads.every(({ texture }) => texture === "cloud11.tga"))
  const heads = quads.flatMap(({ corners }) => [corners.slice(0, 3), corners.slice(3, 6)])
  assert.ok(heads.every(([, height]) => height === 60))
  const middle = axis => heads.reduce((sum, head) => sum + head[axis], 0) / heads.length
  assert.ok(Math.abs(middle(0) + 14) < 1e-9 && Math.abs(middle(2) - 14) < 1e-9, "14 cells west and south")
  const width = quads => Math.hypot(quads[5].corners[6], quads[5].corners[8]) * 5
  const { at } = placed(307)
  assert.ok(Math.abs(width(at(0)) - 3) < 1e-9 && Math.abs(width(at(180)) - 3.5) < 1e-3)
})

test("the shafts of light differ in their width, strength and height", () => {
  const look = id => {
    const quads = placed(id).at(0)
    const [{ corners, color }] = quads
    return { width: Math.round(Math.hypot(corners[6], corners[8]) * 5), height: Math.round(corners[1] * 5), alpha: Math.round(color[3] * 255) }
  }
  assert.deepEqual(look(322), { width: 4, height: 300, alpha: 40 })
  assert.deepEqual(look(323), { width: 1, height: 300, alpha: 30 })
  assert.deepEqual(look(324), { width: 2, height: 60, alpha: 25 })
})

test("motes sink through a pool of light and begin again at its top", () => {
  const { at } = placed(703, {}, seeded(11))
  const motes = ticks => at(ticks).filter(({ texture }) => texture === "whitelight.tga")
  assert.equal(at(0).filter(({ texture }) => texture === "alpha_upper.tga").length, 30)
  assert.ok(motes(20).length >= 4)
  let highest = 0
  for (let tick = 20; tick <= 1200; tick++) for (const { anchor, color } of motes(tick)) {
    highest = Math.max(highest, anchor[1])
    assert.ok(anchor[1] >= 0 && anchor[1] <= 8 && Math.hypot(anchor[0], anchor[2]) < 6)
    assert.ok(color[3] <= 150 / 255)
  }
  assert.ok(highest > 7.5)
  assert.ok(motes(1200).length >= 8)
})

test("a green light has rings that turn back and motes that stay near", () => {
  const rosy = placed(712).at(0)
  assert.equal(rosy[1].texture, "glow03.bmp")
  assert.equal(rosy.filter(({ texture, color: [red, green] }) => texture === "whitelight.tga" && red > green).length, 8)
  const { at } = placed(710, { params: [10, 0, 0, 0] }, seeded(2))
  assert.deepEqual(at(0).map(({ texture }) => texture), ["b.bmp", "glow02.bmp", "glow02.bmp", ...new Array(16).fill("whitelight.tga")])
  for (let tick = 1; tick <= 1500; tick++) for (const { anchor, texture } of at(tick)) {
    if (texture === "whitelight.tga") assert.ok(Math.max(Math.abs(anchor[0]), Math.abs(anchor[2])) < 3)
  }
})

test("a pillar of light rises ring by ring, stands ten seconds and sinks", () => {
  const { at } = placed(231, { delay: 1020 })
  const rings = ticks => at(ticks).length / 20
  const height = ticks => Math.max(...at(ticks).map(({ corners }) => corners[1])) * 5
  assert.deepEqual([rings(0), rings(112), rings(142), rings(172), rings(202)], [0, 1, 2, 3, 4])
  assert.ok(Math.abs(height(400) - 120) < 0.1)
  assert.ok(height(880) < 41)
  assert.equal(rings(930), 0)
  assert.equal(rings(1020), 0)
  assert.equal(rings(1020 + 202), 4, "the next one")
})

test("the pillars differ in width and colour", () => {
  const look = id => {
    const { at } = placed(id)
    at(0)
    const [{ texture, corners, color }] = at(400)
    return [texture, Math.round(Math.hypot(corners[6], corners[8]) * 5), color.map(value => Math.round(value * 255))]
  }
  assert.deepEqual(look(247), ["ring_blue.tga", 11, [100, 100, 255, 70]])
  assert.deepEqual(look(259), ["magic_green.tga", 2, [100, 255, 100, 50]])
  assert.deepEqual(look(260), ["ring_red.tga", 2, [255, 100, 100, 50]])
})

test("the portal of Juperos opens, and its rings fade after 1400 ticks", () => {
  const gate = placed(562)
  gate.at(0)
  assert.equal(gate.at(5000).length, 140, "the gate's do not")
  const { at } = placed(561)
  const count = (ticks, picture) => at(ticks).filter(({ texture }) => texture === picture).length
  assert.equal(at(0).length, 0)
  assert.equal(count(95, "magic_violet.tga"), 60)
  assert.equal(count(95, "cloud11.tga"), 80)
  assert.ok(Math.abs(Math.max(...at(95).map(({ corners }) => corners[1])) - 16) < 0.01)
  assert.equal(count(1420, "magic_violet.tga"), 0)
  assert.equal(count(1420, "cloud11.tga"), 80)
})

test("a waterfall is four films, twice as high as it is wide, and turned as the map says", () => {
  const { at } = placed(821, { params: [70, 90, 0, 0] })
  const sheets = at(0)
  assert.deepEqual(sheets.map(({ texture }) => texture), ["w_a_water_00.tga", "w_b_water_00.tga", "w_c_water_00.tga", "w_bubble01.tga"])
  assert.ok(sheets.every(({ blend }) => blend[1] === 6), "water that covers what is behind it")
  const fall = sheets[2].corners
  assert.deepEqual([fall[1], fall[7]], [14, 0])
  assert.ok(Math.abs(Math.abs(fall[2] - fall[5]) - 14) < 1e-9 && Math.abs(fall[0] - fall[3]) < 1e-9, "turned by a quarter it runs from south to north")
  assert.deepEqual(at(30).map(({ texture }) => texture), ["w_a_water_00.tga", "w_b_water_00.tga", "w_c_water_00.tga", "w_bubble04.tga"])
})

test("the pool of a fall lies flat above the ground, as large as the map says at the most", () => {
  const { at } = placed(838, { params: [50, 315, 0, 0] }, seeded(4))
  const [pool] = at(0)
  assert.equal(pool.texture, "w_c_00.tga")
  for (let corner = 0; corner < 12; corner += 3) {
    assert.equal(pool.corners[corner + 1], 2 / 5)
    const size = Math.hypot(pool.corners[corner], pool.corners[corner + 2]) * 5
    assert.ok(size >= 40 - 1e-9 && size <= 50 + 1e-9)
  }
  assert.equal(at(4)[0].texture, "w_c_01.tga")
})

test("spray rises out of the ground in the colour the map's digits say", () => {
  const { at } = placed(846, { params: [20, 0, 1337755, 0] }, seeded(9))
  const specks = at(0)
  assert.ok(specks.length > 0 && specks.length <= 640)
  assert.ok(specks.every(({ texture }) => ["freeze_a_small.bmp", "waterp1.tga"].includes(texture)))
  assert.ok(specks.every(({ color }) => color[3] > 0 && color[3] <= 50 / 255))
  assert.deepEqual(specks[0].color.slice(0, 3).map(value => Math.round(value * 255)), [84, 125, 141])
})

test("an older waterfall is four sheets that run down, with spray at its foot", () => {
  const width = id => { const [{ corners }] = placed(id).at(0).filter(({ texture }) => texture.startsWith("waterfall")); return Math.round(Math.hypot(corners[0] - corners[3], corners[2] - corners[5]) * 5) }
  const { at } = placed(349, {}, seeded(3))
  const water = ticks => at(ticks).filter(({ texture }) => texture.startsWith("waterfall"))
  assert.deepEqual([water(0).length, water(33).length], [16, 20])
  for (const ticks of [0, 33, 79, 200]) {
    const heights = water(ticks).flatMap(({ corners }) => [corners[1], corners[7]])
    assert.ok(Math.min(...heights) >= 0 && Math.max(...heights) <= 40 + 1e-9, "it always begins and ends in the same place")
  }
  assert.ok(at(200).some(({ texture }) => texture === "freeze_a_small.bmp"))
  const lower = placed(349, { params: [20, 0, 0, 0] }).at(0).filter(({ texture }) => texture.startsWith("waterfall"))
  assert.ok(Math.max(...lower.map(({ corners }) => corners[1])) <= 20 + 1e-9)
  const north = placed(350).at(0).filter(({ texture }) => texture.startsWith("waterfall"))
  assert.ok(north.every(({ corners }) => corners[0] === corners[3] && corners[2] !== corners[5]), "turned by a quarter")
  assert.deepEqual([width(349), width(351)], [36, 18])
  assert.equal(placed(352).at(0).filter(({ texture, corners }) => texture.startsWith("waterfall") && corners[0] === corners[3]).length, 16)
  assert.equal(placed(353).at(0).find(({ texture }) => texture.startsWith("waterfall")).texture, "waterfall31.tga")
  assert.ok(placed(354).at(0).some(({ texture, corners }) => texture === "waterfall32.tga" && corners[0] === corners[3]))
  assert.equal(width(355), 18)
  assert.ok(placed(356).at(0).some(({ texture, corners }) => texture === "waterfall33.tga" && corners[0] === corners[3]))
  // OLD
})

test("the streams of Juperos are blue light", () => {
  const { at } = placed(557)
  const sheets = at(0)
  assert.ok(sheets.length >= 16 && sheets.every(({ blend, color: [red,, blue] }) => blend[1] === 2 && blue > 4 * red))
  assert.ok(placed(558).at(0).every(({ corners }) => corners[0] === corners[3]))
  const fast = placed(559)
  fast.at(0)
  assert.deepEqual(fast.at(30).filter((_, index) => index < 5).map(({ texture }) => texture), at(80).filter((_, index) => index < 5).map(({ texture }) => texture))
  assert.ok(placed(560).at(0).every(({ corners }) => corners[0] === corners[3]))
  // BLUE
})

test("the seal of the Ice Cave lies on the ground and turns, and its rings rise in a second and a half", () => {
  const { at } = placed(650)
  const named = (ticks, name) => at(ticks).filter(({ texture }) => texture === name)
  const [circle] = named(0, "mjin2.tga")
  assert.ok([1, 4, 7, 10].every(height => Math.abs(circle.corners[height] - 0.1) < 1e-9))
  assert.ok(Math.abs(Math.hypot(circle.corners[0], circle.corners[2]) * 5 - 27) < 1e-9)
  const height = ticks => Math.max(...named(ticks, "ring_blue.tga").map(({ corners }) => corners[1])) * 5
  assert.equal(height(0), 0)
  assert.ok(height(45) < height(90) && Math.abs(height(90) - 15 * Math.sin(55 * Math.PI / 180)) < 0.01)
  const turned = named(90, "mjin2.tga")[0].corners
  assert.ok(Math.abs(turned[0] - circle.corners[3]) < 1e-9 || Math.abs(turned[0] - circle.corners[6]) < 1e-9, "a quarter in 90 ticks")
})

test("dust goes round a magic circle, fainter the higher it is", () => {
  const { at } = placed(651, {}, seeded(6))
  at(0)
  const motes = at(400).filter(({ texture }) => texture === "mpa3.tga")
  assert.equal(motes.length, 128)
  for (const { anchor } of motes) {
    const out = Math.hypot(anchor[0], anchor[2]) * 5
    assert.ok(out > 16 && out < 24 && anchor[1] * 5 <= 33)
  }
  const low = motes.find(({ anchor }) => anchor[1] < 1), high = motes.find(({ anchor }) => anchor[1] > 5)
  assert.ok(high.color[3] < low.color[3])
})

test("three blue circles lie one on another, and the middle one turns backwards", () => {
  const { at } = placed(687, { params: [30, 0, 0, 0] })
  assert.equal(placed(688).at(0)[0].texture.slice(-7), "2-1.bmp")
  const first = at(0), later = at(45)
  assert.deepEqual(first.map(({ texture }) => texture.slice(-7)), ["1-1.bmp", "1-2.bmp", "1-3.bmp"])
  assert.ok(Math.abs(Math.hypot(first[0].corners[0], first[0].corners[2]) * 5 - 27) < 1e-9)
  assert.deepEqual(first.map(({ corners }) => corners), [first[0].corners, first[0].corners, first[0].corners])
  assert.deepEqual(later[0].corners, later[2].corners)
  assert.notDeepEqual(later[0].corners, later[1].corners)
})

test("the circles of the Endless Tower are green, and so is their dust", () => {
  const quads = placed(695).at(0)
  assert.equal(quads.length, 129)
  assert.ok(quads.every(({ color: [red, green] }) => green > red))
})

// A table as server/locale/emitters.mjs makes them, of a map with one emitter. The specks rise straight up.
const script = (more = {}) => ({
  emitters: [0], styles: [{
    picture: "/smoke2.bmp", blend: [9, 2], color: [5, 15, 20], most: 3, rate: [60, 60], life: [2, 2], size: [10, 10], spread: [0, 0, 0],
    from: [0, -5, 0], to: [0, -5, 0], pull: [0, 0, 0], speed: 1, ...more,
  }],
})

test("an emitter gives off so many specks a second, and no more than it has room for", () => {
  const { at } = placed(974, { table: script() })
  const counts = [0, 1, 2, 30].map(ticks => at(ticks).length)
  assert.deepEqual(counts, [0, 2, 3, 3])
  const [speck] = at(30)
  assert.deepEqual([speck.texture, speck.blend], ["/smoke2.bmp", [9, 2]])
  assert.deepEqual(speck.color.slice(0, 3), [5 / 255, 15 / 255, 20 / 255])
  assert.deepEqual(speck.uvs, [0, 1, 1, 1, 0, 0, 1, 0], "it hangs upside down")
  assert.ok(speck.anchor[1] * 5 > 12 && speck.anchor[1] * 5 < 13, "10 units up, and 5 a second from there")
})

test("a speck shows and fades within its life", () => {
  const { at } = placed(974, { table: script({ most: 1 }) })
  const alpha = ticks => Math.round((at(ticks)[0]?.color[3] ?? 0) * 255)
  for (let ticks = 0; ticks < 59; ticks++) at(ticks)
  assert.equal(alpha(59), 240)
  for (let ticks = 60; ticks < 90; ticks++) at(ticks)
  assert.ok(alpha(90) < 120 && alpha(90) > 60)
})

test("an emitter that the map's script does not know is not there", () => {
  assert.ok(MapEffects.scripted([{ id: 974 }]))
  assert.ok(!MapEffects.scripted([{ id: 47 }]))
  const map = new MapEffects({ picture: file => file }, { random: () => 0 })
  const spot = { id: 974, position: [0, 0, 0], delay: 1, params: [0, 0, 0, 0] }
  const given = table => {
    map.place([spot, spot, spot], table)
    return [1000, 1000 + tick].map(now => map.quads(camera(), now).length)[1]
  }
  assert.equal(given({ styles: script({ most: 1 }).styles, emitters: [null, 0] }), 1)
  assert.equal(given(undefined), 0)
})

test("what an emitter gives off can be stretched, and lie on the ground", () => {
  const size = axis => quad => Math.round((Math.max(...[0, 3, 6, 9].map(corner => quad.corners[corner + axis])) - Math.min(...[0, 3, 6, 9].map(corner => quad.corners[corner + axis]))) * 5)
  const first = more => { const { at } = placed(974, { table: script(more) }); at(0); return at(1) }
  const [lying] = first({ turn: [90, 0, 0], shape: [2, 1] })
  assert.deepEqual([0, 1, 2].map(axis => size(axis)(lying)), [40, 0, 20])
  const [wall] = first({ turn: [0, 90, 0] })
  assert.deepEqual([0, 1, 2].map(axis => size(axis)(wall)), [0, 20, 20])
})

test("a wind is rings that turn, slope down and out, and come and go", () => {
  const wind = { picture: "cloud11.tga", blend: [5, 2], color: [40, 40, 40], most: 200, rings: 7, radius: 10, height: 12, thick: 4, speed: 90, arc: 200, turn: [0, 0, 0] }
  const { at } = placed(2343, { table: { winds: [wind] } })
  assert.equal(at(0).length, 0)
  const pieces = at(100)
  assert.equal(pieces.length, 140)
  assert.ok(pieces.every(({ color }) => Math.abs(color[3] * 255 - 100) < 1))
  const [{ corners }] = pieces
  assert.ok(Math.abs(Math.hypot(corners[6], corners[8]) * 5 - 10) < 1e-9 && Math.abs(Math.hypot(corners[0], corners[2]) * 5 - 14) < 1e-9)
  assert.deepEqual([corners[1], corners[7]].map(up => Math.round(up * 5) + 0), [-4, 0])
  assert.ok(Math.abs(pieces.at(-1).corners[7] * 5 - 12) < 1e-9)
  assert.ok(Math.abs(at(300)[0].color[3] * 255 - 100) < 1, "on its way out")
  const later = at(304)[0].corners
  assert.ok(Math.abs(later[6] - at(300)[0].corners[6]) < 1e-6)
})

test("a spot that is lit all the time keeps as many as it can, a little apart", () => {
  const { at } = placed(109, { delay: 1 })
  const ages = new Set()
  for (let ticks = 0; ticks <= 1300; ticks += 10) ages.add(at(ticks).length)
  assert.ok(Math.max(...ages) <= 12)
  const now = at(1310).map(({ age }) => age).sort((a, b) => a - b)
  assert.ok(now.length >= 10 && now.every((age, index) => index === 0 || age - now[index - 1] >= 49 * tick), "one every 50 ticks")
})

test("lightning crackles in five pictures, and its flash grows for ten ticks out of twenty", () => {
  const { at } = placed(94, { delay: 300 })
  const shown = ticks => at(ticks).map(({ texture }) => texture)
  at(0)
  const flash = ticks => { const [first] = at(ticks); return first?.texture === "thunder_pang.bmp" ? Math.round(Math.hypot(...[0, 1, 2].map(axis => first.corners[axis] - first.corners[axis + 3])) * 5) : 0 }
  assert.deepEqual([1, 5, 9, 10, 15, 21].map(flash), [5, 25, 45, 0, 0, 5])
  assert.deepEqual([11, 12, 13, 14, 15].map(ticks => shown(ticks).at(-1)), ["thunder_ball_d.bmp", "thunder_ball_e.bmp", "thunder_ball_f.bmp", "thunder_plazma_blast_a.bmp", "thunder_plazma_blast_b.bmp"])
  assert.deepEqual(shown(260), [], "the next one comes at the 300th tick")
})

test("a hit throws a blue ring and four sparks with a tail, which are gone in half a second", () => {
  const { at } = placed(0, { delay: 4000 })
  const named = (ticks, name) => at(ticks).filter(({ texture }) => texture === name)
  const ring = named(0, "ring_blue.tga")
  assert.equal(ring.length, 10)
  assert.ok(ring.every(({ corners }) => corners[2] > 0), "to the south")
  const tail = named(3, "particle1")
  assert.equal(tail.length, 12)
  const looks = [...new Set(tail.map(({ alpha, scale }) => `${alpha} ${scale}`))].map(look => look.split(" ").map(Number)).sort(([a], [b]) => b - a)
  assert.equal(looks.length, 3)
  assert.ok(looks[0][1] > looks[1][1] && looks[1][1] > looks[2][1], "what is fainter is smaller")
  assert.equal(tail.filter(({ anchor }) => anchor[2] > 0).length, 6, "half of them to the south")
  assert.equal(at(100).length, 0)
})

test("glints rise about a tree, and none is cut short", () => {
  const { at } = placed(21, { delay: 8800 }, chances(0, 0.5))
  at(0)
  const heights = [], alphas = []
  for (let ticks = 1; ticks <= 99; ticks++) {
    const quads = at(ticks)
    heights.push(quads[0]?.anchor[1] ?? 0)
    alphas.push(...quads.map(({ alpha }) => alpha))
  }
  assert.ok(heights[30] > heights[10] && heights[10] > 0)
  assert.ok(alphas.every(alpha => alpha >= 0 && alpha <= 1))
  assert.ok(at(99).every(({ alpha }) => alpha < 0.2), "the last has faded at the end")
  assert.equal(at(101).length, 0)
})

test("a map that is left takes its effects along", () => {
  const { map, at } = placed(47)
  assert.equal(at(0).length, 1)
  map.clear()
  assert.equal(at(1).length, 0)
})
