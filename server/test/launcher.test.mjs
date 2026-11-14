import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import net from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { test } from "node:test"
import {
  askForGameFolder, checkGameFolder, configPath, describeProblems, ensureDocker, findFreePort, nodeVersionOk,
  openBrowser, readConfig, saveConfig,
} from "../launcher.mjs"

async function folder(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "bifrost-launcher-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

test("the Node version check accepts 22.12 and newer", () => {
  assert.equal(nodeVersionOk("22.12.0"), true)
  assert.equal(nodeVersionOk("24.1.0"), true)
  assert.equal(nodeVersionOk("22.11.9"), false)
  assert.equal(nodeVersionOk("20.18.0"), false)
})

test("settings are remembered, merged, and a damaged file is ignored", async t => {
  const root = await folder(t)
  assert.deepEqual(await readConfig(root), {})
  await saveConfig(root, { assets: "D:/Ro" })
  await saveConfig(root, { other: 1 })
  assert.deepEqual(await readConfig(root), { assets: "D:/Ro", other: 1 })
  await writeFile(configPath(root), "{not json")
  assert.deepEqual(await readConfig(root), {})
  await writeFile(configPath(root), "[1,2]")
  assert.deepEqual(await readConfig(root), {})
})

test("a Ragnarok folder is recognised by its archives, whatever the capitalisation", async t => {
  const root = await folder(t)
  assert.equal((await checkGameFolder(path.join(root, "missing"))).ok, false)
  assert.match((await checkGameFolder(root)).problem, /does not look like a Ragnarok Online folder/)
  await writeFile(path.join(root, "Data.GRF"), "")
  assert.equal((await checkGameFolder(root)).ok, true)
  const loose = await folder(t)
  await mkdir(path.join(loose, "data"))
  assert.equal((await checkGameFolder(loose)).ok, true)
  assert.match((await checkGameFolder(path.join(root, "Data.GRF"))).problem, /not a folder/)
})

test("nobody is asked for the folder when there is no terminal", async () => {
  assert.equal(await askForGameFolder({ input: Readable.from([]) }), undefined)
})

test("a busy port is skipped for the next free one", async t => {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  t.after(() => server.close())
  const busy = server.address().port
  // A port that was free a moment ago is taken as it is. (Not "the busy one plus forty": Windows reserves
  // whole ranges of ports, and that can land in one.)
  const probe = net.createServer()
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve))
  const free = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  assert.equal(await findFreePort(free), free)
  // Windows reserves some port ranges, so allow a long search instead of assuming the next few are free.
  const next = await findFreePort(busy, { tries: 2000 })
  assert.ok(next > busy)
  await assert.rejects(findFreePort(busy, { tries: 1 }), /No free port/)
})

test("Docker is started on Windows and macOS and waited for, and Linux users are told what to do", async () => {
  const started = []
  const launch = (command, args) => { started.push([command, ...args]); const child = new EventEmitter(); child.unref = () => {}; return child }
  assert.equal(await ensureDocker({ running: () => true, launch }), undefined)
  assert.deepEqual(started, [])

  let polls = 0
  const logs = []
  const result = await ensureDocker({ running: () => ++polls > 3, platform: "win32", launch, log: message => logs.push(message), wait: async () => {} })
  assert.equal(result, undefined)
  assert.match(started[0][0], /Docker Desktop\.exe$/)
  assert.match(logs[0], /starting Docker Desktop/)

  started.length = 0
  await ensureDocker({ running: () => polls++ > 100, platform: "darwin", launch, log: () => {}, wait: async () => {} })
  assert.deepEqual(started[0], ["open", "-a", "Docker"])

  assert.match(await ensureDocker({ running: () => false, platform: "linux", launch }), /systemctl start docker/)
  assert.match(await ensureDocker({ running: () => false, platform: "win32", launch, timeoutMs: 20, log: () => {}, wait: ms => new Promise(resolve => setTimeout(resolve, ms)) }), /did not become ready/)
})

test("the browser is opened with the right command for each system", () => {
  const calls = []
  const launch = (command, args) => { calls.push([command, ...args]); const child = new EventEmitter(); child.unref = () => {}; return child }
  openBrowser("http://127.0.0.1:8099/#invite=abc", "win32", launch)
  openBrowser("http://127.0.0.1:8099/", "darwin", launch)
  openBrowser("http://127.0.0.1:8099/", "linux", launch)
  assert.deepEqual(calls, [
    ["cmd", "/c", "start", "", "http://127.0.0.1:8099/#invite=abc"],
    ["open", "http://127.0.0.1:8099/"],
    ["xdg-open", "http://127.0.0.1:8099/"],
  ])
})

test("every problem is listed at once, numbered", () => {
  assert.equal(describeProblems([]), "")
  const text = describeProblems(["Docker is not installed.", "The game bridge is not built."])
  assert.match(text, /2 things need attention/)
  assert.match(text, /1\. Docker is not installed\./)
  assert.match(text, /2\. The game bridge is not built\./)
  assert.match(describeProblems(["One."]), /One thing needs attention/)
})
