// Native Characters browser inside the launcher, backed directly by /api/characters.
// Supports filtering, inspecting level/job/zeny/map/online status, quick reset/warp, and deleting.
import { useCallback, useEffect, useState } from "react"
import { CircleAlert, LoaderCircle, MapPin, RefreshCw, Search, Swords, Trash2 } from "lucide-react"
import type { LauncherState } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

interface CharacterRow {
  charId: number
  name: string
  username: string
  job: number
  baseLevel: number
  jobLevel: number
  zeny: number
  map: string
  x: number
  y: number
  online: boolean
}

export function CharactersView({ state }: { state: LauncherState }) {
  const running = state.phase === "running"
  const [characters, setCharacters] = useState<CharacterRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [search, setSearch] = useState("")
  const [confirmDelete, setConfirmDelete] = useState<CharacterRow>()

  const load = useCallback(async () => {
    if (!running) return
    setLoading(true)
    try {
      const data = await window.bifrost.adminApi<{ characters: CharacterRow[] }>("GET", "/api/characters")
      setCharacters(data.characters ?? [])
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

  const remove = async (ch: CharacterRow) => {
    setError(undefined)
    setNotice(undefined)
    try {
      await window.bifrost.adminApi("DELETE", `/api/characters/${ch.charId}`)
      setNotice(`Deleted character ${ch.name}.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const warpProntera = async (ch: CharacterRow) => {
    setError(undefined)
    setNotice(undefined)
    try {
      await window.bifrost.adminApi("POST", `/api/characters/${ch.charId}/action`, { action: "unstuck" })
      setNotice(`Moved ${ch.name} back to Prontera.`)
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
            <span className="flex size-8 items-center justify-center rounded-md bg-amber-500/15 text-amber-400">
              <Swords className="size-4" />
            </span>
            Characters
          </CardTitle>
          <CardDescription>Start Bifrost to browse and manage characters across the server.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const needle = search.trim().toLowerCase()
  const filtered = characters.filter(ch =>
    !needle ||
    ch.name.toLowerCase().includes(needle) ||
    ch.username.toLowerCase().includes(needle) ||
    ch.map.toLowerCase().includes(needle) ||
    String(ch.charId).includes(needle),
  )

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
            <Swords className="size-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Characters</h1>
            <p className="text-sm text-muted-foreground">
              {characters.filter(c => c.online).length} online · {characters.length.toLocaleString()} total characters.
            </p>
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
          <Swords />
          <AlertTitle>Done</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            All characters <Badge variant="outline">{filtered.length}</Badge>
          </CardTitle>
          <CardDescription>Online state, level, zeny, map position, unstuck, and deletion.</CardDescription>
          <CardAction className="w-64">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Filter by name, account, map…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          {loading && !characters.length ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Loading characters…
            </p>
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Account</th>
                    <th className="px-3 py-2 font-medium">Level</th>
                    <th className="px-3 py-2 font-medium">Zeny</th>
                    <th className="px-3 py-2 font-medium">Map</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.slice(0, 200).map(ch => (
                    <tr key={ch.charId} className="hover:bg-accent/30">
                      <td className="px-3 py-2 font-medium">{ch.name}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{ch.username}</td>
                      <td className="px-3 py-2 tabular-nums">
                        <span className="text-amber-700 dark:text-amber-300">{ch.baseLevel}</span>
                        <span className="text-muted-foreground"> / {ch.jobLevel}</span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{ch.zeny.toLocaleString()}z</td>
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{ch.map} ({ch.x},{ch.y})</td>
                      <td className="px-3 py-2">
                        <Badge className={ch.online ? "bg-emerald-500/20 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300" : "bg-muted text-muted-foreground"}>
                          {ch.online ? "Online" : "Offline"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1">
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void warpProntera(ch)}>
                            <MapPin className="size-3 text-sky-600 dark:text-sky-400" /> Unstuck
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-rose-600 hover:text-rose-500 dark:text-rose-400 dark:hover:text-rose-300" onClick={() => setConfirmDelete(ch)}>
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!filtered.length && (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">No characters match "{search}".</td></tr>
                  )}
                </tbody>
              </table>
              {filtered.length > 200 && (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">Showing first 200 of {filtered.length}. Use the filter box to narrow results.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(confirmDelete)} onOpenChange={open => !open && setConfirmDelete(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {confirmDelete?.name}?</DialogTitle>
            <DialogDescription>This permanently deletes the character and its inventory.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(undefined)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = confirmDelete
                setConfirmDelete(undefined)
                if (target) void remove(target)
              }}
            >
              Delete character
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
