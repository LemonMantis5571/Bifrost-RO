// The effects on a character that the original client builds in its program (client/render/played-effects.mjs): what each draws,
// where and for how long, and (with BIFROST_GAME_ASSETS set to a Ragnarok installation) that its pictures are really there.
import assert from "node:assert/strict"
import test from "node:test"
import { specialEffects } from "../skill-effects.mjs"
import { PlayedEffects, playedEffects } from "../render/played-effects.mjs"
import { brightness, grown } from "../render/pieces.mjs"

const tick = 1000 / 60
// A moment past a tick, so that rounding does not put it before.
const justAfter = 0.01
// A camera that looks straight north, so that right is east and up is up: a square's corners are easy to read.
const camera = { target: [0, 0, 0], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }

// Numbers by chance that are the same in every run.
function seeded(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
}

// One effect at the middle of the world, on a character that faces north unless `heading` says otherwise. `at(ticks)` gives what is
// drawn so many ticks after it was shown.
function played(id, { heading = 0, place = () => [0, 0, 0], random = seeded(5), on = undefined, present = undefined, ground = undefined } = {}) {
  const used = new Set()
  const effects = {
    picture: file => { used.add(`texture/effect/${file}`); return file },
    readyFilm: name => used.add(`texture/effect/${name}.str`),
    film: (quads, name, at, view, age) => quads.push({ texture: name, anchor: at, age }),
    sprite: (quads, name, at, view, look) => { used.add(`sprite/\uC774\uD329\uD2B8/${name}.spr`); quads.push({ texture: name, anchor: at, ...look }) },
  }
  const shown = new PlayedEffects(effects, { random, present, ground })
  shown.play(id, place, { start: 1000, heading, on })
  return { shown, used, at: ticks => shown.quads(camera, 1000 + (ticks && ticks * tick + justAfter)) }
}
const textures = quads => [...new Set(quads.map(({ texture }) => texture))].sort()
// The middle of a picture, in the client's units: east, up, north.
const middle = ({ corners }) => [0, 1, 2].map(axis => [0, 3, 6, 9].reduce((sum, corner) => sum + corners[corner + axis], 0) / 4 * (axis === 2 ? -5 : 5))
const near = (actual, expected, within = 0.01) => assert.ok(Math.abs(actual - expected) <= within, `${actual} is not ${expected}`)

// What a ring is like: how far out its foot is, and how high its highest edge, in the client's units.
const footOf = quads => Math.max(...quads.map(({ corners }) => Math.hypot(corners[6], corners[8]))) * 5
const topOf = quads => Math.max(...quads.map(({ corners }) => corners[1])) * 5
const alphaOf = quads => Math.round(Math.max(...quads.map(({ color }) => color[3])) * 255)

// How an effect is drawn: its pictures, the colour of its light and whether it adds to what is behind it.
const look = (id, ticks) => {
  const [{ color: [red, green, blue], blend }, ...more] = played(id).at(ticks)
  return [textures([...more]).join(), [red, green, blue].map(value => Math.round(value * 255)).join(), blend[1] === 2]
}

// The light of each song's swirl.
const swirls = {
  840: "255,0,0",
  841: "0,255,0",
  842: "255,255,0",
  843: "255,255,255",
  844: "255,0,255",
  845: "0,255,255",
}

test("the swirl of a song glows in its own colour", () => {
  for (const [id, color] of Object.entries(swirls)) {
    const added = played(Number(id)).at(40).filter(({ blend }) => blend[1] === 2)
    assert.deepEqual([...new Set(added.map(quad => quad.color.slice(0, 3).map(value => value * 255).join()))], [color], `effect ${id}`)
  }
})

test("a number of a piece gains each tick, by more or less each time", () => {
  assert.deepEqual([0, 1, 2, 3].map(ticks => grown([10, 2], ticks)), [10, 12, 14, 16])
  assert.deepEqual([1, 2, 3].map(ticks => grown([0, 4, -1], ticks)), [3, 5, 6])
  assert.deepEqual([1, 2, 3, 4].map(ticks => grown([0, 1], ticks, { at: 2, gain: [5] })), [1, 2, 7, 12])
})

test("a piece brightens, stays and fades until it ends", () => {
  const piece = { sort: /** @type {const} */ ("ring"), lasts: 20, alpha: 0, gains: 50, most: 200, fades: 10 }
  assert.deepEqual([1, 2, 4, 10, 15, 20, 21].map(ticks => brightness(piece, ticks)), [50, 100, 200, 200, 100, 0, 0])
})

test("every drawn effect has a drawing, which ends on time", () => {
  const drawn = Object.keys(specialEffects).filter(id => specialEffects[id].drawn).map(Number)
  assert.ok(drawn.length > 0)
  for (const id of drawn) {
    assert.ok(playedEffects[id], `effect ${id}`)
    const { at, shown } = played(id)
    let most = 0
    for (let ticks = 0; ticks < Math.min(520, playedEffects[id].lasts ?? 520); ticks++) most = Math.max(most, at(ticks).length)
    assert.ok(most > 0, `effect ${id} draws something`)
    if (playedEffects[id].lasts) assert.equal(at(playedEffects[id].lasts + 1).length, 0, `effect ${id} ends`)
    shown.clear()
  }
})

test("an effect goes along with its character, and is gone when the map is left", () => {
  let east = 0
  const { at, shown } = played(0, { place: () => [east, 0, 0] })
  const before = at(3).map(({ anchor }) => anchor[0])
  east = 4
  assert.deepEqual(at(3).map(({ anchor }) => anchor[0] - 4).map(value => Math.round(value * 1e6)), before.map(value => Math.round(value * 1e6)))
  shown.clear()
  assert.equal(at(3).length, 0)
})

