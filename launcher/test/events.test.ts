// Tests for how the host's events change the window (src/main/events.ts): steps, progress, links, failures
// and stops, fed in the order server/host-session.mjs sends them.
import { describe, expect, it } from "vitest"
import { applyEvent, freshSteps, startingState, type HostEvent } from "../src/main/events"
import type { LauncherState } from "../src/shared/api"

const start = (): LauncherState => ({ phase: "starting", steps: freshSteps(), share: "off", playIn: "app", problems: [], checklist: [], warnings: 0 } as unknown as LauncherState)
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

  it("turns the Share switch off, and keeps running, when the link it asked for does not come", () => {
    // The switch asked for a Cloudflare link; the host says it is making one, then that Cloudflare refused.
    const asked = { ...feed([links]), share: "cloudflare" as const }
    const making = applyEvent(asked, { ...links, share: "cloudflare" } as HostEvent)
    expect(making.share).toBe("cloudflare")
    const reason = "Cloudflare did not make a link, so sharing is off. Try again in a few minutes, or use Same Wi-Fi."
    const refused = applyEvent(making, { ...links, shareError: reason } as HostEvent)
    expect(refused.phase).toBe("running")
    expect(refused.share).toBe("off")
    expect(refused.links?.shareError).toBe(reason)
    // The next links, as when the switch is turned on again, no longer carry the reason.
    expect(applyEvent({ ...refused, share: "cloudflare" }, { ...links, share: "cloudflare" } as HostEvent).links?.shareError).toBeUndefined()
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

describe("the start's error.log", () => {
  const report: HostEvent = { type: "report", file: "C:\\Bifrost\\.bifrost\\error.log", text: "Bifrost v0.11.1\nwarn: item 501 has no English text", failed: false }

  it("keeps the latest report, which comes again each time the log grows", () => {
    let state = feed([{ type: "step", number: 4, total: 5, text: "" }, report])
    expect(state.report).toEqual({ file: "C:\\Bifrost\\.bifrost\\error.log", text: "Bifrost v0.11.1\nwarn: item 501 has no English text", failed: false })
    state = applyEvent(state, { ...report, text: "more", failed: true } as HostEvent)
    expect(state.report?.text).toBe("more")
    expect(state.report?.failed).toBe(true)
  })

  it("counts the warn and error lines, which error.log keeps, and no others", () => {
    const state = feed([
      { type: "log", level: "log", text: "  Ragnarok Online folder: D:\\RO" },
      { type: "log", level: "warn", text: "Item 501 has no English text." },
      { type: "log", level: "warn", text: "Quest 8129 has no English text." },
      { type: "log", level: "error", text: "The tunnel stopped." },
    ])
    expect(state.warnings).toBe(3)
    expect(state.error).toBe("The tunnel stopped.")
    expect(state.phase).toBe("starting")
  })

  it("is forgotten when a new start begins, with the count", () => {
    const before = feed([{ type: "log", level: "warn", text: "x" }, report, { type: "problems", problems: ["Docker is not running."] }])
    const fresh = startingState(before)
    expect(fresh.report).toBeUndefined()
    expect(fresh.warnings).toBe(0)
    expect(fresh.problems).toEqual([])
    expect(fresh.phase).toBe("starting")
    expect(statuses(fresh)).toBe("ppppp")
  })
})
