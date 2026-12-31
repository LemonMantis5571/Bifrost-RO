// The host's own small files (server/files.mjs): written whole or not at all, and a damaged one is set aside without
// telling its secrets. admin.test.mjs and launcher.test.mjs have the settings that are kept in them.
import assert from "node:assert/strict"
import fs, { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { syncBuiltinESMExports } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { readSettings, writeSettings, writeWhole } from "../files.mjs"

async function folder(t) {
  const made = await mkdtemp(path.join(tmpdir(), "bifrost-files-"))
  t.after(() => rm(made, { recursive: true, force: true }))
  return made
}

// Makes the system refuse to put a file in place `times` times, as Windows does while an antivirus looks at it, and
// lets the module's pauses pass at once.
function held(t, times) {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const rename = fs.rename
  let tries = 0
  t.mock.method(fs, "rename", async (from, to) => {
    if (++tries <= times) throw Object.assign(new Error(`EBUSY: resource busy or locked, rename '${from}'`), { code: "EBUSY" })
    return rename(from, to)
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  return async work => {
    let done = false
    const finished = work.finally(() => { done = true })
    finished.catch(() => {})
    while (!done) {
      t.mock.timers.tick(100)
      await new Promise(resolve => setImmediate(resolve))
    }
    return finished
  }
}

test("a file that is only just being looked at is written after a moment", async t => {
  const file = path.join(await folder(t), "host.json")
  await writeWhole(file, "old")
  await held(t, 3)(writeWhole(file, "new"))
  assert.equal(await readFile(file, "utf8"), "new")
})

test("a file that cannot be replaced keeps what it held, the failure is told and nothing is left beside it", async t => {
  const root = await folder(t)
  const file = path.join(root, "host.json")
  await writeWhole(file, "old")
  await assert.rejects(held(t, Infinity)(writeWhole(file, "new")), { code: "EBUSY" })
  assert.equal(await readFile(file, "utf8"), "old")
  assert.deepEqual(await readdir(root), ["host.json"])
})

test("two saves at once leave one of them whole", async t => {
  const root = await folder(t)
  const file = path.join(root, ".bifrost", "settings.json")
  const long = { names: new Array(5000).fill("a long list of names") }
  await Promise.all([writeSettings(file, long), writeSettings(file, { names: [] }), writeSettings(file, long)])
  const kept = await readSettings(file)
  assert.ok([0, 5000].includes(kept.names.length))
  assert.deepEqual(await readdir(path.dirname(file)), ["settings.json"])
})

test("a damaged file is set aside whole, and the warning does not repeat the token in it", async t => {
  const root = await folder(t)
  const file = path.join(root, "host.json")
  const damaged = '{ "token": secret-word }'
  await writeFile(file, damaged)
  const said = []
  assert.equal(await readSettings(file, { warn: message => said.push(message) }), undefined)
  assert.equal(said.length, 1)
  assert.match(said[0], /^host\.json could not be read \(it is damaged\)/)
  assert.ok(!said[0].includes("secret"))
  const [kept, ...others] = await readdir(root)
  assert.deepEqual(others, [])
  assert.ok(said[0].includes(path.join(root, kept)), "it says where the file is kept")
  assert.equal(await readFile(path.join(root, kept), "utf8"), damaged)
  assert.equal(await readSettings(file, { warn: message => said.push(message) }), undefined)
  assert.equal(said.length, 1, "a file that is not there is nothing to warn about")
})

test("settings of the wrong kind are refused with the check's reason, and a folder in their place is an error", async t => {
  const root = await folder(t)
  const file = path.join(root, "rates.json")
  await writeSettings(file, [1, 2])
  const said = []
  const check = value => { if (Array.isArray(value)) throw new Error("it is a list"); return value }
  assert.equal(await readSettings(file, { check, warn: message => said.push(message) }), undefined)
  assert.match(said[0], /it is a list/)
  await mkdir(file)
  await assert.rejects(readSettings(file, { check, warn: message => said.push(message) }), { code: /^E(ISDIR|PERM|ACCES)$/ })
  assert.equal(said.length, 1, "what cannot be read at all is not set aside as damaged")
})
