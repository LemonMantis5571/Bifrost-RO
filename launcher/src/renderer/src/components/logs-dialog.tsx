// The Logs window: what Bifrost printed (the same lines npm start shows in a terminal) and the game server's own
// log from Docker, refreshed while open, with buttons to copy them or open the folder of log files.
import { useEffect, useRef, useState } from "react"
import { Copy, FolderOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Source = "bifrost" | "game"

export function LogsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [source, setSource] = useState<Source>("bifrost")
  const [text, setText] = useState("")
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    const read = async () => {
      const next = source === "bifrost" ? await window.bifrost.logs() : await window.bifrost.gameServerLog()
      if (alive) setText(next)
    }
    read()
    const timer = setInterval(read, source === "bifrost" ? 1500 : 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [open, source])

  useEffect(() => bottom.current?.scrollIntoView({ block: "end" }), [text])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[80vh] max-w-[min(56rem,92vw)] flex-col sm:max-w-[min(56rem,92vw)]">
        <DialogHeader>
          <DialogTitle>Logs</DialogTitle>
          <DialogDescription>If something goes wrong, these say why. Copy them when you ask for help.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Tabs value={source} onValueChange={value => setSource(value as Source)}>
            <TabsList>
              <TabsTrigger value="bifrost">Bifrost</TabsTrigger>
              <TabsTrigger value="game">Game server</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={() => window.bifrost.act({ type: "copy", text })}>
              <Copy /> Copy
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.bifrost.act({ type: "show-logs-folder" })}>
              <FolderOpen /> Log files
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted p-3">
          <pre className="selectable font-mono text-xs leading-relaxed whitespace-pre-wrap">{text || "Nothing yet."}</pre>
          <div ref={bottom} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
