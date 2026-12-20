// The first screen: the Docker checklist (server/docker-doctor.mjs), each problem in plain words with the button
// that fixes it. When another Bifrost is already running, the player can open that game directly or stop it cleanly.
import { CircleAlert, CircleCheck, LoaderCircle, Play, RefreshCw, Settings2, Square } from "lucide-react"
import type { CheckRow, Fix, LauncherState } from "../../../shared/api"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { act } from "@/lib/act"

const fixLabels: Record<Fix, string> = {
  download: "Download Docker Desktop",
  "open-docker": "Open Docker Desktop",
  "install-wsl": "Install WSL",
  "update-wsl": "Update WSL",
  "linux-containers": "Switch to Linux containers",
  "virtualization-help": "How to turn it on",
  "stop-other-bifrost": "Stop other Bifrost",
}

function RowIcon({ row }: { row: CheckRow }) {
  if (row.ok) return <CircleCheck className="size-5 shrink-0" />
  if (row.waiting) return <LoaderCircle className="size-5 shrink-0 animate-spin text-muted-foreground" />
  return <CircleAlert className="size-5 shrink-0 text-destructive" />
}

export function Checklist({ state }: { state: LauncherState }) {
  const linux = state.platform === "linux"
  const stoppingOther = state.busyFix === "stop-other-bifrost"
  const otherRow = state.checklist.find(row => row.id === "other-bifrost" && !row.ok)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Prepare your computer</CardTitle>
        <CardDescription>
          Bifrost's game server runs in {linux ? "Docker" : "Docker Desktop, a free program"}. Bifrost moves on by itself once every check is green.
        </CardDescription>
        <CardAction>
          <Button size="sm" variant="outline" onClick={() => act({ type: "recheck" })} disabled={state.checking || stoppingOther}>
            <RefreshCw className={cn(state.checking && "animate-spin")} /> Check again
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        {state.checklist.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" /> Checking this computer
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {state.checklist.map(row => (
              <li key={row.id} className="flex flex-col gap-3 p-4">
                <div className="flex items-start gap-3">
                  <RowIcon row={row} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm leading-5 font-medium">{row.label}</p>
                    {!row.ok && row.problem && <p className="selectable text-sm text-muted-foreground">{row.problem}</p>}
                  </div>
                  {!row.ok && row.fix && row.fix !== "stop-other-bifrost" && (
                    <Button size="sm" onClick={() => act({ type: "fix", fix: row.fix! })}>
                      {row.fix === "download" && linux ? "How to install Docker" : fixLabels[row.fix]}
                    </Button>
                  )}
                </div>
                {!row.ok && row.fix === "stop-other-bifrost" && (
                  <div className="flex flex-wrap items-center gap-2 pl-8">
                    {row.gameUrl && (
                      <Button size="sm" onClick={() => act({ type: "open-other-game", url: row.gameUrl! })}>
                        <Play /> Play running game
                      </Button>
                    )}
                    <StopOtherButton folder={row.folder} busy={stoppingOther} />
                    {row.adminUrl && (
                      <Button size="sm" variant="ghost" onClick={() => act({ type: "open-other-admin", url: row.adminUrl! })}>
                        <Settings2 /> Admin page
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <CardFooter className="justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
        <span>
          {otherRow
            ? "Tip: play the running game right away, or stop it cleanly to launch from here."
            : "Next: choose your Ragnarok Online folder, start the server, and play."}
        </span>
        <span className="shrink-0">
          {stoppingOther ? "Stopping server…" : state.checking ? "Checking…" : "Auto-checks every 4s"}
        </span>
      </CardFooter>
    </Card>
  )
}

function StopOtherButton({ folder, busy }: { folder?: string; busy: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={busy}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Square />}
          {busy ? "Stopping…" : "Stop current Bifrost"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop the running Bifrost?</AlertDialogTitle>
          <AlertDialogDescription>
            {folder
              ? `This stops the game server running from ${folder}. Characters are saved before stopping, and anyone currently playing will be signed out.`
              : "This stops the other running game server. Characters are saved before stopping, and anyone currently playing will be signed out."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => act({ type: "fix", fix: "stop-other-bifrost" })}>
            Stop Bifrost
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
