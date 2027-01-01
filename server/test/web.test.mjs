import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { askBotMode, chooseBotMode } from "../../client/battleground-mode.mjs"
import { askHost } from "../../client/host-watch.mjs"
import { readSavedRates, saveRates } from "../admin.mjs"
import { createBattlegroundCrew } from "../battleground-crew.mjs"
import { startWeb } from "../web.mjs"
import { decodePng } from "../png.mjs"

const token = "0123456789abcdef0123456789abcdef"

async function start(t, { battleground } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-web-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const client = path.join(directory, "client")
  const locale = path.join(directory, "locale")
  await Promise.all([mkdir(path.join(client, "test"), { recursive: true }), mkdir(path.join(locale, "en", "emitters"), { recursive: true })])
  await writeFile(path.join(client, "index.html"), "<title>Test</title>")
  await writeFile(path.join(client, "main.mjs"), "export {}")
  await writeFile(path.join(client, "backdrop.webp"), "RIFF")
  await writeFile(path.join(client, "test", "secret.mjs"), "secret")
  await writeFile(path.join(locale, "en", "skills.json"), JSON.stringify({ 1: { name: "Basic Skill", pad: "x".repeat(2000) } }))
  await writeFile(path.join(locale, "en", "manifest.json"), JSON.stringify({ generatedAt: "2026-01-01T00:00:00.000Z" }))
  await writeFile(path.join(locale, "en", "emitters", "1@tower.json"), JSON.stringify({ styles: [], emitters: [] }))
  const files = new Map([
    ["data/prontera.gat", Buffer.from("GRAT")],
    ["data/prontera.gnd", Buffer.from("ground".repeat(20000))],
    ["data/sprite/test.spr", Buffer.from("sprite".repeat(20000))],
    ["data/sprite/인간족/몸통/남/초보자_남.spr", Buffer.from("SP")],
  ])
  const assets = { read: async name => files.get(name) }
  const server = await startWeb({ assets, client, locale, token, battleground })
  t.after(() => server.close())
  return `http://127.0.0.1:${server.address().port}`
}

test("serves the client shell and module files, but never the test folder", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/`)).headers.get("content-type"), "text/html; charset=utf-8")
  assert.equal((await fetch(`${base}/main.mjs`)).headers.get("content-type"), "text/javascript; charset=utf-8")
  assert.equal((await fetch(`${base}/backdrop.webp`)).headers.get("content-type"), "image/webp")
  assert.equal((await fetch(`${base}/test/secret.mjs`)).status, 404)
  assert.equal((await fetch(`${base}/../package.json`)).status, 404)
})

test("the Bifrost mark is drawn for the tab and the web app at the sizes the page asks for", async t => {
  const base = await start(t)
  for (const size of [32, 180, 192, 512]) {
    const reply = await fetch(`${base}/icon-${size}.png`)
    assert.equal(reply.headers.get("content-type"), "image/png")
    const picture = decodePng(new Uint8Array(await reply.arrayBuffer()))
    assert.equal(picture.width, size)
    assert.equal(picture.height, size)
    // A rounded tile: the corner is clear and the middle is not.
    assert.equal(picture.rgba[3], 0)
    assert.equal(picture.rgba[((size >> 1) * size + (size >> 1)) * 4 + 3], 255)
  }
  assert.equal((await fetch(`${base}/icon-33.png`)).status, 404)
})

test("there is no wasm route any more", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/wasm/bifrost_wasm.js`)).status, 404)
  assert.equal((await fetch(`${base}/main.wasm`)).status, 404)
})

test("game resources need the invite token and are found by Korean path in any case", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/assets/wrong/data/prontera.gat`)).status, 403)
  const gat = await fetch(`${base}/assets/${token}/Data/Prontera.gat`)
  assert.equal(gat.status, 200)
  assert.equal(await gat.text(), "GRAT")
  const sprite = await fetch(`${base}/assets/${token}/${"data/sprite/인간족/몸통/남/초보자_남.spr".split("/").map(encodeURIComponent).join("/")}`)
  assert.equal(sprite.status, 200)
  assert.equal((await fetch(`${base}/assets/${token}/data/missing.gat`)).status, 404)
  assert.equal((await fetch(`${base}/assets/${token}/data/notes.exe`)).status, 404)
  assert.equal((await fetch(`${base}/assets/${token}/secrets/prontera.gat`)).status, 404)
})

test("locale tables are served as compressed JSON to token holders only", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/locale/wrong/en/skills.json`)).status, 403)
  const response = await fetch(`${base}/locale/${token}/en/skills.json`, { headers: { "accept-encoding": "gzip" } })
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8")
  assert.equal(JSON.parse(await response.text())[1].name, "Basic Skill")
  assert.equal((await fetch(`${base}/locale/${token}/en/..%2f..%2fclient%2findex.json`)).status, 403)
})

