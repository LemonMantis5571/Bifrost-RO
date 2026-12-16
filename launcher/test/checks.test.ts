// Tests for the Docker checklist's patience (src/main/checks.ts): a waiting row keeps its words for a while,
// then gets plainer advice.
import { describe, expect, it } from "vitest"
import { patienceMs, withPatience } from "../src/main/checks"
import type { CheckRow } from "../src/shared/api"

const rows: CheckRow[] = [
  { id: "installed", ok: true, label: "Docker Desktop is installed" },
  { id: "running", ok: false, label: "Docker is running", problem: "Docker Desktop is starting.", waiting: true },
]

describe("withPatience", () => {
  it("leaves the rows alone while nothing waits or the wait is short", () => {
    expect(withPatience(rows, undefined, 10 * patienceMs)).toBe(rows)
    expect(withPatience(rows, 1000, 1000 + patienceMs - 1)).toBe(rows)
  })

  it("tells a long wait what to do, on the waiting row only", () => {
    const later = withPatience(rows, 0, 4 * 60_000)
    expect(later[0]).toEqual(rows[0])
    expect(later[1].problem).toMatch(/starting for 4 minutes/)
    expect(later[1].problem).toMatch(/Restart/)
    expect(later[1].waiting).toBe(true)
  })
})
