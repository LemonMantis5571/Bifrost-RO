// How the host's events (server/host-session.mjs) change what the window shows: which of the five steps is done,
// running or failed, how far a download is, the links, and what stopped the start. Kept apart from Electron so
// the tests can feed it events.
import type { LauncherState, Links, Step } from "../shared/api"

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
  | { type: "links"; local: string; friends?: string; friendsNote?: string; admin: string; share?: string; port: number; notes: (string | { qr: string })[] }
  | { type: "update"; newer: boolean; label: string }
  | { type: "stopped"; code?: number }
  | { type: "failed"; message: string }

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
    port: event.port,
    notes: event.notes.filter((note): note is string => typeof note === "string"),
    qr,
  }
}

/**
 * The state after an event. Links that arrive while starting mean the host is running; a stop while running is
 * the end of it, and one with a failure code is a failure the window explains.
 */
export function applyEvent(state: LauncherState, event: HostEvent, qr?: string): LauncherState {
  switch (event.type) {
    case "step":
      return { ...state, phase: "starting", steps: markSteps(state.steps, event.number), progress: undefined, problems: [], error: undefined }
    case "log":
      // The last thing that went wrong, said in the host's own words, for the window to show if the host stops.
      return event.level === "error" && event.text.trim() ? { ...state, error: event.text.trim() } : state
    case "progress":
      return { ...state, progress: { task: event.task, fraction: event.fraction, text: event.text } }
    case "problems":
      return { ...state, phase: "failed", problems: event.problems, steps: markSteps(state.steps, activeStep(state.steps) || 1, true), progress: undefined }
    case "failed":
      return { ...state, phase: "failed", error: event.message, steps: markSteps(state.steps, activeStep(state.steps) || 1, true), progress: undefined }
    case "links":
      return { ...state, phase: "running", links: linksFrom(event, qr), steps: state.steps.map(step => ({ ...step, status: "done" })), progress: undefined }
    case "stopped":
      if (event.code) {
        return { ...state, phase: "failed", error: state.error ?? "Bifrost stopped unexpectedly. The log says why.", links: undefined, progress: undefined }
      }
      return { ...state, phase: state.phase === "failed" ? "failed" : "stopped", links: undefined, progress: undefined }
    default:
      return state
  }
}
