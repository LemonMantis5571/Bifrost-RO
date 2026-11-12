import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"
import { test } from "node:test"
import { provisionAccount } from "../../scripts/account.mjs"
import { startWeb } from "../../server/web.mjs"
import { GameSession } from "../session.mjs"

const root = path.resolve(import.meta.dirname, "../..")
const wasm = createRequire(import.meta.url)(path.join(root, "wasm/pkg-node/bifrost_wasm.js"))
const executable = path.join(root, "host", "bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")

async function startBridge(t) {
  const token = randomBytes(16).toString("hex")
  // The web side only needs to serve the client and the codec here; the game files are not involved.
  const web = await startWeb({
    assets: { read: async () => undefined }, client: path.join(root, "client"), wasm: path.join(root, "wasm", "pkg-web"),
    locale: path.join(root, ".bifrost", "locale"), token,
  })
  t.after(() => web.close())
  const child = spawn(executable, [
    "-listen", "127.0.0.1:0", "-token", token, "-web-upstream", `127.0.0.1:${web.address().port}`,
  ], { cwd: root, stdio: ["ignore", "pipe", "inherit"] })
  t.after(() => child.kill())
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Bridge did not start.")), 5000)
    const finish = (error, result) => {
      clearTimeout(timeout)
      if (error) reject(error)
      else resolve(result)
    }
    let output = ""
    child.stdout.on("data", chunk => {
      output += chunk
      const match = output.match(/^listening ([^ ]+) token ([^ \r\n]+)/m)
      if (match) finish(null, { url: new URL(`http://${match[1]}/`), token: match[2] })
    })
    child.once("error", finish)
    child.once("exit", code => finish(new Error(`Bridge exited with status ${code}.`)))
  })
}

function player(t) {
  const events = []
  let wait
  const session = new GameSession(wasm, event => {
    events.push(event)
    wait?.()
  })
  t.after(() => session.close())
  function until(predicate, description, start = 0) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        wait = undefined
        reject(new Error(`Timed out waiting for ${description}.`))
      }, 14000)
      wait = () => {
        const event = events.slice(start).find(item => item.type === "error" || predicate(item))
        if (!event) return
        clearTimeout(timeout)
        wait = undefined
        if (event.type === "error") reject(new Error(event.message))
        else resolve(event)
      }
      wait()
    })
  }
  return { session, until, count: () => events.length }
}

async function enter(t, token, name) {
  const account = provisionAccount(name)
  const current = player(t)
  current.session.connect(token, account.username, account.password)
  const roster = await current.until(event => event.type === "characters", "the character list")
  assert.equal(roster.canCreate, true)
  assert.deepEqual(roster.characters, [])
  const before = current.count()
  current.session.create(name)
  const created = await current.until(event => event.type === "characters", "character creation", before)
  assert.equal(created.characters[0]?.name, name, created.message)
  current.session.select(created.characters[0].slot)
  const map = await current.until(event => event.type === "map", "map login", before)
  assert.equal(map.map, "prontera.gat")
  return { ...current, map }
}

test("real rAthena serves the client, signs in two accounts and relays movement", { timeout: 90000 }, async t => {
  const { url, token } = await startBridge(t)
  globalThis.location = url
  t.after(() => { delete globalThis.location })
  const page = await fetch(url)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<title>Bifrost · Ragnarok Online<[/]title>/)
  const module = await fetch(new URL("main.mjs", url))
  assert.match(module.headers.get("content-type"), /javascript/)
  const wasmResponse = await fetch(new URL("wasm/bifrost_wasm_bg.wasm", url))
  assert.equal(wasmResponse.headers.get("content-type"), "application/wasm")
  await WebAssembly.compileStreaming(wasmResponse)

  const suffix = randomBytes(4).toString("hex")
  const first = await enter(t, token, `BifrostA${suffix}`)
  const second = await enter(t, token, `BifrostB${suffix}`)
  await first.until(event => event.type === "entity" && event.id === second.map.accountId, "the second player")
  await second.until(event => event.type === "entity" && event.id === first.map.accountId, "the first player")
  const offsetFirst = first.count()
  const offsetSecond = second.count()
  const position = { x: first.map.position.x + 1, y: first.map.position.y }
  first.session.move(position.x, position.y)
  const moved = await first.until(event => event.type === "selfWalk", "movement confirmation", offsetFirst)
  const seen = await second.until(event => ["walk", "entity"].includes(event.type) && event.id === first.map.accountId, "the other player's movement", offsetSecond)
  assert.deepEqual(moved.position, position)
  assert.deepEqual(seen.position ?? seen.to, position)
})