test("a hit throws its ring and two of its four sparks the way the character faces, and the others back", () => {
  for (const [heading, axis, sign] of /** @type {const} */ ([[0, 2, 1], [90, 0, 1], [180, 2, -1], [270, 0, -1]])) {
    const { at } = played(0, { heading })
    const ring = at(3).filter(({ texture }) => texture === "ring_blue.tga")
    assert.equal(ring.length, 10)
    assert.ok(ring.every(quad => middle(quad)[axis] * sign > 2), `faces ${heading}`)
    near(ring.reduce((sum, quad) => sum + middle(quad)[1], 0) / 10, 10)
    const sparks = at(5).filter(({ texture, frame }) => texture === "particle1" && frame !== undefined)
    assert.ok(sparks.some(({ anchor }) => anchor[axis] * (axis === 2 ? -1 : 1) * sign > 0))
    assert.ok(sparks.some(({ anchor }) => anchor[axis] * (axis === 2 ? -1 : 1) * sign < 0))
  }
})

test("a critical hit bursts into eight streaks all around, which grow longer and thinner", () => {
  const { at } = played(1)
  const streaks = at(4)
  assert.deepEqual([streaks.length, ...textures(streaks)], [8, "lens1.tga", "lens2.tga"])
  const sides = streaks.map(quad => [middle(quad)[0] > 0, middle(quad)[1] > 20 / 7].join())
  assert.equal(new Set(sides).size, 4, "to every side")
  const size = ({ corners: [x, y, z, x2, y2, z2, x3, y3, z3] }) => [Math.hypot(x2 - x, y2 - y, z2 - z), Math.hypot(x3 - x, y3 - y, z3 - z)]
  const [[wide, long], [wideLater, longLater]] = [size(at(1)[0]), size(at(7)[0])]
  assert.ok(wideLater < wide && longLater > long)
  assert.ok(at(1)[0].color[3] < at(7)[0].color[3], "they brighten at first")
  assert.equal(at(30).length, 0)
})

test("a mace's hit throws two cones of light and eight sparks the way the character faces", () => {
  const { at } = played(2, { heading: 90 })
  const cones = at(6).filter(({ texture }) => texture === "lens2.tga")
  assert.equal(cones.length, 20)
  assert.ok(cones.every(quad => middle(quad)[0] > 2), "to the east")
  assert.equal(at(2).filter(({ texture }) => texture === "particle1").length, 24, "each where it is and was")
  assert.ok(at(5).filter(({ texture }) => texture === "particle1").every(({ anchor }) => anchor[0] > 0))
  assert.equal(at(16).filter(({ texture }) => texture === "lens2.tga").length, 0)
})

test("a spear's hit throws one sharp cone and five sparks", () => {
  const { at } = played(3)
  const quads = at(3)
  assert.equal(quads.filter(({ texture }) => texture === "lens2.tga").length, 10)
  assert.equal(quads.filter(({ texture }) => texture === "particle1").length, 15)
  assert.ok(quads.filter(({ texture }) => texture === "lens2.tga").every(quad => middle(quad)[2] > 1), "to the north")
})

test("a slash flashes as two streaks across each other, and is gone in a third of a second", () => {
  const { at } = played(4)
  const [one, other, ...more] = at(3)
  assert.equal(more.length, 0)
  const along = ({ corners: [x, y,,,,, x2, y2] }) => [x - x2, y - y2]
  const [[a, b], [c, d]] = [along(one), along(other)]
  near((a * c + b * d) / Math.hypot(a, b) / Math.hypot(c, d), 0)
  for (const quad of [one, other]) near(middle(quad)[1], 20 / 7)
  assert.ok(at(8)[0].color[3] > at(14)[0].color[3])
  assert.equal(at(17).length, 0)
})

test("a quick slash flashes smaller", () => {
  const height = id => Math.max(...played(id).at(3).map(({ corners: [x, y,,,,, x2, y2] }) => Math.hypot(x - x2, y - y2)))
  assert.ok(height(5) < height(4) * 0.8)
})

test("a portal's way in is a crown that opens and a ring that shoots up", () => {
  const { at } = played(6)
  const tops = quads => quads.map(({ corners }) => corners[1] * 5)
  const early = tops(at(2)), late = tops(at(25))
  assert.equal(early.length, 18)
  near(Math.min(...early), 6.2)
  near(Math.max(...late), 2.5 * 26 - 5 / 55 * 26 * 27 / 2)
  assert.ok(at(25)[0].color[3] > at(2)[0].color[3])
  assert.equal(at(56).length, 0)
})

test("a portal's way out is a pillar of light with sparkles that rise", () => {
  const { at } = played(7)
  const pillar = at(40).filter(({ texture }) => texture === "alpha_down.tga")
  assert.equal(pillar.length, 10)
  near(pillar[0].corners[1] * 5, 35)
  near(pillar[0].color[3], 90 / 255)
  const sparkles = ticks => at(ticks).filter(({ texture }) => texture === "particle1")
  assert.equal(sparkles(0).length, 1)
  assert.equal(sparkles(40).length, 5, "another every nine ticks")
  for (const { anchor } of sparkles(40)) near(Math.hypot(anchor[0], anchor[2]) * 5, 6)
  const height = ticks => Math.max(...sparkles(ticks).map(({ anchor }) => anchor[1]))
  assert.ok(height(20) > height(5))
})

test("a Bash is a round light with twenty rays that grow", () => {
  const { at } = played(16)
  const light = at(10).filter(({ texture }) => texture === "alpha_down.tga")
  assert.equal(light.length, 10)
  near(Math.max(...light.map(({ corners }) => corners[1] * 5)), 140 / 7)
  near(light[0].color[3], 170 / 255)
  const reach = ticks => at(ticks).filter(({ texture }) => texture === "alpha_center.tga").map(({ corners }) => Math.hypot(corners[6], corners[7] - 40 / 7 / 5))
  assert.equal(reach(10).length, 20)
  assert.ok(reach(10).every((far, index) => far > reach(3)[index]))
  assert.ok(at(3).every(({ pull }) => pull > 0), "before whoever stands there")
})

