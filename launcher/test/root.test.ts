// Tests for the folder the app runs Bifrost from (src/main/root.ts): where it is on each system, and how a
// bundle is copied in, kept when current, and replaced without touching the player's .bifrost/.
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { defaultDataRoot, syncRoot } from "../src/main/root"

describe("defaultDataRoot", () => {
  it("follows each system's place for an app's local data", () => {
    expect(defaultDataRoot({ env: { LOCALAPPDATA: "C:\\Users\\p\\AppData\\Local" }, platform: "win32", home: "C:\\Users\\p" })).toBe("C:\\Users\\p\\AppData\\Local\\Bifrost\\host")
    expect(defaultDataRoot({ env: {}, platform: "darwin", home: "/Users/p" })).toBe("/Users/p/Library/Application Support/Bifrost/host")
    expect(defaultDataRoot({ env: {}, platform: "linux", home: "/home/p" })).toBe("/home/p/.local/share/bifrost/host")
    expect(defaultDataRoot({ env: { XDG_DATA_HOME: "/data" }, platform: "linux", home: "/home/p" })).toBe("/data/bifrost/host")
  })

  it("uses BIFROST_APP_ROOT when set", () => {
    expect(defaultDataRoot({ env: { BIFROST_APP_ROOT: "elsewhere" }, platform: "linux", home: "/home/p" })).toBe(path.resolve("elsewhere"))
  })
})

describe("syncRoot", () => {
  const made: string[] = []
  afterEach(async () => {
    for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true })
  })

  const bundleWith = async (version: string, files: Record<string, string>) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "bifrost-bundle-"))
    made.push(dir)
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, name)), { recursive: true })
      await writeFile(path.join(dir, name), text)
    }
    const entries = [...new Set(Object.keys(files).map(name => name.split("/")[0]))]
    await writeFile(path.join(dir, "bundle.json"), JSON.stringify({ version, source: `s-${version}`, entries }))
    return dir
  }

  it("copies a bundle, keeps it while current, and replaces it without touching .bifrost", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "bifrost-root-"))
    made.push(root)
    const first = await bundleWith("1.0.0", { "server/a.mjs": "one", "old/gone.txt": "old", "package.json": "{}" })
    expect(await syncRoot(first, root)).toBe("copied")
    expect(await readFile(path.join(root, "server/a.mjs"), "utf8")).toBe("one")
    expect(await syncRoot(first, root)).toBe("current")

    await mkdir(path.join(root, ".bifrost"), { recursive: true })
    await writeFile(path.join(root, ".bifrost/config.json"), "saved")
    await writeFile(path.join(root, "server/stray.mjs"), "left over")
    const second = await bundleWith("1.1.0", { "server/a.mjs": "two", "package.json": "{}" })
    expect(await syncRoot(second, root)).toBe("copied")
    expect(await readFile(path.join(root, "server/a.mjs"), "utf8")).toBe("two")
    expect(existsSync(path.join(root, "server/stray.mjs"))).toBe(false)
    expect(existsSync(path.join(root, "old"))).toBe(false)
    expect(await readFile(path.join(root, ".bifrost/config.json"), "utf8")).toBe("saved")
  })

  it("says to reinstall when the app's files are missing", async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), "bifrost-empty-"))
    made.push(empty)
    await expect(syncRoot(empty, path.join(empty, "root"))).rejects.toThrow(/Reinstall Bifrost/)
  })
})
