// What a player sends the developer when a start goes wrong: the start's error.log (server/error-log.mjs), with
// buttons to copy it, show the file in its folder and open a new GitHub issue. A failed start shows it as a card
// under the message; a start that only gathered warnings shows a quiet button on the links screen that opens it.
import { useState } from "react"
import { Check, Copy, ExternalLink, FolderOpen, TriangleAlert } from "lucide-react"
import type { ErrorReport } from "../../../shared/api"
import { warningLabel } from "../../../shared/report"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { act } from "@/lib/act"

const explanation = "Bifrost wrote what happened to error.log. Report on GitHub copies it for you to paste into the new issue, or attach the file itself. Invite links are left out of it."

export function ErrorReportCard({ report }: { report: ErrorReport }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Send this to the developer</CardTitle>
        <CardDescription>{explanation}</CardDescription>
      </CardHeader>
      <CardContent>
        <ReportText report={report} />
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <ReportButtons report={report} />
      </CardFooter>
    </Card>
  )
}

// Quiet on purpose: Bifrost runs, and a missing translation or a slow tunnel is no reason to take the screen.
export function WarningsNotice({ report, count }: { report: ErrorReport; count: number }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <TriangleAlert /> {warningLabel(count)}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{warningLabel(count)}</DialogTitle>
          <DialogDescription>
            Bifrost is running and players can play. If something looks wrong in the game, send this to the developer. {explanation}
          </DialogDescription>
        </DialogHeader>
        <ReportText report={report} />
        <DialogFooter className="flex-wrap gap-2 sm:justify-start">
          <ReportButtons report={report} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReportText({ report }: { report: ErrorReport }) {
  return (
    <div className="grid gap-2">
      <pre className="selectable max-h-56 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{report.text.trim()}</pre>
      <p className="selectable font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">{report.file}</p>
    </div>
  )
}

function ReportButtons({ report }: { report: ErrorReport }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    act({ type: "copy", text: report.text })
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <>
      <Button onClick={copy}>
        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy error log"}
      </Button>
      <Button variant="outline" onClick={() => act({ type: "show-error-log" })}>
        <FolderOpen /> Open error.log
      </Button>
      {/* The main process copies the log as it opens the page, so the player only pastes it into the issue. */}
      <Button variant="outline" onClick={() => act({ type: "report-issue" })}>
        <ExternalLink /> Report on GitHub
      </Button>
    </>
  )
}