test("a Napalm Beat is fifteen explosions, one after another", () => {
  const { at } = played(32)
  assert.deepEqual([0, 1, 14, 15, 16, 29, 30].map(ticks => at(ticks).length), [1, 2, 15, 15, 14, 1, 0])
  const shown = [0, 2, 15].map(ticks => at(ticks).map(({ texture }) => Number(texture.match(/\d/)[0])).sort().at(-1))
  assert.deepEqual(shown, [1, 2, 8])
  for (const quad of at(14)) assert.ok(Math.hypot(middle(quad)[0], middle(quad)[1] - 20 / 7) < 60 / 7)
})

test("a sparkle circles out of the ground, wider and higher, and another follows it", () => {
  const { at } = played(71)
  const place = ticks => at(ticks).map(({ anchor: [x, y, z] }) => [Math.hypot(x, z) * 5, y * 5])
  near(place(49)[0][0], 0.1 + 0.2 * 50)
  assert.ok(place(49)[0][1] < 0 && place(99)[0][1] > 0)
  assert.deepEqual([100, 150, 250, 320].map(ticks => at(ticks).length), [1, 2, 1, 1])
})

test("sparkles rise about a character as a sphere, which is widest in its middle", () => {
  const { at } = played(72)
  // The first one is the highest.
  const far = ticks => {
    const [{ anchor: [x,, z] }] = at(ticks).sort((a, b) => b.anchor[1] - a.anchor[1])
    return Math.hypot(x, z) * 5
  }
  near(far(94), 0.15 * 95)
  assert.ok(far(50) < far(94) && far(140) < far(94))
  assert.equal(at(100).length, 11)
  assert.equal(at(251).length, 0)
})

test("a Flasher is a bright light with rays, which flickers and fades", () => {
  const { at } = played(99)
  const light = ticks => at(ticks).filter(({ texture }) => texture === "thunder_center.bmp").map(({ color }) => Math.round(color[3] * 255))
  assert.deepEqual([0, 10, 39, 40, 45].map(light), [[33], [200], [200], [153], [200]])
  assert.ok(light(65)[0] < 100)
  assert.equal(at(20).filter(({ texture }) => texture === "alpha_center.tga").length, 20)
})

test("a Sonic Blow sends out a thin ring, which fades as it grows", () => {
  const { at } = played(121)
  const radius = ticks => Math.hypot(at(ticks)[0].corners[0], at(ticks)[0].corners[1] - 20 / 7 / 5) * 35
  assert.equal(at(9).length, 36)
  near(radius(9), 70 - 14 / 80 * 55)
  assert.ok(radius(30) > radius(20) && at(30)[0].color[3] < at(20)[0].color[3])
})

test("a strike of a Sonic Blow is a red cone thrown the way the character faces", () => {
  for (const [heading, sign] of [[0, 1], [180, -1]]) {
    const cone = played(122, { heading }).at(3)
    assert.deepEqual([cone.length, ...textures(cone)], [10, "magic_red.tga"])
    assert.ok(cone.every(quad => middle(quad)[2] * sign > 2))
  }
})

test("an effect ends when its character goes", () => {
  const npc = {}
  let there = true
  const { at } = played(0, { on: npc, present: actor => actor === npc && there })
  assert.ok(at(2).length > 0)
  there = false
  assert.equal(at(3).length, 0)
  there = true
  assert.equal(at(4).length, 0, "and does not come back")
})

test("the circle of a cast opens in four bands, one after another, and leans out", () => {
  const { at } = played(12)
  const early = at(4)
  assert.deepEqual(textures(early), ["ring_yellow.tga"])
  assert.deepEqual(early[0].blend, [5, 2], "light that adds to what is behind it")
  near(footOf(early), 3.37 + 0.07 * 4)
  assert.equal(alphaOf(early), 40)
  assert.ok(topOf(early) > 15)
  assert.deepEqual([6, 11, 16].map(ticks => at(ticks).length), [80, 120, 160])
  assert.ok(alphaOf(at(20)) > alphaOf(at(45)))
})

test("the pillar of a cast turns in three bands about a high one, and is gone in a second", () => {
  const { at } = played(54)
  const quads = at(20)
  assert.equal(quads.length, 21 * 3 + 20)
  assert.deepEqual([...textures(quads), ...quads[0].blend], ["ring_blue.tga", 5, 6])
  near(topOf(quads), 250 * Math.sin(21 * Math.PI / 180) * Math.sin(89 * Math.PI / 180))
  near(footOf(quads), 5.5)
  assert.deepEqual([20, 29, 39, 66].map(ticks => alphaOf(at(ticks).length ? at(ticks) : [{ color: [0, 0, 0, 0] }])), [180, 175, 125, 0])
})

test("the pillar of a fire spell is a reddish yellow light", () => {
  assert.deepEqual(look(55, 20), ["ring_yellow.tga", "255,175,175", true])
})

test("the pillar of a wind spell is green, with a brighter middle", () => {
  assert.deepEqual(look(56, 20), ["magic_green.tga", "255,255,255", false])
  const middleOf = id => alphaOf(played(id).at(20).filter(({ corners }) => Math.hypot(corners[6], corners[8]) * 5 < 4.2))
  assert.deepEqual([middleOf(56), middleOf(54)], [100, 60])
})

test("the pillar of an earth spell is golden", () => {
  assert.deepEqual(look(57, 20), ["ring_yellow.tga", "255,255,255", false])
})

test("the circle of a holy spell is white", () => {
  assert.deepEqual(look(58, 20), ["ring_white.tga", "255,255,255", true])
})

test("the pillar of a poison spell is purple", () => {
  assert.deepEqual(look(59, 20), ["magic_violet.tga", "255,255,255", false])
})

