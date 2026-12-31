// How the world is drawn: the display settings, the sprite smoother, the edge colour of cut-out textures
// and the packing of sprite pictures into one texture.
import assert from "node:assert/strict"
import { test } from "node:test"
import { Assets, imageKind } from "../assets.mjs"
import { createDisplay, defaultDisplay } from "../display.mjs"
import { spreadEdgeColour } from "../formats/edges.mjs"
import { enlarge, xbrz } from "../formats/xbrz.mjs"
import { SpriteSheet, packFrames } from "../render/sprites.mjs"
import { gridPlaces, skillColumns } from "../skill-grid.mjs"
import { onDark, onLight } from "../ui/dom.mjs"

const K = [0, 0, 0, 255]
const W = [255, 255, 255, 255]
const none = [0, 0, 0, 0]
const picture = rows => ({ width: rows[0].length, height: rows.length, rgba: Uint8Array.from(rows.flat(2)) })
const pixelOf = (image, x, y) => [...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]

function memory(initial = {}) {
  const kept = new Map(Object.entries(initial))
  return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), kept }
}

test("display settings start from the defaults, keep what is chosen and tell who listens", () => {
  const storage = memory()
  const display = createDisplay({ storage })
  assert.deepEqual(display.settings, { ...defaultDisplay })
  const seen = []
  const stop = display.onChange(settings => seen.push(settings))
  display.set("smooth", 4)
  display.set("shadows", false)
  assert.equal(seen.length, 2)
  assert.equal(seen[1].smooth, 4)
  assert.equal(seen[1].shadows, false)
  // The same value again, a value that makes no sense and a setting that does not exist change nothing.
  display.set("smooth", 4)
  display.set("smooth", 3)
  display.set("glow", "yes")
  display.set("colour", true)
  assert.equal(seen.length, 2)
  stop()
  display.set("glow", false)
  assert.equal(seen.length, 2)
  // The next visit finds them.
  assert.deepEqual(createDisplay({ storage }).settings, { sharp: true, smooth: 4, shadows: false, glow: false, weather: true, shake: true, hd: true, effects: "full", theme: "night", skin: "" })
  // Weather can be toggled and persisted too.
  createDisplay({ storage }).set("weather", false)
  assert.equal(createDisplay({ storage }).settings.weather, false)
  // The look of the windows is one of them, and only the looks there are.
  const themed = createDisplay({ storage })
  themed.set("theme", "prerenewal")
  assert.equal(createDisplay({ storage }).settings.theme, "prerenewal")
  themed.set("theme", "night")
  themed.set("theme", "neon")
  assert.equal(createDisplay({ storage }).settings.theme, "night")
  // So is the install's skin, named as its folder is; a name that would leave the skin folder is not taken.
  themed.set("skin", "scribbling kid")
  themed.set("skin", "../data")
  themed.set("skin", "..")
  assert.equal(createDisplay({ storage }).settings.skin, "scribbling kid")
})

test("a chosen skin's interface pictures are read from its folder, and everything else from the game's own", async t => {
  const asked = []
  t.mock.method(globalThis, "fetch", async url => {
    asked.push(decodeURIComponent(url))
    if (url.endsWith("list.json")) return new Response(JSON.stringify({ skins: [{ name: "blue", files: ["basic_interface/titlebar_mid.bmp"] }] }))
    return new Response(new Uint8Array([1]))
  })
  const assets = new Assets("token")
  const folder = `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/`
  const [blue] = await assets.skins()
  assets.useSkin(blue)
  await assets.bytes(`${folder}basic_interface/titlebar_mid.bmp`)
  await assets.bytes(`${folder}basic_interface/titlebar_left.bmp`)
  await assets.bytes("data/sprite/poring.spr")
  assert.deepEqual(asked.slice(1), [
    "/assets/token/skin/blue/basic_interface/titlebar_mid.bmp",
    `/assets/token/${folder}basic_interface/titlebar_left.bmp`,
    "/assets/token/data/sprite/poring.spr",
  ])
  // Back to the game's own: the skin's picture is read again from the interface folder.
  assets.useSkin(undefined)
  await assets.bytes(`${folder}basic_interface/titlebar_mid.bmp`)
  assert.equal(asked.at(-1), `/assets/token/${folder}basic_interface/titlebar_mid.bmp`)
})

