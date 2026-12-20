// The in-between screens: something is being done, Bifrost has stopped, or it could not start, with what to do and
// the start's error.log to send the developer.
import { CircleAlert, FolderOpen, LoaderCircle, Play, Power, RefreshCw, ScrollText } from "lucide-react"
import type { LauncherState } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorReportCard } from "@/components/error-report"
import { OptionsCard } from "@/components/options-card"
import { act } from "@/lib/act"

export function Busy({ title, text }: { title: string; text: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LoaderCircle className="size-4 animate-spin" /> {title}
        </CardTitle>
        <CardDescription>{text}</CardDescription>
      </CardHeader>
    </Card>
  )
}

export function Stopped({ state, openLogs }: { state: LauncherState; openLogs: () => void }) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Bifrost has stopped</CardTitle>
          <CardDescription>Nobody can play until you start it again. The game server keeps every character.</CardDescription>
        </CardHeader>
        <CardFooter className="flex-wrap gap-2">
          <Button onClick={() => act({ type: "start" })}>
            <Play /> Start again
          </Button>
          <Button variant="outline" onClick={() => act({ type: "choose-folder" })}>
            <FolderOpen /> Game folder
          </Button>
          <Button variant="outline" onClick={openLogs}>
            <ScrollText /> Logs
          </Button>
          <Button variant="outline" onClick={() => act({ type: "quit" })}>
            <Power /> Quit
          </Button>
        </CardFooter>
      </Card>
      <OptionsCard state={state} />
    </>
  )
}

export function Failed({ state, openLogs }: { state: LauncherState; openLogs: () => void }) {
  const messages = state.problems.length ? state.problems : [state.error ?? "Something went wrong. The logs say what."]
  // A folder that moved or went away reads "<folder> does not exist or cannot be read" (server/launcher.mjs).
  const folderTrouble = state.problems.some(problem => /Ragnarok|data\.grf|folder|does not exist|cannot be read/i.test(problem))
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Bifrost could not start</CardTitle>
          <CardDescription>Here is what stopped it.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {messages.map((message, index) => (
            <Alert key={`${index}:${message}`} variant="destructive">
              <CircleAlert />
              <AlertTitle>What happened</AlertTitle>
              <AlertDescription className="selectable whitespace-pre-line">{message.trim()}</AlertDescription>
            </Alert>
          ))}
        </CardContent>
        <CardFooter className="flex-wrap gap-2">
          <Button onClick={() => act({ type: state.steps.some(step => step.status !== "pending") ? "start" : "recheck" })}>
            <RefreshCw /> Try again
          </Button>
          {folderTrouble && (
            <Button variant="outline" onClick={() => act({ type: "choose-folder" })}>
              <FolderOpen /> Choose another folder
            </Button>
          )}
          <Button variant="ghost" onClick={openLogs}>
            <ScrollText /> Logs
          </Button>
        </CardFooter>
      </Card>
      {state.report && <ErrorReportCard report={state.report} />}
    </>
  )
}
