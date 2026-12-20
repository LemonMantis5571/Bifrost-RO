// Catches unexpected render errors so the desktop window shows a recovery card instead of a blank screen.
import { Component, type ErrorInfo, type ReactNode } from "react"
import { CircleAlert, FolderOpen, RefreshCw } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { act } from "@/lib/act"

interface Props {
  children: ReactNode
}

interface State {
  error?: Error
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {}

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Launcher UI error:", error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <CardTitle>Something went wrong</CardTitle>
            <CardDescription>The launcher window hit an unexpected error. Reloading restores it without stopping the game server.</CardDescription>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <CircleAlert />
              <AlertTitle>Error</AlertTitle>
              <AlertDescription className="selectable whitespace-pre-line">{this.state.error.message}</AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter className="gap-2">
            <Button onClick={() => location.reload()}>
              <RefreshCw /> Reload window
            </Button>
            <Button variant="outline" onClick={() => act({ type: "show-logs-folder" })}>
              <FolderOpen /> Log files
            </Button>
          </CardFooter>
        </Card>
      </div>
    )
  }
}
