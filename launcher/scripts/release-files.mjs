// The files a release takes from launcher/dist after scripts/package.mjs: the installer (the NSIS .exe with its
// .blockmap, the dmg, the AppImage) and the file installed apps read to update themselves (latest.yml on Windows,
// latest-linux.yml on Linux; macOS updates only once the app is signed, so latest-mac.yml stays out). Each system
// builds only its own files. The release workflow uploads exactly this list, and CI makes it after packaging on
// every push, so a list that breaks shows before a tag: v0.11.1's app jobs all stopped at the upload, because the
// list asked every system for update files only another one makes.
//
//   node scripts/release-files.mjs     prints the file names in launcher/dist, one per line
import { readdir } from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"

const kinds = [
  { installer: /^Bifrost-Setup-.+\.exe$/, extra: [/^Bifrost-Setup-.+\.exe\.blockmap$/], update: "latest.yml" },
  { installer: /^Bifrost-.+\.AppImage$/, extra: [], update: "latest-linux.yml" },
  { installer: /^Bifrost-.+\.dmg$/, extra: [] },
]

/**
 * The names out of a dist folder's listing that a release takes. Throws when there is no installer, or when an
 * installer that updates itself comes without its update file, since installed apps would then never update.
 * @param {string[]} names
 * @returns {string[]}
 */
export function releaseFiles(names) {
  const files = []
  for (const kind of kinds) {
    const installers = names.filter(name => kind.installer.test(name))
    if (!installers.length) continue
    files.push(...installers, ...names.filter(name => kind.extra.some(pattern => pattern.test(name))))
    if (kind.update) {
      if (!names.includes(kind.update)) throw new Error(`launcher/dist has ${installers.join(", ")} but no ${kind.update}, so installed apps would not update.`)
      files.push(kind.update)
    }
  }
  if (!files.length) throw new Error(`launcher/dist holds no installer (${names.join(", ") || "it is empty"}).`)
  return files.sort()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(releaseFiles(await readdir(path.resolve(import.meta.dirname, "..", "dist"))).join("\n"))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
