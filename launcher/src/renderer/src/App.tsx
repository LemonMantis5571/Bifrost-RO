// The window: a sleek sidebar control center with live status, color-coded navigation across Server,
// Players (Accounts, Characters, Guilds & Parties), Admin & Database, and Logs.
import { useEffect, useState } from "react"
import {
  Bot,
  CircleAlert,
  Crown,
  Download,
  LayoutDashboard,
  Play,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Swords,
  Users,
} from "lucide-react"
import type { LauncherState, Phase } from "../../shared/api"
import { folderReady } from "../../shared/options"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorBoundary } from "@/components/error-boundary"
import { StageLabel } from "@/components/stages"
import { AccountsView } from "@/screens/accounts"
import { AdminPanelView } from "@/screens/admin-panel"
import { CharactersView } from "@/screens/characters"
import { Checklist } from "@/screens/checklist"
import { FolderScreen } from "@/screens/folder"
import { LinksScreen } from "@/screens/links"
import { LogsView } from "@/screens/logs-view"
import { NpcsBotsView } from "@/screens/npcs-bots"
import { ServerRatesView } from "@/screens/server-rates"
import { SocialView } from "@/screens/social"
import { Busy, Failed, Stopped } from "@/screens/status"
import { StartScreen } from "@/screens/start"
import { cn } from "@/lib/utils"
import { act } from "@/lib/act"

type NavTab = "overview" | "rates" | "npcs" | "accounts" | "characters" | "social" | "admin" | "logs"

const navGroups: Array<{ title: string; items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard; tint: string }> }> = [
  {
    title: "Server",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard, tint: "text-amber-400" },
      { id: "rates", label: "Server & Rates", icon: SlidersHorizontal, tint: "text-sky-400" },
      { id: "npcs", label: "NPCs & Bots", icon: Bot, tint: "text-emerald-400" },
    ],
  },
  {
    title: "Players",
    items: [
      { id: "accounts", label: "Accounts", icon: Users, tint: "text-violet-400" },
      { id: "characters", label: "Characters", icon: Swords, tint: "text-amber-400" },
      { id: "social", label: "Guilds & Parties", icon: Crown, tint: "text-rose-400" },
    ],
  },
  {
    title: "Tools",
    items: [
      { id: "admin", label: "Admin & Backup", icon: ShieldCheck, tint: "text-cyan-400" },
      { id: "logs", label: "Logs", icon: ScrollText, tint: "text-slate-400" },
    ],
  },
]

function statusMeta(phase: Phase): { label: string; dot: string } {
  switch (phase) {
    case "running":
      return { label: "Running", dot: "bg-emerald-500" }
    case "starting":
    case "stopping":
    case "preparing":
      return { label: phase === "stopping" ? "Stopping" : "Starting", dot: "bg-amber-500 animate-pulse" }
    case "failed":
      return { label: "Error", dot: "bg-destructive" }
    case "stopped":
      return { label: "Stopped", dot: "bg-muted-foreground" }
    case "checking":
      return { label: "Setup", dot: "bg-sky-500" }
    case "folder":
      return { label: "Ready", dot: "bg-sky-500" }
  }
}

export function App() {
  const [state, setState] = useState<LauncherState>()
  const [loadError, setLoadError] = useState<string>()
  const [tab, setTab] = useState<NavTab>("overview")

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

  const status = statusMeta(state.phase)
  // The Game folder screen has its own Start button, always in view, so there the sidebar does not repeat it.
  const canStart = state.phase === "stopped" || (state.phase === "folder" && tab !== "overview" && folderReady(state))

  return (
    <ErrorBoundary>
      <div className="flex h-full">
        <aside className="flex w-56 shrink-0 flex-col border-r bg-card/40">
          <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <span className="font-semibold tracking-tight">Bifrost</span>
            <Badge variant="secondary" className="text-[10px]">v{state.version}</Badge>
          </div>

          <div className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
            <span className={cn("size-2 rounded-full", status.dot)} />
            <span className="font-medium text-foreground">{status.label}</span>
            {state.links?.port && state.phase === "running" && (
              <span className="ml-auto tabular-nums">:{state.links.port}</span>
            )}
          </div>

          <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 pb-2" aria-label="Launcher navigation">
            {navGroups.map(group => (
              <div key={group.title} className="flex flex-col gap-0.5">
                <p className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/70 uppercase">
                  {group.title}
                </p>
                {group.items.map(({ id, label, icon: Icon, tint }) => {
                  const active = tab === id
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTab(id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-accent text-accent-foreground shadow-xs"
                          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", tint)} />
                      <span>{label}</span>
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>

          <div className="grid gap-2 border-t p-3">
            {state.update?.state === "downloading" && (
              <Badge variant="outline" className="justify-center text-[11px]">
                Update {Math.round(state.update.percent ?? 0)}%
              </Badge>
            )}
            {state.update?.state === "available" && state.update.url && (
              <Button size="sm" variant="outline" className="w-full" onClick={() => act({ type: "open-url", url: state.update!.url! })}>
                <Download /> v{state.update.version}
              </Button>
            )}
            {state.update?.state === "ready" && (
              <Button size="sm" variant="outline" className="w-full" onClick={() => act({ type: "install-update" })}>
                <Download /> Update to {state.update.version}
              </Button>
            )}
            {state.phase === "running" && state.links?.local && (
              <Button size="sm" className="w-full" onClick={() => act({ type: "play" })}>
                <Play /> Play
              </Button>
            )}
            {state.phase === "starting" && (
              <Button size="sm" variant="outline" className="w-full" onClick={() => act({ type: "stop" })}>
                <Square /> Stop
              </Button>
            )}
            {canStart && (
              <Button
                size="sm"
                className="w-full"
                onClick={() => act({ type: "start", folder: state.phase === "folder" ? state.folder : undefined })}
              >
                <Play /> Start Bifrost
              </Button>
            )}
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 px-8 py-6">
            {tab === "overview" && (
              <>
                <StageLabel phase={state.phase} />
                <Screen
                  state={state}
                  openLogs={() => setTab("logs")}
                  onNavigate={next => setTab(next)}
                />
              </>
            )}
            {tab === "rates" && <ServerRatesView state={state} />}
            {tab === "npcs" && <NpcsBotsView state={state} />}
            {tab === "accounts" && <AccountsView state={state} />}
            {tab === "characters" && <CharactersView state={state} />}
            {tab === "social" && <SocialView state={state} />}
            {tab === "admin" && <AdminPanelView state={state} onNavigate={next => setTab(next)} />}
            {tab === "logs" && <LogsView />}
          </div>
        </main>
      </div>
    </ErrorBoundary>
  )
}

function Screen({
  state,
  openLogs,
  onNavigate,
}: {
  state: LauncherState
  openLogs: () => void
  onNavigate: (tab: NavTab) => void
}) {
  switch (state.phase) {
    case "preparing":
      return <Busy title="Getting Bifrost ready" text="Setting up Bifrost's files after installing or updating." />
    case "checking":
      return <Checklist state={state} />
    case "folder":
      return <FolderScreen state={state} onNavigate={next => onNavigate(next)} />
    case "starting":
      return <StartScreen state={state} openLogs={openLogs} />
    case "running":
      return <LinksScreen state={state} openLogs={openLogs} onNavigate={next => onNavigate(next)} />
    case "stopping":
      return <Busy title="Stopping Bifrost" text="Signing everyone out. The game server keeps every character." />
    case "stopped":
      return <Stopped state={state} openLogs={openLogs} />
    case "failed":
      return <Failed state={state} openLogs={openLogs} />
  }
}
