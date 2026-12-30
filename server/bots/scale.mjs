// @ts-check
// Scaling & performance helpers for running up to 1,000 live bots with zero impact on human players:
//   - Shared map walkability cache so all bots on a map share one raw + door-masked Uint8Array pair
//   - Human-presence adaptive tick scheduler so human-occupied maps and active events run at full speed
//     while empty background maps tick calmly with staggered intervals.
import { withoutDoors } from "./navigation.mjs"

export const MAX_BOT_COUNT = 1000

// Only successful sign-ins join the roster. Keep map lists in that same order after warps, since
// party selection uses the order to break ties. Eligibility still comes from the bot's live state.
export function createBotIndex(townMaps) {
  const order = new Map()
  const maps = new Map()
  const errands = new Map()
  const towns = []

  function insert(list, bot) {
    const rank = order.get(bot)
    let at = list.length
    while (at && order.get(list[at - 1]) > rank) at--
    list.splice(at, 0, bot)
  }

  function move(bot, previous) {
    if (!order.has(bot) || previous === bot.map) return
    const old = maps.get(previous)
    if (old) {
      old.splice(old.indexOf(bot), 1)
      if (!old.length) maps.delete(previous)
    }
    if (!maps.has(bot.map)) maps.set(bot.map, [])
    insert(maps.get(bot.map), bot)
    const wasTown = townMaps.has(previous)
    const isTown = townMaps.has(bot.map)
    if (wasTown && !isTown) towns.splice(towns.indexOf(bot), 1)
    if (!wasTown && isTown) insert(towns, bot)
  }

  function changeErrand(bot, previous) {
    const kind = bot.errand?.kind
    if (!order.has(bot) || previous === kind) return
    errands.get(previous)?.delete(bot)
    if (!kind) return
    if (!errands.has(kind)) errands.set(kind, new Set())
    errands.get(kind).add(bot)
  }

  return {
    add(bot) {
      order.set(bot, order.size)
      move(bot, undefined)
      changeErrand(bot, undefined)
    },
    move,
    changeErrand,
    onMap: map => maps.get(map) ?? [],
    towns,
    count: kind => errands.get(kind)?.size ?? 0,
    activeOnMap(kind, map) {
      for (const bot of errands.get(kind) ?? []) if (bot.map === map) return true
      return false
    },
  }
}

/**
 * Shared per-map walkability grid cache. All bots on the same map reuse the exact same raw & door-masked
 * grid objects instead of duplicating `Uint8Array` buffers per bot (~150 MB RAM saved at 1,000 bots).
 *
 * The cells the server changes while a map runs (`cellChange`, ZC_UPDATE_MAPINFO) are left out on purpose. rAthena
 * tells them to each player by what that player sees: a cell of an Ice Wall "opens" for a bot that walks out of its
 * sight (clif_clearchar_skillunit in clif.cpp) while it still stands for the others, so one bot's word must not be
 * written here. Each bot lays the walls it was told of over these grids (withRaisedWalls in navigation.mjs).
 */
export function createSharedGridCache(loadCells, getPortals) {
  const cache = new Map()
  const inflight = new Map()
  return {
    async get(map) {
      if (!map) return undefined
      const hit = cache.get(map)
      if (hit) return hit
      if (inflight.has(map)) return inflight.get(map)
      const promise = (async () => {
        const raw = await loadCells(map).catch(() => undefined)
        if (!raw) return undefined
        const portals = getPortals?.(map)
        const walk = withoutDoors(raw, portals)
        const entry = { raw, walk }
        cache.set(map, entry)
        return entry
      })()
      inflight.set(map, promise)
      try {
        return await promise
      } finally {
        inflight.delete(map)
      }
    },
    getSync(map) {
      return cache.get(map)
    },
    clear() {
      cache.clear()
    },
    size() {
      return cache.size
    },
  }
}

/**
 * Returns a tick delay multiplier for a bot based on whether a human player is nearby or an active event
 * is running:
 *   - 1.0x (full crisp responsiveness) on any map with a human player, in a human party, or in an active
 *     event (MVP hunt, Bio Lab 3, Hocus Pocus, Branch party, Battleground, War of Emperium).
 *   - 2.2x on empty wilderness hunting maps when total bot count is large (> 150).
 *   - 3.0x in empty towns with no human players when total bot count is large (> 150).
 */
export function adaptiveTickScale({ hasHuman = false, inHumanParty = false, inActiveEvent = false, isTown = false, totalBots = 0 } = {}) {
  if (hasHuman || inHumanParty || inActiveEvent) return 1
  if (totalBots <= 150) return isTown ? 1.4 : 1
  if (isTown) return totalBots >= 500 ? 3.2 : 2.4
  return totalBots >= 500 ? 2.4 : 1.7
}

/** Tuning parameters for staggered concurrent login waves from 1 to 1,000 bots. */
export function loginWaveTuning(rosterSize) {
  if (rosterSize <= 8) return { concurrency: 3, staggerMs: 300, reportEvery: 10 }
  if (rosterSize <= 300) return { concurrency: 8, staggerMs: 140, reportEvery: 25 }
  return { concurrency: 12, staggerMs: 90, reportEvery: 50 }
}

/**
 * The one line every sign-in waits in, a bot's first and each after a disconnect: at most `concurrency` at a time,
 * first come first served, and a place is free again `staggerMs` after its last sign-in. Saving the rates restarts
 * the game server, and the whole roster coming back at once left characters stuck at 500 bots.
 */
export function createSignInLine({ concurrency, staggerMs }) {
  let free = concurrency
  const waiting = []
  const release = () => {
    if (waiting.length) waiting.shift()()
    else free++
  }
  return async signIn => {
    if (free > 0) free--
    else await new Promise(resolve => waiting.push(resolve))
    try {
      return await signIn()
    } finally {
      setTimeout(release, staggerMs)
    }
  }
}

/**
 * How long a bot waits after its `failures`th failed sign-in in a row: about 4 seconds, for the login server to
 * forget the account's last session, then twice as long each time up to two minutes. A quarter either way keeps the
 * bots of one outage from asking again together.
 */
export function signInWait(failures, random = Math.random) {
  return Math.round(Math.min(120000, 4000 * 2 ** (failures - 1)) * (0.75 + random() * 0.5))
}

/** Prunes expired entries from a timestamped Map in place to keep long-running bot memory bounded. */
export function pruneTimedMap(map, now, getExpiry, maxEntries = 200) {
  if (!map || map.size === 0) return
  for (const [key, value] of map) {
    if (getExpiry(value) <= now) map.delete(key)
  }
  if (map.size > maxEntries) {
    const drop = map.size - maxEntries
    let removed = 0
    for (const key of map.keys()) {
      map.delete(key)
      if (++removed >= drop) break
    }
  }
}
