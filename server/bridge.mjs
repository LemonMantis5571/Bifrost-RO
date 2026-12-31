// The bridge binary (host/cmd/bifrost-host). Every release carries it prebuilt for Windows, Linux and macOS
// (.github/workflows/release.yml), with a manifest that names the host/ source it was built from. The launcher
// downloads the one for this computer when its own host/ matches, so a host needs no Go; when host/ differs (local
// changes, or main moved on since the release) or nothing can be downloaded, it builds from source with Go, as the
// game server images fall back to a build (images.mjs).
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { sourceFingerprint } from "./images.mjs"
import { releaseFileUrl } from "./releases.mjs"

export const manifestName = "bifrost-host.json"
// Go's names (GOOS-GOARCH) for the computers a release has a binary for.
export const targets = Object.freeze(["windows-amd64", "windows-arm64", "linux-amd64", "linux-arm64", "darwin-amd64", "darwin-arm64"])

export function platformKey(platform = process.platform, arch = process.arch) {
  const os = { win32: "windows", linux: "linux", darwin: "darwin" }[platform]
  const cpu = { x64: "amd64", arm64: "arm64" }[arch]
  const key = `${os}-${cpu}`
  return targets.includes(key) ? key : undefined
}

export const releaseBinaryName = key => `bifrost-host-${key}${key.startsWith("windows-") ? ".exe" : ""}`

// Only what goes into the binary counts: the module files and the Go sources other than tests. A change to a
// test, or the build output in bin/, leaves the released binaries usable.
const buildsInto = rel => !rel.startsWith("bin/") && (rel === "go.mod" || rel === "go.sum" || (rel.endsWith(".go") && !rel.endsWith("_test.go")))
export const bridgeFingerprint = hostDir => sourceFingerprint(hostDir, { include: buildsInto })

// Beside the binary, the fingerprint of the source it came from, so a start can tell whether it is current.
const stampPath = binary => `${binary}.source`
export async function builtFrom(binary) {
  try {
    return (await readFile(stampPath(binary), "utf8")).trim()
  } catch {
    return ""
  }
}

// The release binary for this computer when that release was built from `source`, as { url, sha256, tag }.
// The release named after this checkout's version comes first, then the newest one: a checkout on main whose
// host/ has not changed since that release can use it too. `key` is the computer's (platformKey); it has no default,
// because a default would also stand in for the `undefined` of a computer no release is built for.
/** @param {{ source: string, version?: string, key?: string, fetch?: any, repo?: string, timeout?: number }} options */
export async function findPrebuiltBridge({ source, version, key, fetch = globalThis.fetch, repo, timeout = 10_000 }) {
  if (!key) return undefined
  const tags = [...new Set([version && `v${version}`, "latest"].filter(Boolean))]
  for (const tag of tags) {
    let manifest
    try {
      const response = await fetch(releaseFileUrl(tag, manifestName, repo), { signal: AbortSignal.timeout(timeout) })
      if (!response.ok) continue
      manifest = await response.json()
    } catch {
      continue
    }
    const file = manifest?.binaries?.[key]
    if (manifest?.source !== source || typeof file?.name !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256 ?? "")) continue
    // The manifest's own tag, so "latest" cannot move to another release between the manifest and the binary.
    const released = typeof manifest.tag === "string" ? manifest.tag : tag
    return { url: releaseFileUrl(released, file.name, repo), sha256: file.sha256, tag: released }
  }
  return undefined
}

// A new binary goes in by way of a temporary file, so a failed download or build leaves the old one. Windows
// cannot replace a program that is running, as when another Bifrost on this computer uses the bridge: then the
// old one stays and this returns false.
async function putInPlace(temp, binary, source) {
  await chmod(temp, 0o755)
  try {
    await rename(temp, binary)
  } catch (error) {
    await rm(temp, { force: true })
    if (existsSync(binary) && ["EBUSY", "EPERM", "EACCES"].includes(error.code)) return false
    throw error
  }
  await writeFile(stampPath(binary), `${source}\n`)
  return true
}

const temporaryPath = binary => binary.replace(/(\.exe)?$/i, ".next$1")

// The whole body of a response, telling `progress` how many bytes have come of how many (0 when unknown).
async function readBody(response, progress) {
  const total = Number(response.headers?.get?.("content-length")) || 0
  if (!response.body?.getReader) return Buffer.from(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks = []
  let received = 0
  progress(0, total)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    progress(received, total)
  }
  return Buffer.concat(chunks)
}

// Downloads a release binary and checks it against the manifest's SHA-256 before it may run.
export async function downloadBridge({ prebuilt, binary, source, fetch = globalThis.fetch, timeout = 120_000, progress = (..._) => {} }) {
  const response = await fetch(prebuilt.url, { signal: AbortSignal.timeout(timeout) })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const bytes = await readBody(response, progress)
  if (createHash("sha256").update(bytes).digest("hex") !== prebuilt.sha256) throw new Error("the file does not match the release's checksum")
  await mkdir(path.dirname(binary), { recursive: true })
  const temp = temporaryPath(binary)
  await writeFile(temp, bytes)
  return putInPlace(temp, binary, source)
}

