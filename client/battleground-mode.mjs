// The battleground bots' gear as a player sees and picks it in the Battlegrounds window (Bifrost's own). The host
// keeps the choice with its settings (server/battleground-crew.mjs) and answers { bots, tier, pending? }: whether
// it runs the bots at all, the tier they wear now, and the one they change to once no bot is in a match.
//
// The parts that touch the browser (fetch) are passed in, so the rules are tested in Node.
import { ui } from "./strings.mjs"

// The host's tiers, in the order the window shows them (server/bots/builds.mjs gearTiers).
const tiers = ["budget", "standard", "bis"]

/** The host's answer, or undefined when it gave none. */
export function askBotMode(token, { fetcher = globalThis.fetch } = {}) {
  return answer(fetcher(`/battleground/${token}/mode`, { cache: "no-store" }))
}

/** Picks the bots' gear `tier`; the host answers as it does to `askBotMode`. */
export function chooseBotMode(token, tier, { fetcher = globalThis.fetch } = {}) {
  return answer(fetcher(`/battleground/${token}/mode`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tier }),
  }))
}

// 409 is the host refusing because its bots are off; it still says how things stand.
async function answer(request) {
  try {
    const response = await request
    return response.ok || response.status === 409 ? await response.json() : undefined
  } catch {
    return undefined
  }
}

/** What the window's bot selector shows for the host's answer `mode`. */
export function botModeView(mode) {
  const text = ui.battleground.bots
  const shown = mode?.pending ?? mode?.tier
  return {
    disabled: !mode?.bots,
    options: tiers.map(tier => ({ tier, ...text.tiers[tier], chosen: tier === mode?.tier, pending: tier === mode?.pending })),
    note: mode?.bots ? text.tiers[shown].note : "",
    status: !mode ? "" : !mode.bots ? text.off : mode.pending ? text.pending(text.tiers[mode.pending].name) : text.playing(text.tiers[mode.tier].name),
  }
}
