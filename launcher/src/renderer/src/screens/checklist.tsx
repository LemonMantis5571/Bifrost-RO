// The first screen: the Docker checklist (server/docker-doctor.mjs), each problem in plain words with the button
// that fixes it. The main process checks again every few seconds and moves on once every item is ready.
import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react"
import type { CheckRow, Fix, LauncherState } from "../../../shared/api"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { act } from "@/lib/act"

const fixLabels: Record<Fix, string> = {
  download: "Download Docker Desktop",
  "open-docker": "Open Docker Desktop",
  "install-wsl": "Install WSL",
  "update-wsl": "Update WSL",
  "linux-containers": "Switch to Linux containers",
  "virtualization-help": "How to turn it on",
}

function RowIcon({ row }: { row: CheckRow }) {
  if (row.ok) return <CircleCheck className="size-5 shrink-0" />
  if (row.waiting) return <LoaderCircle className="size-5 shrink-0 animate-spin text-muted-foreground" />
  return <CircleAlert className="size-5 shrink-0 text-destructive" />
}

export function Checklist({ state }: { state: LauncherState }) {
  const linux = state.platform === "linux"
  return (
    <Card>
      <CardHeader>
        <CardTitle>Docker</CardTitle>
        <CardDescription>
          Bifrost's game server runs in {linux ? "Docker" : "Docker Desktop, a free program"}. Bifrost goes on by itself once everything here is ready.
        </CardDescription>
        <CardAction>
          <Button size="sm" variant="outline" onClick={() => act({ type: "recheck" })} disabled={state.checking}>
            <RefreshCw className={cn(state.checking && "animate-spin")} /> Check again
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {state.checklist.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Checking this computer
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {state.checklist.map(row => (
              <li key={row.id} className="flex items-start gap-3 p-4">
                <RowIcon row={row} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm leading-5 font-medium">{row.label}</p>
                  {!row.ok && row.problem && <p className="text-sm text-muted-foreground">{row.problem}</p>}
                </div>
                {!row.ok && row.fix && (
                  <Button size="sm" onClick={() => act({ type: "fix", fix: row.fix! })}>
                    {row.fix === "download" && linux ? "How to install Docker" : fixLabels[row.fix]}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
