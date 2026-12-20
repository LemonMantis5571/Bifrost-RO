// Server & Rates view: real server presets, EXP/drop rates, gameplay rules, start point, and MOTD from server/admin.mjs.
// Changes save before the server starts and push to the live server when running (offering restart when required).
import { useEffect, useState } from "react"
import { Check, CircleAlert, Compass, Flame, LoaderCircle, RotateCw, Save, Shield, SlidersHorizontal, Sparkles } from "lucide-react"
import type { LauncherState, ServerRates } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { act } from "@/lib/act"
import { cn } from "@/lib/utils"

const expFields: Array<[keyof ServerRates, string]> = [
  ["baseExp", "Base EXP"],
  ["jobExp", "Job EXP"],
  ["questExp", "Quest EXP"],
  ["mvpExp", "MVP EXP"],
]

const dropFields: Array<[keyof ServerRates, string]> = [
  ["dropCommon", "Common"],
  ["dropEquip", "Equipment"],
  ["dropCard", "Cards"],
  ["dropMvp", "MVP Drops"],
  ["dropHeal", "Heal Items"],
  ["dropUse", "Usables"],
]

const ruleNumbers: Array<[keyof ServerRates, string, number, number]> = [
  ["mvpHpRate", "MVP HP (%)", 10, 500],
  ["maxAspd", "Max ASPD", 150, 199],
  ["maxStat", "Max Stat", 99, 255],
  ["instantCastDex", "Instant Cast DEX", 50, 500],
  ["deathPenaltyBase", "Base Death Penalty (%)", 0, 100],
  ["deathPenaltyJob", "Job Death Penalty (%)", 0, 100],
  ["partyShareGap", "Party Share Gap", 0, 99],
  ["partyEvenBonus", "Party Even Bonus (%)", 0, 100],
]

const ruleToggles: Array<[keyof ServerRates, string, string]> = [
  ["multiLevelUp", "Multi-level up", "Allow gaining more than one level from a single kill or quest."],
  ["unlimitedArrows", "Unlimited arrows", "Archers, Gunslingers, and Rogues do not consume ammo."],
  ["noSkillItems", "No skill catalyst items", "Remove gemstone and catalyst requirements for skills."],
  ["pkMode", "PK mode", "Enable open-world player-vs-player outside towns."],
  ["playerCommands", "Player @commands", "Allow @rates, @autoloot, @whereis, @ii, @mi, and @time."],
  ["allowRegister", "Open registration", "Let new players create accounts from the sign-in screen."],
]

function matchesPreset(current: ServerRates, patch: Partial<ServerRates>) {
  return (
    current.baseExp === patch.baseExp &&
    current.jobExp === patch.jobExp &&
    current.dropCard === patch.dropCard &&
    current.startPoint === patch.startPoint &&
    current.warperMode === patch.warperMode
  )
}