test("the emitters of an instance's map are served, whose name has an at sign", async t => {
  const base = await start(t)
  const response = await fetch(`${base}/locale/${token}/en/emitters/${encodeURIComponent("1@tower")}.json`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { styles: [], emitters: [] })
})

// The page asks this of its host, to go quiet when the host has closed (client/host-watch.mjs).
test("a page learns whether its host is still there and still takes its invite", async t => {
  const base = await start(t)
  assert.equal(await askHost(token, { fetcher: (url, options) => fetch(base + url, options) }), "here")
  assert.equal(await askHost("f".repeat(32), { fetcher: (url, options) => fetch(base + url, options) }), "refused")
  // A port where a host was and no longer is.
  const closed = createServer()
  await new Promise(resolve => closed.listen(0, "127.0.0.1", resolve))
  const { port } = closed.address()
  await new Promise(resolve => closed.close(resolve))
  assert.equal(await askHost(token, { fetcher: (url, options) => fetch("http://127.0.0.1:" + port + url, options) }), "gone")
})

test("only GET and HEAD are accepted, but for picking the battleground bots' gear", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/`, { method: "POST" })).status, 405)
  assert.equal((await fetch(`${base}/`, { method: "HEAD" })).status, 200)
  assert.equal((await fetch(`${base}/locale/${token}/en/skills.json`, { method: "POST", body: "{}" })).status, 405)
})

// The Battlegrounds window asks this of its host (client/battleground-mode.mjs), and the choice is kept in the
// host's saved settings, beside the admin page's.
test("players see the battleground bots' gear and pick another, kept with the host's settings", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-bg-mode-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const battleground = createBattlegroundCrew({
    root,
    start: () => Object.assign(new EventEmitter(), { send: (message, done) => done(), kill() { this.emit("exit", null) } }),
  })
  battleground.sync(await saveRates(root, { ...(await readSavedRates(root)), battlegroundBots: true, battlegroundTier: "standard" }))
  const base = await start(t, { battleground })
  const fetcher = (url, options) => fetch(base + url, options)
  const savedTier = async () => JSON.parse(await readFile(path.join(root, ".bifrost", "admin-rates.json"), "utf8")).battlegroundTier
  const post = (url, body) => fetch(base + url, { method: "POST", headers: { "Content-Type": "application/json" }, body })

  const read = await fetch(`${base}/battleground/${token}/mode`)
  assert.equal(read.status, 200)
  assert.equal(read.headers.get("cache-control"), "no-store")
  assert.deepEqual(await read.json(), { bots: true, tier: "standard" })
  assert.deepEqual(await askBotMode(token, { fetcher }), { bots: true, tier: "standard" })

  assert.deepEqual(await chooseBotMode(token, "bis", { fetcher }), { bots: true, tier: "standard", pending: "bis" })
  assert.equal(await savedTier(), "bis")
  assert.deepEqual(await askBotMode(token, { fetcher }), { bots: true, tier: "standard", pending: "bis" })

  assert.equal((await fetch(`${base}/battleground/${"f".repeat(32)}/mode`)).status, 403)
  assert.equal((await post(`/battleground/${"f".repeat(32)}/mode`, '{"tier":"budget"}')).status, 403)
  assert.equal((await post(`/battleground/${token}/mode`, '{"tier":"godlike"}')).status, 400)
  assert.equal((await post(`/battleground/${token}/mode`, "budget")).status, 400)
  assert.equal((await post(`/battleground/${token}/other`, '{"tier":"budget"}')).status, 404)
  const put = await fetch(`${base}/battleground/${token}/mode`, { method: "PUT", body: '{"tier":"budget"}' })
  assert.equal(put.status, 405)
  assert.equal(put.headers.get("allow"), "GET, HEAD, POST")
  assert.equal(await savedTier(), "bis")

  // With the bots off, the window cannot choose for them.
  battleground.sync(await saveRates(root, { ...(await readSavedRates(root)), battlegroundBots: false }))
  const refused = await post(`/battleground/${token}/mode`, '{"tier":"budget"}')
  assert.equal(refused.status, 409)
  assert.deepEqual(await refused.json(), { bots: false, tier: "bis" })
  assert.equal(await savedTier(), "bis")
  assert.deepEqual(await chooseBotMode(token, "budget", { fetcher }), { bots: false, tier: "bis" })
})

test("a host without battleground bots has no gear to show", async t => {
  const base = await start(t)
  assert.equal((await fetch(`${base}/battleground/${token}/mode`)).status, 404)
})

test("the install's interface skins are listed with their pictures and served to token holders", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "bifrost-skins-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(path.join(root, "data"), { recursive: true })
  await mkdir(path.join(root, "Skin", "Blue Sky", "basic_interface"), { recursive: true })
  await writeFile(path.join(root, "data", "prontera.gat"), "GRAT")
  await writeFile(path.join(root, "Skin", "Blue Sky", "basic_interface", "TitleBar_Mid.bmp"), "BM")
  await writeFile(path.join(root, "Skin", "Blue Sky", "readme.txt"), "not a picture")
  const { openAssets } = await import("../assets.mjs")
  const assets = await openAssets(root)
  assert.deepEqual(assets.skins(), [{ name: "blue sky", files: ["basic_interface/titlebar_mid.bmp"] }])

  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-web-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(path.join(directory, "locale"), { recursive: true })
  const server = await startWeb({ assets, client: directory, locale: path.join(directory, "locale"), token })
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  assert.deepEqual(await (await fetch(`${base}/assets/${token}/skin/list.json`)).json(), { skins: assets.skins() })
  assert.equal((await fetch(`${base}/assets/wrong/skin/list.json`)).status, 403)
  const picture = await fetch(`${base}/assets/${token}/skin/${encodeURIComponent("blue sky")}/basic_interface/titlebar_mid.bmp`)
  assert.equal(picture.status, 200)
  assert.equal(await picture.text(), "BM")
  assert.equal((await fetch(`${base}/assets/${token}/skin/${encodeURIComponent("blue sky")}/readme.exe`)).status, 404)
})

// Binary game files compress well but Cloudflare does not infer compression for octet-stream responses.
test("maps and sprites use gzip over the wire and preserve their decoded bytes", async t => {
  const base = await start(t)
  for (const [name, body] of [["data/prontera.gnd", "ground".repeat(20000)], ["data/sprite/test.spr", "sprite".repeat(20000)]]) {
    const url = `${base}/assets/${token}/${name}`
    const compressed = await fetch(url, { headers: { "accept-encoding": "gzip" } })
    assert.equal(compressed.headers.get("content-encoding"), "gzip")
    assert.equal(compressed.headers.get("vary"), "Accept-Encoding")
    assert.ok(Number(compressed.headers.get("content-length")) < body.length / 10)
    assert.equal(await compressed.text(), body)
    const raw = await fetch(url, { headers: { "accept-encoding": "identity" } })
    assert.equal(raw.headers.get("content-encoding"), null)
    assert.equal(raw.headers.get("vary"), "Accept-Encoding")
    assert.equal(await raw.text(), body)
    const head = await fetch(url, { method: "HEAD", headers: { "accept-encoding": "gzip" } })
    assert.equal(head.headers.get("content-length"), compressed.headers.get("content-length"))
    assert.equal((await head.arrayBuffer()).byteLength, 0)
  }
})

test("static client files support ETag revalidation and /cells/ reuses cached grids", async t => {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-web-cache-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(path.join(directory, "locale"), { recursive: true })
  await writeFile(path.join(directory, "app.mjs"), "export const answer = 42\n".repeat(120))
  let cellReads = 0
  const server = await startWeb({
    assets: { read: async () => undefined },
    client: directory,
    locale: path.join(directory, "locale"),
    token,
    cells: async name => {
      cellReads++
      return name === "prontera" ? { width: 4, height: 4, cells: new Uint8Array(16).fill(1) } : undefined
    },
  })
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`

  const first = await fetch(`${base}/app.mjs`, { headers: { "accept-encoding": "gzip" } })
  assert.equal(first.status, 200)
  const etag = first.headers.get("etag")
  assert.ok(etag, "static response includes an ETag")
  assert.equal(first.headers.get("content-encoding"), "gzip")
  assert.match(await first.text(), /answer = 42/)

  const revalidated = await fetch(`${base}/app.mjs`, { headers: { "if-none-match": etag } })
  assert.equal(revalidated.status, 304)
  assert.equal((await revalidated.arrayBuffer()).byteLength, 0)

  const c1 = await fetch(`${base}/cells/${token}/prontera`)
  const c2 = await fetch(`${base}/cells/${token}/prontera`)
  assert.equal(c1.status, 200)
  assert.equal(c2.status, 200)
  assert.equal(cellReads, 1, "/cells/ reads and encodes prontera once, then serves from cache")
  assert.deepEqual(new Uint8Array(await c1.arrayBuffer()), new Uint8Array(await c2.arrayBuffer()))
})
