import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { deflateSync } from "node:zlib"
import { dataIniArchives, openAssets } from "../assets.mjs"
import { decodeFull, decodeHeader, desBlock } from "../grf-des.mjs"
import { openGrf } from "../grf.mjs"

const BS = String.fromCharCode(92)
const gatName = ["data", "prontera.gat"].join(BS)

// A raw LZMA1 stream of a 54 byte buffer, wrapped the way GRF stores it (zero marker + decoder properties).
const lzmaGat = Buffer.from("005d000002000023948425d6d405fd262708f4ef416eee7319ba25fff6e08000", "hex")

function gatBytes() {
  const gat = Buffer.alloc(54)
  gat.write("GRAT")
  gat.set([1, 2], 4)
  gat.writeUInt32LE(2, 6)
  gat.writeUInt32LE(1, 10)
  return gat
}

// Bytes that do not compress, made the same way every run.
function noise(length, seed = 7) {
  const bytes = Buffer.alloc(length)
  for (let i = 0, state = seed; i < length; i++) {
    state = (state * 1103515245 + 12345) >>> 0
    bytes[i] = state >>> 24
  }
  return bytes
}

const entry = (name, content, extra = {}) => {
  const stored = deflateSync(content)
  return { name: Buffer.from(name), stored, packed: stored.length, size: content.length, type: 1, ...extra }
}

// Builds a GRF in the 0x200 layout, or 0x300 with 64-bit offsets ("v3"). Each entry gives the bytes as stored, the
// packed size the table records (smaller than the stored bytes for encrypted ones) and the real size.
function grfBytes(entries, { version = 0x200, signature = "Master of Magic", layout = version === 0x300 ? "v3" : "v2", seed = 0, keyBlock = 0 } = {}) {
  const wide = layout === "v3"
  let offset = 0
  const rows = entries.map(({ name, stored, packed = stored.length, size, type = 1 }) => {
    const row = Buffer.alloc(wide ? 21 : 17)
    row.writeUInt32LE(packed, 0)
    row.writeUInt32LE(stored.length, 4)
    row.writeUInt32LE(size, 8)
    row[12] = type
    if (wide) row.writeBigUInt64LE(BigInt(offset), 13)
    else row.writeUInt32LE(offset, 13)
    offset += stored.length
    return Buffer.concat([name, Buffer.of(0), row])
  })
  const table = Buffer.concat(rows)
  const compressed = deflateSync(table)
  const tableHeader = Buffer.alloc(wide ? 12 : 8)
  if (wide) tableHeader.writeUInt32LE(keyBlock, 0)
  tableHeader.writeUInt32LE(compressed.length, wide ? 4 : 0)
  tableHeader.writeUInt32LE(table.length, wide ? 8 : 4)
  const header = Buffer.alloc(46)
  header.write(signature, 0, "latin1")
  if (wide) {
    header.writeBigUInt64LE(BigInt(offset), 30)
    header.writeUInt32LE(entries.length, 38)
  } else {
    header.writeUInt32LE(offset, 30)
    header.writeUInt32LE(seed, 34)
    header.writeUInt32LE(entries.length + seed + 7, 38)
  }
  header.writeUInt32LE(version, 42)
  return Buffer.concat([header, ...entries.map(item => item.stored), tableHeader, compressed, Buffer.alloc(keyBlock)])
}

// The single-entry archive the older tests use.
function archive({ flags = 1, packed, declaredSize = 54, filename = Buffer.from(gatName) } = {}) {
  const stored = packed ?? deflateSync(gatBytes())
  return grfBytes([{ name: filename, stored, size: declaredSize, type: flags }])
}

