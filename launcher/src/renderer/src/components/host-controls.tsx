// The Restart and Stop buttons for a running Bifrost. Both sign out everyone who is playing, so each one asks first
// and says so; a stopped Bifrost keeps every character, because the game server saves them as players leave. The
// links carry the bridge's token, which is new on every start, so a restart changes them.
import { RotateCw, Square } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { act } from "@/lib/act"

export function RestartButton() {
  return (
    <Confirm
      title="Restart Bifrost?"
      text="Everyone who is playing is signed out, and their characters are kept. The Play and Friends links change, so send friends the new Friends link afterwards."
      action="Restart"
      onConfirm={() => act({ type: "restart" })}
    >
      <Button variant="outline">
        <RotateCw /> Restart
      </Button>
    </Confirm>
  )
}

export function StopButton() {
  return (
    <Confirm
      title="Stop Bifrost?"
      text="Everyone who is playing is signed out, and their characters are kept. The Play and Friends links stop working; starting Bifrost again makes new ones."
      action="Stop"
      destructive
      onConfirm={() => act({ type: "stop" })}
    >
      <Button variant="outline">
        <Square /> Stop
      </Button>
    </Confirm>
  )
}

function Confirm({ title, text, action, destructive, onConfirm, children }: {
  title: string
  text: string
  action: string
  destructive?: boolean
  onConfirm: () => void
  children: React.ReactNode
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
