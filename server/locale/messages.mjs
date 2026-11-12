// Client messages (the English msgstringtable) and the server's own message files.
import { decoders } from "../lua/index.mjs"
import { plainText } from "./util.mjs"

/** `data/msgstringtable_.txt`: one `#` terminated message per line, indexed from 0. */
export function readMessageTable(bytes) {
  const lines = decoders.cp949(bytes).split(/\r?\n/)
  while (lines.length && lines[lines.length - 1] === "") lines.pop()
  return lines.map(line => plainText(line.replace(/#\s*$/, "")).trim())
}

/** rAthena conf/msg_conf/*.conf: `number: text` lines, `//` comments. */
export function readServerMessages(text) {
  const messages = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\d+)\s*:\s?(.*)$/.exec(line)
    if (!match) continue
    const value = plainText(match[2]).trim()
    if (value) messages[match[1]] = value
  }
  return messages
}
