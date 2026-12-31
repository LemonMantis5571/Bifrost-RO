// Small helpers shared by the locale builders: YAML loading, text clean-up and number formatting.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { parse } from "yaml"
import { decoders } from "../lua/index.mjs"
import { hasForeignText } from "./audit.mjs"

export async function readYaml(file) {
  return parse(await readFile(file, "utf8"), { maxAliasCount: -1, uniqueKeys: false })
}

/** Body entries of a rAthena database file. Missing files are treated as empty. */
export async function readDatabase(rathenaDir, name) {
  const candidates = [path.join(rathenaDir, "db", "pre-re", name), path.join(rathenaDir, "db", name)]
  for (const file of candidates) {
    try {
      const doc = await readYaml(file)
      if (Array.isArray(doc?.Body) && doc.Body.length) return doc.Body
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  return []
}

// Typographic characters and their plain ASCII spellings, by code point (kept numeric so that the
// source never contains invisible or look-alike characters).
/** @type {[number[], string][]} */
const replacementCodes = [
  [[0x2018, 0x2019, 0x201a, 0x201b, 0x2032, 0xb4, 0x60], "'"],
  [[0x201c, 0x201d, 0x201e, 0x2033], "\""],
  [[0x2013, 0x2014, 0x2212, 0x2010, 0x2011], "-"],
  [[0x2026], "..."],
  [[0x2022, 0xb7, 0x2605, 0x2606], "*"],
  [[0x2192], "->"],
  [[0x2190], "<-"],
  [[0xd7], "x"],
  [[0x2160], "I"],
  [[0x2161], "II"],
  [[0x2162], "III"],
  [[0x2163], "IV"],
  [[0x2164], "V"],
  [[0xa0, 0x3000], " "],
  [[0xae], "(R)"],
  [[0x2122], "(TM)"],
  [[0xa9], "(C)"],
  [[0xb0], " deg"],
  [[0xbd], "1/2"],
  [[0xbc], "1/4"],
  [[0xbe], "3/4"],
  [[0x391], "Alpha"], [[0x392], "Beta"], [[0x393], "Gamma"], [[0x394], "Delta"], [[0x3a0], "Pi"], [[0x3a3], "Sigma"], [[0x3a9], "Omega"],
  [[0x3b1], "alpha"], [[0x3b2], "beta"], [[0x3b3], "gamma"], [[0x3b4], "delta"], [[0x3bc], "mu"], [[0x3c0], "pi"], [[0x3c3], "sigma"], [[0x3c9], "omega"],
]
const replacements = new Map(replacementCodes.flatMap(([codes, text]) => codes.map(code => [String.fromCodePoint(code), text])))

// Zero width characters, byte order marks and bidirectional controls have no place in game text.
const invisibleRanges = [[0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff], [0xad, 0xad]]
const invisible = new RegExp(`[${invisibleRanges.map(([from, to]) => String.fromCodePoint(from) + "-" + String.fromCodePoint(to)).join("")}]`, "g")
const combiningMarks = new RegExp(`[${String.fromCodePoint(0x300)}-${String.fromCodePoint(0x36f)}]`, "g")

/**
 * Turns typographic punctuation and accented letters into plain ASCII so the UI font never has to
 * guess. Exotic symbols that have no ASCII spelling are dropped. Korean, Chinese, Japanese and mojibake
 * text is returned unchanged on purpose: cleaning it would hide the problem, and the audit must see it.
 */
export function plainText(text) {
  if (typeof text !== "string") return text
  if (hasForeignText(text)) return text
  let out = text.replace(invisible, "")
  if (/[^\x00-\x7f]/.test(out)) {
    let mapped = ""
    for (const ch of out) mapped += replacements.get(ch) ?? ch
    out = mapped.normalize("NFKD").replace(combiningMarks, "")
    out = out.replace(/[^\x00-\x7f]/g, "")
  }
  // Control characters other than tab and newline are noise.
  return out.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
}

export const stripColors = text => text.replace(/\^[0-9a-fA-F]{6}/g, "")

export function titleCase(text) {
  return text
    .replace(/_+/g, " ")
    .trim()
    .split(/\s+/)
    .map(word => (word.length ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word))
    .join(" ")
}

/** `1500` -> "1.5 sec"; `0` -> "0 sec". */
export function seconds(ms) {
  const value = ms / 1000
  return `${Number.isInteger(value) ? value : Number(value.toFixed(2))} sec`
}

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value)

/**
 * rAthena stores per-level data either as a plain number or as `[{Level, <field>}]`. This expands both
 * into a Map(level -> value) for levels 1..maxLevel (levels that are not listed carry the last value).
 */
export function perLevel(raw, maxLevel, field) {
  if (raw === undefined || raw === null) return null
  const levels = new Map()
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!isObject(entry) || entry.Level === undefined) continue
      const value = field ? entry[field] : entry[Object.keys(entry).find(key => key !== "Level")]
      // Some entries describe levels beyond MaxLevel (extended skills); those are not part of this skill.
      if (value !== undefined && Number(entry.Level) <= maxLevel) levels.set(Number(entry.Level), value)
    }
    if (!levels.size) return null
    let last = null
    for (let level = 1; level <= maxLevel; level++) {
      if (levels.has(level)) last = levels.get(level)
      else if (last !== null) levels.set(level, last)
    }
    for (let level = 1; level <= maxLevel; level++) {
      if (!levels.has(level)) levels.set(level, last)
    }
    return levels
  }
  for (let level = 1; level <= maxLevel; level++) levels.set(level, raw)
  return levels
}

