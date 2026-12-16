// The bridge binary: its source fingerprint, finding and checking a release's prebuilt binary, falling back to a
// Go build, and the release manifest the workflow writes being the one the launcher reads.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, writeFileSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import {
  bridgeCheck, bridgeFingerprint, buildReleaseBridges, builtFrom, findPrebuiltBridge, manifestName, noBridgeProblem,
  platformKey, prepareBridge, releaseBinaryName, targets,
} from "../bridge.mjs"
import { releaseFileUrl } from "../releases.mjs"

async function hostFolder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "bifrost-bridge-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(path.join(dir, "cmd", "bifrost-host"), { recursive: true })
  await writeFile(path.join(dir, "go.mod"), "module example\n\ngo 1.24\n")
  await writeFile(path.join(dir, "cmd", "bifrost-host", "main.go"), "package main\n\nfunc main() {}\n")
  return dir
}

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

// A stand-in for fetch that answers from a map of URL to bytes or JSON, and records what was asked.
function fakeFetch(files) {
  const asked = []
  const fetch = async url => {
    asked.push(url)
    const body = files[url]
    if (body instanceof Error) throw body
    if (body === undefined) return new Response("Not Found", { status: 404 })
    return new Response(typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body))
  }
  return { fetch, asked }
}

// A stand-in for `go build`, synchronous like spawnSync: it writes the file named after -o.
function fakeGo(content = "built by go") {
  const calls = []
  const run = (args, options) => {
    calls.push({ args, options })
    writeFileSync(args[args.indexOf("-o") + 1], typeof content === "function" ? content(options) : content)
    return { status: 0 }
  }
  return { calls, run }
}

test("each supported computer has a release binary name in Go's terms", () => {
  assert.equal(platformKey("win32", "x64"), "windows-amd64")
  assert.equal(platformKey("linux", "arm64"), "linux-arm64")
  assert.equal(platformKey("darwin", "arm64"), "darwin-arm64")
  assert.equal(platformKey("freebsd", "x64"), undefined)
  assert.equal(platformKey("linux", "ia32"), undefined)
  assert.equal(releaseBinaryName("windows-amd64"), "bifrost-host-windows-amd64.exe")
  assert.equal(releaseBinaryName("darwin-arm64"), "bifrost-host-darwin-arm64")
})

test("the fingerprint follows the Go sources, but not tests, build output or line endings", async t => {
  const dir = await hostFolder(t)
  const first = await bridgeFingerprint(dir)
  assert.match(first, /^[0-9a-f]{16}$/)
  await writeFile(path.join(dir, "cmd", "bifrost-host", "main_test.go"), "package main\n")
  await mkdir(path.join(dir, "bin"))
  await writeFile(path.join(dir, "bin", "bifrost-host"), "binary")
  await writeFile(path.join(dir, "go.mod"), "module example\r\n\r\ngo 1.24\r\n")
  assert.equal(await bridgeFingerprint(dir), first)
  await writeFile(path.join(dir, "cmd", "bifrost-host", "main.go"), "package main\n\nfunc main() { println() }\n")
  assert.notEqual(await bridgeFingerprint(dir), first)
})

test("the release named after this version is asked first, and one built from other source is passed over", async () => {
  const bytes = "linux binary"
  const manifest = (tag, source) => ({ tag, source, binaries: { "linux-amd64": { name: "bifrost-host-linux-amd64", sha256: sha256(bytes) } } })
  const { fetch, asked } = fakeFetch({
    [releaseFileUrl("v0.2.0", manifestName)]: manifest("v0.2.0", "other"),
    [releaseFileUrl("latest", manifestName)]: manifest("v0.3.0", "abc"),
  })
  const found = await findPrebuiltBridge({ source: "abc", version: "0.2.0", key: "linux-amd64", fetch })
  assert.deepEqual(asked, [releaseFileUrl("v0.2.0", manifestName), releaseFileUrl("latest", manifestName)])
  // The binary comes from the release the manifest names, not from "latest", which could move in between.
  assert.deepEqual(found, { url: releaseFileUrl("v0.3.0", "bifrost-host-linux-amd64"), sha256: sha256(bytes), tag: "v0.3.0" })

  assert.equal(await findPrebuiltBridge({ source: "abc", version: "0.2.0", key: "windows-arm64", fetch }), undefined)
  assert.equal(await findPrebuiltBridge({ source: "abc", version: "0.2.0", key: undefined, fetch }), undefined)
  const offline = fakeFetch({ [releaseFileUrl("v0.2.0", manifestName)]: new Error("offline"), [releaseFileUrl("latest", manifestName)]: new Error("offline") })
  assert.equal(await findPrebuiltBridge({ source: "abc", version: "0.2.0", key: "linux-amd64", fetch: offline.fetch }), undefined)
})

// A release folder served by fakeFetch, as the workflow would publish it for `source`.
function release({ tag = "v0.2.0", source, bytes = "prebuilt", key = platformKey() }) {
  const name = releaseBinaryName(key)
  return {
    [releaseFileUrl(tag, manifestName)]: { tag, source, binaries: { [key]: { name, sha256: sha256(bytes) } } },
    [releaseFileUrl(tag, name)]: bytes,
  }
}

