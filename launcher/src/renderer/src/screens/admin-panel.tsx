// Admin Panel view: native SQL backup + direct jumps to Accounts, Characters, and Guilds & Parties,
// plus one-click buttons to open the full Admin Dashboard window or browser (with prompt() fixed!).
import { useState } from "react"
import {
  Check,
  CircleAlert,
  Crown,
  Database,
  ExternalLink,
  LoaderCircle,
  ShieldCheck,
  SlidersHorizontal,
  Swords,
  Users,
} from "lucide-react"
import type { LauncherState } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { act } from "@/lib/act"

export function AdminPanelView({
  state,
  onNavigate,
}: {
  state: LauncherState
  onNavigate: (tab: "rates" | "npcs" | "accounts" | "characters" | "social") => void
}) {
  const running = state.phase === "running" && Boolean(state.links?.admin)
  const [backingUp, setBackingUp] = useState(false)
  const [backupNotice, setBackupNotice] = useState<string>()
  const [backupError, setBackupError] = useState<string>()

  const backup = async () => {
    setBackingUp(true)
    setBackupError(undefined)
    setBackupNotice(undefined)
    try {
      const result = await window.bifrost.backupDatabase()
      if (result.saved) setBackupNotice(`Saved SQL backup to ${result.saved}`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err))
    } finally {
      setBackingUp(false)
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
          <ShieldCheck className="size-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Admin & Database</h1>
          <p className="text-sm text-muted-foreground">
            Manage players, run SQL backups, or open the full local-only web admin dashboard.
          </p>
        </div>
      </div>

      {backupError && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Backup failed</AlertTitle>
          <AlertDescription>{backupError}</AlertDescription>
        </Alert>
      )}
      {backupNotice && (
        <Alert>
          <Check />
          <AlertTitle>Backup complete</AlertTitle>
          <AlertDescription className="selectable">{backupNotice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Database className="size-5 text-cyan-400" /> Database Backup & Full Admin
            </CardTitle>
            <Badge className={running ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/20" : "bg-muted text-muted-foreground"}>
              {running ? "Online (127.0.0.1 only)" : "Start Bifrost to connect"}
            </Badge>
          </div>
          <CardDescription>
            {running
              ? "Back up your database straight to disk, or open the full admin dashboard (Item Grants, Storage, World Studio, Costumes, Restore)."
              : "Start Bifrost to back up the database or manage live accounts, characters, guilds, and items."}
          </CardDescription>
        </CardHeader>
        <CardFooter className="flex-wrap gap-2">
          <Button disabled={!running || backingUp} onClick={() => void backup()}>
            {backingUp ? <LoaderCircle className="animate-spin" /> : <Database />}
            {backingUp ? "Backing up…" : "Back up database"}
          </Button>
          <Button variant="outline" disabled={!running} onClick={() => act({ type: "open-admin-window" })}>
            <ShieldCheck /> Open Full Admin Window
          </Button>
          <Button variant="outline" disabled={!running} onClick={() => act({ type: "open-admin" })}>
            <ExternalLink /> Open in Browser
          </Button>
        </CardFooter>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <QuickCard
          icon={Users}
          color="bg-violet-500/15 text-violet-400"
          title="Accounts"
          text="Create accounts, Kafra Points, GM levels, passwords & bans."
          onClick={() => onNavigate("accounts")}
        />
        <QuickCard
          icon={Swords}
          color="bg-amber-500/15 text-amber-400"
          title="Characters"
          text="Browse levels, zeny, maps, online status & unstuck."
          onClick={() => onNavigate("characters")}
        />
        <QuickCard
          icon={Crown}
          color="bg-rose-500/15 text-rose-400"
          title="Guilds & Parties"
          text="Inspect active guilds and parties, or disband them."
          onClick={() => onNavigate("social")}
        />
        <QuickCard
          icon={SlidersHorizontal}
          color="bg-sky-500/15 text-sky-400"
          title="Server & Rates"
          text="Presets, EXP/drops, rules, start point & MOTD."
          onClick={() => onNavigate("rates")}
        />
      </div>
    </div>
  )
}

function QuickCard({
  icon: Icon,
  color,
  title,
  text,
  onClick,
}: {
  icon: typeof Users
  color: string
  title: string
  text: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/40"
    >
      <span className={`flex size-9 items-center justify-center rounded-md ${color}`}>
        <Icon className="size-4" />
      </span>
      <span className="text-sm font-medium">{title}</span>
      <CardContent className="p-0 text-xs leading-relaxed text-muted-foreground">{text}</CardContent>
    </button>
  )
}
