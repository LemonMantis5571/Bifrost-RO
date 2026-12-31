// A crew of bots (server/bots.mjs runBots) against a stand-in for the game server: how the bots sign in, come back after
// a disconnect and forget what they no longer see. The database is a `docker` command of the test's own that answers
// every question with the bots' account names, so nothing here touches a real one.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { decodeLoginRequest, encodeLoginSuccess } from "../../client/test/support/login-packets.mjs"
import { runBots } from "../bots.mjs"
import { buildVersion, efst, planRoster } from "../bots/builds.mjs"
import { readRoster, saveLater } from "../bots/roster.mjs"

const skip = process.platform === "win32" && "the stand-in for docker is a shell script"
const repository = path.resolve(import.meta.dirname, "../..")

/** A folder to run bots from, and a folder whose `docker` is the only command on the PATH. */
async function temporaryHost(t, roster) {
  const root = await mkdtemp(path.join(os.tmpdir(), "bifrost-crew-"))
  // A file still being written when the bots stop would make the folder not empty.
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const bin = path.join(root, "bin")
  await mkdir(bin)
  const docker = path.join(bin, "docker")
  await writeFile(docker, `#!/bin/sh\nwhile read -r line; do :; done\nprintf '${roster.map(plan => plan.username).join("\\n")}\\n'\n`)
  await chmod(docker, 0o755)
  return { root, bin }
}

/** Has this process find no other command than those in `bin`. */
function onlyCommandsOf(t, bin) {
  const before = process.env.PATH
  process.env.PATH = bin
  t.after(() => { process.env.PATH = before })
}

const settled = count => planRoster(count, []).map(plan => ({ ...plan, ready: true, relocate: false, version: buildVersion }))

/** The login, character and map servers as the bots' sessions meet them. `refuses(name)` is asked at each login. */
function gameServer(t, { delayMs = 0, refuses = () => false } = {}) {
  const server = { logins: [], playing: new Map(), signingIn: new Set(), busiest: 0 }
  const names = new Map()
  const previous = globalThis.WebSocket
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    constructor(url) {
      this.to = url.searchParams.get("to")
      setTimeout(() => this.onopen?.(), 1)
    }
    receive(bytes) {
      setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: Uint8Array.from(bytes).buffer }), delayMs)
    }
    /** The server's end goes away. */
    drop() {
      this.readyState = 3
      server.signingIn.delete(this.name)
      this.onclose?.()
    }
    close() {
      this.readyState = 3
    }
    send(bytes) {
      const packet = bytes[0] | (bytes[1] << 8)
      if (this.to.endsWith(":6900")) {
        const { name } = decodeLoginRequest(bytes)
        this.name = name
        server.logins.push({ name, at: Date.now() })
        server.signingIn.add(name)
        server.busiest = Math.max(server.busiest, server.signingIn.size)
        if (refuses(name)) return setTimeout(() => this.drop(), delayMs)
        const id = 2000000 + names.size
        names.set(id, name)
        return this.receive(encodeLoginSuccess(id, [127, 0, 0, 1], 6121, "Test"))
      }
      if (this.to.endsWith(":6121")) {
        if (packet === 0x65) {
          this.id = new DataView(bytes.buffer, bytes.byteOffset).getUint32(2, true)
          const list = new Uint8Array(202)
          list.set([0x6b, 0, 202, 0])
          list.set(new TextEncoder().encode("Tester"), 27 + 108)
          return this.receive([...new Uint8Array(new Uint32Array([this.id]).buffer), ...list])
        }
        const next = new Uint8Array(156)
        next.set([0xc5, 0x0a, 2, 0, 0, 0])
        next.set(new TextEncoder().encode("prontera.gat"), 6)
        next.set([127, 0, 0, 1, 1, 20], 22)
        return this.receive(next)
      }
      if (this.id) return
      // The first packet of a map connection names the account.
      this.id = new DataView(bytes.buffer, bytes.byteOffset).getUint32(2, true)
      this.name = names.get(this.id)
      const entered = new Uint8Array(22)
      entered[0] = 0x91
      entered.set(new TextEncoder().encode("prontera.gat"), 2)
      entered.set([155, 0, 185, 0], 18)
      server.signingIn.delete(this.name)
      server.playing.set(this.name, this)
      this.receive([0x83, 0x02, ...new Uint8Array(new Uint32Array([this.id]).buffer), 0xeb, 0x02, 0, 0, 0, 0, 0x26, 0xcb, 0x90, 5, 5, 0, 0, ...entered])
    }
  }
  t.after(() => {
    globalThis.WebSocket = previous
    delete globalThis.location
  })
  return server
}

