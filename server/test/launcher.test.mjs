import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import net from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { test } from "node:test"
import { deflateSync } from "node:zlib"
import {
  askForGameFolder, checkGameFolder, configPath, describeProblems, ensureDocker, findFreePort, findGameFolders, gameFolderFrom,
  pickFolderInWindow,
  nodeVersionOk, openBrowser, readConfig, saveConfig,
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
  // A pasted path to the archive itself stands for its folder.
  assert.equal(await gameFolderFrom(path.join(root, "Data.GRF")), path.resolve(root))
  assert.equal(await gameFolderFrom(root), path.resolve(root))
})

test("the folder is asked for in a window only where the desktop has a chooser", () => {
  const ran = []
  const run = (command, args) => { ran.push([command, ...args]); return { status: 0, stdout: "/home/me/RO\n" } }
  const desktop = { DISPLAY: ":0" }
  assert.equal(pickFolderInWindow({ platform: "linux", env: desktop, run, available: name => name === "zenity" }), "/home/me/RO")
  assert.equal(ran[0][0], "zenity")
  assert.equal(pickFolderInWindow({ platform: "linux", env: desktop, run, available: name => name === "kdialog" }), "/home/me/RO")
  assert.equal(ran[1][0], "kdialog")
  assert.equal(pickFolderInWindow({ platform: "linux", env: {}, run, available: () => true }), undefined)
  assert.equal(pickFolderInWindow({ platform: "linux", env: desktop, run, available: () => false }), undefined)
  assert.equal(pickFolderInWindow({ platform: "darwin", run: () => ({ status: 1, stdout: "" }) }), undefined)
})

test("encrypted data.grf folders are rejected and findGameFolders only returns readable installs", async t => {
  const makeGrf = packed => {
    const asset = packed ?? deflateSync(Buffer.from("hello"))
    const row = Buffer.alloc(17)
    row.writeUInt32LE(asset.length, 0)
    row.writeUInt32LE(asset.length, 4)
    row.writeUInt32LE(5, 8)
    row[12] = 1
    const table = Buffer.concat([Buffer.from("data\\a.txt\0"), row])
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
  const base = await folder(t)
  const good = path.join(base, "GoodRO")
  const locked = path.join(base, "LockedRO")
  await mkdir(good)
  await mkdir(locked)
  await writeFile(path.join(good, "data.grf"), makeGrf())
  await writeFile(path.join(locked, "data.grf"), makeGrf(Buffer.from("ab9c1362fa7a5a03", "hex")))
  assert.equal((await checkGameFolder(good)).ok, true)
  assert.match((await checkGameFolder(locked)).problem, /encrypted or unreadable/)
  assert.deepEqual(await findGameFolders([base]), [path.resolve(good)])

  // Wine prefixes put the install deeper than two levels and hold large system folders that are not searched.
  const prefix = path.join(base, "prefix")
  const deep = path.join(prefix, "drive_c", "Program Files (x86)", "Gravity", "RO")
  const hidden = path.join(prefix, "drive_c", "windows", "RO")
  await mkdir(deep, { recursive: true })
  await mkdir(hidden, { recursive: true })
  await writeFile(path.join(deep, "data.grf"), makeGrf())
  await writeFile(path.join(hidden, "data.grf"), makeGrf())
  assert.deepEqual(await findGameFolders([prefix]), [])
  assert.deepEqual(await findGameFolders([{ dir: prefix, depth: 4 }]), [path.resolve(deep)])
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
  const skipped = await findFreePort(busy, { tries: 2000, exclude: [next] })
  assert.ok(skipped > busy && skipped !== next)
  await assert.rejects(findFreePort(busy, { tries: 1 }), /No free port/)
})

test("Docker is started on Windows and macOS and waited for, and Linux users are told whether to start it or join the docker group", async () => {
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

  assert.match(await ensureDocker({ running: () => false, denied: () => false, platform: "linux", launch }), /systemctl start docker/)
  assert.match(await ensureDocker({ running: () => false, denied: () => true, platform: "linux", launch }), /docker group/)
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
