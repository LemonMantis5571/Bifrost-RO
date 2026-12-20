// The last screen, while Bifrost runs: Play, Restart and Stop first, then the Play link with a copy button, the
// switch that shares Bifrost with friends (a Cloudflare link, or the same Wi-Fi with a QR code for phones), the
// start options, the buttons for the admin page and the logs, and a quiet notice when the start logged warnings.
import { LoaderCircle, Play, ScrollText, Settings2 } from "lucide-react"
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
import { OptionsCard } from "@/components/options-card"
import { act } from "@/lib/act"

export function LinksScreen({ state, openLogs }: { state: LauncherState; openLogs: () => void }) {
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
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Bifrost is running</CardTitle>
          <CardDescription>Closing this window keeps Bifrost running in the tray.</CardDescription>
          <CardAction>
            <Badge variant="outline">Port {links.port}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" onClick={() => act({ type: "play" })}>
              <Play /> Play
            </Button>
            <div className="ml-auto flex gap-2">
              <RestartButton />
              <StopButton />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Label>Play opens the game</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={state.playIn}
              onValueChange={(where: string) => where && act({ type: "play-in", where: where as PlayIn })}
              aria-label="Where Play opens the game"
            >
              <ToggleGroupItem value="app">In a window</ToggleGroupItem>
              <ToggleGroupItem value="browser">In the browser</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div className="grid gap-2">
            <CopyField id="play-link" label="Play link (this computer)" value={links.local} />
            <p className="text-sm text-muted-foreground">New players sign up on the sign-in screen with "Create an account".</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Share with friends</CardTitle>
          <CardDescription>Friends play in their browser. Nothing to install for them.</CardDescription>
          <CardAction>
            <Switch
              checked={sharing}
              onCheckedChange={on => act({ type: "share", mode: on ? (state.share === "lan" ? "lan" : "cloudflare") : "off" })}
              aria-label="Share with friends"
            />
          </CardAction>
        </CardHeader>
        {!sharing && links.shareError && (
          // Why sharing turned itself off; the switch is there to try again.
          <CardContent>
            <p className="text-sm text-muted-foreground">{links.shareError}</p>
          </CardContent>
        )}
        {sharing && (
          <CardContent className="grid gap-6">
            <RadioGroup value={state.share} onValueChange={mode => act({ type: "share", mode: mode as ShareMode })} className="gap-4">
              <ShareOption value="cloudflare" title="Anywhere, through a Cloudflare link">
                Works on any network. The link changes every time Bifrost starts.
              </ShareOption>
              <ShareOption value="lan" title="Same Wi-Fi or network">
                For friends nearby, with a QR code for phones. Windows may ask whether Bifrost can use the network: allow it.
              </ShareOption>
            </RadioGroup>
            {live !== state.share || !links.friends ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                {state.share === "cloudflare" ? "Making the Friends link" : "Opening Bifrost to your network"}
              </p>
            ) : (
              <div className="grid gap-4">
                <div className="grid gap-2">
                  <CopyField id="friends-link" label="Friends link" value={links.friends} />
                  <p className="text-sm text-muted-foreground">
                    Send the whole link, with its #invite part. It stops working when you stop Bifrost.
                    {/* A new quick tunnel's name takes a minute or so to reach other computers' name servers. */}
                    {live === "cloudflare" && " A new link can take a minute before it opens for them."}
                  </p>
                </div>
                {live === "lan" && links.qr && (
                  <div className="flex items-center gap-4">
                    {/* The picture comes with its own pixel size; it is drawn to fit the white square instead. */}
                    <div className="size-36 shrink-0 rounded-md border bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: links.qr }} />
                    <p className="text-sm text-muted-foreground">Friends on the same Wi-Fi can scan this with their phone's camera.</p>
                  </div>
                )}
                {links.notes.filter(note => /firewall|does not work/.test(note)).map(note => (
                  <p key={note} className="selectable text-sm text-muted-foreground">{note}</p>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      <OptionsCard state={state} />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => act({ type: "open-admin" })}>
          <Settings2 /> Admin page
        </Button>
        <Button variant="outline" onClick={openLogs}>
          <ScrollText /> Logs
        </Button>
        {state.report && state.warnings > 0 && (
          <div className="ml-auto">
            <WarningsNotice report={state.report} count={state.warnings} />
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">The admin page works on this computer only. Never share its address.</p>
    </>
  )
}

function ShareOption({ value, title, children }: { value: ShareMode; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <RadioGroupItem value={value} id={`share-${value}`} className="mt-0.5" />
      <div className="grid gap-1">
        <Label htmlFor={`share-${value}`}>{title}</Label>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  )
}
