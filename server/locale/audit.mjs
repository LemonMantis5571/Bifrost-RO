// Finds text in locale data that a player should never see: Korean, Chinese and Japanese characters,
// the replacement character, C1 control characters, and the garbage that appears when Korean CP949 bytes
// are read as Latin-1 (for example the First Aid skill showing up as accented gibberish).
//
// Resource fields (icon paths, sprite folders, ...) legitimately name Korean files inside the game data,
// so they may contain Hangul; they are still checked for mojibake and broken characters.
//
//   node server/locale/audit.mjs <outDir | file.json>...
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

/** Keys whose string values (and everything below them) are file names or paths inside the client data. */
export const resourceKeys = new Set(["icon", "collection", "sprite", "spriteFemale", "resource", "illustration", "bodySprite", "headFolder", "equipmentSprite", "equipment", "picture"])

// Character classes are built from code point ranges so this file never contains the characters it hunts.
const characters = (...ranges) =>
  new RegExp(`[${ranges.map(([from, to]) => String.fromCodePoint(from) + "-" + String.fromCodePoint(to ?? from)).join("")}]`, "u")

/** @type {[string, RegExp][]} */
const checks = [
  ["hangul", characters([0x1100, 0x11ff], [0x3130, 0x318f], [0xa960, 0xa97f], [0xac00, 0xd7ff])],
  ["kana", characters([0x3040, 0x30ff], [0x31f0, 0x31ff], [0xff66, 0xff9f])],
  ["cjk", characters([0x2e80, 0x2fdf], [0x3000, 0x303f], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff65], [0xffa0, 0xffef])],
]

const latin1Letters = characters([0xa1, 0xff])
// `inResources`: file names can carry the odd broken character when the archive itself spells a rare
// Hangul syllable wrongly (see decoders.eucKr), so resource fields tolerate those two.
/** The third says whether a resource path may hold it. @type {[string, RegExp, boolean?][]} */
const brokenChecks = [
  ["replacement-character", characters([0xfffd]), true],
  ["c1-control", characters([0x80, 0x9f]), true],
  ["private-use", characters([0xe000, 0xf8ff])],
  // Two or more Latin-1 supplement letters in a row is what CP949 bytes look like when read as Latin-1.
  ["mojibake", new RegExp(`${latin1Letters.source}{2,}`, "u")],
  // UTF-8 text that was read as Windows-1252 ("a-circumflex, euro sign" and friends).
  ["mojibake", new RegExp(`${String.fromCodePoint(0xe2)}${String.fromCodePoint(0x20ac)}`, "u")],
  ["mojibake", new RegExp(`[${String.fromCodePoint(0xc2)}${String.fromCodePoint(0xc3)}][${String.fromCodePoint(0x80)}-${String.fromCodePoint(0xbf)}]`, "u")],
]

/**
 * True when the text contains Korean, Chinese, Japanese, broken or mojibake characters. The text builders
 * leave such strings untouched instead of "cleaning" them, so that the audit can see and reject them.
 */
export function hasForeignText(text) {
  return [...checks, ...brokenChecks].some(([, pattern]) => pattern.test(text))
}

/**
 * Walks any JSON value and reports strings (and object keys) that are not clear English.
 * @param {unknown} value
 * @param {{ ascii?: boolean, resourceKeys?: Set<string> }} [options] with `ascii`, any non-ASCII character is reported too
 * @returns {{ path: string, reason: string, sample: string }[]}
 */
