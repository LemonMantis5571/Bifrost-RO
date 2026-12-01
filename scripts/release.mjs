// Release tooling, run by .github/workflows/release.yml when a version tag is pushed, and by hand to check a
// release before tagging it:
//
//   node scripts/release.mjs notes v0.2.0          prints that version's CHANGELOG.md section
//   node scripts/release.mjs bridge v0.2.0 dist    builds the bridge for every platform into dist, with its manifest
//
// Both stop with an error when the tag is not package.json's version, since the launcher looks for the release
// named after its own version (server/bridge.mjs).
import { readFile } from "node:fs/promises"
import path from "node:path"
import { buildReleaseBridges } from "../server/bridge.mjs"
import { changelogSection, parseVersion, readVersion } from "../server/releases.mjs"

const root = path.resolve(import.meta.dirname, "..")
const [command, tag, outDir] = process.argv.slice(2)

function fail(message) {
  console.error(message)
  process.exit(1)
}

if (!["notes", "bridge"].includes(command) || !tag) fail("Usage: node scripts/release.mjs notes <tag> | bridge <tag> <folder>")
const version = await readVersion(root)
if (!parseVersion(tag) || !tag.startsWith("v")) fail(`${tag} is not a version tag; tags look like v${version}.`)
if (tag !== `v${version}`) fail(`The tag ${tag} does not match package.json's version ${version}. Set the version, commit, then tag that commit.`)

if (command === "notes") {
  const notes = changelogSection(await readFile(path.join(root, "CHANGELOG.md"), "utf8"), version)
  if (!notes) fail(`CHANGELOG.md has no "## ${tag}" section. Add one, commit, then tag again.`)
  console.log(notes)
} else {
  if (!outDir) fail("Name the folder for the binaries: node scripts/release.mjs bridge <tag> <folder>")
  const manifest = await buildReleaseBridges({ hostDir: path.join(root, "host"), outDir: path.resolve(outDir), tag })
  console.log(`Built the bridge from host/ source ${manifest.source}:`)
  for (const [key, file] of Object.entries(manifest.binaries)) console.log(`  ${key.padEnd(14)} ${file.name}  ${file.sha256}`)
}