export function ServerRatesView({ state }: { state: LauncherState }) {
  const config = state.adminConfig
  const [draft, setDraft] = useState<ServerRates | undefined>(config?.rates)
  const [dirty, setDirty] = useState(false)
  const [saveRequested, setSaveRequested] = useState(false)

  useEffect(() => {
    if (config?.rates && !dirty) setDraft(config.rates)
  }, [config?.rates, dirty])

  useEffect(() => {
    if (saveRequested && !state.savingConfig) {
      setSaveRequested(false)
      if (!state.configError) setDirty(false)
    }
  }, [saveRequested, state.savingConfig, state.configError])

  if (!config || !draft) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" /> Loading server settings
          </CardTitle>
          <CardDescription>Reading rates, rules, and presets from your Bifrost data folder.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const update = (patch: Partial<ServerRates>) => {
    setDraft(current => (current ? { ...current, ...patch } : current))
    setDirty(true)
  }

  const save = (restart = false) => {
    setSaveRequested(true)
    void act({ type: "save-rates", patch: draft, restart })
  }

  const running = state.phase === "running"

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <SlidersHorizontal className="size-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Server & Rates</h1>
            <p className="text-sm text-muted-foreground">
              {running
                ? "Changes apply when saved. Rates, rules, start point, and MOTD require a game server restart."
                : "Configure your server before starting. Settings are saved to .bifrost/admin-rates.json."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <Badge variant="secondary">Unsaved changes</Badge>}
          <Button variant="outline" disabled={state.savingConfig || !dirty} onClick={() => save(false)}>
            {state.savingConfig ? <LoaderCircle className="animate-spin" /> : <Save />}
            {running ? "Save for next restart" : "Save settings"}
          </Button>
          {running && (
            <Button disabled={state.savingConfig || !dirty} onClick={() => save(true)}>
              {state.savingConfig ? <LoaderCircle className="animate-spin" /> : <RotateCw />}
              Save & restart
            </Button>
          )}
        </div>
      </div>

      {state.configError && (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Could not save settings</AlertTitle>
          <AlertDescription>{state.configError}</AlertDescription>
        </Alert>
      )}
      {state.configNotice && !dirty && !state.configError && (
        <Alert>
          <Check />
          <AlertTitle>Settings updated</AlertTitle>
          <AlertDescription>{state.configNotice}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Server Presets</CardTitle>
          <CardDescription>Apply a complete Pre-Renewal style (rates, start point, warper, and helper NPCs).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {config.serverPresets.map(preset => {
            const active = matchesPreset(draft, preset.patch)
            const npcCount = Object.values(preset.patch.npcs ?? {}).filter(Boolean).length
            const style =
              preset.id === "kro" ? { Icon: Shield, bg: "bg-sky-500/15 text-sky-400" }
              : preset.id === "smooth" ? { Icon: Compass, bg: "bg-emerald-500/15 text-emerald-400" }
              : preset.id === "midrate" ? { Icon: Sparkles, bg: "bg-amber-500/15 text-amber-400" }
              : { Icon: Flame, bg: "bg-violet-500/15 text-violet-400" }
            const PresetIcon = style.Icon
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => update(preset.patch)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-accent/50",
                  active && "border-primary bg-accent/40",
                )}
              >
                <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md", style.bg)}>
                  <PresetIcon className="size-4" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-medium">{preset.name}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline">{preset.patch.baseExp}x</Badge>
                      <Badge variant="outline">{npcCount} NPCs</Badge>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{preset.summary}</p>
                </div>
              </button>
            )
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>EXP & Drop Rates</CardTitle>
          <CardDescription>Multipliers from 1x to 1000x. Or pick a quick multiplier preset.</CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-1.5">
            {config.ratePresets.map(preset => (
              <Button key={preset.id} size="sm" variant="outline" onClick={() => update(preset.rates)}>
                {preset.name}
              </Button>
            ))}
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {expFields.map(([key, label]) => (
              <NumberField
                key={key}
                id={`rate-${key}`}
                label={label}
                min={1}
                max={1000}
                value={Number(draft[key])}
                onChange={value => update({ [key]: value })}
              />
            ))}
          </div>
          <Separator />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {dropFields.map(([key, label]) => (
              <NumberField
                key={key}
                id={`rate-${key}`}
                label={label}
                min={1}
                max={1000}
                value={Number(draft[key])}
                onChange={value => update({ [key]: value })}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Gameplay Rules</CardTitle>
          <CardDescription>Classic Pre-Renewal rules, start location, and quality-of-life toggles.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="start-point">New character start point</Label>
              <Select value={draft.startPoint} onValueChange={value => update({ startPoint: value as ServerRates["startPoint"] })}>
                <SelectTrigger id="start-point">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="prontera">Prontera (town center)</SelectItem>
                  <SelectItem value="novice_grounds">Novice Training Grounds</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="warper-mode">Warper destinations</Label>
              <Select value={draft.warperMode} onValueChange={value => update({ warperMode: value as ServerRates["warperMode"] })}>
                <SelectTrigger id="warper-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Towns, fields & dungeons</SelectItem>
                  <SelectItem value="towns_only">Towns only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ruleNumbers.map(([key, label, min, max]) => (
              <NumberField
                key={key}
                id={`rule-${key}`}
                label={label}
                min={min}
                max={max}
                value={Number(draft[key])}
                onChange={value => update({ [key]: value })}
              />
            ))}
          </div>
          <Separator />
          <div className="grid gap-4 sm:grid-cols-2">
            {ruleToggles.map(([key, title, desc]) => (
              <div key={key} className="flex items-start justify-between gap-4 rounded-md border p-3">
                <div className="grid gap-0.5">
                  <Label htmlFor={`toggle-${key}`}>{title}</Label>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </div>
                <Switch
                  id={`toggle-${key}`}
                  checked={Boolean(draft[key])}
                  onCheckedChange={checked => update({ [key]: checked })}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Message of the Day</CardTitle>
          <CardDescription>Shown to players in chat when they sign in.</CardDescription>
        </CardHeader>
        <CardContent>
          <textarea
            className="selectable min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            value={draft.motd}
            maxLength={1000}
            placeholder="Welcome to our Bifrost server!"
            onChange={event => update({ motd: event.target.value })}
          />
        </CardContent>
      </Card>
    </div>
  )
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : min}
        onChange={event => {
          const parsed = Math.round(Number(event.target.value))
          if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)))
        }}
      />
    </div>
  )
}
