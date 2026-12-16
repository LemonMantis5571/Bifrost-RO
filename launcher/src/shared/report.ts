// What the window says about a start's error.log (server/error-log.mjs, which the host writes at every start): where
// players report it, which log lines count as warnings, and the quiet notice for a start that only gathered some.
export const issueUrl = "https://github.com/LemonMantis5571/Bifrost-RO/issues/new"

// The levels error.log keeps every line of (host-session's log events).
export const countsAsWarning = (level: string) => level === "warn" || level === "error"

export const warningLabel = (count: number) => (count > 0 ? `Started with ${count} warning${count === 1 ? "" : "s"}` : "Started with warnings")
