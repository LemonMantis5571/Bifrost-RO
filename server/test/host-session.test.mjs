// The host's steps as events (server/host-session.mjs): what a start that cannot go on reports, the checks it
// makes first, how the terminal prints every event as npm start always has, and the game ports a second
// Bifrost on one computer publishes.
import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import { bridgeAllow, describeProblems, gamePorts, linksBlock, publishedGamePorts } from "../launcher.mjs"
import { machineChecks, StartStopped, startHost, stepTitles, terminalLines, totalSteps } from "../host-session.mjs"
import { qrLines } from "../qr.mjs"

const root = path.resolve(import.meta.dirname, "..", "..")
const noUpdates = async () => ({ checked: false, newer: false, label: "" })

test("a start without a usable Ragnarok folder reports step 1 and the problem, and goes no further", async () => {
  const events = []
  const host = await startHost({
    root, updates: noUpdates,
    chooseGameFolder: async () => ({ problem: "No Ragnarok Online folder here." }),
  }, event => events.push(event))
  assert.equal(host, undefined)
  assert.match(events[0].text, /^Bifrost v\d+\.\d+\.\d+$/)
  assert.deepEqual(events[1], { type: "step", number: 1, total: totalSteps, text: "Checking this computer" })
  const problems = events.find(event => event.type === "problems")
  assert.ok(problems.problems.includes("No Ragnarok Online folder here."))
  assert.ok(!events.some(event => event.type === "step" && event.number > 1))
})

test("the machine checks ask for cloudflared only for a Cloudflare share, and use the program they are given", () => {
  const asked = []
  const has = (command, args = ["--version"]) => {
    asked.push([command, ...args].join(" "))
    return command !== "cloudflared"
  }
  const plain = machineChecks({ has, node: "22.12.0" })
  assert.deepEqual(plain.map(row => row.label), ["Node.js 22.12.0", "Docker", "Docker Compose v2"])
  assert.ok(plain.every(row => row.ok))

  const missing = machineChecks({ share: "cloudflare", has, node: "22.12.0" })
  assert.equal(missing.at(-1).ok, false)
  assert.match(missing.at(-1).problem, /--share needs cloudflared/)
  const bundled = machineChecks({ share: "cloudflare", has, cloudflared: "C:/Bifrost/cloudflared.exe", node: "22.12.0" })
  assert.equal(bundled.at(-1).ok, true)
  assert.ok(asked.includes("C:/Bifrost/cloudflared.exe --version"))

  const old = machineChecks({ has, node: "20.18.0" })
  assert.equal(old[0].ok, false)
})

test("the steps keep the titles the terminal and the app show", () => {
  assert.equal(stepTitles.length, totalSteps)
  assert.deepEqual(terminalLines({ type: "step", number: 3, total: 5, text: stepTitles[2] }), [["log", "\n[3/5] Starting the game server"]])
})

test("the terminal prints each event as npm start always has", () => {
  assert.deepEqual(terminalLines({ type: "log", level: "log", text: "  Ragnarok Online folder: D:/RO" }), [["log", "  Ragnarok Online folder: D:/RO"]])
  assert.deepEqual(terminalLines({ type: "log", level: "error", text: "boom" }), [["error", "boom"]])
  assert.deepEqual(terminalLines({ type: "problems", problems: ["Install Docker."] }), [["error", `\n${describeProblems(["Install Docker."])}`]])
  assert.deepEqual(terminalLines({ type: "progress", task: "images", fraction: 0.5 }), [])
  assert.deepEqual(terminalLines({ type: "update", newer: false, label: "up to date" }), [])
  assert.deepEqual(terminalLines({ type: "update", newer: true, label: "Bifrost v9.0.0 is out" }), [["log", "\nBifrost v9.0.0 is out"]])
  assert.match(terminalLines({ type: "stopped" })[0][1], /^\nBifrost stopped\. .*docker compose down$/)

  const links = { local: "http://127.0.0.1:8099/#invite=abc", friendsNote: "none", admin: "http://127.0.0.1:8100/" }
  assert.deepEqual(terminalLines({ type: "links", ...links, notes: [] }), [["log", `\n${linksBlock(links)}\n`]])
  // A QR code among the notes is drawn in the terminal with a blank line on each side.
  const friends = "http://192.168.1.5:8099/#invite=abc"
  const lan = terminalLines({ type: "links", ...links, friends, notes: ["Scan this:", { qr: friends }, "Allow the firewall."] })
  assert.equal(lan[1][1], ["Scan this:", "", ...qrLines(friends), "", "Allow the firewall."].join("\n"))
})

test("a second Bifrost's game ports are routed by the bridge, and rAthena's own need no routing", () => {
  assert.deepEqual(publishedGamePorts({}), [...gamePorts])
  assert.equal(bridgeAllow(publishedGamePorts({})), undefined)
  const moved = publishedGamePorts({ BIFROST_LOGIN_PORT: "26900", BIFROST_CHAR_PORT: "26121", BIFROST_MAP_PORT: "25121" })
  assert.deepEqual(moved, [26900, 26121, 25121])
  assert.equal(bridgeAllow(moved), "127.0.0.1:6900=127.0.0.1:26900,127.0.0.1:6121=127.0.0.1:26121,127.0.0.1:5121=127.0.0.1:25121")
  // Something that is not a port leaves rAthena's own.
  assert.deepEqual(publishedGamePorts({ BIFROST_LOGIN_PORT: "lots", BIFROST_MAP_PORT: "70000" }), [...gamePorts])
})

test("a stopped start throws StartStopped at its next step and reports none", async () => {
  const controller = new AbortController()
  controller.abort()
  const events = []
  await assert.rejects(startHost({ root, updates: noUpdates, signal: controller.signal, chooseGameFolder: async () => ({}) }, event => events.push(event)), StartStopped)
  assert.ok(!events.some(event => event.type === "step"))
})