// Encrypts as the client's archives do; the inverse of decodeFull (DES blocks are their own inverse, and the
// shuffle is undone by grf_shuffle_dec in rAthena's grfio.cpp).
function encryptMixed(bytes, packed) {
  const out = Buffer.from(bytes)
  const digits = String(packed).length
  const cycle = digits < 3 ? 1 : digits < 5 ? digits + 1 : digits + (digits < 7 ? 9 : 15)
  for (let i = 0, plain = -1; i < out.length >> 3; i++) {
    const at = i * 8
    if (i < 20 || i % cycle === 0) {
      desBlock(out, at)
      continue
    }
    if (++plain === 0 || plain % 7 !== 0) continue
    const swap = { 0x00: 0x2b, 0x2b: 0x00, 0x6c: 0x80, 0x80: 0x6c, 0x01: 0x68, 0x68: 0x01, 0x48: 0x77, 0x77: 0x48, 0x60: 0xff, 0xff: 0x60, 0xb9: 0xc0, 0xc0: 0xb9, 0xfe: 0xeb, 0xeb: 0xfe }
    const s = out.slice(at, at + 8)
    out.set([s[3], s[4], s[5], s[0], s[1], s[6], s[2], swap[s[7]] ?? s[7]], at)
  }
  return out
}

const encryptHeader = bytes => {
  const out = Buffer.from(bytes)
  for (let i = 0; i < Math.min(20, out.length >> 3); i++) desBlock(out, i * 8)
  return out
}

const aligned = bytes => Buffer.concat([bytes, Buffer.alloc((8 - (bytes.length % 8)) % 8)])

// A 0x1xx archive as rAthena's grfio.cpp reads one: a plain table at the end, each row a block length, two
// unused bytes, the name (nibble-swapped and DES-scrambled in 8-byte blocks), then the biased lengths.
function legacyGrfBytes(entries, version = 0x103) {
  let offset = 0
  const rows = entries.map(({ name, stored, packed, size, type = 1 }) => {
    const scrambled = Buffer.alloc(Math.ceil((name.length + 1) / 8) * 8)
    name.copy(scrambled)
    for (let at = 0; at < scrambled.length; at += 8) {
      desBlock(scrambled, at)
      for (let j = at; j < at + 8; j++) scrambled[j] = ((scrambled[j] >> 4) | (scrambled[j] << 4)) & 0xff
    }
    const lead = Buffer.alloc(6)
    lead.writeUInt32LE(scrambled.length + 6, 0)
    const fields = Buffer.alloc(17)
    fields.writeUInt32LE(packed + size + 715, 0)
    fields.writeUInt32LE(stored.length + 37579, 4)
    fields.writeUInt32LE(size, 8)
    fields[12] = type
    fields.writeUInt32LE(offset, 13)
    offset += stored.length
    return Buffer.concat([lead, scrambled, Buffer.alloc(4), fields])
  })
  const header = Buffer.alloc(46)
  header.write("Master of Magic")
  header.writeUInt32LE(offset, 30)
  header.writeUInt32LE(entries.length + 7, 38)
  header.writeUInt32LE(version, 42)
  return Buffer.concat([header, ...entries.map(item => item.stored), ...rows])
}

async function withFile(t, bytes, name = "test.grf") {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-grf-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, name)
  await writeFile(file, bytes)
  return { directory, file }
}

async function opened(t, bytes) {
  const { file } = await withFile(t, bytes)
  const grf = await openGrf(file)
  t.after(() => grf.close())
  return grf
}

test("reads zlib and raw LZMA entries by name, ignoring case and slash style", async t => {
  for (const packed of [undefined, lzmaGat]) {
    const grf = await opened(t, archive({ packed }))
    const bytes = await grf.read("DATA/Prontera.gat")
    assert.equal(bytes.length, 54)
    assert.equal(bytes.toString("latin1", 0, 4), "GRAT")
    assert.equal(await grf.read("data/missing.gat"), undefined)
  }
})

test("decodes Korean file names from CP949 instead of treating them as Latin-1", async t => {
  const filename = Buffer.concat([Buffer.from(["data", "sprite", ""].join(BS)), Buffer.from([0xb0, 0xa1]), Buffer.from(".spr")])
  const grf = await opened(t, archive({ filename }))
  assert.equal(grf.nameEncoding, "CP949")
  assert.deepEqual([...grf.names()], ["data/sprite/가.spr"])
  assert.equal((await grf.read("data/sprite/가.spr")).length, 54)
})

test("decodes file names as UTF-8 in archives repacked with UTF-8 names", async t => {
  const grf = await opened(t, archive({ filename: Buffer.from(["data", "sprite", "가나.spr"].join(BS), "utf8") }))
  assert.equal(grf.nameEncoding, "UTF-8")
  assert.deepEqual([...grf.names()], ["data/sprite/가나.spr"])
})

