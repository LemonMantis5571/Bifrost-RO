// Tests for how the host's events change the window (src/main/events.ts): steps, progress, links, failures
// and stops, fed in the order server/host-session.mjs sends them.
import { describe, expect, it } from "vitest"
import { applyEvent, freshSteps, type HostEvent } from "../src/main/events"
import type { LauncherState } from "../src/shared/api"

const start = (): LauncherState => ({ phase: "starting", steps: freshSteps(), share: "off", playIn: "app", problems: [], checklist: [] } as unknown as LauncherState)
const feed = (events: HostEvent[], state = start()) => events.reduce((current, event) => applyEvent(current, event), state)
const statuses = (state: LauncherState) => state.steps.map(step => step.status[0]).join("")

const links: HostEvent = { type: "links", local: "http://127.0.0.1:8099/#t", admin: "http://127.0.0.1:8100/#a", port: 8099, notes: ["Friends can join over the same network.", { qr: "http://192.168.1.2:8099/#t" }] }

describe("applyEvent", () => {
  it("marks the steps before the current one done", () => {
    const state = feed([{ type: "step", number: 1, total: 5, text: "" }, { type: "step", number: 3, total: 5, text: "" }])
    expect(statuses(state)).toBe("ddapp")
    expect(state.phase).toBe("starting")
  })

  it("shows a download's progress until the next step", () => {
    let state = feed([{ type: "step", number: 3, total: 5, text: "" }, { type: "progress", task: "images", fraction: 0.4 }])
    expect(state.progress).toEqual({ task: "images", fraction: 0.4, text: undefined })
    state = applyEvent(state, { type: "step", number: 4, total: 5, text: "" })
    expect(state.progress).toBeUndefined()
  })

  it("is running once the links arrive, keeping text notes and leaving the QR code to the window", () => {
    const state = feed([{ type: "step", number: 5, total: 5, text: "" }, links])
    expect(state.phase).toBe("running")
    expect(statuses(state)).toBe("ddddd")
    expect(state.links?.notes).toEqual(["Friends can join over the same network."])
    expect(applyEvent(start(), links, "<svg/>").links?.qr).toBe("<svg/>")
  })

  it("fails the current step with the host's problems", () => {
    const state = feed([{ type: "step", number: 1, total: 5, text: "" }, { type: "problems", problems: ["Docker is not running."] }])
    expect(state.phase).toBe("failed")
    expect(statuses(state)).toBe("fpppp")
    expect(state.problems).toEqual(["Docker is not running."])
  })

  it("explains a start that threw, with the last error the host logged", () => {
    const state = feed([
      { type: "step", number: 4, total: 5, text: "" },
      { type: "log", level: "error", text: "  The game folder has no data.grf.  " },
      { type: "stopped", code: 1 },
    ])
    expect(state.phase).toBe("failed")
    expect(state.error).toBe("The game folder has no data.grf.")
    expect(feed([{ type: "failed", message: "boom" }]).error).toBe("boom")
    expect(statuses(feed([{ type: "step", number: 4, total: 5, text: "" }, { type: "failed", message: "boom" }]))).toBe("dddfp")
  })

  it("stops plainly after a clean stop, and drops the links", () => {
    const state = feed([links, { type: "stopped", code: 0 }])
    expect(state.phase).toBe("stopped")
    expect(state.links).toBeUndefined()
    expect(feed([{ type: "stopped" }], { ...start(), phase: "running" }).error).toBeUndefined()
  })
})
