// Which of the four stages a player is at (Docker, game folder, start, play), as a line above the screen.
import type { Phase } from "../../../shared/api"

const stages = ["Docker", "Game folder", "Start", "Play"]

export function stageOf(phase: Phase): number {
  if (phase === "preparing" || phase === "checking") return 0
  if (phase === "folder") return 1
  if (phase === "starting" || phase === "failed") return 2
  return 3
}

export function StageLabel({ phase }: { phase: Phase }) {
  const current = stageOf(phase)
  return (
    <p className="text-sm text-muted-foreground">
      Step {current + 1} of {stages.length} · {stages[current]}
    </p>
  )
}