test("a matching release binary is downloaded, checked and stamped; a current one is left alone", { skip: !platformKey() && "no release binary for this computer" }, async t => {
  const hostDir = await hostFolder(t)
  const binary = path.join(hostDir, "bin", "bifrost-host")
  const source = await bridgeFingerprint(hostDir)
  const { fetch } = fakeFetch(release({ source }))
  const go = fakeGo()
  const seen = []
  const how = await prepareBridge({ hostDir, binary, version: "0.2.0", fetch, hasGo: () => true, run: go.run, progress: (received, total) => seen.push([received, total]) })
  assert.equal(how, "downloaded")
  assert.equal(await readFile(binary, "utf8"), "prebuilt")
  // The download's progress, from nothing to every byte of the file.
  assert.deepEqual(seen[0], [0, 0])
  assert.equal(seen.at(-1)[0], "prebuilt".length)
  assert.equal(await builtFrom(binary), source)
  assert.equal(go.calls.length, 0)

  const again = fakeFetch({})
  assert.equal(await prepareBridge({ hostDir, binary, version: "0.2.0", fetch: again.fetch, hasGo: () => false }), "current")
  assert.equal(again.asked.length, 0)
})

test("a download that fails its checksum is thrown away and Go builds the bridge instead", { skip: !platformKey() && "no release binary for this computer" }, async t => {
  const hostDir = await hostFolder(t)
  const binary = path.join(hostDir, "bin", "bifrost-host")
  const source = await bridgeFingerprint(hostDir)
  const files = release({ source })
  files[releaseFileUrl("v0.2.0", releaseBinaryName(platformKey()))] = "tampered"
  const go = fakeGo()
  const log = []
  const how = await prepareBridge({ hostDir, binary, version: "0.2.0", fetch: fakeFetch(files).fetch, hasGo: () => true, run: go.run, log: line => log.push(line) })
  assert.equal(how, "built")
  assert.equal(await readFile(binary, "utf8"), "built by go")
  assert.equal(go.calls[0].options.cwd, hostDir)
  assert.ok(log.some(line => line.includes("checksum")))
})

test("host/ changes build from source; with no Go the old binary stays, and with none at all it says what to do", async t => {
  const hostDir = await hostFolder(t)
  const binary = path.join(hostDir, "bin", "bifrost-host")
  const { fetch } = fakeFetch(release({ source: "released-source", key: platformKey() ?? "linux-amd64" }))
  await assert.rejects(prepareBridge({ hostDir, binary, version: "0.2.0", fetch, hasGo: () => false }), { message: noBridgeProblem })
  assert.equal(existsSync(binary), false)

  const go = fakeGo()
  assert.equal(await prepareBridge({ hostDir, binary, version: "0.2.0", fetch, hasGo: () => true, run: go.run }), "built")
  await writeFile(path.join(hostDir, "cmd", "bifrost-host", "main.go"), "package main\n\nfunc main() { println() }\n")
  assert.equal(await prepareBridge({ hostDir, binary, version: "0.2.0", fetch, hasGo: () => false }), "kept")
  assert.equal(await readFile(binary, "utf8"), "built by go")
})

test("--check names where the bridge will come from without downloading it", async t => {
  const hostDir = await hostFolder(t)
  const binary = path.join(hostDir, "bin", "bifrost-host")
  const source = await bridgeFingerprint(hostDir)
  const key = platformKey()
  if (key) {
    const row = await bridgeCheck({ hostDir, binary, version: "0.2.0", fetch: fakeFetch(release({ source })).fetch, hasGo: () => false })
    assert.deepEqual([row.ok, row.label], [true, "Bridge, prebuilt in release v0.2.0 (downloaded at start)"])
    assert.equal(existsSync(binary), false)
  }
  const none = fakeFetch({}).fetch
  assert.equal((await bridgeCheck({ hostDir, binary, version: "0.2.0", fetch: none, hasGo: () => true })).ok, true)
  assert.deepEqual(await bridgeCheck({ hostDir, binary, version: "0.2.0", fetch: none, hasGo: () => false }), { ok: false, label: "Bridge", problem: noBridgeProblem })
})

test("the manifest the release workflow writes is the one the launcher accepts, for every platform", async t => {
  const hostDir = await hostFolder(t)
  const outDir = path.join(hostDir, "dist")
  const go = fakeGo(options => `${options.env.GOOS}/${options.env.GOARCH}`)
  const manifest = await buildReleaseBridges({ hostDir, outDir, tag: "v0.2.0", run: go.run })
  assert.deepEqual(Object.keys(manifest.binaries), [...targets])
  assert.ok(go.calls.every(call => call.options.env.CGO_ENABLED === "0" && call.args.includes("-trimpath")))
  assert.deepEqual(JSON.parse(await readFile(path.join(outDir, manifestName), "utf8")), manifest)

  const published = { [releaseFileUrl("v0.2.0", manifestName)]: manifest }
  for (const file of Object.values(manifest.binaries)) published[releaseFileUrl("v0.2.0", file.name)] = await readFile(path.join(outDir, file.name))
  const { fetch } = fakeFetch(published)
  for (const key of targets) {
    const found = await findPrebuiltBridge({ source: await bridgeFingerprint(hostDir), version: "0.2.0", key, fetch })
    assert.equal(found?.url, releaseFileUrl("v0.2.0", releaseBinaryName(key)))
    assert.equal(sha256(Buffer.from(await (await fetch(found.url)).arrayBuffer())), found.sha256)
  }
})
