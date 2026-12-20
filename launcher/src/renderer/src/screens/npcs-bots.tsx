// NPCs & Bots view: bot player population, battleground bots, and all 21 helper NPCs from server/admin.mjs.
// Helper NPC switches and warper mode apply live while Bifrost is running without restarting the game server.
import {
  Bot,
  Check,
  CircleAlert,
  Compass,
  Crown,
  Flag,
  FlaskConical,
  GraduationCap,
  Hammer,
  HeartPulse,
  Layers,
  LoaderCircle,
  MapPin,
  Moon,
  Package,
  RotateCw,
  Scissors,
  ScrollText,
  Search,
  Shield,
  Skull,
  Sparkles,
  Store,
  Swords,
  Trophy,
  Unlink,
  Zap,
} from "lucide-react"
import type { BattlegroundBots, LauncherState, NpcInfo, ServerRates } from "../../../shared/api"
import { maxBots, needsRestart } from "../../../shared/options"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { act } from "@/lib/act"

const botPresets = [0, 50, 100, 250, 500, 1000]
const groupMeta: Record<NpcInfo["group"], { title: string; subtitle: string; badge: string; iconBg: string }> = {
  progression: {
    title: "Progression",
    subtitle: "Leveling boards, milestones, job master, and rested EXP.",
    badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    iconBg: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  },
  qol: {
    title: "Quality of Life",
    subtitle: "Warper, healer, stylist, card remover, and supplies.",
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    iconBg: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  },
  sandbox: {
    title: "Sandbox & Testing",
    subtitle: "Instant trainer, safe refine, item search, and card shops.",
    badge: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
    iconBg: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  },
  battleground: {
    title: "Battlegrounds",
    subtitle: "Recruiter NPCs beside town Kafras for KVM, Tierra, and Flavius.",
    badge: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    iconBg: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  },
}
const groupOrder: NpcInfo["group"][] = ["progression", "qol", "sandbox", "battleground"]

const npcIcons: Record<string, typeof Bot> = {
  huntingBoard: ScrollText,
  milestones: Trophy,
  mvpBounty: Skull,
  cashBoutique: Store,
  restedExp: Moon,
  levelingGuide: Compass,
  jobMaster: Sparkles,
  warper: MapPin,
  healer: HeartPulse,
  stylist: Scissors,
  cardRemover: Unlink,
  platinumSkills: Zap,
  classSupplies: Package,
  consumablesShop: FlaskConical,
  trainer: GraduationCap,
  refineMaster: Hammer,
  itemSearch: Search,
  gearShops: Shield,
  cardShops: Layers,
  mvpCardShop: Crown,
  bgRecruiter: Flag,
}

