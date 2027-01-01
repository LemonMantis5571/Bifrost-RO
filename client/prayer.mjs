// The Super Novice's prayer to the guardian angel: three lines said in a row in the open chat. The client knows them and
// tells the server (CZ_CHOPOKGI), which answers with Fury when the character's base EXP stands at a full tenth of the
// level: 10.0 %, 20.0 % and so on (clif_parse_NoviceExplosionSpirits). The lines are the original client's (messages 790
// to 793), which asks for other lines before and after them; Bifrost does not.
export const prayerLines = name => ["Dear angel, can you hear my voice?", `I am ${name} Super Novice~`, "Help me out~ Please~ T_T"]

// Capitals and spaces are easily missed by hand, so they do not count.
const plain = text => text.toLowerCase().replace(/\s+/g, " ").trim()

/** Hears every line the character says in the open chat, and runs `onPrayed()` after the last line of a whole prayer. */
export function createPrayer(onPrayed) {
  let said = 0
  return {
    hear(name, text) {
      const lines = prayerLines(name).map(plain)
      const line = plain(text)
      // A wrong line ends the prayer, and may be the first of a new one.
      said = line === lines[said] ? said + 1 : line === lines[0] ? 1 : 0
      if (said < lines.length) return
      said = 0
      onPrayed()
    },
  }
}
