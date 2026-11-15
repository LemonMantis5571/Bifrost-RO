// Sharper map textures: the PNG reader and writer, the pipeline round the upscaler (with a stand-in for
// the real program, which only makes every picture four times as large), and the web server giving the
// results out.
import assert from "node:assert/strict"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { deflateSync } from "node:zlib"
import { findOnPath, hdFile, mapNames, mapTextures, openHd, upscaleTextures } from "../hd.mjs"
import { decodePng, encodePng } from "../png.mjs"
import { startWeb } from "../web.mjs"

const pixelOf = (image, x, y) => [...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]

async function scratch(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-hd-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

// A 24-bit BMP, rows bottom-up, blue first, each row padded to four bytes.
function bmp(width, height, colour) {
  const row = (width * 3 + 3) & ~3
  const file = Buffer.alloc(54 + row * height)
  file.write("BM", 0, "latin1")
  file.writeUInt32LE(file.length, 2)
  file.writeUInt32LE(54, 10)
  file.writeUInt32LE(40, 14)
  file.writeInt32LE(width, 18)
  file.writeInt32LE(height, 22)
  file.writeUInt16LE(1, 26)
  file.writeUInt16LE(24, 28)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [red, green, blue] = colour(x, y)
      const at = 54 + (height - 1 - y) * row + x * 3
      file[at] = blue
      file[at + 1] = green
      file[at + 2] = red
    }
  }
  return file
}

// The stand-in upscaler: every picture four times as large, each pixel a block of sixteen.
const fourTimes = calls => async (inDir, outDir) => {
  for (const name of await readdir(inDir)) {
    calls?.push(name)
    const image = decodePng(await readFile(path.join(inDir, name)))
    const rgba = new Uint8Array(image.width * 4 * image.height * 4 * 4)
    for (let y = 0; y < image.height * 4; y++) {
      for (let x = 0; x < image.width * 4; x++) {
        rgba.set(image.rgba.subarray(((y >> 2) * image.width + (x >> 2)) * 4, ((y >> 2) * image.width + (x >> 2)) * 4 + 4), (y * image.width * 4 + x) * 4)
      }
    }
    await writeFile(path.join(outDir, name.replace(/\.[a-z]+$/, ".png")), encodePng({ width: image.width * 4, height: image.height * 4, rgba }))
  }
}

test("a PNG is read back as it was written", () => {
  const rgba = Uint8Array.from({ length: 5 * 3 * 4 }, (unused, index) => (index * 37) % 256)
  const image = decodePng(encodePng({ width: 5, height: 3, rgba }))
  assert.equal(image.width, 5)
  assert.equal(image.height, 3)
  assert.deepEqual([...image.rgba], [...rgba])
  assert.throws(() => encodePng({ width: 2, height: 2, rgba: new Uint8Array(3) }), /not a 2x2 picture/)
  assert.throws(() => decodePng(Uint8Array.of(1, 2, 3)), /not a PNG/)
})

test("a PNG written with any row filter is read", () => {
  // Three channels, four rows, each written with another filter (sub, up, average, Paeth).
  const width = 3
  const rows = [
    [10, 20, 30, 40, 50, 60, 70, 80, 90],
    [15, 25, 35, 45, 55, 65, 75, 85, 95],
    [200, 0, 100, 250, 5, 105, 44, 10, 110],
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  ]
  const filtered = []
  rows.forEach((row, y) => {
    const filter = y + 1
    filtered.push(filter)
    row.forEach((value, x) => {
      const a = x >= 3 ? row[x - 3] : 0
      const b = y > 0 ? rows[y - 1][x] : 0
      const c = x >= 3 && y > 0 ? rows[y - 1][x - 3] : 0
      const estimate = a + b - c
      const paeth = Math.abs(estimate - a) <= Math.abs(estimate - b) && Math.abs(estimate - a) <= Math.abs(estimate - c) ? a
        : Math.abs(estimate - b) <= Math.abs(estimate - c) ? b : c
      const guess = [a, b, (a + b) >> 1, paeth][filter - 1]
      filtered.push((value - guess) & 255)
    })
  })
  // Take a file from the writer and put this picture's header and rows in its place.
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(rows.length, 4)
  header[8] = 8
  header[9] = 2
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, "latin1")
    data.copy(out, 8)
    return out // the reader does not check the checksum
  }
  const file = Buffer.concat([
    encodePng({ width: 1, height: 1, rgba: new Uint8Array(4) }).subarray(0, 8),
    chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from(filtered))), chunk("IEND", Buffer.alloc(0)),
  ])
  const image = decodePng(file)
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) assert.deepEqual(pixelOf(image, x, y), [row[x * 3], row[x * 3 + 1], row[x * 3 + 2], 255])
  })
})

