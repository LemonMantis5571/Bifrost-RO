// The window: a header with the version, any update and the logs, then the screen for the stage the main process
// says Bifrost is in. Every button sends an action to the main process; the screens only draw the state it sends.
import { useEffect, useState } from "react"
import { CircleAlert, Download, RefreshCw, ScrollText } from "lucide-react"
import type { LauncherState } from "../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorBoundary } from "@/components/error-boundary"
import { LogsDialog } from "@/components/logs-dialog"
import { StageLabel } from "@/components/stages"
import { Checklist } from "@/screens/checklist"
import { FolderScreen } from "@/screens/folder"
import { LinksScreen } from "@/screens/links"
import { Busy, Failed, Stopped } from "@/screens/status"
import { StartScreen } from "@/screens/start"
import { act } from "@/lib/act"

export function App() {
  const [state, setState] = useState<LauncherState>()
  const [loadError, setLoadError] = useState<string>()
  const [logsOpen, setLogsOpen] = useState(false)

  useEffect(() => {
    let alive = true
    window.bifrost.state()
      .then(next => { if (alive) setState(next) })
      .catch(error => { if (alive) setLoadError(error instanceof Error ? error.message : String(error)) })
    const unsubscribe = window.bifrost.onState(next => {
      if (!alive) return
      setLoadError(undefined)
      setState(next)
    })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle>Could not connect to Bifrost</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Startup error</AlertTitle>
              <AlertDescription className="selectable whitespace-pre-line">{loadError}</AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter>
            <Button onClick={() => location.reload()}>
              <RefreshCw /> Retry
            </Button>
          </CardFooter>
        </Card>
      </div>
    )
  }
  if (!state) return null
  return (
    <ErrorBoundary>
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-6">
        <span className="font-semibold">Bifrost</span>
        <Badge variant="secondary">v{state.version}</Badge>
        <div className="ml-auto flex items-center gap-2">
          {state.update?.state === "downloading" && (
            <Badge variant="outline">Downloading Bifrost {state.update.version}: {Math.round(state.update.percent ?? 0)}%</Badge>
          )}
          {/* macOS: the app cannot install an update until it is signed, so it offers the release page. */}
          {state.update?.state === "available" && state.update.url && (
            <Button size="sm" variant="outline" onClick={() => act({ type: "open-url", url: state.update!.url! })}>
              <Download /> Bifrost {state.update.version} is out: Download
            </Button>
          )}
          {state.update?.state === "ready" && (
            <Button size="sm" variant="outline" onClick={() => act({ type: "install-update" })}>
              <Download /> Restart to update to {state.update.version}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setLogsOpen(true)}>
            <ScrollText /> Logs
          </Button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-6 py-8">
          <StageLabel phase={state.phase} />
          <Screen state={state} openLogs={() => setLogsOpen(true)} />
        </div>
      </main>
      <LogsDialog open={logsOpen} onOpenChange={setLogsOpen} />
    </div>
    </ErrorBoundary>
  )
}

function Screen({ state, openLogs }: { state: LauncherState; openLogs: () => void }) {
  switch (state.phase) {
    case "preparing":
      return <Busy title="Getting Bifrost ready" text="Setting up Bifrost's files after installing or updating." />
    case "checking":
      return <Checklist state={state} />
    case "folder":
      return <FolderScreen state={state} />
    case "starting":
      return <StartScreen state={state} openLogs={openLogs} />
    case "running":
      return <LinksScreen state={state} openLogs={openLogs} />
    case "stopping":
      return <Busy title="Stopping Bifrost" text="Signing everyone out. The game server keeps every character." />
    case "stopped":
      return <Stopped state={state} openLogs={openLogs} />
    case "failed":
      return <Failed state={state} openLogs={openLogs} />
  }
}