test("a couple's cast is pink, and its circle opens again and again", () => {
  assert.deepEqual(look(342, 20), ["ring_red.tga", "255,89,182", true])
  const { at } = played(342)
  const far = Array.from({ length: 300 }, (_, ticks) => footOf(at(ticks)))
  assert.ok(far.filter((value, ticks) => value < far[ticks - 1]).length >= 3)
  assert.ok(far.every(value => value < 10))
})

test("a portal that opens is two high bands, with rings that spread under them", () => {
  const { at } = played(36)
  const flat = ticks => at(ticks).filter(({ corners }) => corners[1] === corners[10])
  near(Math.max(...at(10).map(({ corners }) => corners[1])) * 5, 50)
  assert.deepEqual([5, 20, 30].map(ticks => flat(ticks).length), [10, 20, 20])
  const wide = ticks => Math.max(...flat(ticks).map(({ corners: [x,, z] }) => Math.hypot(x, z))) * 5
  near(wide(9), 10 - 55 / 60)
  assert.equal(at(100).length, 0)
})

test("a Bowling Bash is two crowns that open over a faint ring", () => {
  const { at } = played(73)
  const crowns = ticks => at(ticks).filter(({ texture }) => texture === "ring_blue.tga")
  assert.deepEqual([2, 7, 18, 20].map(ticks => crowns(ticks).length), [10, 20, 20, 0])
  const wide = quads => Math.max(...quads.map(({ corners: [x,, z] }) => Math.hypot(x, z))) * 5
  near(wide(crowns(0)), 8.47)
  assert.ok(wide(crowns(4)) > wide(crowns(0)))
  near(at(30)[0].color[3], 45 / 255)
  assert.equal(at(51).length, 0)
})

test("a teleport leaves four columns of light, the thinnest the highest", () => {
  const { at } = played(314)
  assert.equal(at(5).length, 80)
  assert.deepEqual(look(314, 20), ["ring_purple.tga", "100,100,255", true])
  const heights = [1.8, 2, 2.2, 2.4].map(out => topOf(at(80).filter(({ corners }) => Math.abs(Math.hypot(corners[6], corners[8]) * 5 - out) < 0.01)))
  assert.ok(heights.every((height, index) => !index || height < heights[index - 1]))
  assert.deepEqual([4, 30].map(ticks => alphaOf(at(ticks))), [25, 75])
  assert.equal(at(96).length, 0)
})

test("a couple's cast draws a heart, which faces the camera and stays where it was cast", () => {
  let east = 0
  const { at } = played(343, { place: () => [east, 0, 0] })
  const spots = () => [...new Set(at(60).map(({ anchor: [x,, z] }) => `${Math.round(x * 50)} ${Math.round(-z * 50)}`))].map(spot => spot.split(" ").map(Number))
  const places = spots()
  assert.equal(places.length, 20)
  assert.deepEqual([Math.min(...places.map(([, north]) => north)), places.find(([, north]) => north === Math.min(...places.map(([, other]) => other)))[0]], [-162, 0], "its tip is nearest")
  east = 5
  assert.deepEqual(spots(), places)
  assert.equal(at(60).length, 400)
})

test("a portal gets ready with ripples that spread over the ground, for two seconds", () => {
  const { at } = played(316)
  assert.deepEqual([5, 15, 25].map(ticks => at(ticks).length), [20, 40, 60])
  near(footOf(at(9)), 5)
  near(alphaOf(at(9)), 216)
  assert.ok(topOf(at(25)) < 3, "flat")
  assert.ok(at(100).length > 0)
  assert.equal(at(160).length, 0)
})

test("a large portal has three columns, ripples and arcs of cloud, and stays for long", () => {
  const { at } = played(317)
  const count = ticks => Object.fromEntries(textures(at(ticks)).map(name => [name, at(ticks).filter(({ texture }) => texture === name).length]))
  assert.deepEqual(count(0), { "magic_violet.tga": 60 })
  assert.deepEqual(count(30), { "cloud11.tga": 80, "magic_violet.tga": 60, "ring_blue.tga": 60 })
  assert.ok(at(3000).length > 100)
})

test("a Volcano is four rings of fire that spread and fade", () => {
  const { at } = played(225)
  assert.deepEqual(look(225, 20), ["ring_red.tga", "255,255,255", false])
  near(footOf(at(9)), 7)
  assert.deepEqual([4, 9, 59].map(ticks => alphaOf(at(ticks))), [100, 200, 100])
  assert.equal(at(111).length, 0)
})

test("the aura of a level 99 character turns for as long as it is there, and is there once", () => {
  const npc = {}
  const { at, shown } = played(200, { on: npc })
  assert.equal(at(9000).length, 63)
  shown.play(200, () => [0, 0, 0], { start: 2000, on: npc })
  assert.equal(at(9000).length, 63, "once for each character")
  shown.play(200, () => [0, 0, 0], { start: 2000, on: {} })
  assert.equal(at(9000).length, 126)
})

test("the sparkles of Detoxify rise beside a character, and are gone with the effect", () => {
  const { at } = played(21)
  assert.deepEqual(textures(at(30)), ["particle2"])
  assert.equal(at(30).length, 6)
  assert.equal(at(101).length, 0)
})

test("the hit of Jupitel Thunder is a ball of lightning and flashes about a character", () => {
  const { at } = played(94)
  assert.deepEqual(textures(at(5)), ["thunder_pang.bmp"])
  assert.equal(textures(at(25)).length, 2)
  near(middle(at(5)[0])[1], 5)
  assert.equal(at(251).length, 0)
})

test("the flame of a torch burns over a character as large as it is drawn, without the settings of a map", () => {
  const { at } = played(47)
  const [flame] = at(10)
  assert.deepEqual([flame.texture, flame.scale], ["torch_01", 1])
  near(flame.anchor[1] * 5, 10)
  assert.equal(at(251).length, 0)
})

test("the bubbles of an NPC are one of four films", () => {
  const names = new Set(Array.from({ length: 20 }, (_, seed) => played(109, { random: seeded(seed) }).at(5)[0].texture))
  assert.ok(names.size > 1)
  for (const name of names) assert.match(name, /^bubble[1-4]$/)
})

