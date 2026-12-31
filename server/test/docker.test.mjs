// Running Docker for a host that is already playing (server/docker.mjs): a command that hangs, fails or is not there
// is answered like any other, and never waited for for ever. Node stands in for Docker, so none is needed here.
import assert from "node:assert/strict"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { runDocker, runSql } from "../docker.mjs"

const run = (script, options = {}) => runDocker(["-e", script], { command: process.execPath, ...options })
const turn = () => new Promise(resolve => setImmediate(resolve))
// Waits for something another process does, for ten seconds at most by a clock the tests do not replace.
async function until(done, what) {
  const start = performance.now()
  while (!await done()) {
    assert.ok(performance.now() - start < 10_000, what)
    await turn()
  }
}
async function folder(t) {
  const made = await mkdtemp(path.join(tmpdir(), "bifrost-docker-"))
  t.after(() => rm(made, { recursive: true, force: true }))
  return made
}

test("a Docker that hangs is stopped after half a minute and reported, with the host free meanwhile", async t => {
  const pidFile = path.join(await folder(t), "pid")
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const answer = run(`require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`)
  let settled = false
  answer.then(() => { settled = true })
  await until(async () => (await readFile(pidFile, "utf8").catch(() => "")) !== "", "the stand-in never started")
  const pid = Number(await readFile(pidFile, "utf8"))
  t.after(() => { try { process.kill(pid, "SIGKILL") } catch { /* It is gone, as it should be. */ } })
  t.mock.timers.tick(29_999)
  await turn()
  assert.equal(settled, false)
  t.mock.timers.tick(1)
  await until(() => settled, "it is still waited for")
  const { status, error } = await answer
  assert.equal(status, null)
  assert.match(error.message, /did not answer within 30 seconds/)
  await until(() => { try { process.kill(pid, 0); return false } catch { return true } }, "the command that hung still runs")
})

test("a command that fails answers with its status and what it said, and one that is not there with an error", async () => {
  const failed = await run('process.stdout.write("partly"); process.stderr.write("no such service: db"); process.exitCode = 3')
  assert.deepEqual(failed, { status: 3, stdout: "partly", stderr: "no such service: db" })
  const missing = await runDocker(["info"], { command: path.join(tmpdir(), "bifrost-no-such-docker") })
  assert.equal(missing.status, null)
  assert.equal(missing.error.code, "ENOENT")
})

test("with no file handles left a command is answered with an error, and the host lives on", { skip: process.platform === "win32" }, async () => {
  // A host of its own, allowed few files, opens them all before it asks for Docker.
  const script = `
    import { closeSync, openSync } from "node:fs"
    const { runDocker } = await import(${JSON.stringify(new URL("../docker.mjs", import.meta.url).href)})
    const { defaultDumpDatabase, defaultRestoreDatabase } = await import(${JSON.stringify(new URL("../admin.mjs", import.meta.url).href)})
    const held = []
    try { for (;;) held.push(openSync("/dev/null")) } catch {}
    const { status, error } = await runDocker(["info"])
    const backup = await defaultDumpDatabase(".")().catch(error => error.message)
    const restored = await defaultRestoreDatabase(".")("backup.sql").catch(error => error.message)
    for (const file of held) closeSync(file)
    console.log([status, error?.code, backup, restored].join("; "))
  `
  const { stdout, stderr } = await runDocker(["-c", 'ulimit -n 64 && exec "$0" --input-type=module -e "$1"', process.execPath, script], { command: "sh" })
  assert.match(stdout, /^; EMFILE; Backup failed: .*EMFILE; Restore failed: .*EMFILE\n$/, stderr)
})

test("what is written to a command reaches it whole, and one that ends without reading it all does no harm", async () => {
  // A backup being restored is far larger than what a pipe holds, and its letters may be split between two chunks.
  const input = "Gl\u00f3ria\n".repeat(200_000)
  const { status, stdout } = await run("process.stdin.pipe(process.stdout)", { input })
  assert.equal(status, 0)
  assert.ok(stdout === input)
  assert.equal((await run("process.exit(7)", { input })).status, 7)
})

test("SQL goes to the database's own client by its input, and a refusal is told in the database's words", { skip: process.platform === "win32" }, async t => {
  const bin = await folder(t)
  const asked = path.join(bin, "asked")
  await writeFile(path.join(bin, "docker"), `#!/bin/sh
printf '%s\\n' "$*" > "${asked}"
sql=$(cat)
case "$sql" in
  "SELECT 1;") printf '1\\n1\\n' ;;
  broken) echo "ERROR 1064 (42000): You have an error in your SQL syntax" >&2; exit 1 ;;
  *) exit 1 ;;
esac
`)
  await chmod(path.join(bin, "docker"), 0o755)
  const searched = process.env.PATH
  t.after(() => { process.env.PATH = searched })
  process.env.PATH = `${bin}${path.delimiter}${searched}`
  assert.equal(await runSql("SELECT 1;"), "1\n1\n")
  const line = await readFile(asked, "utf8")
  assert.match(line, /^compose exec -T .* db mariadb --batch /)
  assert.ok(!line.includes("SELECT"), "other programs on the host can read a command's arguments")
  await assert.rejects(runSql("broken"), /^Error: ERROR 1064/)
  await assert.rejects(runSql("silent"), /Could not reach the Bifrost MariaDB container/)
})
