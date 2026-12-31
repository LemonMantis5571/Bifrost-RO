// One view over a Ragnarok installation: loose files first, then its archives in the order the client reads them.
// That order comes from DATA.INI; without a readable one (a launcher may keep it encrypted), every GRF beside the
// game is read smallest first, so patch archives sit in front of data.grf.
import { readFile, readdir, stat } from "node:fs/promises"
import path from "node:path"
import { normalizeName, openGrf } from "./grf.mjs"
import { decodeCp949 } from "./lua/cp949.mjs"

// skin/ holds the game's interface skins: skin/<name>/<file under the interface folder>, as the game client
// reads them (an install ships one, and players add more).
const looseFolders = ["data", "system", "systemen", "bgm", "ai", "skin"]
// Some installs keep the executable and its own folders in dll_exe/ beside the archives; those count when the
// install's top folder has none of its own.
const nestedFolders = ["system", "systemen", "bgm", "ai"]
const archiveName = /\.(grf|gpf)$/i

async function indexLoose(directory, prefix, files) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return []
    throw error
  })
  for (const entry of entries) {
    const name = `${prefix}/${entry.name}`
    const location = path.join(directory, entry.name)
    if (entry.isDirectory()) await indexLoose(location, name, files)
    else if (entry.isFile()) files.set(normalizeName(name), location)
  }
}

async function listFolder(directory) {
  return new Map((await readdir(directory, { withFileTypes: true }).catch(() => []))
    .map(entry => [entry.name.toLowerCase(), entry]))
}

function decodeIni(bytes) {
  // Notepad saves as UTF-16 or UTF-8 with a byte order mark; the client's own files are plain CP949.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString("utf16le")
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2)).swap16().toString("utf16le")
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return bytes.subarray(3).toString("utf8")
  return decodeCp949(bytes)
}