test("a sharper texture is kept under the name of the game's own file, inside the folder", () => {
  const hd = path.join("some", "hd")
  assert.equal(hdFile(hd, "data\\texture\\Prontera\\Wall01.BMP"), path.join(hd, "data", "texture", "prontera", "wall01.bmp.png"))
  assert.equal(hdFile(hd, "data/sprite/wall.bmp"), undefined)
  assert.equal(hdFile(hd, "data/texture/../../secret.bmp"), undefined)
  assert.equal(hdFile(hd, "data/texture//wall.bmp"), undefined)
})

test("textures are redrawn at twice their size, with their holes and without a seam", async t => {
  const directory = await scratch(t)
  const green = [40, 160, 60]
  const files = new Map([
    // A leaf: green on the left half, the game's pink hole colour on the right half.
    ["data/texture/tree/leaf.bmp", bmp(32, 16, x => (x < 16 ? green : [255, 0, 255]))],
    // A wall: a different grey in every column, so a seam at the sides would show.
    ["data/texture/wall.bmp", bmp(16, 16, x => [x * 16, x * 16, x * 16])],
    ["data/texture/dot.bmp", bmp(4, 4, () => [1, 2, 3])],
    ["data/texture/huge.bmp", bmp(2048, 16, () => [9, 9, 9])],
  ])
  const assets = { read: async name => files.get(name) }
  const calls = []
  const messages = []
  const run = options => upscaleTextures({
    assets, hdDir: path.join(directory, "hd"), workDir: directory, upscale: fourTimes(calls), log: message => messages.push(message), ...options,
  })
  const names = [...files.keys(), "data/texture/gone.bmp", "data/sprite/body.bmp", "DATA\\TEXTURE\\WALL.BMP"]
  const result = await run({ names })
  assert.equal(result.made, 2)
  assert.equal(result.kept, 0)
  assert.deepEqual(result.skipped.map(entry => entry.name).sort(), ["data/sprite/body.bmp", "data/texture/dot.bmp", "data/texture/gone.bmp", "data/texture/huge.bmp"])
  assert.match(result.skipped.find(entry => entry.name === "data/texture/huge.bmp").why, /large enough/)
  assert.match(result.skipped.find(entry => entry.name === "data/texture/dot.bmp").why, /too small/)
  assert.equal(calls.length, 2, "the upscaler is given each texture once, under a plain name")
  assert.ok(calls.every(name => /^\d{6}\.png$/.test(name)))
  assert.equal(messages.length, 1)

  const leaf = decodePng(await readFile(hdFile(path.join(directory, "hd"), "data/texture/tree/leaf.bmp")))
  assert.deepEqual([leaf.width, leaf.height], [64, 32])
  assert.deepEqual(pixelOf(leaf, 10, 16), [...green, 255])
  assert.equal(pixelOf(leaf, 50, 16)[3], 0, "the hole is still a hole")
  // Just inside the hole the colour is the leaf's, not pink or black: nothing dark to smooth in.
  assert.deepEqual(pixelOf(leaf, 34, 16).slice(0, 3), green)
  // The edge of the hole is a slope from solid to nothing, two pixels wide at twice the size.
  const edge = [30, 31, 32, 33].map(x => pixelOf(leaf, x, 16)[3])
  assert.deepEqual(edge, [255, 191, 64, 0])

  const wall = decodePng(await readFile(hdFile(path.join(directory, "hd"), "data/texture/wall.bmp")))
  assert.deepEqual([wall.width, wall.height], [32, 32])
  // The stand-in only enlarges, so every pixel comes back as it was: the border it was given round the
  // picture is cut off again and nothing of the opposite side is left at the edges.
  for (const x of [0, 1, 15, 30, 31]) assert.deepEqual(pixelOf(wall, x, 5), [(x >> 1) * 16, (x >> 1) * 16, (x >> 1) * 16, 255])

  // A second run leaves what is there alone; --force makes it again.
  calls.length = 0
  const again = await run({ names })
  assert.deepEqual([again.made, again.kept, calls.length], [0, 2, 0])
  const forced = await run({ names: ["data/texture/wall.bmp"], force: true })
  assert.deepEqual([forced.made, forced.kept, calls.length], [1, 0, 1])
  // Nothing of the work is left behind.
  assert.deepEqual((await readdir(directory)).sort(), ["hd"])
})

