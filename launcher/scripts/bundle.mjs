// Gathers what the app brings into launcher/bundle, for electron-builder to put among its resources:
//   bundle/bifrost   Bifrost's files the host runs (compose.yml, rathena/, server/, client/, scripts/, host/'s Go
//                    sources and the prebuilt bridge, the yaml dependency), with bundle.json naming them
//   bundle/bin       cloudflared for the Share with friends switch, with its license
// No game data: the player's own Ragnarok Online folder is read at run time.
//
//   node scripts/bundle.mjs                         for this computer
//   node scripts/bundle.mjs --target windows-amd64  for another one (the bridge is cross-built with Go if needed)
//   node scripts/bundle.mjs --bridge <file>         with a bridge already built for the target (the release job)
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, statSync } from "node:fs"
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { bridgeFingerprint, buildBridge, downloadBridge, findPrebuiltBridge, platformKey } from "../../server/bridge.mjs"
import { sourceFingerprint } from "../../server/images.mjs"
import { readVersion } from "../../server/releases.mjs"

const launcher = path.resolve(import.meta.dirname, "..")
const repo = path.resolve(launcher, "..")
const out = path.join(launcher, "bundle")
const cache = path.join(launcher, "bundle-cache")
const args = process.argv.slice(2)
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const target = flag("--target") ?? platformKey()
if (!target) throw new Error(`No bridge is built for ${process.platform}-${process.arch}; name a target with --target.`)
const windows = target.startsWith("windows-")
const version = await readVersion(repo)

// Bifrost's files, by top-level entry, and which of their files to leave out. Tests stay behind; host/ brings only
// what goes into the bridge, which is what its fingerprint covers (server/bridge.mjs).
const entries = {
  "package.json": () => true,
  LICENSE: () => true,
  "compose.yml": () => true,
  client: rel => !rel.startsWith("test/"),
  server: rel => !rel.startsWith("test/"),
  scripts: () => true,
  rathena: () => true,
  host: rel => rel === "go.mod" || rel === "go.sum" || (rel.endsWith(".go") && !rel.endsWith("_test.go") && !rel.startsWith("bin/")),
  "node_modules/yaml": () => true,
}

async function copyEntry(entry, keep) {
  const from = path.join(repo, entry)
  const to = path.join(out, "bifrost", entry)
  await cp(from, to, {
    recursive: true,
    filter: source => {
      const rel = path.relative(from, source).split(path.sep).join("/")
      if (!rel || statSync(source).isDirectory()) return true
      return !/(^|\/)(\.DS_Store|Thumbs\.db)$/.test(rel) && keep(rel)
    },
  })
}

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

// A file from the internet, kept in bundle-cache so the next bundle does not download it again, and checked.
async function fetchChecked(url, expected, name) {
  await mkdir(cache, { recursive: true })
  const file = path.join(cache, name)
  if (existsSync(file) && (!expected || sha256(await readFile(file)) === expected)) return file
  console.log(`  Downloading ${url}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (expected && sha256(bytes) !== expected) throw new Error(`${name} does not match its pinned SHA-256 (scripts/cloudflared.json).`)
  await writeFile(file, bytes)
  return file
}

// The bridge for the target, stamped with the fingerprint of the host/ it was built from, so the host uses it as
// it is: the file given, the release's own when it was built from this host/, or a build with Go.
async function bundleBridge() {
  const binary = path.join(out, "bifrost", "host", "bin", windows ? "bifrost-host.exe" : "bifrost-host")
  const hostDir = path.join(repo, "host")
  const source = await bridgeFingerprint(hostDir)
  await mkdir(path.dirname(binary), { recursive: true })
  const given = flag("--bridge")
  if (given) {
    await copyFile(given, binary)
    await chmod(binary, 0o755)
    await writeFile(`${binary}.source`, `${source}\n`)
    return `the file given (${given})`
  }
  const prebuilt = await findPrebuiltBridge({ source, version, key: target })
  if (prebuilt && (await downloadBridge({ prebuilt, binary, source }))) return `release ${prebuilt.tag}`
  const [goos, goarch] = target.split("-")
  await buildBridge({
    hostDir, binary, source,
    run: (goArgs, options) => spawnSync("go", ["build", "-trimpath", "-ldflags=-s -w", ...goArgs.slice(1)], {
      ...options, stdio: "inherit", env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: "0" },
    }),
  })
  return "a Go build of this host/"
}

async function bundleCloudflared() {
  const pinned = JSON.parse(await readFile(path.join(import.meta.dirname, "cloudflared.json"), "utf8"))
  const file = pinned.files[target]
  if (!file) throw new Error(`scripts/cloudflared.json has no cloudflared for ${target}.`)
  const bin = path.join(out, "bin")
  await mkdir(bin, { recursive: true })
  const url = `https://github.com/cloudflare/cloudflared/releases/download/${pinned.version}/${file.name}`
  const downloaded = await fetchChecked(url, file.sha256, `${pinned.version}-${file.name}`)
  const program = path.join(bin, windows ? "cloudflared.exe" : "cloudflared")
  if (file.name.endsWith(".tgz")) {
    const unpacked = await mkdtemp(path.join(tmpdir(), "bifrost-cloudflared-"))
    const result = spawnSync("tar", ["-xzf", downloaded, "-C", unpacked], { stdio: "inherit" })
    if (result.status !== 0) throw new Error(`Could not unpack ${file.name}.`)
    await copyFile(path.join(unpacked, "cloudflared"), program)
    await rm(unpacked, { recursive: true, force: true })
  } else {
    await copyFile(downloaded, program)
  }
  await chmod(program, 0o755)
  const license = await fetchChecked(pinned.license, undefined, `${pinned.version}-LICENSE`)
  await copyFile(license, path.join(bin, "cloudflared-LICENSE.txt"))
  await writeFile(path.join(bin, "README.txt"), `cloudflared ${pinned.version} by Cloudflare, Inc., unmodified from https://github.com/cloudflare/cloudflared/releases/tag/${pinned.version}.\nIt is licensed under the Apache License 2.0 (cloudflared-LICENSE.txt). Bifrost runs it for the Share with friends switch.\n`)
  return pinned.version
}

console.log(`Bundling Bifrost v${version} for ${target}`)
await rm(out, { recursive: true, force: true })
for (const [entry, keep] of Object.entries(entries)) await copyEntry(entry, keep)
console.log(`  Bridge: ${await bundleBridge()}`)
console.log(`  cloudflared: ${await bundleCloudflared()}`)
// The stamp the app compares to decide whether to copy the files again (src/main/root.ts).
const source = await sourceFingerprint(path.join(out, "bifrost"))
const stamp = { version, source, target, entries: Object.keys(entries).map(entry => entry.split("/")[0]).filter((entry, index, all) => all.indexOf(entry) === index) }
await writeFile(path.join(out, "bifrost", "bundle.json"), `${JSON.stringify(stamp, null, 2)}\n`)
const count = async dir => (await readdir(dir, { recursive: true })).length
console.log(`  ${await count(path.join(out, "bifrost"))} files in bundle/bifrost, stamp ${source}`)
