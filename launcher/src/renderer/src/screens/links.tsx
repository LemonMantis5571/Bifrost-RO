// The running overview dashboard: Play, Admin Panel, Restart and Stop, live server stat strip,
// Play link with copy button, Share with friends (Cloudflare / LAN QR), and quick jumps to rates & NPCs.
import { ArrowRight, Bot, ExternalLink, LoaderCircle, Play, ScrollText, ShieldCheck, SlidersHorizontal, Sparkles, UserCheck } from "lucide-react"
import type { LauncherState, PlayIn, ShareMode } from "../../../shared/api"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { CopyField } from "@/components/copy-field"
import { WarningsNotice } from "@/components/error-report"
import { RestartButton, StopButton } from "@/components/host-controls"
import { act } from "@/lib/act"

export function LinksScreen({
  state,
  openLogs,
  onNavigate,
}: {
  state: LauncherState
  openLogs: () => void
  onNavigate?: (tab: "rates" | "npcs" | "admin") => void
}) {
  const links = state.links
  if (!links) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" /> Waiting for links
          </CardTitle>
          <CardDescription>Bifrost is finishing startup. Links will appear here in a moment.</CardDescription>
        </CardHeader>
      </Card>
    )
  }
  const sharing = state.share !== "off"
  // The mode the host runs with right now; the switch may be a moment ahead of it.
  const live: ShareMode = links.share === "lan" ? "lan" : links.share === "cloudflare" ? "cloudflare" : "off"
  const rates = state.adminConfig?.rates
  const totalNpcs = state.adminConfig?.npcCatalog.length ?? 0
  const enabledNpcs = rates ? Object.values(rates.npcs).filter(Boolean).length : 0

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Bifrost is running</CardTitle>
            <Badge variant="outline">Port {links.port}</Badge>
          </div>
          <CardDescription>Closing this window keeps Bifrost running in the tray.</CardDescription>
          <CardAction className="flex gap-2">
            <RestartButton />
            <StopButton />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={() => act({ type: "play" })}>
            <Play /> Play
          </Button>
          <Button size="lg" variant="outline" onClick={() => act({ type: "open-admin-window" })}>
            <ShieldCheck /> Admin Panel
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <Label className="text-xs text-muted-foreground">Open game</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={state.playIn}
              onValueChange={(where: string) => where && act({ type: "play-in", where: where as PlayIn })}
              aria-label="Where Play opens the game"
            >
              <ToggleGroupItem value="app">In a window</ToggleGroupItem>
              <ToggleGroupItem value="browser">Browser</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          icon={Sparkles}
          tint="bg-amber-500/15 text-amber-400"
          label="Rates (Base / Job / Card)"
          value={rates ? `${rates.baseExp}x / ${rates.jobExp}x / ${rates.dropCard}x` : "—"}
        />
        <StatTile
          icon={Bot}
          tint="bg-emerald-500/15 text-emerald-400"
          label="Helper NPCs"
          value={totalNpcs ? `${enabledNpcs} / ${totalNpcs} on` : "—"}
        />
        <StatTile
          icon={SlidersHorizontal}
          tint="bg-sky-500/15 text-sky-400"
          label="Bot players"
          value={state.options.bots > 0 ? `${state.options.bots} active` : "Off"}
        />
        <StatTile
          icon={UserCheck}
          tint="bg-violet-500/15 text-violet-400"
          label="Registration"
          value={rates ? (rates.allowRegister ? "Open" : "Closed") : "—"}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Play link</CardTitle>
            <CardDescription>For this computer. New players register on the sign-in screen.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <CopyField id="play-link" label="Local link" value={links.local} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => act({ type: "open-admin" })}>
                <ExternalLink /> Admin in browser
              </Button>
              <Button size="sm" variant="outline" onClick={openLogs}>
                <ScrollText /> Logs
              </Button>
              {state.report && state.warnings > 0 && (
                <WarningsNotice report={state.report} count={state.warnings} />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Share with friends</CardTitle>
            <CardDescription>Friends play in their browser — nothing to install.</CardDescription>
            <CardAction>
              <Switch
                checked={sharing}
                onCheckedChange={on => act({ type: "share", mode: on ? (state.share === "lan" ? "lan" : "cloudflare") : "off" })}
                aria-label="Share with friends"
              />
            </CardAction>
          </CardHeader>
          {!sharing && links.shareError && (
            <CardContent>
              <p className="text-sm text-muted-foreground">{links.shareError}</p>
            </CardContent>
          )}
          {sharing && (
            <CardContent className="grid gap-4">
              <RadioGroup value={state.share} onValueChange={mode => act({ type: "share", mode: mode as ShareMode })} className="gap-3">
                <ShareOption value="cloudflare" title="Anywhere (Cloudflare link)">
                  Works on any network; changes each start.
                </ShareOption>
                <ShareOption value="lan" title="Same Wi-Fi / LAN">
                  For friends nearby, with a phone QR code.
                </ShareOption>
              </RadioGroup>
              {live !== state.share || !links.friends ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" />
                  {state.share === "cloudflare" ? "Making the Friends link…" : "Opening Bifrost to your network…"}
                </p>
              ) : (
                <div className="grid gap-3">
                  <CopyField id="friends-link" label="Friends link" value={links.friends} />
                  {live === "lan" && links.qr && (
                    <div className="flex items-center gap-4">
                      <div className="size-28 shrink-0 rounded-md border bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: links.qr }} />
                      <p className="text-xs text-muted-foreground">Scan with a phone camera on the same Wi-Fi.</p>
                    </div>
                  )}
                  {links.notes.filter(note => /firewall|does not work/.test(note)).map(note => (
                    <p key={note} className="selectable text-xs text-muted-foreground">{note}</p>
                  ))}
                </div>
              )}
            </CardContent>
          )}
        </Card>
      </div>

      {onNavigate && (
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate("rates")}
            className="flex items-center justify-between gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-accent/50"
          >
            <div className="flex items-center gap-3">
              <SlidersHorizontal className="size-4 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">Server & Rates</p>
                <p className="text-xs text-muted-foreground">Presets, EXP/drop multipliers, rules, and MOTD.</p>
              </div>
            </div>
            <ArrowRight className="size-4 text-muted-foreground" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate("npcs")}
            className="flex items-center justify-between gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-accent/50"
          >
            <div className="flex items-center gap-3">
              <Bot className="size-4 text-muted-foreground" />
              <div>
                <p className="text-sm font-medium">NPCs & Bots</p>
                <p className="text-xs text-muted-foreground">Toggle 21 helper NPCs live and tune bot population.</p>
              </div>
            </div>
            <ArrowRight className="size-4 text-muted-foreground" />
          </button>
        </div>
      )}
    </div>
  )
}

function StatTile({ icon: Icon, tint, label, value }: { icon: typeof Bot; tint: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card p-3.5">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-md ${tint}`}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-semibold tracking-tight">{value}</p>
      </div>
    </div>
  )
}

function ShareOption({ value, title, children }: { value: ShareMode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <RadioGroupItem value={value} id={`share-${value}`} className="mt-0.5" />
      <div className="grid gap-0.5">
        <Label htmlFor={`share-${value}`}>{title}</Label>
        <p className="text-xs text-muted-foreground">{children}</p>
      </div>
    </div>
  )
}
