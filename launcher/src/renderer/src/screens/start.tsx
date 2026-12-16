// The third screen: Bifrost's five steps as they run (server/host-session.mjs), with a bar for the long ones:
// downloading the game server and the bridge the first time, building, and waiting for the game server. Stop ends
// the start where it is, a download included.
import { Circle, CircleAlert, CircleCheck, LoaderCircle, ScrollText, Square } from "lucide-react"
import type { LauncherState, Progress as ProgressState, Step } from "../../../shared/api"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { act } from "@/lib/act"
import { cn } from "@/lib/utils"

function StepIcon({ step }: { step: Step }) {
  if (step.status === "done") return <CircleCheck className="size-5 shrink-0" />
  if (step.status === "active") return <LoaderCircle className="size-5 shrink-0 animate-spin" />
  if (step.status === "failed") return <CircleAlert className="size-5 shrink-0 text-destructive" />
  return <Circle className="size-5 shrink-0 text-muted-foreground" />
}

export function StartScreen({ state, openLogs }: { state: LauncherState; openLogs: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Starting Bifrost</CardTitle>
        <CardDescription>Usually under a minute. The first start downloads the game server, a few hundred MB.</CardDescription>
        <CardAction>
          <Button size="sm" variant="ghost" onClick={openLogs}>
            <ScrollText /> Logs
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {state.steps.map(step => (
            <li key={step.number} className="flex gap-3">
              <StepIcon step={step} />
              <div className="min-w-0 flex-1 space-y-2">
                <p className={cn("text-sm leading-5", step.status === "pending" ? "text-muted-foreground" : "font-medium")}>{step.text}</p>
                {step.status === "active" && state.progress && <StepProgress progress={state.progress} />}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
      <CardFooter>
        <Button variant="outline" onClick={() => act({ type: "stop" })}>
          <Square /> Stop
        </Button>
      </CardFooter>
    </Card>
  )
}

function StepProgress({ progress }: { progress: ProgressState }) {
  const known = typeof progress.fraction === "number"
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{progress.text}</span>
        {known && <span className="tabular-nums">{Math.round(progress.fraction! * 100)}%</span>}
      </div>
      {known ? (
        <Progress value={progress.fraction! * 100} />
      ) : (
        // The look of shadcn's Progress, with a third of the bar sliding across while the length is not known.
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-primary/20">
          <div className="absolute inset-y-0 w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-primary" />
        </div>
      )}
    </div>
  )
}