test("display settings that were saved wrongly fall back to the defaults, one by one", () => {
  assert.deepEqual(createDisplay({ storage: memory({ "bifrost.display": "{not json" }) }).settings, { ...defaultDisplay })
  const mixed = memory({ "bifrost.display": JSON.stringify({ smooth: 7, glow: false, sharp: "no" }) })
  assert.deepEqual(createDisplay({ storage: mixed }).settings, { ...defaultDisplay, glow: false })
  // A browser that keeps nothing still works.
  const display = createDisplay({ storage: undefined })
  display.set("hd", false)
  assert.equal(display.settings.hd, false)
})

test("only the settings a player changed are kept, and an old save's Original look gives way to Night", () => {
  const storage = memory()
  createDisplay({ storage }).set("glow", false)
  assert.deepEqual(JSON.parse(storage.kept.get("bifrost.display")), { version: 2, glow: false })
  // Saves from before kept every setting; their Original look was the old default, not a choice.
  const old = { sharp: true, smooth: 2, shadows: true, glow: true, hd: true, theme: "original" }
  assert.deepEqual(createDisplay({ storage: memory({ "bifrost.display": JSON.stringify(old) }) }).settings, { ...defaultDisplay, smooth: 2 })
  assert.equal(createDisplay({ storage: memory({ "bifrost.display": JSON.stringify({ theme: "classic" }) }) }).settings.theme, "night")
  // Chosen since, it stays.
  const chosen = memory()
  createDisplay({ storage: chosen }).set("theme", "original")
  assert.equal(createDisplay({ storage: chosen }).settings.theme, "original")
})

test("the smoother doubles a picture and leaves a flat one flat", () => {
  const flat = picture([[W, W], [W, W]])
  const big = xbrz(flat.rgba, 2, 2, 2)
  assert.equal(big.width, 4)
  assert.equal(big.height, 4)
  // Outside the picture there is nothing, so its four outermost corners are rounded off like any other
  // outline: a little see-through, still white. Everything else of a flat picture stays as it is.
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const corner = (x === 0 || x === 3) && (y === 0 || y === 3)
      assert.deepEqual(pixelOf(big, x, y), corner ? [255, 255, 255, 201] : W, `pixel ${x},${y}`)
    }
  }
})

test("the smoother turns a stair-step into a slope", () => {
  const steps = picture([
    [K, W, W],
    [K, K, W],
    [K, K, K],
  ])
  const big = xbrz(steps.rgba, 3, 3, 2)
  // The white pixel in the middle of the top row lies in the corner of a step: black to its left and
  // below. Along the slope its quarter is shaded half way; the rest of it stays white.
  assert.deepEqual(pixelOf(big, 2, 1), [128, 128, 128, 255])
  assert.deepEqual(pixelOf(big, 2, 0), W)
  assert.deepEqual(pixelOf(big, 3, 1), W)
  // A pixel in the middle of a straight edge is left alone.
  assert.deepEqual(pixelOf(big, 1, 1), K)
  assert.deepEqual(pixelOf(big, 0, 2), K)
  assert.deepEqual(pixelOf(big, 1, 3), K)
})

