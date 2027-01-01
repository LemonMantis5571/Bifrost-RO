// What the player types into the chat box that is not plain talk, plus global chat channel helpers.

// Server-wide channels configured in rathena/start.sh (conf/import/channels.conf).
export const globalChannels = Object.freeze([
  { key: "general", target: "#general", alias: "[General]" },
  { key: "trade", target: "#trade", alias: "[Trade]" },
  { key: "lfg", target: "#lfg", alias: "[LFG]" },
  { key: "bg", target: "#bg", alias: "[BG]" },
])

const channelAliases = new Map([
  ["g", "general"], ["general", "general"],
  ["t", "trade"], ["trade", "trade"],
  ["lfg", "lfg"],
  ["bg", "bg"], ["battleground", "bg"],
])

// "/w Name message" or '/w "Two Words" message': who a typed whisper is for and what it says.
export function parseWhisper(text) {
  const match = /^[/]w(?:hisper)?\s+(?:"([^"]+)"|(\S+))\s*([^]*)$/i.exec(text)
  return match ? { to: (match[1] ?? match[2]).trim(), text: match[3].trim() } : undefined
}

// "#trade S> +7 Jur" or "#g hello": switches to a global channel and optionally sends a message to it.
export function parseChannel(text) {
  const match = /^#([a-z]+)(?:\s+([^]*))?$/i.exec(text)
  if (!match) return undefined
  const key = channelAliases.get(match[1].toLowerCase())
  if (!key) return undefined
  const entry = globalChannels.find(item => item.key === key)
  return { channel: key, target: entry?.target, text: (match[2] ?? "").trim() }
}

// Classifies an incoming colored server message (0x02c1) into its global channel tab, or "system" otherwise.
export function classifyChannelMessage(text) {
  for (const entry of globalChannels) {
    if (text.startsWith(`${entry.alias} `)) return entry.key
  }
  return "system"
}

// "/guild Name", '/invite "Two Words"' or "/who": the command (lower case, without the slash) and what follows it,
// with quotes around a name taken off, as the original client lets a name of several words be quoted.
export function parseSlash(text) {
  const match = /^[/]([a-z?][a-z\d]*)(?:\s+([^]*))?$/i.exec(text.trim())
  if (!match) return undefined
  const rest = (match[2] ?? "").trim()
  const quoted = /^"([^"]*)"$/.exec(rest)
  return { command: match[1].toLowerCase(), argument: (quoted ? quoted[1] : rest).trim() }
}

/** Whether the switches /notalkmsg and /notalkmsg2 (client/toggles.mjs) keep a line of this channel out of the chat window. */
export function keptOut(channel, { notalkmsg, notalkmsg2 }) {
  if (channel === "public" || channel === "self") return notalkmsg || notalkmsg2
  return channel === "guild" && notalkmsg2
}
