import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import net from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { test } from "node:test"
import { promisify } from "node:util"
import { deflateSync } from "node:zlib"
import { parse as parseYaml } from "yaml"
import {
  askForGameFolder, checkGameFolder, configPath, describeProblems, ensureDocker, findFreePort, findGameFolders, gameFolderFrom,
  gameServerProblem, inviteReport, linksBlock, parseComposePs, pickFolderInWindow,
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
  t.mock.method(console, "warn", () => {})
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

test("the links are framed with the friends' link, or what stands in for it, and how to find them again", () => {
  const links = { local: "http://127.0.0.1:8099/#invite=abc", admin: "http://127.0.0.1:8100/#admin=x" }
  const waiting = linksBlock({ ...links, friendsNote: "(waiting for Cloudflare's link)" })
  assert.match(waiting, /Bifrost is ready/)
  assert.match(waiting, /Play here: {3}http:\/\/127\.0\.0\.1:8099\/#invite=abc/)
  assert.match(waiting, /Friends: {5}\(waiting for Cloudflare's link\)/)
  assert.match(waiting, /Admin panel: http:\/\/127\.0\.0\.1:8100\/#admin=x/)
  assert.match(waiting, /npm run invite/)
  const shared = linksBlock({ ...links, friends: "https://a-b.trycloudflare.com/#invite=abc", friendsNote: "(waiting)" })
  assert.match(shared, /Friends: {5}https:\/\/a-b\.trycloudflare\.com\/#invite=abc/)
  assert.doesNotMatch(shared, /waiting/)
  const lines = shared.split("\n")
  assert.equal(lines[0], lines.at(-1), "the block opens and closes with the same rule")
})

test("docker compose ps is read as JSON lines or as one array", () => {
  const game = { Service: "game", State: "running", Health: "starting" }
  const db = { Service: "db", State: "running", Health: "healthy" }
  assert.deepEqual(parseComposePs(`${JSON.stringify(db)}\n${JSON.stringify(game)}\n`), [db, game])
  assert.deepEqual(parseComposePs(JSON.stringify([db, game])), [db, game])
  assert.deepEqual(parseComposePs(JSON.stringify(game)), [game])
  assert.deepEqual(parseComposePs(""), [])
  assert.deepEqual(parseComposePs("no such service\n"), [])
})

test("a game server that does not come up is explained with what to do next", () => {
  const db = { Service: "db", State: "running", Health: "healthy" }
  const ports = gameServerProblem({ services: [db, { Service: "game", State: "created" }], busyPorts: [6900, 5121], minutes: 5 })
  assert.match(ports, /already uses ports 6900, 5121/)
  assert.match(gameServerProblem({ busyPorts: [6900], minutes: 5 }), /already uses port 6900,/)
  // A running game server holds its own ports, so they are not another program's.
  const running = { Service: "game", State: "running", Health: "starting" }
  assert.doesNotMatch(gameServerProblem({ services: [db, running], busyPorts: [6900], minutes: 5 }), /another program/i)

  assert.match(gameServerProblem({ services: [{ Service: "db", State: "exited", ExitCode: 1 }], minutes: 5 }), /database did not start.*docker compose logs --tail 80 db/)
  assert.match(gameServerProblem({ services: [{ Service: "db", State: "running", Health: "unhealthy" }], minutes: 5 }), /database did not start/)
  assert.match(gameServerProblem({ services: [{ Service: "db", State: "running", Health: "starting" }], minutes: 5 }), /database did not finish starting within 5 minutes/)

  const exited = gameServerProblem({ services: [db, { Service: "game", State: "exited", ExitCode: 139 }], minutes: 5 })
  assert.match(exited, /stopped while it was starting \(exit code 139\).*docker compose logs --tail 80 game.*\[Error\]/)

  const slow = gameServerProblem({ services: [db, running], minutes: 3 })
  assert.match(slow, /did not finish starting within 3 minutes/)
  assert.match(slow, /start Bifrost again/)
  assert.match(slow, /Closed connection from '127\.0\.0\.1'.*harmless/)

  assert.match(gameServerProblem({ services: [], minutes: 5 }), /Docker could not start the game server; its message is above/)
})

test("npm run invite prints the running host's links, or why there are none", () => {
  const host = { invite: "http://127.0.0.1:8099/#invite=abc", admin: "http://127.0.0.1:8100/#admin=x" }
  const local = inviteReport({ host, running: true })
  assert.equal(local.ok, true)
  assert.match(local.text, /Play here: {3}http:\/\/127\.0\.0\.1:8099\/#invite=abc/)
  assert.match(local.text, /Friends: {5}none; start Bifrost with --share/)
  assert.doesNotMatch(local.text, /Send friends/)
  const shared = inviteReport({ host: { ...host, friends: "https://a-b.trycloudflare.com/#invite=abc" }, running: true })
  assert.match(shared.text, /Friends: {5}https:\/\/a-b\.trycloudflare\.com\/#invite=abc/)
  assert.match(shared.text, /Send friends the whole Friends link/)

  // `docker compose up` alone: the game server runs, Bifrost does not, and a stale host.json says nothing.
  const composeOnly = inviteReport({ host, running: false, gameServerUp: true })
  assert.equal(composeOnly.ok, false)
  assert.match(composeOnly.text, /only its game server in Docker/)
  assert.match(composeOnly.text, /start\.cmd on Windows or \.\/start\.sh/)
  assert.match(composeOnly.text, /Closed connection/)
  assert.doesNotMatch(composeOnly.text, /#invite=abc/)

  const stopped = inviteReport({ running: false, gameServerUp: false })
  assert.equal(stopped.ok, false)
  assert.match(stopped.text, /^Bifrost is not running\. In the Bifrost folder, run start\.cmd/)
})

test("the game server's health check opens no connection, so rAthena's log is not filled with Closed connection lines", async () => {
  const root = path.resolve(import.meta.dirname, "..", "..")
  const compose = parseYaml(await readFile(path.join(root, "compose.yml"), "utf8"))
  const check = compose.services.game.healthcheck
  const script = check.test.at(-1)
  assert.doesNotMatch(script, /\/dev\/tcp/)
  for (const port of [6900, 6121, 5121]) assert.match(script, new RegExp(port.toString(16).toUpperCase().padStart(4, "0")), `port ${port} is checked`)
  assert.match(script, / 0100007F:17E9 01 /, "the map server's sign-in to the character server is still waited for")
  assert.equal(check.start_period, "5m", "a slow first start is not marked unhealthy before the launcher stops waiting")

  // The game server's own log says where the link comes from, and the note it prints does not end the container.
  const start = await readFile(path.join(root, "rathena", "start.sh"), "utf8")
  assert.match(start, /\[Bifrost\] The game server is ready/)
  assert.match(start, /wait -n "\$\{children\[@\]\}"/)
})

test("the game servers sign in to each other with a password made at every start, and players are not banned by address", async () => {
  const start = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "start.sh"), "utf8")
  assert.match(start, /server_password="\$\(head -c 32 \/dev\/urandom/)
  // After Bifrost's own settings are appended, so that nothing in them can put the usual pair back.
  for (const server of ["char", "map"]) {
    assert.match(start, new RegExp(`passwd: %s.*"\\$server_password" >> conf/import/${server}_conf\\.txt`), `${server} server`)
  }
  assert.match(start, /VALUES \(1, 's1', '\$server_password', 'S'/)
  assert.ok(start.indexOf("VALUES (1, 's1'") < start.indexOf("for service in login char map"), "the login server reads the new password")
  assert.match(start, /^ipban_dynamic_pass_failure_ban: no$/m)
})

test("the party share gap from the admin page reaches the settings the character server reads", async () => {
  const start = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "start.sh"), "utf8")
  const written = start.indexOf("cat > conf/import/inter_conf.txt"), added = start.indexOf("cat conf/import/bifrost_inter.txt >> conf/import/inter_conf.txt")
  assert.ok(written > 0 && added > written, "the host's settings are added after the file is made anew")
  assert.ok(added < start.indexOf("for service in login char map"), "and before the servers start")
})

test("the item log keeps every item a character gets or loses, and leaves out only what monsters drop", async () => {
  const root = path.join(import.meta.dirname, "..", "..")
  const start = await readFile(path.join(root, "rathena", "start.sh"), "utf8")
  const kept = Number(/^echo "enable_logs: (0x[0-9A-F]+)" > conf\/import\/log_conf\.txt$/m.exec(start)?.[1])
  // LOG_TYPE_ALL without LOG_TYPE_PICKDROP_MONSTER (rAthena's src/map/log.hpp).
  assert.equal(kept, 0xFFFFFFFF - 0x8)
  // Without this patch every arrow shot is a line of its own.
  assert.match(await readFile(path.join(root, "rathena", "Dockerfile"), "utf8"), /git apply \/tmp\/item-log\.patch/)
})

test("old lines of the item log go a batch at a time until none are left, and a database that is away stops nothing", { skip: process.platform === "win32" }, async t => {
  const start = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "start.sh"), "utf8")
  const from = start.indexOf("item_log_days="), to = start.indexOf("children=()")
  assert.ok(from > 0 && to > from)
  const folder = await mkdtemp(path.join(tmpdir(), "bifrost-item-log-"))
  t.after(() => rm(folder, { recursive: true, force: true }))
  // A stand-in for the database's client: the table is prepared already, and it answers with what "gone" lists.
  await writeFile(path.join(folder, "mariadb"), `#!/usr/bin/env bash
sql="$(cat)"
case "$sql" in
  *information_schema*) echo 1 ;;
  *DELETE*) echo "$sql" >> asked; [ -s gone ] || exit 1; head -n 1 gone; sed -i.old 1d gone ;;
  *) echo "$sql" >> unexpected ;;
esac
`, { mode: 0o755 })
  await writeFile(path.join(folder, "sleep"), "#!/bin/sh\n", { mode: 0o755 })
  await writeFile(path.join(folder, "run.sh"), `set -euo pipefail\n${start.slice(from, to)}\nclear_item_log\nclear_item_log\necho went on\n`)
  await writeFile(path.join(folder, "gone"), "2000\n2000\n17\n")
  const { stdout } = await promisify(execFile)("bash", ["run.sh"], { cwd: folder, env: { ...process.env, PATH: `${folder}:${process.env.PATH}` } })
  assert.equal(stdout, "went on\n")
  const asked = (await readFile(path.join(folder, "asked"), "utf8")).trim().split("\n")
  assert.equal(asked.length, 4, "three batches, and one more try that finds the database away")
  assert.match(asked[0], /DELETE FROM picklog WHERE time < NOW\(\) - INTERVAL 30 DAY LIMIT 2000;/)
  await assert.rejects(readFile(path.join(folder, "unexpected")), "a table that is prepared is left as it is")
})

test("a game server that crashes is started again, one that was stopped stays stopped", async () => {
  const compose = parseYaml(await readFile(path.join(import.meta.dirname, "..", "..", "compose.yml"), "utf8"))
  assert.equal(compose.services.game.restart, "on-failure:5")
})

test("the game servers stop one after another, the map server first, so everyone online is saved", { skip: process.platform === "win32" }, async t => {
  const root = path.join(import.meta.dirname, "..", "..")
  const start = await readFile(path.join(root, "rathena", "start.sh"), "utf8")
  assert.equal(parseYaml(await readFile(path.join(root, "compose.yml"), "utf8")).services.game.stop_grace_period, "1m")
  // Without this patch the character server drops the saves it has not read when the map server closes their link.
  assert.match(await readFile(path.join(root, "rathena", "Dockerfile"), "utf8"), /git apply \/tmp\/save-on-stop\.patch/)

  // The end of the script itself, with three stand-ins that note when they are told to stop and when they have.
  const from = start.indexOf("children=()"), to = start.indexOf("# Bifrost's own note, for whoever reads this log")
  assert.ok(from > 0 && to > from)
  const folder = await mkdtemp(path.join(tmpdir(), "bifrost-stop-"))
  t.after(() => rm(folder, { recursive: true, force: true }))
  for (const name of ["login", "char", "map"]) {
    await writeFile(path.join(folder, `${name}-server`), `#!/usr/bin/env bash
trap 'echo "${name} told" >> log; sleep 0.2; echo "${name} stopped" >> log; exit 0' TERM
echo "${name} up" >> log
while :; do sleep 0.05; done
`, { mode: 0o755 })
  }
  await writeFile(path.join(folder, "run.sh"), `set -euo pipefail\n${start.slice(from, to)}\nwait -n "\${children[@]}"\n`)
  const child = spawn("bash", ["run.sh"], { cwd: folder, stdio: "inherit" })
  const ended = new Promise(resolve => child.once("exit", resolve))
  const log = async () => (await readFile(path.join(folder, "log"), "utf8").catch(() => "")).trim().split("\n")
  for (let turn = 0; turn < 200 && (await log()).length < 3; turn++) await new Promise(resolve => setTimeout(resolve, 25))
  child.kill("SIGTERM")
  assert.equal(await ended, 0)
  assert.deepEqual((await log()).slice(3), ["map told", "map stopped", "char told", "char stopped", "login told", "login stopped"])
})
