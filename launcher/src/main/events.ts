// How the host's events (server/host-session.mjs) change what the window shows: which of the five steps is done,
// running or failed, how far a download is, the links, and what stopped the start. Kept apart from Electron so
// the tests can feed it events.
import type { LauncherState, Links, Step } from "../shared/api"
import { countsAsWarning } from "../shared/report"

export const stepTitles = [
  "Checking this computer",
  "Starting Docker",
  "Starting the game server",
  "Reading the game files and preparing the English text",
  "Opening the doors",
]

export const freshSteps = (): Step[] => stepTitles.map((text, index) => ({ number: index + 1, text, status: "pending" }))

// The host's events, as the worker passes them on. `failed` is the worker's own, for a start that threw.
export type HostEvent =
  | { type: "step"; number: number; total: number; text: string }
  | { type: "log"; level: string; text: string }
  | { type: "progress"; task: string; fraction?: number; text?: string }
  | { type: "problems"; problems: string[] }
  | { type: "links"; local: string; friends?: string; friendsNote?: string; admin: string; share?: string; shareError?: string; port: number; notes: (string | { qr: string })[] }
  | { type: "update"; newer: boolean; label: string }
  | { type: "stopped"; code?: number }
  | { type: "failed"; message: string }
  | { type: "report"; file: string; text: string; failed: boolean }

const markSteps = (steps: Step[], active: number, failed = false): Step[] =>
  steps.map(step => ({
    ...step,
    status: step.number < active ? "done" : step.number === active ? (failed ? "failed" : "active") : "pending",
  }))

const activeStep = (steps: Step[]) => steps.find(step => step.status === "active")?.number ?? 0

// The links as the window shows them: notes are text, and a QR code is drawn from the Friends link instead.
export function linksFrom(event: Extract<HostEvent, { type: "links" }>, qr?: string): Links {
  return {
    local: event.local,
    friends: event.friends,
    admin: event.admin,
    share: event.share,
    shareError: event.shareError,
    port: event.port,
    notes: event.notes.filter((note): note is string => typeof note === "string"),
    qr,
  }
}

// The state a new start begins from: no steps done, and nothing left of the last start's links, failure or report.
export const startingState = (state: LauncherState): LauncherState => ({
  ...state,
  phase: "starting",
  steps: freshSteps(),
  problems: [],
  error: undefined,
  links: undefined,
  progress: undefined,
  runningOptions: undefined,
  report: undefined,
  warnings: 0,
})

/**
 * The state after an event. Links that arrive while starting mean the host is running; a stop while running is
 * the end of it, and one with a failure code is a failure the window explains.
 */
export function applyEvent(state: LauncherState, event: HostEvent, qr?: string): LauncherState {
  switch (event.type) {
    case "step":
      return { ...state, phase: "starting", steps: markSteps(state.steps, event.number), progress: undefined, problems: [], error: undefined }
    case "log": {
      // Every warn and error line goes into error.log too; the count is what the window's notice says.
      const counted = countsAsWarning(event.level) ? { ...state, warnings: state.warnings + 1 } : state
      // The last thing that went wrong, said in the host's own words, for the window to show if the host stops.
      return event.level === "error" && event.text.trim() ? { ...counted, error: event.text.trim() } : counted
    }
    case "report":
      return { ...state, report: { file: event.file, text: event.text, failed: event.failed } }
    case "progress":
      return { ...state, progress: { task: event.task, fraction: event.fraction, text: event.text } }
    case "problems":
      return { ...state, phase: "failed", problems: event.problems, steps: markSteps(state.steps, activeStep(state.steps) || 1, true), progress: undefined }
    case "failed":
      return { ...state, phase: "failed", error: event.message, steps: markSteps(state.steps, activeStep(state.steps) || 1, true), progress: undefined }
    case "links": {
      const running: LauncherState = { ...state, phase: "running", links: linksFrom(event, qr), steps: state.steps.map(step => ({ ...step, status: "done" })), progress: undefined }
      // Sharing turned itself off (a Cloudflare link the switch asked for did not come): the switch follows, or the
      // window would wait for that link forever.
      return event.shareError ? { ...running, share: "off" } : running
    }
    case "stopped":
      if (event.code) {
        return { ...state, phase: "failed", error: state.error ?? "Bifrost stopped unexpectedly. The log says why.", links: undefined, progress: undefined }
      }
      return { ...state, phase: state.phase === "failed" ? "failed" : "stopped", links: undefined, progress: undefined }
    default:
      return state
  }
}
