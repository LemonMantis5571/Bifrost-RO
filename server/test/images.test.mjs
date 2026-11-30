// The game server images: the source fingerprint, and downloading prebuilt images before falling back to a build.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { prepareImages, registry, sourceFingerprint } from "../images.mjs"

test("the fingerprint follows file contents and names, but not line endings", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "bifrost-images-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(path.join(dir, "npc"))
  await writeFile(path.join(dir, "Dockerfile"), "FROM alpine\nRUN true\n")
  await writeFile(path.join(dir, "npc", "a.txt"), "prontera\n")
  const first = await sourceFingerprint(dir)
  assert.match(first, /^[0-9a-f]{16}$/)
  await writeFile(path.join(dir, "Dockerfile"), "FROM alpine\r\nRUN true\r\n")
  assert.equal(await sourceFingerprint(dir), first)
  await writeFile(path.join(dir, "npc", "a.txt"), "geffen\n")
  assert.notEqual(await sourceFingerprint(dir), first)
})

// A stand-in for the docker command: labels of local images, and which pulls succeed.
function fakeDocker({ labels = {}, published = [] }) {
  const calls = []
  const docker = args => {
    calls.push(args.join(" "))
    if (args[0] === "image") return labels[args.at(-1)] === undefined ? { status: 1, stdout: "" } : { status: 0, stdout: `${labels[args.at(-1)]}\n` }
    if (args[0] === "pull") return { status: published.includes(args.at(-1)) ? 0 : 1 }
    return { status: 0 }
  }
  return { docker, calls }
}

test("images that match the source are used as they are", () => {
  const { docker, calls } = fakeDocker({ labels: { "bifrost-db": "abc", "bifrost-game": "abc" } })
  assert.equal(prepareImages({ source: "abc", docker }), "current")
  assert.ok(!calls.some(call => call.startsWith("pull")))
})

test("prebuilt images are downloaded and named for Compose, and a missing one means a build", () => {
  const both = [`${registry}/bifrost-db:abc`, `${registry}/bifrost-game:abc`]
  const pulled = fakeDocker({ labels: { "bifrost-game": "old" }, published: both })
  assert.equal(prepareImages({ source: "abc", docker: pulled.docker }), "pulled")
  assert.ok(pulled.calls.includes(`tag ${registry}/bifrost-game:abc bifrost-game`))
  assert.ok(pulled.calls.includes(`tag ${registry}/bifrost-db:abc bifrost-db`))

  const missing = fakeDocker({ published: [both[0]] })
  assert.equal(prepareImages({ source: "abc", docker: missing.docker }), "build")
  assert.ok(!missing.calls.some(call => call.startsWith("tag")))
})