/**
 * Describes a per-level series compactly: one value when every level matches, otherwise runs such as
 * "8 (Lv. 1-5), 15 (Lv. 6-10)".
 * @param {Map<number, any>} levels
 * @param {(value: any) => string} [format]
 */
export function describeLevels(levels, format = String) {
  if (!levels || !levels.size) return null
  const entries = [...levels.entries()].sort((a, b) => a[0] - b[0])
  const runs = []
  for (const [level, value] of entries) {
    const last = runs[runs.length - 1]
    if (last && last.value === value && last.end === level - 1) last.end = level
    else runs.push({ start: level, end: level, value })
  }
  if (runs.length === 1) return format(runs[0].value)
  // A steady climb (13, 16, 19, ...) reads better as "13 (Lv. 1) to 40 (Lv. 10), +3 per level".
  if (runs.length >= 4 && runs.every(run => run.start === run.end && typeof run.value === "number")) {
    const step = runs[1].value - runs[0].value
    if (step !== 0 && runs.every((run, index) => index === 0 || run.value - runs[index - 1].value === step)) {
      const first = runs[0]
      const last = runs[runs.length - 1]
      return `${format(first.value)} (Lv. ${first.start}) to ${format(last.value)} (Lv. ${last.start}), ${step > 0 ? "+" : "-"}${format(Math.abs(step))} per level`
    }
  }
  if (runs.length > 6) {
    // Too jagged to list in one line: show every level.
    return entries.map(([level, value]) => `${format(value)} (Lv. ${level})`).join(", ")
  }
  return runs
    .map(run => `${format(run.value)} (Lv. ${run.start === run.end ? run.start : `${run.start}-${run.end}`})`)
    .join(", ")
}

export function listOf(values) {
  const items = [...values]
  if (items.length <= 1) return items.join("")
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

const highByte = new RegExp(`[${String.fromCharCode(0x80)}-${String.fromCharCode(0xff)}]`, "g")
const twoHighBytes = new RegExp(`[${String.fromCharCode(0x80)}-${String.fromCharCode(0xff)}]{2}`)

// A few lines were saved as UTF-8 (an ellipsis, a curly quote). Strictly valid UTF-8 with accents or
// punctuation is taken as is; Korean in CP949 is practically never valid UTF-8.
const nonAscii = new RegExp(`[^${String.fromCharCode(0)}-${String.fromCharCode(0x7f)}]`)

function utf8Text(bytes) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    return nonAscii.test(text) ? text : undefined
  } catch {
    return undefined
  }
}

const undefinedInWindows1252 = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d])

// An English sentence with one or two stray symbol bytes (a bullet, a full-width mark) is still English:
// the symbols are dropped by plainText. Anything with more high bytes is Korean or Japanese text.
function symbolBeforeEnglish(raw) {
  const stripped = raw.replace(highByte, "")
  const letters = (stripped.match(/[A-Za-z]/g) ?? []).length
  return raw.length - stripped.length <= 2 && letters >= 8 && letters >= stripped.replace(/\^[0-9a-fA-F]{6}/g, "").length * 0.6
}

/**
 * Cleans one line of text read from an English client table. The tables are byte strings (see
 * lua/text.mjs): colour codes, navigation tags and separators are removed. Lines that still hold Korean
 * (the English tables leave untranslated items in CP949) or mojibake cannot be shown to a player, so they
 * come back as null and the caller drops them.
 */
export function clientLine(raw) {
  const bytes = Buffer.from(raw, "latin1")
  let line = utf8Text(bytes)
  if (line === undefined) {
    // Korean and Japanese text is stored as runs of high bytes. A single high byte between ASCII letters is
    // Windows-1252 punctuation (a bullet or a curly apostrophe), which CP949 would wrongly pair with the
    // next letter and turn into a Hangul syllable.
    if (twoHighBytes.test(raw)) {
      const korean = decoders.cp949(bytes)
      if (!hasForeignText(korean)) line = korean // two-byte punctuation such as the ellipsis
      else if (!symbolBeforeEnglish(raw)) return null
    }
    if (line === undefined) {
      // Bytes that Windows-1252 leaves undefined only ever appear here as stray symbols, so they are dropped.
      line = decoders.windows1252(Buffer.from(bytes.filter(byte => !undefinedInWindows1252.has(byte))))
      if (raw.charCodeAt(0) > 0x7f) line = line.trimStart()
    }
  }
  if (hasForeignText(line)) return null
  line = stripColors(line)
    .replace(/<NAVI>(.*?)<INFO>.*?<\/INFO><\/NAVI>/g, "$1")
    .replace(/<ITEM>(.*?)<INFO>.*?<\/INFO><\/ITEM>/g, "$1")
    .replace(/<URL>(.*?)<INFO>.*?<\/INFO><\/URL>/g, "$1")
    .replace(/<\/?[A-Z]+>/g, "")
  return plainText(line).replace(/[ \t]{2,}/g, " ").replace(/\s+$/, "")
}