export function NpcsBotsView({ state }: { state: LauncherState }) {
  const config = state.adminConfig
  const { options } = state
  const running = state.phase === "running"
  const rates = config?.rates

  const enabledNpcs = rates ? Object.values(rates.npcs).filter(Boolean).length : 0
  const totalNpcs = config?.npcCatalog.length ?? 0

  const setNpc = (key: string, enabled: boolean) => {
    void act({ type: "save-rates", patch: { npcs: { [key]: enabled } } })
  }

  const setAllNpcs = (enabled: boolean) => {
    if (!config) return
    const npcs = Object.fromEntries(config.npcCatalog.map(npc => [npc.key, enabled]))
    void act({ type: "save-rates", patch: { npcs } })
  }

  const setRateFlag = (patch: Partial<ServerRates>) => {
    void act({ type: "save-rates", patch })
  }

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
          <Bot className="size-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">NPCs & Bots</h1>
          <p className="text-sm text-muted-foreground">
            {running
              ? "Helper NPC toggles apply live in Prontera. Changing bot count requires a restart."
              : "Choose how populated the world should be and which helper NPCs spawn in Prontera."}
          </p>
        </div>
      </div>

      {state.configError && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Could not update setting</AlertTitle>
          <AlertDescription>{state.configError}</AlertDescription>
        </Alert>
      )}
      {state.configNotice && !state.configError && (
        <Alert>
          <Check />
          <AlertTitle>Updated</AlertTitle>
          <AlertDescription>{state.configNotice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Bot Players</CardTitle>
          <CardDescription>Scripted players who level, hunt, form parties, and vend across Rune-Midgarts.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="bot-count">World population</Label>
              <Badge variant="outline">{options.bots > 0 ? `${options.bots} bots` : "Off"}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {botPresets.map(count => (
                <Button
                  key={count}
                  size="sm"
                  variant={options.bots === count ? "default" : "outline"}
                  onClick={() => act({ type: "options", options: { bots: count } })}
                >
                  {count === 0 ? "Off" : count}
                </Button>
              ))}
              <Input
                id="bot-count"
                type="number"
                min={0}
                max={maxBots}
                className="w-24"
                aria-label="Custom bot count"
                value={options.bots}
                onChange={event => {
                  const value = Math.min(maxBots, Math.max(0, Math.round(Number(event.target.value) || 0)))
                  void act({ type: "options", options: { bots: value } })
                }}
              />
            </div>
          </div>

          <Separator />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-start justify-between gap-4 rounded-md border p-3">
              <div className="grid gap-0.5">
                <Label htmlFor="bg-bots">Battleground bots</Label>
                <p className="text-xs text-muted-foreground">Fill KVM (Lv 80+), Tierra Gorge, and Flavius queues.</p>
              </div>
              <Select
                value={options.battlegroundBots}
                onValueChange={value => {
                  const tier = value as BattlegroundBots
                  void act({ type: "options", options: { battlegroundBots: tier } })
                  setRateFlag(
                    tier === "off"
                      ? { battlegroundBots: false }
                      : { battlegroundBots: true, battlegroundTier: tier },
                  )
                }}
              >
                <SelectTrigger id="bg-bots" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="budget">Budget</SelectItem>
                  <SelectItem value="standard">Standard</SelectItem>
                  <SelectItem value="bis">Best gear</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {rates && (
              <>
                <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="bot-mvp">Bot MVP hunts</Label>
                    <p className="text-xs text-muted-foreground">High-level bot squads hunt MVPs on their own (live).</p>
                  </div>
                  <Switch
                    id="bot-mvp"
                    checked={rates.botMvpHunts}
                    onCheckedChange={checked => setRateFlag({ botMvpHunts: checked })}
                  />
                </div>
                <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="bg-announce">Battleground announcements</Label>
                    <p className="text-xs text-muted-foreground">Broadcast when a battleground queue fills up (live).</p>
                  </div>
                  <Switch
                    id="bg-announce"
                    checked={rates.battlegroundAnnounce}
                    onCheckedChange={checked => setRateFlag({ battlegroundAnnounce: checked })}
                  />
                </div>
                <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="bot-refill">Refill bot zeny on start</Label>
                    <p className="text-xs text-muted-foreground">Top up signed-out bots below 5,000,000z at startup.</p>
                  </div>
                  <Switch
                    id="bot-refill"
                    checked={rates.botZenyRefill}
                    onCheckedChange={checked => setRateFlag({ botZenyRefill: checked })}
                  />
                </div>
              </>
            )}
          </div>

          {running && needsRestart(options, state.runningOptions) && (
            <Alert>
              <RotateCw />
              <AlertTitle>Restart Bifrost to update bot count</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>Restarting signs out online players and refreshes links.</span>
                <Button size="sm" onClick={() => act({ type: "restart" })}>
                  Restart Bifrost
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Helper NPCs
            {totalNpcs > 0 && (
              <Badge variant="outline">
                {enabledNpcs} / {totalNpcs} enabled
              </Badge>
            )}
          </CardTitle>
          <CardDescription>Toggle individual Bifrost NPCs in Prontera and towns. Applies live when running.</CardDescription>
          <CardAction className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!config || state.savingConfig} onClick={() => setAllNpcs(true)}>
              Enable all
            </Button>
            <Button size="sm" variant="outline" disabled={!config || state.savingConfig} onClick={() => setAllNpcs(false)}>
              Disable all
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-6">
          {!config || !rates ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Loading NPC catalog…
            </p>
          ) : (
            groupOrder.map(groupKey => {
              const items = config.npcCatalog.filter(item => item.group === groupKey)
              if (!items.length) return null
              const meta = groupMeta[groupKey]
              return (
                <div key={groupKey} className="grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">{meta.title}</h3>
                      <p className="text-xs text-muted-foreground">{meta.subtitle}</p>
                    </div>
                    <Badge className={cn("font-normal", meta.badge)}>
                      {items.filter(item => rates.npcs[item.key]).length} / {items.length}
                    </Badge>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {items.map(npc => {
                      const Icon = npcIcons[npc.key] ?? Swords
                      const active = Boolean(rates.npcs[npc.key])
                      return (
                        <div
                          key={npc.key}
                          className={cn(
                            "flex items-start gap-3 rounded-lg border p-3 transition-colors",
                            active ? "border-primary/45 bg-accent/40" : "hover:bg-accent/25",
                          )}
                        >
                          <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md", meta.iconBg)}>
                            <Icon className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1 grid gap-0.5">
                            <Label htmlFor={`npc-${npc.key}`} className="text-sm font-medium leading-tight">
                              {npc.name}
                            </Label>
                            <p className="text-xs leading-snug text-muted-foreground">{npc.detail}</p>
                          </div>
                          <Switch
                            id={`npc-${npc.key}`}
                            disabled={state.savingConfig}
                            checked={active}
                            onCheckedChange={checked => setNpc(npc.key, checked)}
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })
          )}
        </CardContent>
      </Card>
    </div>
  )
}