test("the smoother rounds an outline: see-through pixels are alike whatever colour they carry", () => {
  const pink = [255, 0, 255, 0]
  const square = picture([
    [none, pink, none],
    [pink, K, K],
    [none, K, K],
  ])
  const big = xbrz(square.rgba, 3, 3, 2)
  // The square's corners lose a little of the quarter that points outwards, and keep their colour.
  assert.deepEqual(pixelOf(big, 2, 2), [0, 0, 0, 201])
  assert.deepEqual(pixelOf(big, 5, 5), [0, 0, 0, 201])
  assert.deepEqual(pixelOf(big, 3, 2), K)
  assert.deepEqual(pixelOf(big, 3, 3), K)
  // A see-through pink is the same nothing as a see-through black.
  const plain = picture([[none, none, none], [none, K, K], [none, K, K]])
  assert.deepEqual([...big.rgba], [...xbrz(plain.rgba, 3, 3, 2).rgba])
  // A lone pixel is rounded, not eaten away: four times as large, its middle stays solid.
  const lone = xbrz(picture([[none, none, none], [none, K, none], [none, none, none]]).rgba, 3, 3, 4)
  for (const [x, y] of [[5, 5], [6, 5], [5, 6], [6, 6]]) assert.deepEqual(pixelOf(lone, x, y), K)
  assert.deepEqual(pixelOf(lone, 4, 4), [0, 0, 0, 82])
  assert.deepEqual(pixelOf(lone, 7, 7), [0, 0, 0, 82])
})

test("enlarging once is the picture itself; two, three and four times are that much larger", () => {
  const frame = picture([[K, W], [W, K]])
  assert.equal(enlarge(frame, 1).rgba, frame.rgba)
  for (const times of [2, 3, 4]) {
    const big = enlarge(frame, times)
    assert.equal(big.width, 2 * times)
    assert.equal(big.height, 2 * times)
    assert.equal(big.rgba.length, 4 * times * times * 4)
  }
  assert.throws(() => xbrz(frame.rgba, 2, 2, 5), RangeError)
  // The smoother also reads pictures that do not start on a four-byte boundary of their buffer.
  const shifted = new Uint8Array(new ArrayBuffer(17), 1, 16)
  shifted.set(frame.rgba)
  assert.deepEqual([...xbrz(shifted, 2, 2, 2).rgba], [...xbrz(frame.rgba, 2, 2, 2).rgba])
})

test("a cut-out texture's holes take the colour of their edge and stay holes", () => {
  const red = [200, 10, 10, 255]
  const strip = picture([[red, none, none, none]])
  assert.equal(spreadEdgeColour(strip.rgba, 4, 1, { reach: 1, wrap: false }), true)
  assert.deepEqual(pixelOf(strip, 1, 0), [200, 10, 10, 0])
  assert.deepEqual(pixelOf(strip, 2, 0), none)
  // Further in with a longer reach, and round the side of a picture that repeats.
  const deep = picture([[red, none, none, none]])
  spreadEdgeColour(deep.rgba, 4, 1, { reach: 2, wrap: false })
  assert.deepEqual(pixelOf(deep, 2, 0), [200, 10, 10, 0])
  assert.deepEqual(pixelOf(deep, 3, 0), none)
  const round = picture([[red, none, none, none]])
  spreadEdgeColour(round.rgba, 4, 1, { reach: 1, wrap: true })
  assert.deepEqual(pixelOf(round, 3, 0), [200, 10, 10, 0])
  // Between two colours a hole takes their mix.
  const blue = [10, 10, 200, 255]
  const between = picture([[red, none, blue]])
  spreadEdgeColour(between.rgba, 3, 1, { reach: 1, wrap: false })
  assert.deepEqual(pixelOf(between, 1, 0), [105, 10, 105, 0])
})

test("a texture without holes, or with nothing but holes, is left alone", () => {
  const solid = picture([[W, K], [K, W]])
  const before = [...solid.rgba]
  assert.equal(spreadEdgeColour(solid.rgba, 2, 2), false)
  assert.deepEqual([...solid.rgba], before)
  assert.equal(spreadEdgeColour(picture([[none, none]]).rgba, 2, 1), false)
})

