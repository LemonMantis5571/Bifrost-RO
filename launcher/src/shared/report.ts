// What the window says about a start's error.log (server/error-log.mjs, which the host writes at every start): where
// players report it, which log lines count as warnings, and the quiet notice for a start that only gathered some.
import type { ErrorReport } from "./api"

export const issueUrl = "https://github.com/LemonMantis5571/Bifrost-RO/issues/new"

// GitHub fills an issue form's fields from the address, by each field's id (.github/ISSUE_TEMPLATE/bug_report.yml).
// An address much past 8 KB is refused, so a longer log is left to the clipboard, which Report on GitHub fills too.
const longestPrefill = 6000

/** The bug form with its title and, when it fits in the address, the error.log already filled in. */
export function reportIssueUrl(report: Pick<ErrorReport, "text" | "failed">, version: string): string {
  const params = new URLSearchParams({ template: "bug_report.yml", title: `Bifrost v${version}: ${report.failed ? "the start failed" : "it started with warnings"}` })
  // The field has no `render`, so it can take an attached file; the log goes in a code block of its own.
  const log = `\`\`\`text\n${report.text.trim()}\n\`\`\``
  if (encodeURIComponent(log).length <= longestPrefill) params.set("errorlog", log)
  return `${issueUrl}?${params}`
}

// The levels error.log keeps every line of (host-session's log events).
export const countsAsWarning = (level: string) => level === "warn" || level === "error"

export const warningLabel = (count: number) => (count > 0 ? `Started with ${count} warning${count === 1 ? "" : "s"}` : "Started with warnings")
