// Packages the app with electron-builder for the system it runs on, named after Bifrost's version (the root
// package.json, which a release tag must match), into launcher/dist. Run after npm run build and npm run bundle;
// npm run package does all three. It never publishes: the release workflow uploads the files itself. The
// architecture is the bundle's (bundle/bifrost/bundle.json), since the bridge and cloudflared in it run on one.
//
//   node scripts/package.mjs          the installer (NSIS on Windows, dmg on macOS, AppImage on Linux)
//   node scripts/package.mjs --dir    only the unpacked app, to try it quickly
import { spawnSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { readVersion } from "../../server/releases.mjs"

const launcher = path.resolve(import.meta.dirname, "..")
const version = await readVersion(path.resolve(launcher, ".."))
const { target } = JSON.parse(await readFile(path.join(launcher, "bundle", "bifrost", "bundle.json"), "utf8"))
const [os, cpu] = target.split("-")
const here = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform]
if (os !== here) throw new Error(`The bundle is for ${target}; package it on ${os}, or bundle again with --target for this system.`)
const arch = { amd64: "--x64", arm64: "--arm64" }[cpu]
const cli = path.join(launcher, "node_modules", "electron-builder", "cli.js")
const args = [cli, arch, "--publish", "never", `-c.extraMetadata.version=${version}`, ...(process.argv.includes("--dir") ? ["--dir"] : [])]
console.log(`Packaging Bifrost v${version} for ${target}`)
const result = spawnSync(process.execPath, args, { cwd: launcher, stdio: "inherit" })
process.exit(result.status ?? 1)
