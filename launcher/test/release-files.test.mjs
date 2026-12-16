// Tests for the files a release takes from launcher/dist (scripts/release-files.mjs). A plain .mjs test, as the
// script is: vitest runs it, and the type check leaves JavaScript alone.
import { describe, expect, it } from "vitest"
import { releaseFiles } from "../scripts/release-files.mjs"

// What electron-builder leaves in dist besides the installers.
const clutter = ["builder-debug.yml", "builder-effective-config.yaml", "win-unpacked", "linux-unpacked", "mac-arm64"]

describe("the files a release takes", () => {
  it("takes each system's installer and its update file, and nothing else", () => {
    expect(releaseFiles([...clutter, "Bifrost-Setup-0.11.1.exe", "Bifrost-Setup-0.11.1.exe.blockmap", "latest.yml"])).toEqual([
      "Bifrost-Setup-0.11.1.exe",
      "Bifrost-Setup-0.11.1.exe.blockmap",
      "latest.yml",
    ])
    expect(releaseFiles([...clutter, "Bifrost-0.11.1-x86_64.AppImage", "latest-linux.yml"])).toEqual(["Bifrost-0.11.1-x86_64.AppImage", "latest-linux.yml"])
    // macOS updates only once the app is signed, so its update file stays out.
    expect(releaseFiles([...clutter, "Bifrost-0.11.1-arm64.dmg", "Bifrost-0.11.1-arm64.dmg.blockmap", "latest-mac.yml"])).toEqual(["Bifrost-0.11.1-arm64.dmg"])
  })

  it("never asks a system for another system's update file", () => {
    // v0.11.1's app jobs all stopped at the upload: each was asked for latest.yml and latest-linux.yml.
    expect(releaseFiles(["Bifrost-0.11.1-x86_64.AppImage", "latest-linux.yml"])).not.toContain("latest.yml")
    expect(releaseFiles(["Bifrost-Setup-0.11.1.exe", "latest.yml"])).not.toContain("latest-linux.yml")
  })

  it("fails without an installer, or when an app could not update", () => {
    expect(() => releaseFiles(clutter)).toThrow(/no installer/)
    expect(() => releaseFiles([])).toThrow(/it is empty/)
    expect(() => releaseFiles(["Bifrost-Setup-0.11.1.exe"])).toThrow(/no latest[.]yml/)
    expect(() => releaseFiles(["Bifrost-0.11.1-x86_64.AppImage"])).toThrow(/no latest-linux[.]yml/)
  })
})
