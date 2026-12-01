// One view over a Ragnarok installation: loose files first, then the archives named in DATA.INI.
import { readFile, readdir, stat } from "node:fs/promises"
import path from "node:path"
import { normalizeName, openGrf } from "./grf.mjs"

// skin/ holds the game's interface skins: skin/<name>/<file under the interface folder>, as the game client
// reads them (an install ships one, and players add more).
const looseFolders = ["data", "system", "systemen", "bgm", "ai", "skin"]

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

function archiveOrder(ini) {
  return [...ini.matchAll(/^\s*(\d+)\s*=\s*([^/\\\r\n]+\.grf)\s*$/gim)]
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map(match => match[2].trim().toLowerCase())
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

export async function openAssets(root, { log = () => {} } = {}) {
  const names = new Map((await readdir(root, { withFileTypes: true }))
    .map(entry => [entry.name.toLowerCase(), entry.name]))
  const loose = new Map()
  for (const folder of looseFolders) {
    if (names.has(folder)) await indexLoose(path.join(root, names.get(folder)), folder, loose)
  }

  // DATA.INI can be encrypted by launchers; fall back to the conventional archive name.
  const ini = names.has("data.ini") ? await readFile(path.join(root, names.get("data.ini")), "latin1") : ""
  const archives = []
  let encryptedArchives = 0
  for (const key of new Set([...archiveOrder(ini), "data.grf"])) {
    if (!names.has(key)) continue
    try {
      const archive = await openGrf(path.join(root, names.get(key)))
      if (!(await archiveHasReadableEntry(archive))) {
        await archive.close()
        encryptedArchives++
        log(`Skipped ${names.get(key)}: archive entries are encrypted or scrambled (unencrypted GRF required)`)
        continue
      }
      archives.push(archive)
      log(`Indexed ${names.get(key)}`)
    } catch (error) {
      log(`Skipped ${names.get(key)}: ${error.message}`)
    }
  }
  if (!archives.length && !loose.size) {
    throw new Error(encryptedArchives
      ? `No readable Ragnarok data found in ${root}: its GRF archives are encrypted or scrambled. Point Bifrost at an unencrypted Ragnarok Online folder (npm start -- --assets <folder>).`
      : `No readable Ragnarok data found in ${root}.`)
  }

  return {
    root,
    archives,
    // Files that live next to the executable (System/, SystemEN/) are not part of any archive.
    hasLoose: name => loose.has(normalizeName(name)),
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
