// The second screen: guided 2-column server setup — pick the Ragnarok Online install, pick a server style preset
// (Official 1x, 5x with friends, 10x, Sandbox), tune bot population and key rules, then launch.
import { ArrowRight, CircleAlert, CircleCheck, FolderOpen, Play, SlidersHorizontal } from "lucide-react"
import type { BattlegroundBots, LauncherState, ServerRates } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { act } from "@/lib/act"

const botQuickCounts = [0, 50, 100, 250, 500]

function matchesPreset(current: ServerRates, patch: Partial<ServerRates>) {
  return (
    current.baseExp === patch.baseExp &&
    current.jobExp === patch.jobExp &&
    current.dropCard === patch.dropCard &&
    current.startPoint === patch.startPoint &&
    current.warperMode === patch.warperMode
  )
}

export function FolderScreen({
  state,
  onNavigate,
}: {
  state: LauncherState
  onNavigate?: (tab: "rates" | "npcs") => void
}) {
  const folders = [...new Set([state.folder, ...state.suggestions].filter((folder): folder is string => Boolean(folder)))]
  // A folder Bifrost found by itself has already shown a readable data.grf (findGameFolders).
  const good = state.folderOk || (!state.folderProblem && Boolean(state.folder) && state.suggestions.includes(state.folder!))
  const config = state.adminConfig
  const rates = config?.rates
  const enabledNpcs = rates ? Object.values(rates.npcs).filter(Boolean).length : 0

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Ragnarok Online folder</CardTitle>
            <CardDescription>
              Pick the folder containing data.grf. Bifrost reads assets locally — nothing is copied or uploaded.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {folders.length > 0 ? (
              <RadioGroup value={state.folder ?? ""} onValueChange={folder => act({ type: "use-folder", folder })} className="gap-2">
                {folders.map((folder, index) => {
                  const selected = state.folder === folder
                  return (
                    <Label
                      key={folder}
                      htmlFor={`folder-${index}`}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-md border p-3 font-normal transition-colors hover:bg-accent/50",
                        selected && "border-primary bg-accent/40",
                      )}
                    >
                      <RadioGroupItem value={folder} id={`folder-${index}`} />
                      <span className="selectable min-w-0 flex-1 truncate font-mono text-sm" title={folder}>
                        {folder}
                      </span>
                      {selected && good && <CircleCheck className="size-4 shrink-0 text-primary" />}
                    </Label>
                  )
                })}
              </RadioGroup>
            ) : (
              <p className="text-sm text-muted-foreground">Bifrost did not find Ragnarok Online on this computer. Choose its folder.</p>
            )}
            {state.folderProblem && (
              <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>This folder does not work</AlertTitle>
                <AlertDescription>{state.folderProblem}</AlertDescription>
              </Alert>
            )}
          </CardContent>
          <CardFooter>
            <Button variant="outline" onClick={() => act({ type: "choose-folder" })}>
              <FolderOpen /> Choose folder…
            </Button>
          </CardFooter>
        </Card>

        {config && rates && (
          <Card>
            <CardHeader>
              <CardTitle>Choose your server style</CardTitle>
              <CardDescription>Pick a starting preset — you can customize every rate, rule, and NPC anytime.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2.5 sm:grid-cols-2">
              {config.serverPresets.map(preset => {
                const active = matchesPreset(rates, preset.patch)
                const npcCount = Object.values(preset.patch.npcs ?? {}).filter(Boolean).length
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={state.savingConfig}
                    onClick={() => act({ type: "apply-preset", presetId: preset.id })}
                    className={cn(
                      "flex flex-col items-start gap-1.5 rounded-lg border p-3.5 text-left transition-colors hover:bg-accent/50 disabled:opacity-60",
                      active && "border-primary bg-accent/40",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-medium">{preset.name}</span>
                      <Badge variant="outline">{preset.patch.baseExp}x</Badge>
                    </div>
                    <p className="text-xs leading-snug text-muted-foreground">{preset.summary}</p>
                    <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                      <span>{preset.patch.dropCard}x cards</span>
                      <span>·</span>
                      <span>{npcCount} NPCs</span>
                      <span>·</span>
                      <span>{preset.patch.startPoint === "novice_grounds" ? "Novice Grounds" : "Prontera"}</span>
                    </div>
                  </button>
                )
              })}
            </CardContent>
          </Card>
        )}
      </div>

      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Population & quick rules</CardTitle>
            <CardDescription>Decide how lively your world starts.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label>Bot players</Label>
                <Badge variant="outline">{state.options.bots > 0 ? `${state.options.bots} bots` : "Off"}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {botQuickCounts.map(count => (
                  <Button
                    key={count}
                    size="sm"
                    variant={state.options.bots === count ? "default" : "outline"}
                    onClick={() => act({ type: "options", options: { bots: count } })}
                  >
                    {count === 0 ? "Off" : count}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-md border p-3">
              <div className="grid gap-0.5">
                <Label htmlFor="onboard-bg">Battleground bots</Label>
                <span className="text-xs text-muted-foreground">Auto-fill KVM, Tierra & Flavius.</span>
              </div>
              <Select
                value={state.options.battlegroundBots}
                onValueChange={value => {
                  const tier = value as BattlegroundBots
                  void act({ type: "options", options: { battlegroundBots: tier } })
                  void act({
                    type: "save-rates",
                    patch: tier === "off" ? { battlegroundBots: false } : { battlegroundBots: true, battlegroundTier: tier },
                  })
                }}
              >
                <SelectTrigger id="onboard-bg" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="budget">Budget</SelectItem>
                  <SelectItem value="standard">Standard</SelectItem>
                  <SelectItem value="bis">Best</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {rates && (
              <>
                <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="onboard-cmds">Player @commands</Label>
                    <span className="text-xs text-muted-foreground">@rates, @autoloot, @whereis, @ii, @mi.</span>
                  </div>
                  <Switch
                    id="onboard-cmds"
                    checked={rates.playerCommands}
                    onCheckedChange={checked => act({ type: "save-rates", patch: { playerCommands: checked } })}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                  <div className="grid gap-0.5">
                    <Label htmlFor="onboard-reg">Open registration</Label>
                    <span className="text-xs text-muted-foreground">Players sign up on the login screen.</span>
                  </div>
                  <Switch
                    id="onboard-reg"
                    checked={rates.allowRegister}
                    onCheckedChange={checked => act({ type: "save-rates", patch: { allowRegister: checked } })}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="mt-auto">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Ready to launch</CardTitle>
            <CardDescription>
              {rates
                ? `${rates.baseExp}x EXP · ${rates.dropCard}x cards · ${enabledNpcs} helper NPCs · ${state.options.bots} bots`
                : "Your game server will start with the selected folder."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Button size="lg" className="w-full" disabled={!good} onClick={() => act({ type: "start", folder: state.folder })}>
              <Play /> Start Bifrost
            </Button>
            {onNavigate && (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" onClick={() => onNavigate("rates")}>
                  <SlidersHorizontal /> Tune rates
                </Button>
                <Button variant="outline" size="sm" onClick={() => onNavigate("npcs")}>
                  Pick NPCs <ArrowRight />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
