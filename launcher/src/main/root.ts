// The folder the app runs Bifrost from. The installer puts Bifrost's files among the app's resources, which an
// update replaces and macOS and AppImage keep read-only, so the app copies them to a folder of its own and runs
// them there. Bifrost keeps its settings, English text tables and world in that folder's .bifrost/, which a copy
// never touches; everything else is replaced whenever the app brings other files.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

// What scripts/bundle.mjs writes beside the files it gathers: the version, and the top-level entries it brought.
export interface BundleStamp {
  version: string
  source: string
  entries: string[]
}

export const stampName = "bundle.json"
// The app's record, inside the folder, of the bundle it last copied there.
export const copiedName = ".bifrost-app.json"

// Where the folder is: BIFROST_APP_ROOT when set (tests, or a second copy beside another), else the system's
// place for an app's local data. On Windows that is %LOCALAPPDATA% rather than the roaming profile, since the
// folder holds hundreds of MB that must not travel between computers.
export function defaultDataRoot({ env = process.env, platform = process.platform, home = os.homedir() } = {}): string {
  if (env.BIFROST_APP_ROOT) return path.resolve(env.BIFROST_APP_ROOT)
  if (platform === "win32") return path.win32.join(env.LOCALAPPDATA ?? path.win32.join(home, "AppData", "Local"), "Bifrost", "host")
  if (platform === "darwin") return path.posix.join(home, "Library", "Application Support", "Bifrost", "host")
  return path.posix.join(env.XDG_DATA_HOME ?? path.posix.join(home, ".local", "share"), "bifrost", "host")
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T
  } catch {
    return undefined
  }
}

const same = (a?: BundleStamp, b?: BundleStamp) => Boolean(a && b && a.version === b.version && a.source === b.source)

/**
 * Copies the bundle into the folder unless the folder already has this bundle. Returns "current" or "copied".
 * An entry the previous bundle brought and this one does not is removed, so nothing stale is left to change a
 * fingerprint (server/images.mjs) or run old code.
 */
export async function syncRoot(bundle: string, root: string): Promise<"current" | "copied"> {
  const stamp = await readJson<BundleStamp>(path.join(bundle, stampName))
  if (!stamp) throw new Error(`The app's Bifrost files are missing (${path.join(bundle, stampName)}). Reinstall Bifrost.`)
  const copied = await readJson<BundleStamp>(path.join(root, copiedName))
  if (same(stamp, copied)) return "current"
  await mkdir(root, { recursive: true })
  const entries = new Set([...stamp.entries, ...(copied?.entries ?? [])])
  for (const entry of entries) {
    if (entry === ".bifrost" || entry.includes("..") || path.isAbsolute(entry)) continue
    try {
      await rm(path.join(root, entry), { recursive: true, force: true })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === "EBUSY" || code === "EPERM") {
        throw new Error(`Bifrost could not update ${path.join(root, entry)} because a program still uses it, most likely a bridge left running by an earlier start. Restart the computer, then open Bifrost again.`)
      }
      throw error
    }
    if (stamp.entries.includes(entry)) await cp(path.join(bundle, entry), path.join(root, entry), { recursive: true })
  }
  await writeFile(path.join(root, copiedName), `${JSON.stringify(stamp, null, 2)}\n`)
  return "copied"
}
