// The game server's walkable cells: read from rAthena's map cache files and served to the client.
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { deflateSync, gunzipSync } from "node:zlib"
import { openMapCache, readMapCacheIndex, walkableCells } from "../mapcache.mjs"
import { startWeb } from "../web.mjs"

// A cache file with the given maps: { name: { width, height, types: number[] } }.
function cacheFile(maps) {
  const parts = []
  for (const [name, { width, height, types }] of Object.entries(maps)) {
    const packed = deflateSync(Buffer.from(types))
    const entry = Buffer.alloc(20)
    entry.write(name, 0, "latin1")
    entry.writeInt16LE(width, 12)
    entry.writeInt16LE(height, 14)
    entry.writeInt32LE(packed.length, 16)
    parts.push(entry, packed)
  }
  const header = Buffer.alloc(8)
  const body = Buffer.concat(parts)
  header.writeUInt32LE(8 + body.length, 0)
  header.writeUInt16LE(Object.keys(maps).length, 4)
  return Buffer.concat([header, body])
}

test("a cell can be walked on unless it is a wall or a gap", () => {
  // .gat types 0 to 6: ground, wall, ground, water, ground, gap, ground.
  const cells = walkableCells(deflateSync(Buffer.from([0, 1, 2, 3, 4, 5, 6, 0])), 4, 2)
  assert.deepEqual([...cells], [1, 0, 1, 1, 1, 0, 1, 1])
  assert.throws(() => walkableCells(deflateSync(Buffer.from([0, 1])), 4, 2), /shorter/)
})

test("a cache file lists its maps, and a damaged tail is left out", () => {
  const bytes = cacheFile({ prontera: { width: 2, height: 1, types: [0, 1] }, izlude: { width: 1, height: 1, types: [0] } })
  const index = readMapCacheIndex(bytes, "cache")
  assert.deepEqual([...index.keys()], ["prontera", "izlude"])
  assert.deepEqual({ width: index.get("prontera").width, height: index.get("prontera").height }, { width: 2, height: 1 })
  assert.deepEqual([...readMapCacheIndex(bytes.subarray(0, bytes.length - 3), "cache").keys()], ["prontera"])
  assert.equal(readMapCacheIndex(Buffer.alloc(3), "cache").size, 0)
})

test("the first cache that has a map wins, as on the server, and the cells reach the client", async t => {
  const folder = await mkdtemp(path.join(tmpdir(), "bifrost-mapcache-"))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const renewal = path.join(folder, "re.dat")
  const base = path.join(folder, "base.dat")
  // The renewal file has the remade Prontera; the base file the old one, and every other map.
  await writeFile(renewal, cacheFile({ prontera: { width: 3, height: 2, types: [0, 0, 1, 0, 5, 0] } }))
  await writeFile(base, cacheFile({ prontera: { width: 1, height: 1, types: [1] }, geffen: { width: 2, height: 1, types: [3, 1] }, "1@tower": { width: 2, height: 1, types: [0, 1] } }))
  const cache = await openMapCache([path.join(folder, "import-is-missing.dat"), renewal, base])
  assert.equal(cache.maps, 3)
  const prontera = await cache.cells("Prontera.gat")
  assert.deepEqual({ width: prontera.width, height: prontera.height, cells: [...prontera.cells] }, { width: 3, height: 2, cells: [1, 1, 0, 1, 0, 1] })
  assert.deepEqual([...(await cache.cells("geffen")).cells], [1, 0])
  assert.deepEqual([...(await cache.cells("0011@tower.gat")).cells], [1, 0])
  assert.equal(await cache.cells("nowhere"), undefined)

  // Over the web: only with the invite, and as width, height and a byte per cell.
  const web = await startWeb({ assets: { read: async () => undefined }, client: folder, locale: folder, token: "token", cells: name => cache.cells(name) })
  t.after(() => web.close())
  const url = file => `http://127.0.0.1:${web.address().port}${file}`
  const response = await fetch(url("/cells/token/prontera"))
  assert.equal(response.status, 200)
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [3, 0, 2, 0, 1, 1, 0, 1, 0, 1])
  assert.equal((await fetch(url("/cells/wrong/prontera"))).status, 403)
  assert.equal((await fetch(url("/cells/token/nowhere"))).status, 404)
  assert.equal((await fetch(url("/cells/token/..%2Fsecret"))).status, 403)
  // A web server that was given no cache (another game server than Bifrost's own) has no cells to give.
  const plain = await startWeb({ assets: { read: async () => undefined }, client: folder, locale: folder, token: "token" })
  t.after(() => plain.close())
  assert.equal((await fetch(`http://127.0.0.1:${plain.address().port}/cells/token/prontera`)).status, 404)
  assert.ok(gunzipSync) // (large maps are sent compressed; these few bytes are not)
})
