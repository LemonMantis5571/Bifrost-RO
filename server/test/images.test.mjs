// The game server images: the source fingerprint, and downloading prebuilt images before falling back to a build.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { prepareImages, pullTracker, registry, sourceFingerprint } from "../images.mjs"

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

// A stand-in for the docker command: labels of local images, and which pulls succeed, each pull printing a layer
// as `docker pull` does without a terminal.
function fakeDocker({ labels = {}, published = [] }) {
  const calls = []
  const docker = args => {
    calls.push(args.join(" "))
    if (args[0] === "image") return labels[args.at(-1)] === undefined ? { status: 1, stdout: "" } : { status: 0, stdout: `${labels[args.at(-1)]}\n` }
    return { status: 0 }
  }
  const pull = async (image, onLine) => {
    calls.push(`pull ${image}`)
    if (!published.includes(image)) return 1
    for (const line of ["0123456789ab: Pulling fs layer", "0123456789ab: Download complete", "0123456789ab: Pull complete"]) onLine(line)
    return 0
  }
  return { docker, pull, calls }
}

test("images that match the source are used as they are", async () => {
  const { docker, pull, calls } = fakeDocker({ labels: { "bifrost-db": "abc", "bifrost-game": "abc" } })
  assert.equal(await prepareImages({ source: "abc", docker, pull }), "current")
  assert.ok(!calls.some(call => call.startsWith("pull")))
})

test("prebuilt images are downloaded and named for Compose, and a missing one means a build", async () => {
  const both = [`${registry}/bifrost-db:abc`, `${registry}/bifrost-game:abc`]
  const pulled = fakeDocker({ labels: { "bifrost-game": "old" }, published: both })
  const seen = []
  assert.equal(await prepareImages({ source: "abc", docker: pulled.docker, pull: pulled.pull, progress: value => seen.push(value) }), "pulled")
  assert.ok(pulled.calls.includes(`tag ${registry}/bifrost-game:abc bifrost-game`))
  assert.ok(pulled.calls.includes(`tag ${registry}/bifrost-db:abc bifrost-db`))
  // Progress only grows, passes the middle when the first image is in, and ends at 1.
  assert.deepEqual([...seen].sort((a, b) => a - b), seen)
  assert.ok(seen.includes(0.5))
  assert.equal(seen.at(-1), 1)

  const missing = fakeDocker({ published: [both[0]] })
  assert.equal(await prepareImages({ source: "abc", docker: missing.docker, pull: missing.pull }), "build")
  assert.ok(!missing.calls.some(call => call.startsWith("tag")))
})

test("a second Bifrost's Compose project gets the same prebuilt images under its own names", async () => {
  const published = [`${registry}/bifrost-db:abc`, `${registry}/bifrost-game:abc`]
  const other = fakeDocker({ labels: { "bifrost-db": "abc", "bifrost-game": "abc" }, published })
  assert.equal(await prepareImages({ source: "abc", project: "bifrost-test", docker: other.docker, pull: other.pull }), "pulled")
  assert.ok(other.calls.includes(`tag ${registry}/bifrost-game:abc bifrost-test-game`))
})

test("pull progress counts every listed layer and blob, and lines that are not about one are ignored", () => {
  const tracker = pullTracker()
  assert.equal(tracker.fraction(), 0)
  for (const line of ["3.18: Pulling from library/alpine", "44cf07d57ee4: Pulling fs layer", "431d356fe850: Download complete"]) tracker.line(line)
  assert.equal(tracker.fraction(), 0.3)
  tracker.line("44cf07d57ee4: Download complete")
  tracker.line("44cf07d57ee4: Pull complete")
  tracker.line("Digest: sha256:de0eb0b3")
  assert.equal(tracker.fraction(), 0.8)
  // A layer never goes back, whatever order the lines come in.
  tracker.line("44cf07d57ee4: Downloading")
  assert.equal(tracker.fraction(), 0.8)
})

test("a stopped download says so instead of turning into a build", async () => {
  const controller = new AbortController()
  const result = await prepareImages({
    source: "abc", project: "bifrost-x", signal: controller.signal,
    docker: () => ({ status: 1, stdout: "" }),
    pull: async () => {
      controller.abort()
      return 1
    },
  })
  assert.equal(result, "stopped")
})
