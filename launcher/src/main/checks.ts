// What the window says about the Docker checklist over time. A row that passes by itself given time (Docker
// Desktop starting) gets a plainer next step once it has waited too long, since a Docker Desktop that never
// finishes starting is usually stuck on a message in its own window or needs a restart.
import type { CheckRow } from "../shared/api"

export const patienceMs = 3 * 60_000

export function withPatience(rows: CheckRow[], waitingSince: number | undefined, now = Date.now()): CheckRow[] {
  if (waitingSince === undefined || now - waitingSince < patienceMs) return rows
  const minutes = Math.floor((now - waitingSince) / 60_000)
  return rows.map(row =>
    row.waiting
      ? {
          ...row,
          problem: `Docker Desktop has been starting for ${minutes} minutes. Open its window: if it shows a message or an error, follow it, or use its Troubleshoot menu's Restart. If that does not help, restart the computer and open Bifrost again.`,
        }
      : row,
  )
}
