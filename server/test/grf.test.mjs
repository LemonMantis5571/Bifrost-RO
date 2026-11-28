import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { deflateSync } from "node:zlib"
import { openAssets } from "../assets.mjs"
import { openGrf } from "../grf.mjs"

const BS = String.fromCharCode(92)

// A raw LZMA1 stream of a 54 byte buffer, wrapped the way GRF stores it (zero marker + decoder properties).
const lzmaGat = Buffer.from("005d000002000023948425d6d405fd262708f4ef416eee7319ba25fff6e08000", "hex")

function archive({ flags = 1, packed, declaredSize = 54, filename = Buffer.from(["data", "prontera.gat"].join(BS) + "\0") } = {}) {
  const gat = Buffer.alloc(54)
  gat.write("GRAT")
  gat.set([1, 2], 4)
  gat.writeUInt32LE(2, 6)
  gat.writeUInt32LE(1, 10)
  const asset = packed ?? deflateSync(gat)
  const row = Buffer.alloc(17)
  row.writeUInt32LE(asset.length, 0)
  row.writeUInt32LE(asset.length, 4)
  row.writeUInt32LE(declaredSize, 8)
  row[12] = flags
  const table = Buffer.concat([filename, row])
  const compressed = deflateSync(table)
  const tableHeader = Buffer.alloc(8)
  tableHeader.writeUInt32LE(compressed.length, 0)
  tableHeader.writeUInt32LE(table.length, 4)
  const header = Buffer.alloc(46)
  header.write("Master of Magic")
  header.writeUInt32LE(asset.length, 30)
  header.writeUInt32LE(8, 38)
  header.writeUInt32LE(0x200, 42)
  return Buffer.concat([header, asset, tableHeader, compressed])
}

function archiveV3({ flags = 1, packed, declaredSize = 54, filename = Buffer.from(["data", "prontera.gat"].join(BS) + "\0") } = {}) {
  const gat = Buffer.alloc(54)
  gat.write("GRAT")
  gat.set([1, 2], 4)
  gat.writeUInt32LE(2, 6)
  gat.writeUInt32LE(1, 10)
  const asset = packed ?? deflateSync(gat)
  const row = Buffer.alloc(21)
  row.writeUInt32LE(asset.length, 0)
  row.writeUInt32LE(asset.length, 4)
  row.writeUInt32LE(declaredSize, 8)
  row[12] = flags
  row.writeBigUInt64LE(0n, 13)
  const table = Buffer.concat([filename, row])
  const compressed = deflateSync(table)
  const tableHeader = Buffer.alloc(12)
  tableHeader.writeUInt32LE(0, 0)
  tableHeader.writeUInt32LE(compressed.length, 4)
  tableHeader.writeUInt32LE(table.length, 8)
  const header = Buffer.alloc(46)
  header.write("Event Horizon\0c\0", 0, "latin1")
  header.writeBigUInt64LE(BigInt(asset.length), 30)
  header.writeUInt32LE(1, 38)
  header.writeUInt32LE(0x300, 42)
  return Buffer.concat([header, asset, tableHeader, compressed])
}

async function withFile(t, bytes, name = "test.grf") {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-grf-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, name)
  await writeFile(file, bytes)
  return { directory, file }
}

test("reads zlib and raw LZMA entries by name, ignoring case and slash style", async t => {
  for (const packed of [undefined, lzmaGat]) {
    const { file } = await withFile(t, archive({ packed }))
    const grf = await openGrf(file)
    t.after(() => grf.close())
    const bytes = await grf.read("DATA/Prontera.gat")
    assert.equal(bytes.length, 54)
    assert.equal(bytes.toString("latin1", 0, 4), "GRAT")
    assert.equal(await grf.read("data/missing.gat"), undefined)
  }
})

test("decodes Korean file names from CP949 instead of treating them as Latin-1", async t => {
  const filename = Buffer.concat([Buffer.from(["data", "sprite", ""].join(BS)), Buffer.from([0xb0, 0xa1]), Buffer.from(".spr\0")])
  const { file } = await withFile(t, archive({ filename }))
  const grf = await openGrf(file)
  t.after(() => grf.close())
  assert.deepEqual([...grf.names()], ["data/sprite/가.spr"])
  assert.equal((await grf.read("data/sprite/가.spr")).length, 54)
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
    const { file } = await withFile(t, archive({ packed, declaredSize: size }))
    const grf = await openGrf(file)
    t.after(() => grf.close())
    await assert.rejects(grf.read("data/prontera.gat"), message)
  }
})

test("reads GRF 3.0 (Event Horizon) archives with 64-bit offsets", async t => {
  const { file } = await withFile(t, archiveV3())
  const grf = await openGrf(file)
  t.after(() => grf.close())
  const bytes = await grf.read("data/prontera.gat")
  assert.equal(bytes.length, 54)
  assert.equal(bytes.toString("latin1", 0, 4), "GRAT")
})

test("rejects encrypted entries and files that are not GRF 2.0 or 3.0 archives", async t => {
  const { file } = await withFile(t, archive({ flags: 3 }))
  const grf = await openGrf(file)
  t.after(() => grf.close())
  await assert.rejects(grf.read("data/prontera.gat"), /encrypted/)
  const bad = await withFile(t, Buffer.from("GRF"), "bad.grf")
  await assert.rejects(openGrf(bad.file))
})

test("openAssets rejects a folder whose only GRF has scrambled entries", async t => {
  const { directory } = await withFile(t, archive({ packed: Buffer.from("ab9c1362fa7a5a0309f5ca1d80c249ee", "hex") }), "data.grf")
  await assert.rejects(openAssets(directory), /encrypted or scrambled/)
})

test("the asset view prefers loose files, then archives in DATA.INI order, and skips unreadable entries", async t => {
  const { directory } = await withFile(t, archive(), "later.grf")
  await writeFile(path.join(directory, "first.grf"), archive({ flags: 3 }))
  await writeFile(path.join(directory, "DATA.INI"), "[Data]\n0=first.grf\n1=later.grf\n")
  const assets = await openAssets(directory)
  t.after(() => assets.close())
  assert.equal((await assets.read("data/prontera.gat")).length, 54)
  assert.equal(await assets.read("../secret.txt"), undefined)
  await import("node:fs/promises").then(fs => fs.mkdir(path.join(directory, "data"))).then(() => writeFile(path.join(directory, "data", "prontera.gat"), "loose"))
  const looseFirst = await openAssets(directory)
  t.after(() => looseFirst.close())
  assert.equal((await looseFirst.read("data/prontera.gat")).toString(), "loose")
})
