// Which of the four stages a player is at (Docker, game folder, start, play), as a compact horizontal stepper.
import { Check } from "lucide-react"
import type { Phase } from "../../../shared/api"
import { cn } from "@/lib/utils"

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
    <nav aria-label="Setup steps" className="flex items-center gap-2">
      {stages.map((label, index) => {
        const done = index < current
        const active = index === current
        return (
          <div key={label} className={cn("flex items-center gap-2", index < stages.length - 1 && "flex-1")}>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full border text-xs font-medium transition-colors",
                  done && "border-primary bg-primary text-primary-foreground",
                  active && "border-primary text-primary",
                  !done && !active && "border-border text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn(
                  "text-xs font-medium sm:text-sm",
                  active ? "text-foreground" : done ? "text-muted-foreground" : "text-muted-foreground/70",
                )}
              >
                {label}
              </span>
            </div>
            {index < stages.length - 1 && (
              <div className={cn("h-px flex-1", done ? "bg-primary/60" : "bg-border")} />
            )}
          </div>
        )
      })}
    </nav>
  )
}
