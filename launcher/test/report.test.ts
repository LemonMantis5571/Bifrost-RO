// Tests for what the window says about a start's error.log (src/shared/report.ts): the notice's wording and where
// players report a problem.
import { describe, expect, it } from "vitest"
import { countsAsWarning, issueUrl, warningLabel } from "../src/shared/report"

describe("the error.log notice", () => {
  it("says how many warnings, in plain English", () => {
    expect(warningLabel(1)).toBe("Started with 1 warning")
    expect(warningLabel(4)).toBe("Started with 4 warnings")
    expect(warningLabel(0)).toBe("Started with warnings")
  })

  it("counts the levels error.log keeps", () => {
    expect(["log", "warn", "error", "info"].filter(countsAsWarning)).toEqual(["warn", "error"])
  })

  it("sends players to a new issue on Bifrost's GitHub page", () => {
    expect(issueUrl).toBe("https://github.com/LemonMantis5571/Bifrost-RO/issues/new")
  })
})
