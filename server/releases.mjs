// Bifrost's releases on GitHub: which version this checkout is, whether a newer one is out, and where a
// release's files live. A release is a version tag (v0.1.0) matching package.json's version; its GitHub Release
// carries the prebuilt bridge (.github/workflows/release.yml, bridge.mjs) and the tag's section of CHANGELOG.md.
import { readFile } from "node:fs/promises"
import path from "node:path"

export const repository = "LemonMantis5571/Bifrost-RO"

export async function readVersion(root) {
  const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
  return version
}

// "v1.2.3" or "1.2.3" as [1, 2, 3]; undefined for anything else, including pre-release suffixes, which are
// never published as releases.
export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? "").trim())
  return match ? match.slice(1).map(Number) : undefined
}

// Below zero when a is older than b, zero when they are the same, above zero when a is newer.
export function compareVersions(a, b) {
  const [left, right] = [parseVersion(a), parseVersion(b)]
  if (!left || !right) throw new Error(`Not a version: ${left ? b : a}`)
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i]
  return 0
}

// A file attached to a release. GitHub redirects these addresses to its download servers; they are not API
// calls, so they do not count against the API's hourly limit.
export function releaseFileUrl(tag, file, repo = repository) {
  return tag === "latest"
    ? `https://github.com/${repo}/releases/latest/download/${file}`
    : `https://github.com/${repo}/releases/download/${tag}/${file}`
}

// The newest published release as { tag, url }, null when the repository has none yet, or undefined when GitHub
// cannot be reached or answers something else.
export async function latestRelease({ fetch = globalThis.fetch, repo = repository, timeout = 5000 } = {}) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "bifrost-launcher" },
      signal: AbortSignal.timeout(timeout),
    })
    if (response.status === 404) return null
    if (!response.ok) return undefined
    const { tag_name: tag, html_url: url } = await response.json()
    return parseVersion(tag) ? { tag, url } : undefined
  } catch {
    return undefined
  }
}

/**
 * What the launcher says about updates, as { checked, newer, label }. A checkout ahead of the newest release (a
 * version bumped on main before its tag is pushed) counts as up to date.
 * @param {{ current?: string, fetch?: any, repo?: string }} [options]
 */
export async function updateStatus({ current, fetch, repo } = {}) {
  const latest = await latestRelease({ fetch, repo })
  if (latest === undefined) return { checked: false, newer: false, label: "Could not reach GitHub to look for a newer Bifrost" }
  if (latest === null) return { checked: true, newer: false, label: `Bifrost v${current}; no release has been published yet` }
  if (!parseVersion(current) || compareVersions(latest.tag, current) <= 0) return { checked: true, newer: false, label: `Bifrost v${current} is the newest release` }
  return {
    checked: true,
    newer: true,
    latest,
    label: `Bifrost ${latest.tag} is out (this copy is v${current}). Update with git pull, then start again. What changed: ${latest.url}`,
  }
}

// The notes for one version from CHANGELOG.md: the text under its "## v1.2.3" heading, up to the next heading
// of the same level. Undefined when the changelog has no such section.
export function changelogSection(text, version) {
  const wanted = parseVersion(version)?.join(".")
  if (!wanted) return undefined
  const lines = String(text).replaceAll("\r\n", "\n").split("\n")
  const start = lines.findIndex(line => {
    const heading = /^## v?(\d+\.\d+\.\d+)(?:\s|$)/.exec(line)
    return heading?.[1] === wanted
  })
  if (start < 0) return undefined
  const rest = lines.slice(start + 1)
  const end = rest.findIndex(line => /^## /.test(line))
  const section = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim()
  return section || undefined
}
