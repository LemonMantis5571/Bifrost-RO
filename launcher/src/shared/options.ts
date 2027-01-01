// The start options the window offers (bots, helper NPCs, battleground bots): what a change from the window may
// set, and what a start passes to the host (server/host-session.mjs). Shared by the main process and the window.
import type { BattlegroundBots, Helpers, LauncherState, StartOptions } from "./api"

// npm start's --bots takes 1 to 1000 (scripts/host.mjs); 0 is none.
export const maxBots = 1000
export const battlegroundTiers: BattlegroundBots[] = ["off", "budget", "standard", "bis"]
export const defaultOptions: StartOptions = { bots: 0, helpers: "off", battlegroundBots: "off" }

// The options after a change from the window or the settings file, with anything out of range left as it was.
export function changeOptions(current: StartOptions, change: Partial<StartOptions>): StartOptions {
  const bots = Number(change.bots)
  return {
    bots: change.bots === undefined || !Number.isFinite(bots) ? current.bots : Math.min(maxBots, Math.max(0, Math.round(bots))),
    // "custom" comes only from Bifrost's own settings: the window turns helpers on or off.
    helpers: change.helpers === "on" || change.helpers === "off" ? change.helpers : current.helpers,
    battlegroundBots: battlegroundTiers.includes(change.battlegroundBots as BattlegroundBots) ? change.battlegroundBots! : current.battlegroundBots,
  }
}

// What Bifrost has saved for the options it keeps itself; the admin page changes them too.
export interface SavedHostOptions {
  helpers: Helpers
  battlegroundBots: BattlegroundBots
}

/**
 * The worker's start parameters. Helpers and battleground bots are passed only when the player changed them here,
 * so a start never undoes what the admin page set; bots are passed every time, as npm start takes them.
 */
export function startParams(options: StartOptions, saved?: SavedHostOptions) {
  return {
    bots: options.bots,
    helpers: options.helpers !== "custom" && options.helpers !== saved?.helpers ? options.helpers : undefined,
    bgBots: options.battlegroundBots !== saved?.battlegroundBots ? options.battlegroundBots : undefined,
  }
}

// Whether the running host started with other options than the window shows, so a restart would change something.
export const needsRestart = (options: StartOptions, running?: StartOptions) =>
  Boolean(running) && (["bots", "helpers", "battlegroundBots"] as const).some(key => options[key] !== running![key])

// Whether the folder shown can be started with. One that Bifrost found by itself has already shown a readable data.grf
// (findGameFolders), so it counts before the player has chosen it.
export const folderReady = ({ folder, folderOk, folderProblem, suggestions }: Pick<LauncherState, "folder" | "folderOk" | "folderProblem" | "suggestions">) =>
  folderOk || (!folderProblem && folder !== undefined && suggestions.includes(folder))
