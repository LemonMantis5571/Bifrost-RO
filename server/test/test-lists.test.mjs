// Client tests run from an explicit list in package.json, because two of them need more than Node: the live test
// wants a running rAthena and the sign-in test the bridge, and each has a command of its own. A file on no list
// would never run and nobody would notice, so this test does.
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"

const root = path.join(import.meta.dirname, "..", "..")
const { scripts } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
const listed = Object.values(scripts).flatMap(command => command.match(/client\/test\/[\w-]+\.test\.mjs/g) ?? [])
const present = readdirSync(path.join(root, "client", "test")).filter(name => name.endsWith(".test.mjs")).map(name => `client/test/${name}`)

test("every client test file is run by a command in package.json", () => {
  assert.deepEqual(present.filter(file => !listed.includes(file)), [], "add these to test:client")
})

test("package.json lists no client test twice or one that is gone", () => {
  assert.deepEqual(listed.filter((file, index) => listed.indexOf(file) !== index || !present.includes(file)), [])
})