/** Starts a crew on a clock the test moves: `pass(until)` lets time go by in quarters of a second until it holds. */
async function startCrew(t, roster) {
  let crew
  // Before the folder goes (temporaryHost): the bots stop writing to it, and time passes by itself again, which the
  // removal needs if it has to try twice.
  t.after(async () => {
    await crew?.stop()
    t.mock.timers.reset()
  })
  const { root, bin } = await temporaryHost(t, roster)
  onlyCommandsOf(t, bin)
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1700000000000 })
  // The stand-ins for Docker and the files are real and take real time, more of it on a busy computer: the clock
  // stands still for them, or the ten minutes would be over before a command has answered.
  const working = () => process.getActiveResourcesInfo().some(name => /^(ProcessWrap|FSReq)/.test(name))
  const turn = () => new Promise(resolve => setImmediate(resolve))
  const pass = async (until, minutes = 10) => {
    for (let quarter = 0; quarter < minutes * 240; quarter++) {
      if (until()) return
      t.mock.timers.tick(250)
      for (let turns = 0; turns < 3 || working(); turns++) await turn()
    }
    assert.fail(`This did not come true in ${minutes} minutes: ${until}`)
  }
  const logged = []
  const open = { width: 300, height: 300, cells: new Uint8Array(90000).fill(1) }
  let failure
  const starting = runBots({
    url: "http://localhost:8099/", token: "invite", count: roster.length, root, log: line => logged.push(line), cells: async () => open, roster, warps: {},
  }).then(made => { crew = made }, error => { failure = error })
  await pass(() => crew || failure)
  await starting
  if (failure) throw failure
  return { crew, logged, pass }
}

test("a bot whose first sign-ins fail keeps trying, less and less often, and joins the others", { skip }, async t => {
  const roster = settled(3)
  const late = roster[2].username
  let refusals = 6
  const server = gameServer(t, { refuses: name => name === late && refusals-- > 0 })
  const { crew, logged, pass } = await startCrew(t, roster)
  assert.equal(crew.bots.length, 2)
  assert.ok(logged.some(line => line.startsWith("2 of 3 bots are playing across")), logged.join("\n"))
  assert.ok(logged.some(line => line.includes(`${roster[2].name} could not join yet`)))
  await pass(() => crew.bots.length === 3)
  const times = server.logins.filter(login => login.name === late).map(login => login.at)
  assert.equal(times.length, 7)
  const waits = times.slice(1).map((at, index) => at - times[index])
  assert.ok(waits[0] >= 3000 && waits[0] < 6000, "the second try comes about four seconds after the first")
  assert.ok(waits.at(-1) >= 90000, `the last wait is a minute and a half or more: ${waits.join(", ")}`)
  // The others signed in once and were left alone.
  assert.equal(server.logins.length, 7 + 2)
})

test("a crew the server dropped comes back a few bots at a time", { skip }, async t => {
  const roster = settled(30)
  const server = gameServer(t, { delayMs: 3000 })
  const { crew, pass } = await startCrew(t, roster)
  assert.equal(crew.bots.length, 30)
  assert.ok(server.busiest <= 8, `${server.busiest} signed in at once at the start`)
  server.busiest = 0
  const dropped = [...server.playing.values()]
  server.playing.clear()
  for (const socket of dropped) socket.drop()
  await pass(() => server.playing.size === 30)
  assert.ok(server.busiest > 1 && server.busiest <= 8, `${server.busiest} came back at once`)
  assert.equal(crew.bots.length, 30, "a bot that comes back is not counted twice")
})

test("a bot forgets the statuses of who leaves its sight, but for its teammates' lasting buffs and its own", { skip }, async t => {
  const roster = settled(1)
  const server = gameServer(t)
  const { crew, pass } = await startCrew(t, roster)
  const [bot] = crew.bots
  const socket = server.playing.get(roster[0].username)
  const u32 = value => [...new Uint8Array(new Uint32Array([value]).buffer)]
  const tell = async (...packets) => {
    for (const packet of packets) socket.receive(packet)
    let told = false
    setTimeout(() => { told = true }, 1)
    await pass(() => told)
  }
  const [stranger, mate] = [150001, 150002]
  const until = Date.now() + 200000
  const own = bot.accountId
  bot.party = { name: "Team", members: new Map([own, mate].map(accountId => [accountId, { accountId, name: `${accountId}`, map: "prontera" }])) }
  const buff = () => {
    for (const id of [stranger, mate, own]) bot.statuses.set(id, new Map([[efst.blessing, until], [efst.kyrie, until], [efst.poison, Infinity]]))
  }
  buff()
  await tell([0x80, 0, ...u32(stranger), 0], [0x80, 0, ...u32(mate), 0])
  assert.equal(bot.statuses.has(stranger), false)
  assert.deepEqual([...bot.statuses.get(mate).keys()], [efst.blessing])
  assert.equal(bot.statuses.get(own).size, 3)

  // A warp: 0x0091 names the map and the cell.
  buff()
  const warp = new Uint8Array(22)
  warp[0] = 0x91
  warp.set(new TextEncoder().encode("izlude.gat"), 2)
  warp.set([100, 0, 100, 0], 18)
  await tell(warp)
  assert.equal(bot.map, "izlude")
  assert.equal(bot.statuses.has(stranger), false)
  assert.deepEqual([...bot.statuses.get(mate).keys()], [efst.blessing])
  assert.equal(bot.statuses.get(own).size, 3)

  // A teammate that falls somewhere else loses its buffs, and only 0x0ab2 tells.
  await tell([0xb2, 0x0a, ...u32(mate), 1])
  assert.equal(bot.statuses.has(mate), false)
})

