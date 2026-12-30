// Writing and reading the host's own small files in .bifrost/: settings, the running host's links, camera
// accounts. A file is written whole under another name and then put in place, so a crash or a power cut leaves
// the old one or the new one and never half of it. Only the account Bifrost runs under may read them, because
// they hold tokens and passwords.
import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Writes `text` to `file` in one step. */
export async function writeWhole(file, text) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, text, { mode: 0o600 })
    // On Windows a file an antivirus is just looking at cannot be replaced; it lets go within moments.
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(temporary, file)
      } catch (error) {
        if (attempt >= 5 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error
        await pause(40 * attempt)
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

export const writeSettings = (file, value) => writeWhole(file, `${JSON.stringify(value, null, 2)}\n`)

/**
 * Reads a JSON file, through `check` where one is given. A missing file is `undefined`. One that cannot be read
 * as settings is `undefined` too, but it is kept beside its place under another name, and `warn` is told: the next
 * save would otherwise write over what the host may still want to look at.
 */
export async function readSettings(file, { check = value => value, warn = message => console.warn(message) } = {}) {
  let text
  try {
    text = await readFile(file, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return undefined
    throw error
  }
  try {
    return check(JSON.parse(text))
  } catch (error) {
    const kept = `${file}.damaged-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`
    const moved = await rename(file, kept).then(() => true, () => false)
    // The JSON reader's own message quotes the file, which may hold a token.
    const reason = error instanceof SyntaxError ? "it is damaged" : error.message
    warn(`${path.basename(file)} could not be read (${reason}), so Bifrost goes on without it.${moved ? ` It is kept as ${kept}.` : ""}`)
    return undefined
  }
}