test("sprite pictures are packed apart from each other, however wide one of them is", () => {
  const sizes = [{ width: 40, height: 80 }, { width: 300, height: 20 }, { width: 64, height: 64 }, { width: 10, height: 90 }]
  for (const gutter of [1, 4]) {
    const packed = packFrames(sizes, gutter)
    assert.equal(packed.fits, true)
    sizes.forEach((size, index) => {
      const place = packed.places[index]
      assert.ok(place.x >= gutter && place.y >= gutter, "a gutter at the texture's edge")
      assert.ok(place.x + size.width + gutter <= packed.width, `picture ${index} is inside the texture's width`)
      assert.ok(place.y + size.height + gutter <= packed.height, `picture ${index} is inside the texture's height`)
      sizes.forEach((other, otherIndex) => {
        if (otherIndex <= index) return
        const at = packed.places[otherIndex]
        const apart = place.x + size.width + gutter <= at.x || at.x + other.width + gutter <= place.x
          || place.y + size.height + gutter <= at.y || at.y + other.height + gutter <= place.y
        assert.ok(apart, `pictures ${index} and ${otherIndex} keep a gutter between them`)
      })
    })
  }
  assert.equal(packFrames([{ width: 5000, height: 10 }]).fits, false)
  assert.equal(packFrames(Array.from({ length: 40 }, () => ({ width: 1000, height: 1000 }))).fits, false)
})

// As much of a WebGL context as making a texture needs, on a graphics card that takes textures of up to `largest` pixels a side.
function fakeGl(largest = 16384) {
  const gl = { uploads: [], deleted: 0, mipmapped: 0, MAX_TEXTURE_SIZE: 100, getParameter: name => (name === 100 ? largest : null) }
  for (const [index, name] of ["TEXTURE_2D", "UNPACK_ALIGNMENT", "UNPACK_FLIP_Y_WEBGL", "UNPACK_PREMULTIPLY_ALPHA_WEBGL", "RGBA", "UNSIGNED_BYTE",
    "NEAREST", "LINEAR", "LINEAR_MIPMAP_LINEAR", "TEXTURE_MIN_FILTER", "TEXTURE_MAG_FILTER", "REPEAT", "CLAMP_TO_EDGE", "TEXTURE_WRAP_S",
    "TEXTURE_WRAP_T", "TEXTURE_MAX_LEVEL"].entries()) gl[name] = index + 1
  for (const name of ["bindTexture", "pixelStorei", "texParameteri", "texParameterf"]) gl[name] = () => {}
  gl.createTexture = () => ({})
  gl.deleteTexture = () => { gl.deleted++ }
  gl.generateMipmap = () => { gl.mipmapped++ }
  gl.getExtension = () => null
  gl.texImage2D = (target, level, format, width, height, border, sourceFormat, type, pixels) => gl.uploads.push({ width, height, pixels })
  return gl
}

const spr = () => ({
  indexedCount: 1,
  frames: [
    picture([[[200, 100, 50, 255], [255, 0, 255, 0]], [[10, 20, 30, 128], [200, 100, 50, 255]]]),
    picture([[K, K, K], [K, W, K]]),
  ],
})

test("a sprite sheet lays its pictures out in their own size, whatever size it keeps them in", () => {
  const gl = fakeGl()
  const sheet = new SpriteSheet(gl, spr(), { actions: [] })
  assert.equal(sheet.scale, 1)
  assert.equal(gl.mipmapped, 0)
  const first = sheet.frameRect({ sprType: 0, sprIndex: 0 })
  const second = sheet.frameRect({ sprType: 1, sprIndex: 0 })
  assert.deepEqual([first.width, first.height, second.width, second.height], [2, 2, 3, 2])
  const [width, height] = sheet.size
  assert.equal(Math.round((first.u1 - first.u0) * width), 2)
  assert.equal(Math.round((second.v1 - second.v0) * height), 2)

  // Smoothed four times: the same layout sizes, four times the room in the texture, and a new texture.
  sheet.build(spr(), 4)
  assert.equal(sheet.scale, 4)
  assert.equal(gl.deleted, 1)
  assert.equal(gl.mipmapped, 1)
  assert.deepEqual([first.width, first.height], [2, 2])
  assert.equal(Math.round((first.u1 - first.u0) * sheet.size[0]), 8)
  assert.equal(Math.round((second.u1 - second.u0) * sheet.size[0]), 12)
})

