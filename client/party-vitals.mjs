// Live party member HP and SP vitals from Bifrost's server script (rathena/npc/bifrost_party.txt).
//
// Official PACKETVER 20220406 broadcasts party HP (0x080e) but has no packet for party SP. The client
// whispers "vitals" to "npc:BifrostParty" while in a party and parses replies of the form:
//
//   bifrost:party <accountId>:<hp>/<maxHp>:<sp>/<maxSp> ...
//
// The line is consumed in GameState before reaching the chat log.

export const partyVitalsQuestion = { to: "npc:BifrostParty", text: "vitals" }
const prefix = "bifrost:party"

/**
 * Parses one `bifrost:party` reply line into `[{ accountId, hp, maxHp, sp, maxSp }]`, or returns
 * `undefined` when the line is an ordinary system message.
 */
export function parsePartyVitals(text) {
  const words = String(text).trim().split(/ +/)
  if (words[0] !== prefix) return undefined
  const entries = []
  for (let index = 1; index < words.length; index++) {
    const match = /^(\d+):(-?\d+)\/(\d+):(-?\d+)\/(\d+)$/.exec(words[index])
    if (!match) continue
    entries.push({
      accountId: Number(match[1]),
      hp: Math.max(0, Number(match[2])),
      maxHp: Number(match[3]),
      sp: Math.max(0, Number(match[4])),
      maxSp: Number(match[5]),
    })
  }
  return entries
}