test("the gas of an NPC is the film of the Ant Hell", () => {
  assert.deepEqual(textures(played(110).at(5)), ["gaspush"])
})

test("a pillar of light rises about an NPC, and sinks again", () => {
  const { at } = played(231)
  assert.deepEqual(textures(at(300)), ["ring_blue.tga"])
  assert.equal(at(300).length, 80)
  assert.equal(at(921).length, 0)
})

test("an NPC stands in a shaft of light, a wide one or a short one, for as long as it is there", () => {
  const sizes = [307, 322, 324].map(id => {
    const quads = played(id).at(5000)
    assert.deepEqual(textures(quads), ["cloud11.tga"])
    return [footOf(quads), topOf(quads)].map(Math.round)
  })
  assert.deepEqual(sizes, [[4, 300], [8, 300], [4, 60]])
})

test("bats circle about an NPC", () => {
  const { at } = played(359)
  for (let ticks = 0; ticks < 100; ticks++) at(ticks)
  const [bat] = at(100)
  near(Math.hypot(bat.anchor[0], bat.anchor[2]) * 5, 16, 0.1)
  assert.equal(at(4001).length, 0)
})

test("the great portal of an NPC is that of Juperos, and closes in the end", () => {
  const { at } = played(561)
  assert.deepEqual(textures(at(100)), ["cloud11.tga", "magic_violet.tga"])
  assert.equal(at(2001).length, 0)
})

test("the smoke of an NPC is one to four puffs, which rise and fade", () => {
  const counts = new Set(Array.from({ length: 30 }, (_, seed) => played(44, { random: seeded(seed) }).at(10).length))
  assert.deepEqual([...counts].sort(), [1, 2, 3, 4])
  const { at } = played(44)
  const up = ticks => at(ticks)[0].anchor[1] * 5
  assert.ok(up(0) > 9 && up(30) > up(0) + 8)
  assert.ok(at(45)[0].alpha < at(30)[0].alpha)
})

test("the smoke of a dragon is a single puff", () => {
  for (let seed = 0; seed < 10; seed++) assert.equal(played(373, { random: seeded(seed) }).at(10).length, 1)
})

test("a poison attack is a purple light every five ticks, two to seven units beside the character", () => {
  const { at } = played(20)
  assert.deepEqual([0, 20, 60, 90].map(ticks => at(ticks).length), [1, 5, 8, 2])
  assert.deepEqual(textures(at(20)), ["particle3"])
  for (const { anchor: [x, y, z] } of at(50)) {
    const out = Math.hypot(x, z) * 5
    assert.ok(out > 1.99 && out < 7.01 && y > 0)
  }
})

test("venom bubbles up from the ground for two minutes, a light every five ticks", () => {
  const { at } = played(171)
  for (const ticks of [20, 2000, 9900]) assert.ok([2, 3].includes(at(ticks + 3).length))
  assert.ok(at(9903).every(({ anchor }) => anchor[1] * 5 < 6))
})

test("the heart with wings shows each of its pictures once", () => {
  const { at } = played(363)
  assert.deepEqual([0, 1, 2, 60].map(ticks => at(ticks)[0].frame), [1, 1, 2, 31])
  assert.equal(at(60)[0].action, 0)
  assert.equal(at(67).length, 0)
})

test("the heart without wings is shorter", () => {
  const { at } = played(364)
  assert.equal(at(20)[0].action, 1)
  assert.equal(at(29).length, 0)
})

test("the mark of a target closes in on a character, lies over the ground and flickers", () => {
  const { at } = played(60)
  assert.deepEqual(textures(at(5)), ["lockon128.tga"])
  assert.equal(at(5).length, 2)
  const far = ticks => Math.hypot(at(ticks)[0].corners[0], at(ticks)[0].corners[2]) * 5 / Math.SQRT2
  near(far(4), 25)
  near(far(50), 10)
  near(middle(at(5)[0])[1], 2)
  assert.deepEqual([0, 9, 12].map(ticks => Math.round(at(ticks)[0].color[1] * 255)), [135, 0, 254])
})

test("the mark of the first in rank lies under a character and turns", () => {
  const { at } = played(159)
  const corner = ticks => at(ticks)[0].corners.slice(0, 3).map(value => value * 5)
  near(corner(0)[0], -4)
  near(corner(40)[0], 4)
  near(corner(0)[1], 2)
})

test("the flame of a Fire Ivy rises from five to thirty units above the ground", () => {
  const { at } = played(118)
  assert.deepEqual(textures(at(0)), ["fire_ivy.bmp"])
  assert.deepEqual(at(0)[0].blend, [5, 2], "light, for its picture has a black ground")
  near(middle(at(0)[0])[1], 5)
  near(middle(at(200)[0])[1], 25)
  assert.equal(at(251).length, 0)
})

test("a Safety Wall is its film within four walls", () => {
  const { at } = played(13)
  const walls = ticks => at(ticks).filter(({ corners }) => corners)
  assert.deepEqual(textures(at(5)), ["ring_blue.tga", "safetywall"])
  assert.equal(walls(5).length, 4)
  near(topOf(walls(0)), 40)
  near(topOf(walls(50)), 27.5)
  assert.deepEqual([0, 3, 50].map(ticks => alphaOf(walls(ticks))), [30, 120, 180])
  for (const { corners } of walls(5)) near(Math.hypot(corners[6], corners[8]) * 5, Math.hypot(3, 2.6))
})

test("a sphere of fire stands about a character", () => {
  const { at } = played(63)
  const quads = at(10)
  assert.equal(quads.length, 50)
  for (const { corners } of quads) near(Math.hypot(corners[0] * 5, corners[1] * 5 - 10, corners[2] * 5), 13.5)
  assert.equal(at(251).length, 0)
})

