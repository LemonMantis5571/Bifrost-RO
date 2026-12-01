// The battleground bots' crew as the host runs it (Bifrost's own): one process of scripts/bots.mjs --battleground
// <tier>, kept in step with the saved settings in .bifrost/admin-rates.json. Those settings are the one source of
// truth: the admin page writes them, and so does a player who picks the bots' gear in the game's Battlegrounds
// window (`choose`, through server/web.mjs).
//
// Turning the bots off stops them at once. A new gear tier never pulls bots out of a match: the crew is told the
// tier the host wants, signs out by itself once none of its bots is in a match (scripts/bots.mjs), and the next
// crew starts with that tier. Until then the new tier is `pending`.
import { readSavedRates, saveRates } from "./admin.mjs"

const wantedTier = settings => (settings.battlegroundBots ? settings.battlegroundTier : undefined)

/**
 * `start(tier)` starts a crew: a child process with an IPC channel, or nothing when it cannot start yet (the
 * bridge is not up). `sync(settings)` is called with the saved settings whenever they may have changed.
 */
export function createBattlegroundCrew({ root, start }) {
  let crew // { tier, child }: the crew that runs now
  let closed = false

  function sync(settings) {
    const wanted = wantedTier(settings)
    if (crew && wanted) {
      // Its own tier again calls off a change that was waiting. A crew on its way out may have closed its
      // channel already; the callback keeps that from being an error.
      crew.child.send({ tier: wanted }, () => {})
      return
    }
    crew?.child.kill()
    crew = undefined
    if (wanted && !closed) launch(wanted)
  }

  function launch(tier) {
    const child = start(tier)
    if (!child) return
    const running = { tier, child }
    crew = running
    child.on("exit", () => {
      if (crew !== running) return
      crew = undefined
      // A crew that left for another tier is followed at once by one with it. A crew that failed is started
      // again only by the next change of settings, so a broken one does not restart over and over.
      readSavedRates(root).then(settings => {
        if (wantedTier(settings) !== tier) sync(settings)
      })
    })
  }

  /** What the bots wear now, and the tier they change to once no bot is in a match. */
  async function state() {
    const settings = await readSavedRates(root)
    const wanted = wantedTier(settings)
    const pending = crew && wanted && wanted !== crew.tier ? wanted : undefined
    return { bots: settings.battlegroundBots, tier: crew?.tier ?? settings.battlegroundTier, ...(pending && { pending }) }
  }

  return {
    sync,
    state,
    /** A player's choice of gear, saved with the host's settings; nothing changes while the host has the bots off. */
    async choose(tier) {
      const settings = await readSavedRates(root)
      if (settings.battlegroundBots) sync(await saveRates(root, { ...settings, battlegroundTier: tier }))
      return state()
    },
    close() {
      closed = true
      crew?.child.kill()
      crew = undefined
    },
  }
}