test("rejects truncated LZMA data, oversized dictionaries and wrong declared sizes", async t => {
  const largeDictionary = Buffer.from(lzmaGat)
  largeDictionary.writeUInt32LE(128 * 1024 * 1024, 2)
  for (const [packed, size, message] of [
    [lzmaGat.subarray(0, 12), 54, /truncated/],
    [largeDictionary, 54, /decoder properties/],
    [lzmaGat, 53, /larger than declared/],
    [lzmaGat, 55, /smaller than declared/],
  ]) {
    const grf = await opened(t, archive({ packed, declaredSize: size }))
    await assert.rejects(grf.read("data/prontera.gat"), message)
  }
})

test("reads GRF 3.0 (Event Horizon) archives with 64-bit offsets", async t => {
  const grf = await opened(t, grfBytes([entry(gatName, gatBytes())], { version: 0x300, signature: "Event Horizon\0c\0" }))
  assert.equal(grf.version, 0x300)
  const bytes = await grf.read("data/prontera.gat")
  assert.equal(bytes.length, 54)
  assert.equal(bytes.toString("latin1", 0, 4), "GRAT")
})

test("reads 0x200 archives signed Event Horizon and 0x300-tagged archives laid out as 0x200", async t => {
  // GRF Editor signs with "Event Horizon" and fills the rest of the field with other bytes.
  for (const signature of ["Event Horizon\0RL", "Event Horizon\0c\0"]) {
    const grf = await opened(t, grfBytes([entry(gatName, gatBytes())], { signature }))
    assert.equal((await grf.read("data/prontera.gat")).length, 54)
  }
  // Bytes 34-37 are a 0x200 seed and the high word of a 0x300 offset at once; a seed above 0xff cannot be the latter.
  const mistagged = await opened(t, grfBytes([entry(gatName, gatBytes())], { version: 0x300, layout: "v2", seed: 0x100 }))
  assert.equal((await mistagged.read("data/prontera.gat")).length, 54)
  const other = await withFile(t, grfBytes([entry(gatName, gatBytes())], { signature: "Sword of Chaos!" }), "other.grf")
  await assert.rejects(openGrf(other.file), /signature/)
})

test("reads entries GRF Editor stored uncompressed, even ones typed as folders", async t => {
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), noise(40)])
  const grf = await opened(t, grfBytes([
    { name: Buffer.from(["data", "a.png"].join(BS)), stored: png, size: png.length, type: 0 },
    { name: Buffer.from(["data", "b.png"].join(BS)), stored: png, size: png.length, type: 1 },
    { name: Buffer.from(["data", "folder"].join(BS)), stored: Buffer.alloc(0), size: 0, type: 0 },
  ]))
  assert.deepEqual([...grf.names()], ["data/a.png", "data/b.png"])
  assert.deepEqual(await grf.read("data/a.png"), png)
  assert.deepEqual(await grf.read("data/b.png"), png)
})

test("the DES variant matches the original client's, block by block and across a whole entry", () => {
  // Expected values come from an independent implementation of the client's cipher, not from this one.
  const block = Buffer.from("0123456789abcdef", "hex")
  desBlock(block, 0)
  assert.equal(block.toString("hex"), "5176057698ead9eb")
  desBlock(block, 0)
  assert.equal(block.toString("hex"), "0123456789abcdef")
  const digest = bytes => createHash("sha256").update(bytes).digest("hex").slice(0, 16)
  const pattern = () => Buffer.from(Array.from({ length: 1600 }, (_, i) => (i * 37 + 11) & 255))
  for (const [packed, expected] of [[1597, "f83491d85ada2aee"], [54321, "2ab0655c2ee38676"], [7654321, "2f77ee6b4c097f22"]]) {
    const bytes = pattern()
    decodeFull(bytes, packed)
    assert.equal(digest(bytes), expected, `mixed mode, packed size ${packed}`)
  }
  const bytes = pattern()
  decodeHeader(bytes)
  assert.equal(digest(bytes), "bed8be1856003435")
})