test("the lights of a strong character rise for as long as it is there, and go out above its head", () => {
  const { at } = played(362)
  const counts = Array.from({ length: 2000 }, (_, ticks) => at(ticks))
  assert.ok(counts.slice(700).some(quads => quads.length > 1))
  for (const quads of counts) {
    for (const quad of quads) {
      const up = middle(quad)[1]
      assert.ok(up >= 0 && up < 30.2)
      if (up > 25) assert.ok(quad.color[3] * 255 < 126)
    }
  }
})

test("the swirl of a blow that is dodged brightens, rises and goes out", () => {
  const { at } = played(462)
  assert.ok(at(2).length < 30)
  assert.equal(at(40).length, 120)
  assert.ok(at(40).every(quad => Math.abs(Math.hypot(middle(quad)[0], middle(quad)[2]) - 3.5) < 1.5))
  const high = ticks => at(ticks).reduce((sum, quad) => sum + middle(quad)[1], 0) / at(ticks).length
  const before = high(40)
  assert.ok(high(60) > before)
  assert.ok(alphaOf(at(90)) < 100)
  assert.equal(at(131).length, 0)
})

test("the spheres of Steel Body light up beside a character one after another, without end", () => {
  const { at } = played(203)
  for (const ticks of [5, 500, 5000]) {
    const quads = at(ticks)
    assert.ok(quads.length >= 3 && quads.every(({ texture }) => /^super[1-5]\.bmp$/.test(texture)))
    for (const quad of quads) near(Math.hypot(middle(quad)[0], middle(quad)[2]), 4)
  }
})

test("a spell that is thrown back opens shells of light at the right of the character", () => {
  const { at } = played(438)
  assert.deepEqual([2, 10].map(ticks => at(ticks).length), [80, 160])
  const east = at(10).map(quad => middle(quad)[0])
  assert.ok(Math.min(...east) >= 3 && Math.max(...east) <= 11)
  assert.equal(alphaOf(at(10)), 60)
  assert.equal(at(51).length, 0)
})

test("spirit spheres are absorbed in two high columns of blue light within two low bands", () => {
  const { at } = played(253)
  assert.deepEqual(look(253, 20), ["ring_blue.tga", "100,100,255", true])
  const quads = at(38)
  assert.equal(quads.length, 80)
  assert.ok(topOf(quads) > 25)
  assert.ok(topOf(quads.filter(({ corners }) => Math.hypot(corners[0], corners[2]) * 5 > 7)) < 15)
  assert.equal(at(81).length, 0)
})

test("a burst of beams comes from above a character, and grows as it fades", () => {
  const { at } = played(377)
  assert.equal(at(5).length, 64)
  const long = ticks => Math.max(...at(ticks).map(({ corners: [x, y, z] }) => Math.hypot(x * 5, y * 5 - 12, z * 5)))
  near(long(4), 17)
  near(long(19), 62)
  assert.deepEqual([4, 9, 20].map(ticks => alphaOf(at(ticks))), [50, 100, 70])
  assert.equal(at(47).length, 0)
})

test("plates of light fly from the place of a blow after a moment", () => {
  let east = 0
  const { at } = played(276, { place: () => [east, 0, 0] })
  assert.equal(at(25).length, 0)
  const far = ticks => Math.max(...at(ticks).map(quad => Math.hypot(...middle(quad))))
  const before = far(40)
  assert.equal(at(40).length, 80)
  assert.ok(far(50) > before + 19)
  assert.ok(alphaOf(at(40)) <= 150)
  assert.deepEqual(at(50)[0].blend, [5, 2])
  const spot = [...at(50)[0].anchor]
  east = 3
  assert.deepEqual(at(50)[0].anchor, spot, "they stay where the blow fell")
  assert.equal(at(81).length, 0)
})

test("eight spikes of ice shoot out of the ground where a character freezes, and fade", () => {
  const { at } = played(28)
  const top = ticks => topOf(at(ticks))
  assert.equal(at(0).length, 32)
  assert.ok(top(0) < 3)
  assert.ok(top(19) > 15 && top(19) < 30)
  assert.equal(top(25), top(19), "they stop after twenty ticks")
  assert.deepEqual([20, 34].map(ticks => alphaOf(at(ticks))), [200, 100])
  assert.equal(at(40).length, 0)
})

test("the trail of a Frost Diver is a spike a tick, from behind the character", () => {
  const { at } = played(27)
  assert.deepEqual([0, 1, 2, 10].map(ticks => at(ticks).length), [4, 8, 12, 12])
  assert.equal(at(42).length, 0)
})

test("the rings of Ganbantein are white, spread as they lean over and are gone in half a second", () => {
  const { at } = played(223)
  assert.deepEqual(textures(at(5)), ["ring_white.tga"])
  near(footOf(at(0)), 4.3)
  near(footOf(at(20)), 4 + 0.3 * 21)
  assert.ok(topOf(at(9)) < 15 * 1.15)
  assert.deepEqual([at(0), at(9), at(10), at(33)].map(alphaOf), [20, 200, 192, 8])
  assert.equal(at(34).length, 0)
})

test("bubbles surround a character for two seconds, drawn as they are and once more as light", () => {
  const { at } = played(843)
  assert.deepEqual([0, 1, 26].map(ticks => textures(at(ticks))[0]), ["W_bubble02.tga", "W_bubble03.tga", "W_bubble01.tga"])
  assert.equal(at(40).length, 160)
  assert.deepEqual(new Set(at(40).map(({ blend }) => blend[1])), new Set([2, 6]))
  assert.deepEqual([at(0), at(29), at(73), at(100)].map(alphaOf), [6, 180, 180, 72])
  near(topOf(at(40)), 26.6, 0.1)
  assert.equal(at(120).length, 0)
})