// The archives DATA.INI's [Data] section names, lowest number first (the client's priority). Lines commented out
// with //, ; or # are skipped: installs switch optional archives off that way ("//1=weather.grf").
export function dataIniArchives(text) {
  const listed = []
  let section
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^(\/\/|;|#)/.test(line)) continue
    const header = /^\[(.*)\]$/.exec(line)
    if (header) {
      section = header[1].trim().toLowerCase()
      continue
    }
    if (section !== undefined && section !== "data") continue
    const match = /^(\d+)\s*=\s*(.*)$/.exec(line)
    const value = match?.[2].replace(/\s+(\/\/|;|#).*$/, "").trim()
    if (value && archiveName.test(value)) listed.push([Number(match[1]), value])
  }
  return listed.sort((a, b) => a[0] - b[0]).map(([, name]) => name)
}

// Finds a file named in DATA.INI: absolute, or relative to the INI's folder with either slash. Windows ignores
// case in file names, and an install copied elsewhere keeps the spelling it had.
async function findFile(base, name) {
  let current = base
  if (path.isAbsolute(name)) {
    current = name
  } else {
    for (const part of name.split(/[\\/]+/).filter(Boolean)) {
      if (part === ".") continue
      if (part === "..") {
        current = path.dirname(current)
        continue
      }
      const match = (await listFolder(current)).get(part.toLowerCase())
      if (!match) return undefined
      current = path.join(current, match.name)
    }
  }
  return (await stat(current).catch(() => undefined))?.isFile() ? current : undefined
}

async function archiveOrder(root, names, log) {
  const listing = [...new Set([root, path.join(root, names.get("dll_exe")?.name ?? "dll_exe")])]
  for (const folder of listing) {
    const ini = (await listFolder(folder)).get("data.ini")
    if (!ini?.isFile()) continue
    const files = []
    for (const name of dataIniArchives(decodeIni(await readFile(path.join(folder, ini.name))))) {
      const file = (await findFile(folder, name)) ?? (folder === root ? undefined : await findFile(root, name))
      if (file) files.push(file)
      else log(`Skipped ${name}: DATA.INI names it, but it is not in ${folder}`)
    }
    if (files.length) return [...files, ...(names.get("data.grf")?.isFile() ? [path.join(root, names.get("data.grf").name)] : [])]
    log(`Skipped DATA.INI in ${folder}: it names no archive Bifrost can find, so every GRF in the folder is read, smallest first`)
    break
  }
  const archives = []
  for (const entry of names.values()) {
    if (!entry.isFile() || !/\.grf$/i.test(entry.name)) continue
    const file = path.join(root, entry.name)
    archives.push({ file, size: (await stat(file)).size })
  }
  return archives.sort((a, b) => a.size - b.size).map(archive => archive.file)
}

async function archiveHasReadableEntry(archive, sampleLimit = 5) {
  let checked = 0
  for (const name of archive.names()) {
    checked++
    try {
      const bytes = await archive.read(name)
      if (bytes !== undefined) return true
    } catch {
      // Encrypted or scrambled entry; keep sampling a few more before ruling the archive out.
    }
    if (checked >= sampleLimit) return false
  }
  return checked === 0
}

export async function openAssets(root, { log = (..._) => {} } = {}) {
  const names = await listFolder(root)
  const loose = new Map()
  for (const folder of looseFolders) {
    if (names.get(folder)?.isDirectory()) await indexLoose(path.join(root, names.get(folder).name), folder, loose)
  }
  const nested = names.get("dll_exe")?.isDirectory() ? await listFolder(path.join(root, names.get("dll_exe").name)) : new Map()
  for (const folder of nestedFolders) {
    if (!names.get(folder)?.isDirectory() && nested.get(folder)?.isDirectory()) {
      await indexLoose(path.join(root, names.get("dll_exe").name, nested.get(folder).name), folder, loose)
    }
  }

  const archives = []
  let encryptedArchives = 0
  let protectedArchives = 0
  for (const file of new Set(await archiveOrder(root, names, log))) {
    const label = path.basename(file)
    try {
      const archive = await openGrf(file)
      if (archive.protectedEntries) {
        const all = archive.names().next().done
        log(all
          ? `Skipped ${label}: its entries use kRO's protected archive encryption, which Bifrost does not read`
          : `Skipped ${archive.protectedEntries} entries of ${label}: they use kRO's protected archive encryption, which Bifrost does not read`)
        if (all) {
          await archive.close()
          protectedArchives++
          continue
        }
      }
      if (!(await archiveHasReadableEntry(archive))) {
        await archive.close()
        encryptedArchives++
        log(`Skipped ${label}: archive entries are encrypted or scrambled (unencrypted GRF required)`)
        continue
      }
      archives.push(archive)
      log(`Indexed ${label} (GRF 0x${archive.version.toString(16)}, ${archive.nameEncoding} names)`)
    } catch (error) {
      log(`Skipped ${label}: ${error.message}`)
    }
  }
  if (!archives.length && !loose.size) {
    throw new Error(encryptedArchives || protectedArchives
      ? `No readable Ragnarok data found in ${root}: its GRF archives are encrypted or scrambled. Point Bifrost at an unencrypted Ragnarok Online folder (npm start -- --assets <folder>).`
      : `No readable Ragnarok data found in ${root}.`)
  }

  return {
    root,
    archives,
    // Files that live next to the executable (System/, SystemEN/) are not part of any archive.
    hasLoose: name => loose.has(normalizeName(name)),
    /** @param {string} name @param {{ from?: any }} [options] */
    async read(name, { from } = {}) {
      name = normalizeName(name)
      if (name.split("/").some(part => part === ".." || part === "." || !part)) return undefined
      if (!from || from === "loose") {
        const location = loose.get(name)
        if (location && (await stat(location)).size <= 128 * 1024 * 1024) return readFile(location)
      }
      let failure
      for (const archive of archives) {
        if (from && from !== "loose" && path.basename(archive.path).toLowerCase() !== from) continue
        try {
          const bytes = await archive.read(name)
          if (bytes) return bytes
        } catch (error) {
          failure ??= error
        }
      }
      if (failure) throw failure
    },
    *names() {
      const seen = new Set()
      for (const name of loose.keys()) if (!seen.has(name)) { seen.add(name); yield name }
      for (const archive of archives) {
        for (const name of archive.names()) if (!seen.has(name)) { seen.add(name); yield name }
      }
    },
    // The install's interface skins, each with the pictures it has (their paths under the interface folder),
    // so a page asks for a skin's picture only where the skin has one.
    skins() {
      const skins = new Map()
      for (const name of loose.keys()) {
        const parts = name.split("/")
        if (parts[0] !== "skin" || parts.length < 3 || !/[.](?:bmp|tga|png|jpg)$/.test(name)) continue
        if (!skins.has(parts[1])) skins.set(parts[1], [])
        skins.get(parts[1]).push(parts.slice(2).join("/"))
      }
      return [...skins].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => ({ name, files: files.sort() }))
    },
    async close() {
      await Promise.all(archives.map(archive => archive.close()))
    },
  }
}
