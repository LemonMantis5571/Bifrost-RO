// Tests for the start options (src/shared/options.ts): the window's changes stay in range, and a start passes
// helpers and battleground bots only when they differ from what Bifrost has saved. Also which folder a start can use.
import { describe, expect, it } from "vitest"
import { changeOptions, defaultOptions, folderReady, needsRestart, startParams } from "../src/shared/options"

describe("changeOptions", () => {
  it("keeps the bot count between none and a thousand", () => {
    expect(changeOptions(defaultOptions, { bots: 250 }).bots).toBe(250)
    expect(changeOptions(defaultOptions, { bots: 5000 }).bots).toBe(1000)
    expect(changeOptions(defaultOptions, { bots: -3 }).bots).toBe(0)
    expect(changeOptions({ ...defaultOptions, bots: 40 }, { bots: Number.NaN }).bots).toBe(40)
  })

  it("takes only the values the host knows", () => {
    expect(changeOptions(defaultOptions, { battlegroundBots: "bis", helpers: "on" })).toEqual({ bots: 0, helpers: "on", battlegroundBots: "bis" })
    expect(changeOptions(defaultOptions, { battlegroundBots: "best" as never, helpers: "custom" })).toEqual(defaultOptions)
  })
})

describe("startParams", () => {
  it("passes the bots, and leaves alone what Bifrost already has", () => {
    expect(startParams({ bots: 100, helpers: "custom", battlegroundBots: "standard" }, { helpers: "custom", battlegroundBots: "standard" })).toEqual({ bots: 100, helpers: undefined, bgBots: undefined })
  })

  it("passes a change made in the window", () => {
    expect(startParams({ bots: 0, helpers: "on", battlegroundBots: "off" }, { helpers: "custom", battlegroundBots: "budget" })).toEqual({ bots: 0, helpers: "on", bgBots: "off" })
  })
})

describe("needsRestart", () => {
  it("says so only while running with other options", () => {
    expect(needsRestart(defaultOptions, undefined)).toBe(false)
    expect(needsRestart(defaultOptions, defaultOptions)).toBe(false)
    expect(needsRestart({ ...defaultOptions, bots: 10 }, defaultOptions)).toBe(true)
    expect(needsRestart(defaultOptions, { ...defaultOptions, helpers: "custom" })).toBe(true)
  })
})

describe("folderReady", () => {
  const found = { folder: "/games/ro", folderOk: false, suggestions: ["/games/ro"] }

  it("takes a chosen folder that works, and one that Bifrost found by itself", () => {
    expect(folderReady({ folder: "/elsewhere/ro", folderOk: true, suggestions: [] })).toBe(true)
    expect(folderReady(found)).toBe(true)
  })

  it("refuses no folder, an unknown one and one with a problem", () => {
    expect(folderReady({ folderOk: false, suggestions: [] })).toBe(false)
    expect(folderReady({ ...found, folder: "/elsewhere/ro" })).toBe(false)
    expect(folderReady({ ...found, folderProblem: "data.grf is encrypted" })).toBe(false)
  })
})
