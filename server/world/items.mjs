// A character's item history: what they got and lost, how, where and when, for the client's Item History window
// (client/ui/item-history.mjs). It is a Bifrost addition; the original game had none. The lines are rAthena's own item
// log, the table picklog, which rathena/start.sh indexes by character and clears of old lines. Only reading happens here.

/** How many lines one answer holds. */
export const pageSize = 50

// What each letter of picklog.type stands for (log_picktype2char in rAthena's src/map/log.cpp). A letter that is not
// here, and the bank's, which the table's own list of letters leaves out, is told as "other".
const ways = {
  T: "trade", V: "vending", P: "ground", S: "shop", N: "npc", D: "steal", C: "used", O: "made", U: "mvp", A: "command",
  R: "storage", G: "guildStorage", E: "mail", I: "auction", B: "buyingStore", $: "cash", F: "bound", Q: "quest", J: "barter",
}

const sides = { gained: "AND amount > 0", lost: "AND amount < 0" }
const largestId = 2147483647

const refusal = (status, message) => Object.assign(new Error(message), { status })

/** A number from the address, or undefined when it is not there. It goes into a query, so nothing else passes. */
function wholeNumber(text) {
  if (text === null || text === undefined || text === "") return undefined
  const value = /^\d{1,10}$/.test(text) ? Number(text) : 0
  if (value < 1 || value > largestId) throw refusal(400, "Invalid item history request")
  return value
}

/**
 * The newest lines of one character, from line `before` back when it is given. `item` keeps one item's lines and
 * `side` what was "gained" or "lost". `query` answers rows of text (server/world/database.mjs).
 * @param {(sql: string) => Promise<any[]>} query
 * @param {number} characterId
 * @param {{ before?: number, item?: number, side?: string }} [filters]
 */
export async function itemHistory(query, characterId, { before, item, side } = {}) {
  if (!Number.isSafeInteger(characterId) || characterId < 1) throw refusal(425, "Waiting for character verification")
  const from = wholeNumber(before)
  const only = wholeNumber(item)
  if (side && !Object.hasOwn(sides, side)) throw refusal(400, "Invalid item history request")
  // One line more than a page tells whether there is another page. The map stands among the numbers because it can be
  // empty, and the last column of an answer is trimmed.
  // The query's own error speaks of receipts, and tells a player nothing.
  const rows = await query(`SELECT id,UNIX_TIMESTAMP(time),type,map,nameid,amount,refine,card0,card1,card2,card3 FROM picklog`
    + ` WHERE char_id=${characterId}${from ? ` AND id<${from}` : ""}${only ? ` AND nameid=${only}` : ""} ${side ? sides[side] : ""}`
    + ` ORDER BY id DESC LIMIT ${pageSize + 1};`).catch(() => { throw refusal(503, "The item history is unavailable") })
  return {
    more: rows.length > pageSize,
    lines: rows.slice(0, pageSize).map(([id, at, type, map, nameid, amount, refine, ...cards]) => ({
      id: Number(id), at: Number(at) * 1000, way: ways[type] ?? "other", map, item: Number(nameid), amount: Number(amount), refine: Number(refine),
      cards: cards.map(Number),
    })),
  }
}