const goBuild = (args, options) => spawnSync("go", args, { stdio: "inherit", ...options })

/**
 * Builds the bridge from host/ with Go. Throws when the build fails.
 * @param {{ hostDir: string, binary: string, source?: string, run?: any }} options `source` is worked out when not given
 */
export async function buildBridge({ hostDir, binary, source, run = goBuild }) {
  source ??= await bridgeFingerprint(hostDir)
  await mkdir(path.dirname(binary), { recursive: true })
  const temp = temporaryPath(binary)
  const result = run(["build", "-o", temp, "./cmd/bifrost-host"], { cwd: hostDir })
  if (result.error?.code === "ENOENT") throw new Error("Go is not installed. Install Go 1.24 or newer from https://go.dev/dl.")
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`go build exited with status ${result.status}.`)
  return putInPlace(temp, binary, source)
}

export const noBridgeProblem = "Bifrost could not download a prebuilt bridge for this computer, and Go is not installed to build one. Check the internet connection, or install Go 1.24 or newer from https://go.dev/dl, then start again."

// Makes sure the bridge matches host/. Returns how: "current" (nothing to do), "downloaded", "built", or "kept"
// (the binary already there stays, because no new one could be had or the old one is running). Throws when there
// is no bridge at all.
/**
 * @param {{ hostDir: string, binary: string, version: string, fetch?: any, hasGo: () => boolean, run?: any,
 *   log?: (message: string) => void, progress?: (received: number, total: number) => void }} options
 */
export async function prepareBridge({ hostDir, binary, version, fetch, hasGo, run, log = (..._) => {}, progress }) {
  const source = await bridgeFingerprint(hostDir)
  if (existsSync(binary) && (await builtFrom(binary)) === source) return "current"
  const inUse = "Another Bifrost on this computer is running the bridge, so the one in place stays until it stops."
  const prebuilt = await findPrebuiltBridge({ source, version, key: platformKey(), fetch })
  if (prebuilt) {
    log(`Downloading the prebuilt bridge (${prebuilt.tag})…`)
    try {
      if (await downloadBridge({ prebuilt, binary, source, fetch, progress })) return "downloaded"
      log(inUse)
      return "kept"
    } catch (error) {
      log(`Could not download the bridge: ${error.message}.`)
    }
  }
  if (hasGo()) {
    log(prebuilt ? "Building the bridge with Go instead." : "Building the bridge with Go (no release has one for this host/ source).")
    if (await buildBridge({ hostDir, binary, source, run })) return "built"
    log(inUse)
    return "kept"
  }
  if (existsSync(binary)) {
    log("Using the bridge already built. It may be older than host/; install Go to rebuild it.")
    return "kept"
  }
  throw new Error(noBridgeProblem)
}

// For --check: where the bridge will come from, without changing anything, as a { ok, label, problem } row.
/** @param {{ hostDir: string, binary: string, version: string, fetch?: any, hasGo: () => boolean }} options */
export async function bridgeCheck({ hostDir, binary, version, fetch, hasGo }) {
  const source = await bridgeFingerprint(hostDir)
  if (existsSync(binary) && (await builtFrom(binary)) === source) return { ok: true, label: "Bridge, built from this host/ source" }
  const prebuilt = await findPrebuiltBridge({ source, version, key: platformKey(), fetch })
  if (prebuilt) return { ok: true, label: `Bridge, prebuilt in release ${prebuilt.tag} (downloaded at start)` }
  if (hasGo()) return { ok: true, label: "Go, to build the bridge (no release has one for this host/ source)" }
  if (existsSync(binary)) return { ok: true, label: "Bridge, built earlier (install Go to rebuild it after changes)" }
  return { ok: false, label: "Bridge", problem: noBridgeProblem }
}

// For the release workflow: builds the bridge for every target into outDir and writes the manifest the launcher
// reads. Go cross-compiles without cgo, so one Linux runner builds them all.
export async function buildReleaseBridges({ hostDir, outDir, tag, run = goBuild }) {
  const source = await bridgeFingerprint(hostDir)
  await mkdir(outDir, { recursive: true })
  const binaries = {}
  for (const key of targets) {
    const [goos, goarch] = key.split("-")
    const name = releaseBinaryName(key)
    const file = path.join(path.resolve(outDir), name)
    const result = run(["build", "-trimpath", "-ldflags=-s -w", "-o", file, "./cmd/bifrost-host"], {
      cwd: hostDir, env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: "0" },
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`go build for ${key} exited with status ${result.status}.`)
    binaries[key] = { name, sha256: createHash("sha256").update(await readFile(file)).digest("hex") }
  }
  const manifest = { tag, source, binaries }
  await writeFile(path.join(outDir, manifestName), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}