export function findNonEnglish(value, { ascii = false, resourceKeys: resources = resourceKeys } = {}) {
  const found = []
  const report = (location, reason, text) => found.push({ path: location, reason, sample: text.length > 60 ? `${text.slice(0, 57)}...` : text })

  const inspect = (text, location, isResource) => {
    for (const [reason, pattern, inResources] of brokenChecks) {
      if (isResource && inResources) continue
      if (pattern.test(text)) return report(location, reason, text)
    }
    if (isResource) return undefined
    for (const [reason, pattern] of checks) {
      if (pattern.test(text)) return report(location, reason, text)
    }
    if (ascii && /[^\x00-\x7f]/.test(text)) return report(location, "non-ascii", text)
    return undefined
  }

  const walk = (node, location, isResource) => {
    if (typeof node === "string") return inspect(node, location, isResource)
    if (Array.isArray(node)) return node.forEach((item, index) => walk(item, `${location}[${index}]`, isResource))
    if (node && typeof node === "object") {
      for (const [key, item] of Object.entries(node)) {
        const childLocation = location ? `${location}.${key}` : key
        // Keys of resource tables are file names too, so they get the same leniency.
        const childResource = isResource || resources.has(key)
        inspect(key, `${childLocation} (key)`, childResource)
        walk(item, childLocation, childResource)
      }
    }
    return undefined
  }
  walk(value, "", false)
  return found
}

// What a string becomes when nothing English is left of it once the foreign part is taken out.
export const noEnglishText = "(no English text)"

/**
 * Takes out of a JSON value, in place, what findNonEnglish would report in its strings: each such string keeps only
 * its printable ASCII, or becomes noEnglishText when that is not clear English either. Resource fields and object
 * keys are left as they are (findNonEnglish still reports them). Returns the locations it changed.
 * @param {unknown} value
 * @param {{ ascii?: boolean, resourceKeys?: Set<string> }} [options] the same options as findNonEnglish
 */
export function scrubNonEnglish(value, { ascii = false, resourceKeys: resources = resourceKeys } = {}) {
  const changed = []
  const flagged = text => findNonEnglish(text, { ascii, resourceKeys: resources }).length > 0
  const clean = (text, location) => {
    if (!flagged(text)) return text
    changed.push(location)
    const kept = text.replace(/[^\x20-\x7e]+/g, " ").replace(/ {2,}/g, " ").trim()
    return kept && !flagged(kept) ? kept : noEnglishText
  }
  const walk = (node, location, isResource) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => {
        if (typeof item === "string") node[index] = isResource ? item : clean(item, `${location}[${index}]`)
        else walk(item, `${location}[${index}]`, isResource)
      })
    } else if (node && typeof node === "object") {
      for (const [key, item] of Object.entries(node)) {
        const childLocation = location ? `${location}.${key}` : key
        const childResource = isResource || resources.has(key)
        if (typeof item === "string") node[key] = childResource ? item : clean(item, childLocation)
        else walk(item, childLocation, childResource)
      }
    }
  }
  walk(value, "", false)
  return changed
}

async function jsonFiles(target) {
  const entries = await readdir(target, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOTDIR") return null
    throw error
  })
  if (entries === null) return [target]
  const files = []
  for (const entry of entries) {
    const location = path.join(target, entry.name)
    if (entry.isDirectory()) files.push(...(await jsonFiles(location)))
    else if (entry.name.endsWith(".json")) files.push(location)
  }
  return files
}

/** Audits every JSON file under the given folders or files; resolves to the list of offenders. */
export async function auditFiles(targets, options = {}) {
  const offenders = []
  let files = 0
  for (const target of targets) {
    for (const file of await jsonFiles(target)) {
      files++
      const data = JSON.parse(await readFile(file, "utf8"))
      for (const offender of findNonEnglish(data, options)) offenders.push({ file, ...offender })
    }
  }
  return { files, offenders }
}

async function main(args) {
  const targets = args.filter(arg => !arg.startsWith("--"))
  if (!targets.length) {
    console.error("Usage: node server/locale/audit.mjs <outDir | file.json>... [--ascii]")
    return 2
  }
  const { files, offenders } = await auditFiles(targets, { ascii: args.includes("--ascii") })
  if (!offenders.length) {
    console.log(`Locale audit passed: ${files} files, 0 offenders.`)
    return 0
  }
  for (const offender of offenders.slice(0, 40)) {
    console.error(`${path.basename(offender.file)}: ${offender.path || "(root)"} [${offender.reason}] ${JSON.stringify(offender.sample)}`)
  }
  console.error(`Locale audit FAILED: ${offenders.length} offenders in ${files} files.`)
  return 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2))
}