test("a sprite sheet holds colour multiplied by opacity, so a see-through pixel carries none", () => {
  const gl = fakeGl()
  const sheet = new SpriteSheet(gl, spr(), { actions: [] })
  const { pixels, width } = gl.uploads[0]
  const rect = sheet.frameRect({ sprType: 0, sprIndex: 0 })
  const at = (dx, dy) => {
    const offset = ((Math.round(rect.v0 * sheet.size[1]) + dy) * width + Math.round(rect.u0 * sheet.size[0]) + dx) * 4
    return [...pixels.subarray(offset, offset + 4)]
  }
  assert.deepEqual(at(0, 0), [200, 100, 50, 255])
  assert.deepEqual(at(1, 0), [0, 0, 0, 0]) // was pink and see-through
  assert.deepEqual(at(0, 1), [5, 10, 15, 128]) // half see-through: half the colour
})

test("a sprite too large to keep smoothed is kept as it is", () => {
  const gl = fakeGl()
  const large = { indexedCount: 1, frames: [{ width: 1500, height: 1500, rgba: new Uint8Array(1500 * 1500 * 4) }] }
  const sheet = new SpriteSheet(gl, large, { actions: [] }, 4)
  assert.equal(sheet.smooth, 4)
  assert.equal(sheet.scale, 2)
  assert.notEqual(sheet.frameRect({ sprType: 0, sprIndex: 0 }).u0, undefined)

  // A phone that takes smaller textures than the sheets may be would show nothing at all.
  const phone = new SpriteSheet(fakeGl(2048), large, { actions: [] }, 4)
  assert.equal(phone.scale, 1)
  assert.ok(Math.max(...phone.size) <= 2048)
  assert.notEqual(phone.frameRect({ sprType: 0, sprIndex: 0 }).u0, undefined)
})

test("skills sit where the game's tree puts them, and the rest follow after the last such row", () => {
  assert.equal(skillColumns, 7)
  // Slots count row by row: 0 is the first place, 7 the first of the second row, 9 the third of it.
  assert.deepEqual(gridPlaces([{ slot: 0 }, { slot: 7 }, { slot: 9 }]), [{ column: 1, row: 1 }, { column: 1, row: 2 }, { column: 3, row: 2 }])
  // A skill the game gives no place (or one that is taken, or makes no sense) goes after the placed rows.
  assert.deepEqual(gridPlaces([{ slot: 8 }, {}, { slot: 8 }, { slot: -1 }, { slot: 1 }]),
    [{ column: 2, row: 2 }, { column: 1, row: 3 }, { column: 2, row: 3 }, { column: 3, row: 3 }, { column: 2, row: 1 }])
  // With no places at all the skills fill the grid from its start.
  assert.deepEqual(gridPlaces(Array.from({ length: 9 }, () => ({}))).slice(6), [{ column: 7, row: 1 }, { column: 1, row: 2 }, { column: 2, row: 2 }])
  assert.deepEqual(gridPlaces([]), [])
})

test("a script's colour is kept where it reads and shifted where it would not", () => {
  // Scripts colour for the game's light windows: dark blue reads there and is lifted for a dark one.
  assert.equal(onLight("#0000cc"), "#0000cc")
  assert.equal(onDark("#0000cc"), "rgb(110 110 255)")
  // White would vanish on a light window; an ordinary red is left alone on both.
  assert.equal(onLight("#ffffff"), "rgb(128 128 128)")
  assert.equal(onDark("#ffffff"), "#ffffff")
  assert.equal(onLight("#cc3333"), "#cc3333")
  assert.equal(onDark("#cc3333"), "#cc3333")
})

test("a picture is told by its bytes, not by its name", () => {
  assert.equal(imageKind("data/texture/wall.bmp", Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d)), "png")
  assert.equal(imageKind("data/texture/wall.bmp", Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)), "jpg")
  assert.equal(imageKind("data/texture/wall.bmp", Uint8Array.of(0x42, 0x4d, 0, 0)), "bmp")
  assert.equal(imageKind("data/texture/wall.tga", Uint8Array.of(0, 0, 2, 0)), "tga")
})
