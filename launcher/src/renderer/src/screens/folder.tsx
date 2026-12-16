// The second screen: where Ragnarok Online is. The installs Bifrost found by itself to pick from, a native folder
// picker, a plain message when a folder has no readable data.grf, and the start options before the first start.
import { CircleAlert, FolderOpen } from "lucide-react"
import type { LauncherState } from "../../../shared/api"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { OptionsCard } from "@/components/options-card"
import { act } from "@/lib/act"

export function FolderScreen({ state }: { state: LauncherState }) {
  const folders = [...new Set([state.folder, ...state.suggestions].filter((folder): folder is string => Boolean(folder)))]
  // A folder Bifrost found by itself has already shown a readable data.grf (findGameFolders).
  const good = state.folderOk || (!state.folderProblem && Boolean(state.folder) && state.suggestions.includes(state.folder!))
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Ragnarok Online folder</CardTitle>
          <CardDescription>
            Choose the folder that has data.grf. Bifrost shows the game with its pictures, maps and sounds; nothing is copied or uploaded.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {folders.length > 0 ? (
            <RadioGroup value={state.folder ?? ""} onValueChange={folder => act({ type: "use-folder", folder })}>
              {folders.map((folder, index) => (
                <div key={folder} className="flex items-center gap-3">
                  <RadioGroupItem value={folder} id={`folder-${index}`} />
                  <Label htmlFor={`folder-${index}`} className="selectable truncate font-mono font-normal" title={folder}>
                    {folder}
                  </Label>
                </div>
              ))}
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
        <CardFooter className="justify-between gap-2">
          <Button variant="outline" onClick={() => act({ type: "choose-folder" })}>
            <FolderOpen /> Choose folder…
          </Button>
          <Button disabled={!good} onClick={() => act({ type: "start", folder: state.folder })}>
            Start Bifrost
          </Button>
        </CardFooter>
      </Card>
      <OptionsCard state={state} />
    </>
  )
}