test("an error in what one bot does a moment later is reported and ends nobody else", { skip }, async t => {
  const roster = settled(2)
  const server = gameServer(t)
  const { crew, logged, pass } = await startCrew(t, roster)
  const [bot] = crew.bots
  bot.session.guildMenu = () => { throw new Error("this bot is broken") }
  // 0x016a: a guild's invitation, which the bot takes up and then asks for the guild's page a second later.
  const invitation = new Uint8Array(30)
  invitation.set([0x6a, 0x01, 7, 0, 0, 0])
  invitation.set(new TextEncoder().encode("Players"), 6)
  server.playing.get(bot.plan.username).receive(invitation)
  await pass(() => logged.some(line => line.includes("this bot is broken")), 1)
  assert.ok(logged.includes("[bot timer] this bot is broken"))
  assert.equal(crew.bots.filter(other => !other.session.idle).length, 2)
})

test("bots whose host has gone leave while they are still signing in", { skip }, async t => {
  const roster = settled(2)
  const { root, bin } = await temporaryHost(t, roster)
  await mkdir(path.join(root, "scripts"))
  await copyFile(path.join(repository, "scripts/bots.mjs"), path.join(root, "scripts/bots.mjs"))
  for (const folder of ["server", "client"]) await symlink(path.join(repository, folder), path.join(root, folder))
  await mkdir(path.join(root, ".bifrost"))
  await writeFile(path.join(root, ".bifrost/bots.json"), JSON.stringify(roster))
  // A bridge that takes every connection and never says a word keeps the sign-ins waiting for half a minute.
  const connections = new Set()
  const bridge = net.createServer(socket => connections.add(socket.on("error", () => {})))
  await new Promise(resolve => bridge.listen(0, "127.0.0.1", resolve))
  t.after(() => {
    for (const socket of connections) socket.destroy()
    bridge.close()
  })
  const gone = spawnSync(process.execPath, ["-e", ""]).pid
  const bots = spawn(process.execPath, [path.join(root, "scripts/bots.mjs"), "--count", "2"], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PATH: bin, BIFROST_URL: `http://127.0.0.1:${bridge.address().port}/`, BIFROST_TOKEN: "invite", BIFROST_PARENT: String(gone) },
  })
  t.after(() => bots.kill("SIGKILL"))
  let output = ""
  for (const stream of [bots.stdout, bots.stderr]) stream.on("data", chunk => { output += chunk })
  const code = await Promise.race([
    new Promise(resolve => bots.once("exit", resolve)),
    new Promise(resolve => setTimeout(resolve, 15000, "still running").unref()),
  ])
  assert.equal(code, 0, output)
  assert.ok(connections.size, `the bots had begun to sign in: ${output}`)
  assert.match(output, /signed out/)
})

test("a damaged roster stops the bots, names the file and is left as it is", async t => {
  const { root, bin } = await temporaryHost(t, [])
  onlyCommandsOf(t, bin)
  const file = path.join(root, ".bifrost/bg-bots.json")
  assert.deepEqual(await readRoster(file), [], "no file yet is an empty roster")
  await mkdir(path.dirname(file))
  const damaged = '[{"username":"botone","password":"secret-word"},{"user'
  for (const text of [damaged, "", "null"]) {
    await writeFile(file, text)
    await assert.rejects(readRoster(file), error => error.message.includes(file) && !error.message.includes("secret-word"))
  }
  await writeFile(file, damaged)
  await assert.rejects(runBots({ url: "http://localhost:8099/", token: "invite", count: 2, root, log: () => {}, cells: async () => undefined, warps: {}, battleground: { tier: "standard" } }), /bg-bots[.]json/)
  delete globalThis.location
  assert.equal(await readFile(file, "utf8"), damaged)
})

test("the roster is written although bots keep saving, and at the end at once", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  let written = 0
  const reported = []
  let fails = false
  const { soon, flush } = saveLater(async () => {
    if (fails) throw new Error("disk full")
    written++
  }, { report: error => reported.push(error.message) })
  // One bot of many saves every two seconds.
  for (let second = 0; second < 20; second += 2) {
    soon()
    t.mock.timers.tick(2000)
    await settle()
  }
  assert.equal(written, 3)
  soon()
  await flush()
  assert.equal(written, 4, "what still waited is written when the bots stop")
  await flush()
  assert.equal(written, 4, "nothing waits any more")
  fails = true
  soon()
  await flush()
  assert.deepEqual(reported, ["disk full"])
  fails = false
  soon()
  await flush()
  assert.equal(written, 5, "a failed write does not end the saving")
})
