// Bifrost's error log, .bifrost/error.log: one file a player can send the developer when a start goes wrong. It is
// written afresh at each start and keeps what a bug report needs: Bifrost's version, the system, each step reached,
// every warning, error and problem, a failed start's error, and the last lines of output before them. Invite links
// and tokens are hidden, since the file is meant to be shared. startHost (host-session.mjs) feeds it its events, so
// npm start and the desktop app keep the same log; the app shows it with buttons to copy or open it.
import { mkdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describeProblems } from "./launcher.mjs"

export const errorLogPath = root => path.join(root, ".bifrost", "error.log")
export const reportUrl = "https://github.com/LemonMantis5571/Bifrost-RO/issues/new?template=bug_report.yml"

// How many lines of output before a problem the log keeps, so it says what was happening.
const contextLines = 40

/**
 * Hides what lets someone join or administer a host: invite links, tokens and keys, which are 32 or more hex
 * digits. Image digests (sha256:...) are kept, since they say which game server image ran.
 */
export function redact(text) {
  return String(text)
    .replace(/#invite=[^\s"')]+/g, "#invite=(hidden)")
    .replace(/([?&#](?:token|key|admin)=)[^\s&"')]+/gi, "$1(hidden)")
    .replace(/(?<!sha256:)\b[0-9a-f]{32,}\b/gi, "(hidden)")
}

/**
 * The log of one start. `record(event)` takes startHost's events (host-session.mjs lists them) and `fail(error)` the
 * error a start failed with. Whenever it gains an entry it rewrites the file and calls onReport({ file, text,
 * failed }), where `failed` says the start stopped or failed rather than only warned. Writing never throws: a log
 * that cannot be written must not stop a start.
 */
export function createErrorLog({ root, version, now = () => new Date(), write = writeFileSync, onReport = (..._) => {} }) {
  const file = errorLogPath(root)
  const started = now()
  const recent = []
  const steps = []
  const entries = []
  let failed = false
  const clock = () => now().toISOString().slice(11, 19)
  const remember = text => {
    for (const line of redact(text).split(/\r?\n/)) {
      if (!line.trim()) continue
      recent.push(line)
      if (recent.length > contextLines) recent.shift()
    }
  }
  const render = () => [
    "Bifrost error log. If something went wrong, send this whole file with your bug report:",
    reportUrl,
    "Invite links and tokens in it are hidden.",
    "",
    `Bifrost v${version}`,
    `Start: ${started.toISOString()}`,
    `System: ${os.type()} ${os.release()}, ${process.platform} ${process.arch}`,
    `Node ${process.versions.node}${process.versions.electron ? `, Electron ${process.versions.electron}` : ""}`,
    `Steps reached: ${steps.length ? steps.join(", ") : "none"}`,
    "",
    ...(entries.length ? entries : ["No problems so far."]),
    ...(entries.length && recent.length ? ["", `The last ${recent.length} lines of output:`, ...recent.map(line => `  ${line}`)] : []),
    "",
  ].join("\n")
  const save = () => {
    const text = render()
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      write(file, text)
    } catch {
      // The start matters more than its log.
    }
    if (entries.length) onReport({ file, text, failed })
  }
  const add = (label, text) => {
    entries.push(`${label} at ${clock()}:`, ...redact(text).trim().split(/\r?\n/).map(line => (line.trim() ? `  ${line}` : "")), "")
    save()
  }
  save()
  return {
    file,
    record(event) {
      switch (event.type) {
        case "step":
          // Written at once, so a start that hangs still leaves a log that says how far it got.
          steps.push(`${event.number}/${event.total}`)
          remember(`[${event.number}/${event.total}] ${event.text}`)
          save()
          break
        case "log":
          remember(event.text)
          if (event.level === "error") failed = true
          // `detail` is for the developer only: the terminal and the app show `text`, the log keeps both.
          if (event.level === "warn" || event.level === "error") {
            add(event.level === "error" ? "ERROR" : "WARNING", [event.text, event.detail].filter(Boolean).join("\n"))
          }
          break
        case "problems":
          failed = true
          add("PROBLEM", describeProblems(event.problems))
          break
        case "stopped":
          if (event.code) {
            failed = true
            add("STOPPED", `Bifrost stopped with status ${event.code}.`)
          }
          break
        default:
      }
    },
    fail(error) {
      failed = true
      add("FAILED", error?.stack ?? String(error))
    },
  }
}
