// What the player types into the chat box that is not plain talk.

// "/w Name message" or '/w "Two Words" message': who a typed whisper is for and what it says.
export function parseWhisper(text) {
  const match = /^[/]w(?:hisper)?\s+(?:"([^"]+)"|(\S+))\s*([^]*)$/i.exec(text)
  return match ? { to: (match[1] ?? match[2]).trim(), text: match[3].trim() } : undefined
}