test("the sand of a Sand Attack flies up as eighty pale grains and is gone in a second", () => {
  const { at } = played(310)
  assert.equal(at(15).length, 80)
  assert.deepEqual(look(310, 15), ["thunder_center.bmp", "250,250,150", true])
  const heights = ticks => at(ticks).map(quad => middle(quad)[1])
  assert.ok(Math.max(...heights(15)) < 0.6 * 16)
  assert.ok(Math.min(...heights(40)) > 0.2 * 30)
  assert.ok(alphaOf(at(9)) <= 135 && alphaOf(at(60)) < 20)
  assert.equal(at(64).length, 0)
})

test("the sparks of a Cart Termination burst out after half a second, slow down and go out", () => {
  const { at } = played(518)
  assert.equal(at(29).length, 0)
  const far = ticks => at(ticks).map(quad => Math.hypot(...middle(quad)))
  assert.equal(far(30).length, 48)
  for (const [ticks, distance] of [[30, 1], [54, 25], [55, 26], [57, 27.71]]) for (const one of far(ticks)) near(one, distance)
  for (const quad of at(40)) assert.ok(middle(quad)[1] >= 0)
  assert.deepEqual([at(54), at(55), at(74)].map(alphaOf), [230, 224, 110])
  assert.equal(at(94).length, 0)
})

test("the bubbles of Hatred come four at a time, flash on their way up and are gone in two seconds and a quarter", () => {
  const { at } = played(543)
  assert.deepEqual([at(1), at(4)].map(alphaOf), [15, 60])
  assert.deepEqual([at(5).length, at(13).length], [8, 16])
  assert.equal(at(14).filter(quad => quad.texture === "pok3.tga").length, 1, "the fourth of the first four flashes at its fourteenth tick")
  assert.deepEqual(at(30).every(({ color }) => color.slice(0, 3).map(value => value * 255).join() === "150,150,250"), true)
  assert.ok(at(60).length > 50)
  assert.equal(at(134).length, 0)
})

test("the slashes of Kaizel run outwards and fade", () => {
  const { at } = played(590)
  assert.equal(at(14).length, 0)
  const begun = at(16)
  assert.equal(begun.length, 24)
  const reach = quads => Math.max(...quads.map(quad => Math.hypot(quad.corners[9], quad.corners[11]))) * 5
  near(reach(begun), 9)
  assert.equal(alphaOf(begun), 10)
  assert.equal(alphaOf(at(21)), 35)
  assert.ok(reach(at(21)) > 20)
  assert.equal(at(42).length, 0)
})

test("the petals of Comfort open, stay a while and fade", () => {
  const { at } = played(488)
  const open = at(95)
  assert.equal(open.length, 8 * 21)
  assert.equal(alphaOf(open), 95)
  assert.ok(topOf(open) > 25)
  assert.equal(alphaOf(at(159)), 45)
  assert.equal(at(205).length, 0)
  assert.ok(topOf(played(488).at(10)) < 10)
})

test("the whirl of Mild Wind stands over the character and is gone in a second and two thirds", () => {
  const { at } = played(461)
  const whirl = ticks => at(ticks).filter(quad => quad.texture === "storm2.tga")
  assert.equal(whirl(0).length, 10)
  assert.equal(at(30).length, 10 + 2 * 4 * 21)
  assert.deepEqual([39, 59, 79].map(ticks => alphaOf(whirl(ticks))), [40, 40, 20])
  near(topOf(whirl(80)), 50, 0.1)
  assert.equal(at(99).length, 0)
})

test("the sign of an element stands over the character, and its smallest layer stays longest", () => {
  const { at } = played(470)
  assert.deepEqual([...new Set(at(10).map(quad => quad.texture))], ["hanmoon4.tga"])
  assert.deepEqual(at(18).map(quad => alphaOf([quad])).sort((a, b) => a - b), [70, 90, 110, 130, 150, 170, 190, 210, 230, 247])
  assert.equal(at(100).length, 1)
  assert.equal(alphaOf(at(139)), 247)
  assert.equal(at(189).length, 0)
  assert.deepEqual([467, 471, 472, 473].map(id => played(id).at(10)[0].texture), ["hanmoon1.tga", "hanmoon7.tga", "hanmoon5.tga", "hanmoon6.tga"])
})

test("the sparkles of Amp begin one after another, rise and go out", () => {
  const { at } = played(848)
  assert.deepEqual([at(0).length, at(10).length, at(49).length, at(100).length], [2, 12, 48, 48])
  assert.equal(alphaOf(at(120)), 200)
  assert.equal(at(149).length, 0)
  assert.ok(played(848).at(40).every(({ color: [red, green, blue] }) => red === green && blue === 1))
})

test("the ribbons of Baby spread about the character and fade", () => {
  const { at } = played(408)
  const reach = quads => Math.max(...quads.map(({ corners }) => Math.hypot(...corners.slice(0, 3)))) * 5
  assert.equal(at(25).length, 20 * 20)
  const early = reach(at(25))
  assert.equal(alphaOf(at(50)), 50)
  assert.ok(reach(at(90)) > early)
  assert.equal(at(114).length, 0)
})

test("the splinters of Snatch fly out after a second, where the Rogue was", () => {
  let east = 0
  const { at } = played(227, { place: () => [east, 0, 0] })
  assert.equal(at(69).length, 0)
  east = 10
  const flying = at(110)
  assert.equal(flying.length, 80)
  assert.ok(flying.every(({ anchor }) => Math.hypot(...anchor) * 5 > 12))
  assert.equal(alphaOf(flying), 150)
  assert.equal(at(145).length, 0)
})

test("a Soul Link writes its letters one after another from the left to the right", () => {
  const { at } = played(503)
  const written = ticks => at(ticks).filter(quad => quad.texture.startsWith("soul_"))
  const names = quads => [...new Set(quads.map(quad => quad.texture))].join()
  assert.equal(names(written(20)), "soul_s.tga")
  assert.equal(names(written(70)), "soul_s.tga,soul_o.tga,soul_u.tga,soul_l.tga")
  const across = quads => quads.map(({ corners }) => Math.round((corners[0] + corners[3]) / 2 * 5))
  assert.deepEqual([...new Set(across(written(75)))], [-22, -16, -10, -4])
  assert.equal(names(written(175)), "soul_u.tga,soul_l.tga,soul_i.tga,soul_n.tga,soul_k.tga")
  assert.equal(written(299).length, 0)
})

