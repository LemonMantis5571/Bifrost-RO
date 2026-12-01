// Releases: versions, the changelog section a release takes as its notes, and the launcher's newer-release check.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { test } from "node:test"
import { changelogSection, compareVersions, latestRelease, parseVersion, readVersion, updateStatus } from "../releases.mjs"

const root = path.resolve(import.meta.dirname, "..", "..")

test("versions compare by number, with or without the tag's v", () => {
  assert.deepEqual(parseVersion("v1.10.2"), [1, 10, 2])
  assert.equal(parseVersion("1.2"), undefined)
  assert.equal(parseVersion("v1.2.3-beta"), undefined)
  assert.ok(compareVersions("v0.10.0", "0.9.9") > 0)
  assert.ok(compareVersions("0.1.0", "v0.1.1") < 0)
  assert.equal(compareVersions("v2.0.0", "2.0.0"), 0)
  assert.throws(() => compareVersions("main", "1.0.0"))
})

test("a version's notes are its changelog section, up to the next version", () => {
  const changelog = "# Changelog\r\n\r\nIntro.\r\n\r\n## v0.2.0 — 2027-01-02\r\n\r\n- Newer.\r\n\r\n## 0.1.0\r\n\r\n- First.\r\n- Second.\r\n"
  assert.equal(changelogSection(changelog, "0.2.0"), "- Newer.")
  assert.equal(changelogSection(changelog, "v0.1.0"), "- First.\n- Second.")
  assert.equal(changelogSection(changelog, "0.1.1"), undefined)
  assert.equal(changelogSection("## v0.3.0\n\n## v0.2.0\n- x\n", "0.3.0"), undefined)
})

test("package.json's version has notes in CHANGELOG.md, so its tag can be released", async () => {
  const version = await readVersion(root)
  assert.ok(parseVersion(version), `package.json's version ${version} is not x.y.z`)
  assert.ok(changelogSection(await readFile(path.join(root, "CHANGELOG.md"), "utf8"), version), `CHANGELOG.md has no section for v${version}`)
})

// A stand-in for GitHub's API: the newest release, a status, or a failure.
const api = answer => async (url, options) => {
  assert.equal(url, "https://api.github.com/repos/LemonMantis5571/Bifrost-RO/releases/latest")
  assert.equal(options.headers["user-agent"], "bifrost-launcher")
  if (answer instanceof Error) throw answer
  if (typeof answer === "number") return new Response("{}", { status: answer })
  return new Response(JSON.stringify(answer))
}

test("the launcher says when a newer release is out, and stays quiet otherwise", async () => {
  const release = { tag_name: "v0.3.0", html_url: "https://github.com/LemonMantis5571/Bifrost-RO/releases/tag/v0.3.0" }
  const newer = await updateStatus({ current: "0.2.0", fetch: api(release) })
  assert.equal(newer.newer, true)
  assert.match(newer.label, /v0\.3\.0 is out \(this copy is v0\.2\.0\)\. Update with git pull/)
  assert.ok(newer.label.endsWith(release.html_url))

  assert.deepEqual(await updateStatus({ current: "0.3.0", fetch: api(release) }), { checked: true, newer: false, label: "Bifrost v0.3.0 is the newest release" })
  assert.equal((await updateStatus({ current: "0.4.0", fetch: api(release) })).newer, false)
  assert.equal((await updateStatus({ current: "0.1.0", fetch: api(404) })).label, "Bifrost v0.1.0; no release has been published yet")
  assert.deepEqual(await updateStatus({ current: "0.1.0", fetch: api(new Error("offline")) }), { checked: false, newer: false, label: "Could not reach GitHub to look for a newer Bifrost" })
  assert.equal(await latestRelease({ fetch: api(403) }), undefined)
  assert.equal(await latestRelease({ fetch: api({ tag_name: "nightly" }) }), undefined)
})