test("reads DES-encrypted entries in mixed and header modes", async t => {
  const content = noise(900)
  const packed = deflateSync(content)
  const grf = await opened(t, grfBytes([
    { name: Buffer.from(["data", "a.spr"].join(BS)), stored: encryptMixed(aligned(packed), packed.length), packed: packed.length, size: content.length, type: 3 },
    { name: Buffer.from(gatName), stored: encryptHeader(aligned(deflateSync(gatBytes()))), packed: deflateSync(gatBytes()).length, size: 54, type: 5 },
  ]))
  assert.ok(packed.length > 23 * 8, "the entry reaches the blocks past the first 20")
  assert.deepEqual(await grf.read("data/a.spr"), content)
  assert.deepEqual(await grf.read("data/prontera.gat"), gatBytes())
})

test("reads 0x1xx archives: scrambled names, biased lengths and the encryption mode from the extension", async t => {
  const content = noise(700, 3)
  const sprite = deflateSync(content)
  const ground = deflateSync(gatBytes())
  for (const version of [0x101, 0x102, 0x103]) {
    const grf = await opened(t, legacyGrfBytes([
      { name: Buffer.from(["data", "sprite", "poring.spr"].join(BS)), stored: encryptMixed(aligned(sprite), sprite.length), packed: sprite.length, size: content.length },
      { name: Buffer.from(gatName), stored: encryptHeader(aligned(ground)), packed: ground.length, size: 54 },
      { name: Buffer.from(["data", "folder"].join(BS)), stored: Buffer.alloc(0), packed: 0, size: 0, type: 2 },
    ], version))
    assert.equal(grf.version, version)
    assert.deepEqual([...grf.names()], ["data/sprite/poring.spr", "data/prontera.gat"])
    assert.deepEqual(await grf.read("data/sprite/poring.spr"), content)
    assert.deepEqual(await grf.read("Data/Prontera.gat"), gatBytes())
  }
})

test("leaves out entries of kRO's protected archives and counts them", async t => {
  const protectedEntry = { ...entry(["data", "secret.spr"].join(BS), noise(64)), type: 0x80 }
  const grf = await opened(t, grfBytes([entry(gatName, gatBytes()), protectedEntry], { version: 0x300, keyBlock: 84 }))
  assert.equal(grf.protectedEntries, 1)
  assert.deepEqual([...grf.names()], ["data/prontera.gat"])

  const { directory } = await withFile(t, grfBytes([protectedEntry], { version: 0x300, keyBlock: 84 }), "data.grf")
  const log = []
  await assert.rejects(openAssets(directory, { log: message => log.push(message) }), /encrypted or scrambled/)
  assert.match(log.join("\n"), /protected archive encryption/)
})

test("rejects encrypted entries that do not decrypt and files that are not GRF archives", async t => {
  const grf = await opened(t, archive({ flags: 3 }))
  await assert.rejects(grf.read("data/prontera.gat"), /cannot be unpacked/)
  const bad = await withFile(t, Buffer.from("GRF"), "bad.grf")
  await assert.rejects(openGrf(bad.file))
  const future = await withFile(t, grfBytes([entry(gatName, gatBytes())], { version: 0x400 }), "future.grf")
  await assert.rejects(openGrf(future.file), /version 0x400/)
})

test("DATA.INI lists the [Data] archives in number order and skips commented-out lines", () => {
  const ini = [
    "; settings",
    "[Data]",
    "//To disable the weather simply add // in front of it",
    "//1=weather.grf",
    "# 5=old.grf",
    "2=data.grf",
    " 0 = custom.grf ",
    "1=patch" + BS + "Event.GPF ; the seasonal towns",
    "3=readme.txt",
    "[Other]",
    "4=other.grf",
  ].join("\r\n")
  assert.deepEqual(dataIniArchives(ini), ["custom.grf", "patch" + BS + "Event.GPF", "data.grf"])
})

test("the asset view prefers loose files, then archives in DATA.INI order, and skips unreadable entries", async t => {
  const { directory } = await withFile(t, archive(), "later.grf")
  await writeFile(path.join(directory, "first.grf"), archive({ flags: 3 }))
  await writeFile(path.join(directory, "DATA.INI"), "[Data]\n0=first.grf\n1=later.grf\n")
  const assets = await openAssets(directory)
  t.after(() => assets.close())
  assert.equal((await assets.read("data/prontera.gat")).length, 54)
  assert.equal(await assets.read("../secret.txt"), undefined)
  await mkdir(path.join(directory, "data"))
  await writeFile(path.join(directory, "data", "prontera.gat"), "loose")
  const looseFirst = await openAssets(directory)
  t.after(() => looseFirst.close())
  assert.equal((await looseFirst.read("data/prontera.gat")).toString(), "loose")
})

