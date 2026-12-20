// Full-page tabbed Logs view inside the sidebar workspace (Bifrost host log + Docker game server log).
import { useEffect, useRef, useState } from "react"
import { Copy, FolderOpen, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

type Source = "bifrost" | "game"

export function LogsView() {
  const [source, setSource] = useState<Source>("bifrost")
  const [text, setText] = useState("")
  const [error, setError] = useState<string>()
  const [refreshing, setRefreshing] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  const read = async (target: Source) => {
    setRefreshing(true)
    try {
      const next = target === "bifrost" ? await window.bifrost.logs() : await window.bifrost.gameServerLog()
      setError(undefined)
      setText(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    let alive = true
    const poll = async () => {
      try {
        const next = source === "bifrost" ? await window.bifrost.logs() : await window.bifrost.gameServerLog()
        if (alive) {
          setError(undefined)
          setText(next)
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      }
    }
    stickToBottom.current = true
    void poll()
    const timer = setInterval(() => void poll(), source === "bifrost" ? 1500 : 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [source])

  useEffect(() => {
    if (stickToBottom.current) bottom.current?.scrollIntoView({ block: "end" })
  }, [text])

  const handleScroll = () => {
    const el = scroller.current
    if (!el) return
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
  }

  return (
    <div className="flex h-full min-h-[28rem] flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Logs</h1>
          <p className="text-sm text-muted-foreground">Live output from the Bifrost host and Docker game server.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void read(source)} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : undefined} /> Refresh
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.bifrost.act({ type: "copy", text })}>
            <Copy /> Copy
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.bifrost.act({ type: "show-logs-folder" })}>
            <FolderOpen /> Log files
          </Button>
        </div>
      </div>

      <Tabs value={source} onValueChange={value => setSource(value as Source)}>
        <TabsList>
          <TabsTrigger value="bifrost">Bifrost host</TabsTrigger>
          <TabsTrigger value="game">Game server (rAthena)</TabsTrigger>
        </TabsList>
      </Tabs>

      <div ref={scroller} onScroll={handleScroll} className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted p-4">
        {error ? (
          <p className="text-sm text-destructive">Could not read logs: {error}</p>
        ) : (
          <pre className="selectable font-mono text-xs leading-relaxed whitespace-pre-wrap">{text || "Nothing logged yet."}</pre>
        )}
        <div ref={bottom} />
      </div>
    </div>
  )
}
