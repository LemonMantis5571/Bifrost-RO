// The start options, as npm start's --bots, --helpers and --bg-bots set them: Bifrost's bot players, its helper
// NPCs in Prontera and the battleground bots. They apply when Bifrost starts; while it runs, a change offers a
// restart, which signs out everyone online.
import { useEffect, useState } from "react"
import { RotateCw } from "lucide-react"
import type { BattlegroundBots, LauncherState } from "../../../shared/api"
import { maxBots, needsRestart } from "../../../shared/options"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { act } from "@/lib/act"

const tierNames: Record<BattlegroundBots, string> = { off: "Off", budget: "Budget gear", standard: "Standard gear", bis: "Best gear" }
const defaultBots = 100

function Option({ id, title, children, control }: { id: string; title: string; children: React.ReactNode; control: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="grid gap-1">
        <Label htmlFor={id}>{title}</Label>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">{control}</div>
    </div>
  )
}

export function OptionsCard({ state }: { state: LauncherState }) {
  const { options } = state
  // The count is typed freely and saved when the field is left, so a half-typed number never reaches the host.
  const [count, setCount] = useState(String(options.bots || defaultBots))
  useEffect(() => setCount(String(options.bots || defaultBots)), [options.bots])
  const saveCount = () => {
    const bots = Math.min(maxBots, Math.max(1, Math.round(Number(count)) || defaultBots))
    setCount(String(bots))
    if (options.bots) act({ type: "options", options: { bots } })
  }
  const running = state.phase === "running"
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bots and helpers</CardTitle>
        <CardDescription>Bifrost's own additions to the game. They apply when Bifrost starts.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <Option
          id="bots"
          title="Bot players"
          control={
            <>
              {options.bots > 0 && (
                <Input
                  aria-label="How many bot players"
                  type="number"
                  min={1}
                  max={maxBots}
                  className="w-24"
                  value={count}
                  onChange={event => setCount(event.target.value)}
                  onBlur={saveCount}
                  onKeyDown={event => event.key === "Enter" && event.currentTarget.blur()}
                />
              )}
              <Switch
                id="bots"
                checked={options.bots > 0}
                onCheckedChange={on => act({ type: "options", options: { bots: on ? Math.max(1, Number(count) || defaultBots) : 0 } })}
              />
            </>
          }
        >
          Scripted players who level, hunt and party across Rune-Midgarts, up to {maxBots}.
        </Option>
        <Separator />
        <Option
          id="helpers"
          title="Helper NPCs"
          control={
            <Switch id="helpers" checked={options.helpers !== "off"} onCheckedChange={on => act({ type: "options", options: { helpers: on ? "on" : "off" } })} />
          }
        >
          Bifrost's helper NPCs in Prontera.
          {options.helpers === "custom" ? " Some are on, picked in the admin page; this switch turns all of them on or off." : " The admin page picks them one by one."}
        </Option>
        <Separator />
        <Option
          id="battleground-bots"
          title="Battleground bots"
          control={
            <Select value={options.battlegroundBots} onValueChange={value => act({ type: "options", options: { battlegroundBots: value as BattlegroundBots } })}>
              <SelectTrigger id="battleground-bots" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(tierNames) as BattlegroundBots[]).map(tier => (
                  <SelectItem key={tier} value={tier}>
                    {tierNames[tier]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        >
          Bot players fill the KVM (level 80 and up), Tierra Gorge and Flavius queues.
        </Option>
        {running && needsRestart(options, state.runningOptions) && (
          <Alert>
            <RotateCw />
            <AlertTitle>Restart Bifrost to use these</AlertTitle>
            <AlertDescription>
              <p>Restarting signs out everyone who is playing and changes the Play and Friends links.</p>
              <Button size="sm" className="mt-2" onClick={() => act({ type: "restart" })}>
                Restart Bifrost
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