test("a texture the upscaler fails on is left as the game has it", async t => {
  const directory = await scratch(t)
  const assets = { read: async () => bmp(16, 16, () => [50, 60, 70]) }
  const options = { assets, names: ["data/texture/wall.bmp"], hdDir: path.join(directory, "hd"), workDir: directory }
  const nothing = await upscaleTextures({ ...options, upscale: async () => {} })
  assert.equal(nothing.made, 0)
  assert.match(nothing.skipped[0].why, /made no picture/)
  const odd = await upscaleTextures({
    ...options,
    upscale: async (inDir, outDir) => writeFile(path.join(outDir, "000000.png"), encodePng({ width: 50, height: 50, rgba: new Uint8Array(50 * 50 * 4) })),
  })
  assert.match(odd.skipped[0].why, /no whole number of times/)
  await assert.rejects(upscaleTextures({ ...options, upscale: async () => { throw new Error("no graphics card") } }), /no graphics card/)
  assert.deepEqual(await readdir(directory), [], "the work folder is cleared even then")
})

test("the web server gives a sharper texture to who asks for it, and the game's own otherwise", async t => {
  const directory = await scratch(t)
  const token = "0123456789abcdef0123456789abcdef"
  const original = bmp(16, 16, () => [50, 60, 70])
  const files = new Map([["data/texture/wall.bmp", original], ["data/texture/floor.bmp", original]])
  const assets = { read: async name => files.get(name) }
  const hdDir = path.join(directory, "hd")
  await upscaleTextures({ assets, names: ["data/texture/wall.bmp"], hdDir, workDir: directory, upscale: fourTimes() })
  const hd = await openHd(hdDir)
  assert.equal(hd.count, 1)
  assert.equal(hd.has("data/texture/Wall.bmp"), true)
  assert.equal(hd.has("data/texture/floor.bmp"), false)

  const server = await startWeb({ assets, client: directory, locale: directory, token, hd })
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}/assets/${token}`
  const sharper = await fetch(`${base}/data/texture/wall.bmp?hd=1`)
  assert.equal(sharper.headers.get("content-type"), "image/png")
  assert.deepEqual([decodePng(new Uint8Array(await sharper.arrayBuffer())).width], [32])
  const plain = await fetch(`${base}/data/texture/wall.bmp`)
  assert.equal(plain.headers.get("content-type"), "image/bmp")
  assert.equal((await plain.arrayBuffer()).byteLength, original.length)
  // A texture the host has not made sharper comes as the game has it, also when asked for the sharper one.
  const floor = await fetch(`${base}/data/texture/floor.bmp?hd=1`)
  assert.equal(floor.headers.get("content-type"), "image/bmp")
  assert.equal((await fetch(`${base}/data/texture/missing.bmp?hd=1`)).status, 404)
  // A host without any sharper textures has an empty list, not an error.
  assert.equal((await openHd(path.join(directory, "none"))).count, 0)
})

test("the upscaler program is looked for on the PATH", async t => {
  const directory = await scratch(t)
  await writeFile(path.join(directory, "realesrgan-ncnn-vulkan.exe"), "")
  await writeFile(path.join(directory, "plain-tool"), "")
  const env = { PATH: ["/nowhere", directory].join(path.delimiter) }
  assert.equal(findOnPath("realesrgan-ncnn-vulkan", { env, platform: "win32" }), path.join(directory, "realesrgan-ncnn-vulkan.exe"))
  assert.equal(findOnPath("plain-tool", { env, platform: "linux" }), path.join(directory, "plain-tool"))
  assert.equal(findOnPath("realesrgan-ncnn-vulkan", { env, platform: "linux" }), undefined)
  assert.equal(findOnPath("anything", { env: {}, platform: "linux" }), undefined)
})

const gameDir = process.env.BIFROST_GAME_ASSETS
test("the textures of a real map are found among the game files", { skip: !gameDir && "BIFROST_GAME_ASSETS is not set" }, async t => {
  const { openAssets } = await import("../assets.mjs")
  const assets = await openAssets(gameDir)
  t.after(() => assets.close())
  const names = await mapTextures(assets, "prontera")
  assert.ok(names.length > 50, `prontera is drawn with ${names.length} textures`)
  assert.ok(names.every(name => name.startsWith("data/texture/") && name === name.toLowerCase()))
  const found = await Promise.all(names.slice(0, 40).map(name => assets.read(name).catch(() => undefined)))
  assert.ok(found.filter(Boolean).length > 30, "most of them can be read")
  assert.ok(mapNames(assets).includes("prontera"))
  await assert.rejects(mapTextures(assets, "no_such_map"), /not among the game files/)
})
