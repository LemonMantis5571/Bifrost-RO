// Native Accounts manager inside the launcher, backed directly by /api/accounts.
// Uses shadcn dialogs (never window.prompt) for Kafra Points, GM level, password reset, and account deletion.
import { useCallback, useEffect, useState } from "react"
import {
  Ban,
  CircleAlert,
  Coins,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react"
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
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

interface AccountRow {
  accountId: number
  username: string
  sex: string
  groupId: number
  banned: boolean
  charCount: number
  kafraPoints: number
  lastLogin: string | null
}

type ModalState =
  | { kind: "kp"; acc: AccountRow }
  | { kind: "group"; acc: AccountRow }
  | { kind: "password"; acc: AccountRow }
  | { kind: "delete"; acc: AccountRow }

export function AccountsView({ state }: { state: LauncherState }) {
  const running = state.phase === "running"
  const [accounts, setAccounts] = useState<AccountRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [search, setSearch] = useState("")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [sex, setSex] = useState<"M" | "F">("M")
  const [groupId, setGroupId] = useState("0")
  const [modal, setModal] = useState<ModalState>()
  const [modalValue, setModalValue] = useState("")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!running) return
    setLoading(true)
    try {
      const data = await window.bifrost.adminApi<{ accounts: AccountRow[] }>("GET", "/api/accounts")
      setAccounts(data.accounts ?? [])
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

  const create = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      await window.bifrost.adminApi("POST", "/api/accounts", {
        username: username.trim(),
        password,
        sex,
        groupId: Number(groupId) || 0,
      })
      setUsername("")
      setPassword("")
      setGroupId("0")
      setNotice("Account created.")
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const toggleBan = async (acc: AccountRow) => {
    setError(undefined)
    setNotice(undefined)
    try {
      await window.bifrost.adminApi("PATCH", `/api/accounts/${acc.accountId}`, { banned: !acc.banned })
      setNotice(acc.banned ? `Unbanned ${acc.username}.` : `Banned ${acc.username}.`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const submitModal = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!modal) return
    setBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      if (modal.kind === "kp") {
        const trimmed = modalValue.trim()
        const mode = /^[+-]/.test(trimmed) ? "add" : "set"
        await window.bifrost.adminApi("POST", `/api/accounts/${modal.acc.accountId}/kafra-points`, {
          points: Number(trimmed),
          mode,
        })
        setNotice(`Updated Kafra Points for ${modal.acc.username}.`)
      } else if (modal.kind === "group") {
        await window.bifrost.adminApi("PATCH", `/api/accounts/${modal.acc.accountId}`, {
          groupId: Number(modalValue),
        })
        setNotice(`Updated GM level for ${modal.acc.username}.`)
      } else if (modal.kind === "password") {
        await window.bifrost.adminApi("PATCH", `/api/accounts/${modal.acc.accountId}`, {
          password: modalValue,
        })
        setNotice(`Updated password for ${modal.acc.username}.`)
      } else if (modal.kind === "delete") {
        await window.bifrost.adminApi("DELETE", `/api/accounts/${modal.acc.accountId}`)
        setNotice(`Deleted account ${modal.acc.username}.`)
      }
      setModal(undefined)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const openModal = (next: ModalState, initial = "") => {
    setModal(next)
    setModalValue(initial)
  }

  if (!running) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-md bg-violet-500/15 text-violet-400">
              <Users className="size-4" />
            </span>
            Accounts
          </CardTitle>
          <CardDescription>Start Bifrost to create, edit, ban, or manage player accounts.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const needle = search.trim().toLowerCase()
  const filtered = accounts.filter(acc =>
    !needle || acc.username.toLowerCase().includes(needle) || String(acc.accountId).includes(needle),
  )

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
            <Users className="size-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Accounts</h1>
            <p className="text-sm text-muted-foreground">{accounts.length.toLocaleString()} total accounts on your server.</p>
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
          <Shield />
          <AlertTitle>Done</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserPlus className="size-4 text-emerald-400" /> Create account
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={event => void create(event)} className="grid gap-3 sm:grid-cols-[1fr_1fr_7rem_7rem_auto] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="new-user" className="text-xs text-muted-foreground">Username</Label>
              <Input id="new-user" value={username} onChange={e => setUsername(e.target.value)} minLength={4} maxLength={23} placeholder="PlayerName" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-pass" className="text-xs text-muted-foreground">Password</Label>
              <Input id="new-pass" type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={4} maxLength={23} placeholder="Password" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-sex" className="text-xs text-muted-foreground">Sex</Label>
              <Select value={sex} onValueChange={v => setSex(v as "M" | "F")}>
                <SelectTrigger id="new-sex"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="M">Male</SelectItem>
                  <SelectItem value="F">Female</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-gm" className="text-xs text-muted-foreground">GM group</Label>
              <Input id="new-gm" type="number" min={0} max={99} value={groupId} onChange={e => setGroupId(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy}>
              <UserPlus /> Create
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            All accounts <Badge variant="outline">{filtered.length}</Badge>
          </CardTitle>
          <CardDescription>Manage roles, Kafra Points, passwords, bans, and deletions.</CardDescription>
          <CardAction className="w-60">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Filter by username or ID…" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          {loading && !accounts.length ? (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Loading accounts…
            </p>
          ) : (
            <div className="max-h-[28rem] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
                  <tr>
                    <th className="px-3 py-2 font-medium">ID</th>
                    <th className="px-3 py-2 font-medium">Username</th>
                    <th className="px-3 py-2 font-medium">Group</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Chars</th>
                    <th className="px-3 py-2 font-medium">KP</th>
                    <th className="px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.slice(0, 200).map(acc => (
                    <tr key={acc.accountId} className="hover:bg-accent/30">
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{acc.accountId}</td>
                      <td className="px-3 py-2 font-medium">{acc.username}</td>
                      <td className="px-3 py-2">
                        {acc.groupId >= 99 ? (
                          <Badge className="bg-amber-500/20 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">Admin ({acc.groupId})</Badge>
                        ) : acc.groupId > 0 ? (
                          <Badge className="bg-sky-500/20 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300">GM ({acc.groupId})</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">Player</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge className={acc.banned ? "bg-rose-500/20 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300" : "bg-emerald-500/20 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"}>
                          {acc.banned ? "Banned" : "Active"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{acc.charCount}</td>
                      <td className="px-3 py-2 tabular-nums font-medium text-amber-700 dark:text-amber-300">{(acc.kafraPoints ?? 0).toLocaleString()}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => openModal({ kind: "kp", acc }, String(acc.kafraPoints ?? 0))}>
                            <Coins className="size-3 text-amber-400" /> KP
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => openModal({ kind: "group", acc }, String(acc.groupId))}>
                            <Shield className="size-3 text-sky-400" /> GM
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => openModal({ kind: "password", acc }, "")}>
                            <KeyRound className="size-3 text-violet-400" /> Pass
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void toggleBan(acc)}>
                            <Ban className="size-3 text-orange-400" /> {acc.banned ? "Unban" : "Ban"}
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-rose-400 hover:text-rose-300" onClick={() => openModal({ kind: "delete", acc })}>
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!filtered.length && (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">No accounts match "{search}".</td></tr>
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

      <Dialog open={Boolean(modal)} onOpenChange={open => !open && setModal(undefined)}>
        <DialogContent>
          {modal && (
            <form onSubmit={event => void submitModal(event)} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>
                  {modal.kind === "kp" && `Kafra Points · ${modal.acc.username}`}
                  {modal.kind === "group" && `GM Level · ${modal.acc.username}`}
                  {modal.kind === "password" && `Reset Password · ${modal.acc.username}`}
                  {modal.kind === "delete" && `Delete ${modal.acc.username}?`}
                </DialogTitle>
                <DialogDescription>
                  {modal.kind === "kp" && "Set #KAFRAPOINTS (prefix with + or - to add or subtract)."}
                  {modal.kind === "group" && "0 = Player, 99 = Admin."}
                  {modal.kind === "password" && "Enter a new password (4-23 characters, no spaces)."}
                  {modal.kind === "delete" && "This permanently deletes the account and all of its characters."}
                </DialogDescription>
              </DialogHeader>
              {modal.kind !== "delete" && (
                <Input
                  autoFocus
                  type={modal.kind === "password" ? "password" : "text"}
                  value={modalValue}
                  onChange={e => setModalValue(e.target.value)}
                  required
                />
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(undefined)}>Cancel</Button>
                <Button type="submit" variant={modal.kind === "delete" ? "destructive" : "default"} disabled={busy}>
                  {busy && <LoaderCircle className="animate-spin" />}
                  {modal.kind === "delete" ? "Delete account" : "Save"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