test("openAssets rejects a folder whose only GRF has scrambled entries", async t => {
  const { directory } = await withFile(t, archive({ packed: Buffer.from("ab9c1362fa7a5a0309f5ca1d80c249ee", "hex") }), "data.grf")
  await assert.rejects(openAssets(directory), /encrypted or scrambled/)
})

test("DATA.INI may name archives in subfolders, in any case, as .gpf, and be saved as UTF-16", async t => {
  const marked = text => grfBytes([entry(gatName, Buffer.concat([gatBytes().subarray(0, 50), Buffer.from(text)]))])
  const { directory } = await withFile(t, marked("base"), "data.grf")
  await mkdir(path.join(directory, "Patches"))
  await writeFile(path.join(directory, "Patches", "Event.gpf"), marked("gpf!"))
  const ini = ["[Data]", "0=patches" + BS + "event.GPF", "1=missing.grf", "2=DATA.GRF"].join("\r\n")
  await writeFile(path.join(directory, "data.ini"), Buffer.concat([Buffer.of(0xff, 0xfe), Buffer.from(ini, "utf16le")]))
  const log = []
  const assets = await openAssets(directory, { log: message => log.push(message) })
  t.after(() => assets.close())
  assert.equal((await assets.read("data/prontera.gat")).toString("latin1", 50), "gpf!")
  assert.deepEqual(assets.archives.map(archive => path.basename(archive.path)), ["Event.gpf", "data.grf"])
  assert.match(log.join("\n"), /missing\.grf: DATA\.INI names it/)
})

test("without a readable DATA.INI every GRF is read, smallest first", async t => {
  const small = grfBytes([entry(gatName, Buffer.concat([gatBytes().subarray(0, 50), Buffer.from("tiny")]))])
  const large = grfBytes([entry(gatName, gatBytes()), entry(["data", "big.bin"].join(BS), noise(4000))])
  const { directory } = await withFile(t, large, "data.grf")
  await writeFile(path.join(directory, "zpatch.grf"), small)
  for (const ini of [undefined, Buffer.from("8f3a1c55d2e0b7a9", "hex")]) {
    if (ini) await writeFile(path.join(directory, "DATA.INI"), ini)
    const assets = await openAssets(directory)
    t.after(() => assets.close())
    assert.deepEqual(assets.archives.map(archive => path.basename(archive.path)), ["zpatch.grf", "data.grf"])
    assert.equal((await assets.read("data/prontera.gat")).toString("latin1", 50), "tiny")
    assert.equal((await assets.read("data/big.bin")).length, 4000)
  }
})

test("an install that keeps its executable in dll_exe/ still gives its System and AI folders and DATA.INI", async t => {
  const { directory } = await withFile(t, archive(), "data.grf")
  await writeFile(path.join(directory, "extra.grf"), grfBytes([entry(["data", "extra.txt"].join(BS), Buffer.from("extra"))]))
  await mkdir(path.join(directory, "dll_exe", "System"), { recursive: true })
  await mkdir(path.join(directory, "dll_exe", "AI"), { recursive: true })
  await writeFile(path.join(directory, "dll_exe", "System", "iteminfo.lub"), "items")
  await writeFile(path.join(directory, "dll_exe", "AI", "AI.lua"), "ai")
  await writeFile(path.join(directory, "dll_exe", "DATA.INI"), ["[Data]", "0=.." + BS + "extra.grf", "1=data.grf"].join("\n"))
  const assets = await openAssets(directory)
  t.after(() => assets.close())
  assert.equal((await assets.read("system/iteminfo.lub")).toString(), "items")
  assert.equal(assets.hasLoose("AI/AI.lua"), true)
  assert.equal((await assets.read("data/extra.txt")).toString(), "extra")
  assert.deepEqual(assets.archives.map(archive => path.basename(archive.path)), ["extra.grf", "data.grf"])
})
