// Tests for what the window says about a start's error.log (src/shared/report.ts): the notice's wording and where
// players report a problem.
import { describe, expect, it } from "vitest"
import { countsAsWarning, issueUrl, reportIssueUrl, warningLabel } from "../src/shared/report"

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

  it("opens the bug form with the title and the log filled in", () => {
    const url = new URL(reportIssueUrl({ text: "Bifrost v0.11.1\nFAILED at 10:00:00:\n  docker exited\n", failed: true }, "0.11.1"))
    expect(`${url.origin}${url.pathname}`).toBe(issueUrl)
    expect(url.searchParams.get("template")).toBe("bug_report.yml")
    expect(url.searchParams.get("title")).toBe("Bifrost v0.11.1: the start failed")
    expect(url.searchParams.get("errorlog")).toBe("```text\nBifrost v0.11.1\nFAILED at 10:00:00:\n  docker exited\n```")
    expect(new URL(reportIssueUrl({ text: "WARNING", failed: false }, "0.11.1")).searchParams.get("title")).toBe("Bifrost v0.11.1: it started with warnings")
  })

  it("leaves a log too long for the address to the clipboard", () => {
    const url = new URL(reportIssueUrl({ text: "x".repeat(20000), failed: true }, "0.11.1"))
    expect(url.searchParams.has("errorlog")).toBe(false)
    expect(url.href.length).toBeLessThan(500)
  })
})
