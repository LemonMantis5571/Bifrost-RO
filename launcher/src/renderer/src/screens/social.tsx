// Native Guilds & Parties view inside the launcher, backed directly by /api/guilds and /api/parties.
import { useCallback, useEffect, useState } from "react"
import { CircleAlert, Crown, LoaderCircle, RefreshCw, Trash2, Users } from "lucide-react"
import type { LauncherState } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

interface GuildRow {
  guildId: number
  name: string
  master: string
  level: number
  members: number
  maxMembers: number
  bot?: boolean
}

interface PartyRow {
  partyId: number
  name: string
  leader: string
  members: number
}

export function SocialView({ state }: { state: LauncherState }) {
  const running = state.phase === "running"
  const [tab, setTab] = useState<"guilds" | "parties">("guilds")
  const [guilds, setGuilds] = useState<GuildRow[]>([])
  const [parties, setParties] = useState<PartyRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [confirmTarget, setConfirmTarget] = useState<{ kind: "guild"; row: GuildRow } | { kind: "party"; row: PartyRow }>()

  const load = useCallback(async () => {
    if (!running) return
    setLoading(true)
    try {
      const [g, p] = await Promise.all([
        window.bifrost.adminApi<{ guilds: GuildRow[] }>("GET", "/api/guilds"),
        window.bifrost.adminApi<{ parties: PartyRow[] }>("GET", "/api/parties"),
      ])
      setGuilds(g.guilds ?? [])
      setParties(p.parties ?? [])
      setError(undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [running])

  useEffect(() => {
    void load()
  }, [load])

  const disbandGuild = async (g: GuildRow) => {
    try {
      await window.bifrost.adminApi("DELETE", `/api/guilds/${g.guildId}`)
      setNotice(`Disbanded guild ${g.name}.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const disbandParty = async (p: PartyRow) => {
    try {
      await window.bifrost.adminApi("DELETE", `/api/parties/${p.partyId}`)
      setNotice(`Disbanded party ${p.name}.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (!running) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-md bg-rose-500/15 text-rose-400">
              <Crown className="size-4" />
            </span>
            Guilds & Parties
          </CardTitle>
          <CardDescription>Start Bifrost to view and manage guilds and active parties.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
            <Crown className="size-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Guilds & Parties</h1>
            <p className="text-sm text-muted-foreground">{guilds.length} guilds · {parties.length} active parties.</p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : undefined} /> Refresh
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && !error && (
        <Alert>
          <Crown />
          <AlertTitle>Done</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={v => setTab(v as "guilds" | "parties")}>
        <TabsList>
          <TabsTrigger value="guilds" className="gap-1.5"><Crown className="size-3.5 text-amber-400" /> Guilds ({guilds.length})</TabsTrigger>
          <TabsTrigger value="parties" className="gap-1.5"><Users className="size-3.5 text-sky-400" /> Parties ({parties.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardContent className="pt-6">
          {loading && !guilds.length && !parties.length ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Loading…
            </p>
          ) : tab === "guilds" ? (
            <div className="max-h-[30rem] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="px-3 py-2 font-medium">Guild</th>
                    <th className="px-3 py-2 font-medium">Master</th>
                    <th className="px-3 py-2 font-medium">Level</th>
                    <th className="px-3 py-2 font-medium">Members</th>
                    <th className="px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {guilds.map(g => (
                    <tr key={g.guildId} className="hover:bg-accent/30">
                      <td className="px-3 py-2 font-medium">
                        {g.name}
                        {g.bot && <Badge className="ml-2 bg-violet-500/20 text-violet-700 hover:bg-violet-500/20 dark:text-violet-300">Bot guild</Badge>}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{g.master}</td>
                      <td className="px-3 py-2 tabular-nums text-amber-700 dark:text-amber-300">Lv. {g.level}</td>
                      <td className="px-3 py-2 tabular-nums">{g.members} / {g.maxMembers}</td>
                      <td className="px-3 py-2">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-rose-600 hover:text-rose-500 dark:text-rose-400 dark:hover:text-rose-300" onClick={() => setConfirmTarget({ kind: "guild", row: g })}>
                          <Trash2 className="size-3" /> Disband
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {!guilds.length && (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-sm text-muted-foreground">No guilds created yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="max-h-[30rem] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="px-3 py-2 font-medium">Party</th>
                    <th className="px-3 py-2 font-medium">Leader</th>
                    <th className="px-3 py-2 font-medium">Members</th>
                    <th className="px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {parties.map(p => (
                    <tr key={p.partyId} className="hover:bg-accent/30">
                      <td className="px-3 py-2 font-medium">{p.name}</td>
                      <td className="px-3 py-2 text-muted-foreground">{p.leader || "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{p.members}</td>
                      <td className="px-3 py-2">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-rose-600 hover:text-rose-500 dark:text-rose-400 dark:hover:text-rose-300" onClick={() => setConfirmTarget({ kind: "party", row: p })}>
                          <Trash2 className="size-3" /> Disband
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {!parties.length && (
                    <tr><td colSpan={4} className="px-3 py-6 text-center text-sm text-muted-foreground">No active parties.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(confirmTarget)} onOpenChange={open => !open && setConfirmTarget(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Disband {confirmTarget?.kind === "guild" ? `guild "${confirmTarget.row.name}"` : `party "${confirmTarget?.row.name}"`}?
            </DialogTitle>
            <DialogDescription>This removes the group from the server database.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(undefined)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = confirmTarget
                setConfirmTarget(undefined)
                if (!target) return
                if (target.kind === "guild") void disbandGuild(target.row)
                else void disbandParty(target.row)
              }}
            >
              Disband
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
