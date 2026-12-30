// The file a crew of bots is kept in (.bifrost/bots.json or bg-bots.json): reading it at the start, and writing it
// now and then while the bots play.
import { readJson } from "../world/store.mjs"

/**
 * The saved bots, none when there is no file yet. The file is the only copy of their passwords and plans, so a damaged
 * one stops the bots: taken for an empty list, the next save would write over it. The parser's own message is left
 * out, because it quotes the file.
 */
export async function readRoster(file) {
  let reason = "it is damaged"
  try {
    const saved = await readJson(file, [])
    if (Array.isArray(saved)) return saved
  } catch (error) {
    if (error.code) reason = error.code
  }
  throw new Error(`The saved bots in ${file} cannot be read (${reason}). Put a copy of that file back, or move it away to start with new bots.`)
}

/**
 * Calls `save` a few seconds after the first `soon()`, once for everything that asks meanwhile. The wait is not started
 * again by the next one: of hundreds of bots one saves every few seconds, and nothing was ever written. `flush()`
 * saves at once what still waits, and resolves when the file is written. A save that fails goes to `report`.
 */
export function saveLater(save, { waitMs = 5000, report }) {
  let timer
  let saving = Promise.resolve()
  const flush = () => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
      saving = saving.then(save).catch(report)
    }
    return saving
  }
  const soon = () => {
    if (timer) return
    timer = setTimeout(flush, waitMs)
    timer.unref?.()
  }
  return { soon, flush }
}
