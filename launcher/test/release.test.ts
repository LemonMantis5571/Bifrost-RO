// Tests for the Download button a macOS app shows for a newer release (src/shared/release.ts), which it cannot
// install itself until it is signed.
import { describe, expect, it } from "vitest"
import { releaseUpdate } from "../src/shared/release"

describe("a release the app cannot install itself", () => {
  it("offers the newer release's page", () => {
    const url = "https://github.com/LemonMantis5571/Bifrost-RO/releases/tag/v0.11.3"
    expect(releaseUpdate({ newer: true, latest: { tag: "v0.11.3", url } })).toEqual({ state: "available", version: "0.11.3", url })
  })

  it("offers nothing for the newest release, without an answer from GitHub, or for a page elsewhere", () => {
    expect(releaseUpdate({ newer: false })).toBeUndefined()
    expect(releaseUpdate({ newer: true })).toBeUndefined()
    expect(releaseUpdate({ newer: true, latest: { tag: "v9.9.9", url: "https://example.com/download" } })).toBeUndefined()
  })
})
