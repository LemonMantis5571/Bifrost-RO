// .bifrost/error.log (server/error-log.mjs): what a player sends when a start goes wrong, without anything that lets
// someone else join or administer their host.
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, test } from "node:test"
import { createErrorLog, errorLogPath, redact } from "../error-log.mjs"

const roots = []
after(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true })
})
const tempRoot = async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "bifrost-error-log-"))
  roots.push(root)
  return root
}
const token = "6a6c80362cfdca59a48fef88920edae6"

test("invite links, tokens and keys are hidden, and image digests are kept", () => {
  assert.equal(redact(`Play here: http://127.0.0.1:8099/#invite=${token}`), "Play here: http://127.0.0.1:8099/#invite=(hidden)")
  assert.equal(redact(`/ws?to=127.0.0.1:6900&token=${token}`), "/ws?to=127.0.0.1:6900&token=(hidden)")
  assert.equal(redact(`BIFROST_TOKEN=${token}`), "BIFROST_TOKEN=(hidden)")
  const digest = `sha256:${"ab".repeat(32)}`
  assert.equal(redact(`image ${digest}`), `image ${digest}`)
  // A short fingerprint, such as the game server image's tag, says which build ran and is not a secret.
  assert.equal(redact("bifrost-game:ec9f88704e416dc3"), "bifrost-game:ec9f88704e416dc3")
})

test("a start with no problems writes a log that says so and reports nothing", async () => {
  const root = await tempRoot()
  const reports = []
  const log = createErrorLog({ root, version: "9.9.9", onReport: report => reports.push(report) })
  log.record({ type: "step", number: 1, total: 5, text: "Checking this computer" })
  log.record({ type: "log", level: "log", text: "  Ragnarok Online folder: D:\\Ro" })
  const text = await readFile(errorLogPath(root), "utf8")
  assert.match(text, /Bifrost v9[.]9[.]9/)
  assert.match(text, /No problems so far/)
  assert.match(text, /Steps reached: 1\/5/)
  assert.deepEqual(reports, [])
})

test("warnings are reported without failing, and a failure keeps the output before it", async () => {
  const root = await tempRoot()
  const reports = []
  const log = createErrorLog({ root, version: "9.9.9", onReport: report => reports.push(report) })
  log.record({ type: "step", number: 4, total: 5, text: "Reading the game files and preparing the English text" })
  log.record({ type: "log", level: "warn", text: "  The English item table holds untranslated text ...: 31204, 31205" })
  assert.equal(reports.length, 1)
  assert.equal(reports[0].failed, false)
  assert.equal(reports[0].file, errorLogPath(root))
  assert.match(reports[0].text, /WARNING at [\d:]+:\n {2}The English item table/)

  // A warning's detail is for the developer: only the log keeps it.
  log.record({ type: "log", level: "warn", text: "  2 quests ... Nothing to do.", detail: "Quest ids: 7001, 7002." })
  assert.match(reports.at(-1).text, /2 quests [.]{3} Nothing to do[.]\n {2}Quest ids: 7001, 7002[.]/)

  log.record({ type: "log", level: "log", text: `  Opened http://127.0.0.1:8099/#invite=${token}` })
  log.fail(new Error("docker exited with status 1."))
  const last = reports.at(-1)
  assert.equal(last.failed, true)
  assert.match(last.text, /FAILED at/)
  assert.match(last.text, /docker exited with status 1/)
  assert.match(last.text, /The last \d+ lines of output:/)
  assert.match(last.text, /#invite=\(hidden\)/)
  assert.ok(!last.text.includes(token), "the invite never reaches the file")
  assert.equal(await readFile(errorLogPath(root), "utf8"), last.text)
})

test("problems and a host that stops with an error count as failed", async () => {
  const root = await tempRoot()
  const reports = []
  const log = createErrorLog({ root, version: "9.9.9", onReport: report => reports.push(report) })
  log.record({ type: "problems", problems: ["Docker is not running. Open Docker Desktop."] })
  assert.equal(reports.at(-1).failed, true)
  assert.match(reports.at(-1).text, /PROBLEM at [\d:]+:\n[\s\S]*Docker is not running/)
  log.record({ type: "stopped", code: 0 })
  assert.equal(reports.length, 1, "a clean stop is not a problem")
  log.record({ type: "stopped", code: 3 })
  assert.match(reports.at(-1).text, /STOPPED at .*\n {2}Bifrost stopped with status 3/)
})

test("a log that cannot be written never stops the start", () => {
  const reports = []
  const log = createErrorLog({ root: "/nowhere", version: "9.9.9", write: () => { throw new Error("disk full") }, onReport: report => reports.push(report) })
  log.record({ type: "log", level: "error", text: "The bridge stopped before it was ready." })
  assert.equal(reports.at(-1).failed, true)
})