test("the light of a Soul Link sweeps to the right and leaves small lights behind until its third second", () => {
  const { at } = played(503)
  const lights = ticks => at(ticks).filter(quad => quad.texture === "whitelight.tga")
  const right = quad => (quad.corners[0] + quad.corners[3]) / 2 * 5
  assert.ok(right(lights(1)[0]) < -28)
  for (let ticks = 20; ticks < 140; ticks += 20) at(ticks)
  const trail = lights(140)
  assert.ok(right(trail[0]) > 20)
  assert.ok(trail.length > 400)
  for (let ticks = 160; ticks < 280; ticks += 20) at(ticks)
  assert.equal(lights(280).length, 0)
})

test("the red bubbles of Warmth stay until they are ended, and light up slowly", () => {
  const actor = {}, { shown, at } = played(418, { on: actor })
  assert.equal(at(1).length, 8 * 3)
  assert.ok(alphaOf(at(20)) <= 20)
  for (let ticks = 40; ticks < 600; ticks += 20) at(ticks)
  assert.ok(at(600).length > 0)
  shown.end(418, {})
  assert.ok(at(601).length > 0, "somebody else's goes on")
  shown.end(418, actor)
  assert.equal(at(602).length, 0)
})

test("clouds come up about the player at the height of the map's zero, stay where they are and can be left out", () => {
  let east = 0
  const { shown, at } = played(233, { place: () => [east, 7, 0] })
  for (let ticks = 0; ticks <= 90; ticks += 30) at(ticks)
  const before = at(90)
  assert.equal(before.length, 160)
  assert.equal(alphaOf(before), 158)
  assert.deepEqual(textures(before), ["cloud1.tga", "cloud2.tga", "cloud4.tga"])
  assert.ok(before.every(({ anchor }) => Math.abs(anchor[0]) <= 31 && anchor[1] <= 0 && anchor[1] > -2))
  east = 100
  assert.ok(at(91).every(({ anchor }) => Math.abs(anchor[0]) <= 31), "they do not go along")
  assert.equal(shown.quads(camera, 1000 + 92 * tick, { weather: false }).length, 0)
  for (let ticks = 120; ticks <= 1200; ticks += 30) at(ticks)
  assert.ok(at(1200).some(({ anchor }) => anchor[0] > 60), "those that went out come up where the player is now")
})

test("fog takes three seconds to thicken, twice as many puffs as there are clouds", () => {
  const { at } = played(515)
  for (let ticks = 0; ticks < 180; ticks += 30) at(ticks)
  const fog = at(180)
  assert.equal(fog.length, 320)
  assert.equal(alphaOf(fog), 169)
  assert.ok(fog.every(({ anchor }) => anchor[1] * 5 >= 19.9 && anchor[1] * 5 < 25))
  const hill = played(515, { ground: x => x / 2 })
  hill.at(0)
  assert.ok(hill.at(1).every(({ anchor }) => Math.abs(anchor[1] - 4 - anchor[0] / 2) <= 1.01), "it goes up a hill")
  assert.deepEqual(look(515, 20).slice(1), ["252,171,143", false])
})

test("the clouds below a map pass it by from the west to the east", () => {
  const { at } = played(516)
  for (let ticks = 0; ticks < 60; ticks += 30) at(ticks)
  const middle = quads => quads.reduce((sum, { anchor }) => sum + anchor[0], 0) / quads.length
  const before = at(60), was = middle(before)
  for (let ticks = 90; ticks < 270; ticks += 30) at(ticks)
  assert.ok(middle(at(270)) > was + 2)
  assert.ok(before.every(({ anchor }) => anchor[1] * 5 <= -39.9))
})

test("the sparks of a firework rise unseen, burst apart and go out", () => {
  const { at } = played(297)
  const run = (from, to) => { for (let ticks = from; ticks < to; ticks += 30) at(ticks) }
  run(0, 450)
  assert.equal(at(450).length, 0)
  run(480, 520)
  const burst = at(520)
  assert.equal(burst.length, 8, "each with a fainter one where it was")
  assert.ok(burst.every(({ anchor }) => anchor[1] * 5 > 20))
  run(550, 780)
  assert.equal(at(780).length, 0)
  run(810, 2520)
  assert.ok(at(2520).length > 0, "they rise again")
})

const gameRoot = process.env.BIFROST_GAME_ASSETS
test("the install has every picture and sprite they are drawn with", { skip: gameRoot ? false : "BIFROST_GAME_ASSETS is not set" }, async () => {
  const { openAssets } = await import("../../server/assets.mjs")
  const assets = await openAssets(gameRoot)
  try {
    const known = new Set(assets.names())
    for (const id of Object.keys(playedEffects).map(Number)) {
      const { at, used } = played(id)
      for (let ticks = 0; ticks < 300; ticks++) at(ticks)
      assert.deepEqual([...used].filter(file => !known.has(`data/${file.toLowerCase()}`)), [], `effect ${id}`)
    }
  } finally {
    await assets.close()
  }
})

test("the install has the simpler films, and the ones they stand for", { skip: gameRoot ? false : "BIFROST_GAME_ASSETS is not set" }, async () => {
  const { openAssets } = await import("../../server/assets.mjs")
  const { simpleFilms } = await import("../render/effects.mjs")
  const assets = await openAssets(gameRoot)
  try {
    const known = new Set(assets.names())
    assert.deepEqual(Object.entries(simpleFilms).flat().filter(name => !known.has(`data/texture/effect/${name}.str`)), [])
  } finally {
    await assets.close()
  }
})
