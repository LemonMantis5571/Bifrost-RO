// @ts-check
// Bot players: ordinary accounts that sign in through the same bridge as a browser and live in the world.
// Each bot runs a real GameSession (client/session.mjs) in Node with:
//   - Full Pre-Renewal builds (+7 gear, class skills, Basic Skill Lv.9, weight-safe potions/gemstones/arrows)
//   - Server-exact multi-leg A* movement (client/pathfinding.mjs), facing turns, emotes, and town routines
//   - Party Mode: auto-accepts player party invites, follows the leader across maps & Endless Tower (1F-102F),
//     obeys natural party/whisper commands, and runs tactical Pre-Renewal class AI (High Priest res/heals/buffs,
//     Tank aggro peeling & Devotion, High Wizard AoE clusters, Sniper kiting, Professor SP battery & Spell Breaker,
//     Champion Zen->Fury->Asura, and emergency potions / Token of Siegfried).
//   - Errands with rAthena's own NPCs (bots/errands.mjs): saving and storage at a Kafra, selling loot and buying
//     wings and potions at a Tool Dealer, hunting parties of bots that go out from town and come back, and
//     hunting quests from the NPCs on the fields, counted in the Quest Log (bots/quests.mjs).
import { marketBook } from "./world/economy.mjs"
import { atomicJson, worldStore } from "./world/store.mjs"
import { createWorldWorker } from "./world/worker.mjs"
import { database, provisionRoster } from "./bots/provision.mjs"
import { readRoster, saveLater } from "./bots/roster.mjs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import {
  accountStatements, batchAccountStatements, batchCharacterStatements, batchLoadoutStatements, botNames, buffs,
  buildInventory, buildSkills, buildVersion, cards, consumables, efst, emotes, homunculusSpecFor, homunculusStatements,
  homunculusTemplates, huntZones, jobOf, jobs, levelOf, places, planBattlegroundRoster, planRoster, quote, roles,
  seeded, setupStatements, skills, townSpots, townZones, wear, worldZoneFor,
} from "./bots/builds.mjs"
import {
  battlegroundQueues, chooseForQueue, freshTeamPlan, isBattlegroundMap, queueForMap, queueWants, withBattlefieldWalls,
} from "./bots/battle.mjs"
import { createAidPlan } from "./bots/recovery.mjs"
import { loadCombatData } from "./bots/elements.mjs"
import { decideAction, decideHomunculus, decideSurvival, findItem, visibleMonsters } from "./bots/combat.mjs"
import {
  canReach, distance, facingDirection, findDenseCluster, findNamedNpc, findReachablePortal, formationSpot,
  hasLineOfSight, isInstanceMap, isTowerMap, isWalkable, kiteCell, nearest, normalizeMapName, portalSprites,
  stepToward, towerGateFor, wanderTarget,
} from "./bots/navigation.mjs"
import { createGuilds, guildFounders } from "./bots/guilds.mjs"
import { ChatPacer, lines, nameIn, parseCommand, socialReply } from "./bots/social.mjs"
import { readBuffRequest } from "./bots/buffs.mjs"
import { createLlmResponder, defaultLlmConfig } from "./bots/llm.mjs"
import { worldHuntRules } from "./bots/mvps.mjs"
import { between } from "./bots/random.mjs"
import { Bot } from "./bots/bot.mjs"
import { loadCastleWarps, loadRoomWarps } from "./bots/castles.mjs"
import {
  buildTravelGraph, isTransitBlocked, kafraSprites, kafraTeleports, loadPortalAreas, loadWorldWarps, nearestSpot,
  officialTransitNpcs, planWorldRoute, warperDungeonMenus, warperFieldMenus, warperSpots, warperTownPatterns,
} from "./bots/travel.mjs"
import { branchRules, hocusRules } from "./bots/events.mjs"
import { createBotIndex, createSharedGridCache, createSignInLine, loginWaveTuning } from "./bots/scale.mjs"

export {
  ChatPacer, accountStatements, batchAccountStatements, batchCharacterStatements, batchLoadoutStatements, botNames,
  buffs, buildInventory, buildSkills, buildTravelGraph, buildVersion, canReach, cards, consumables, decideAction,
  decideHomunculus, decideSurvival, distance, efst, emotes, facingDirection, findDenseCluster, findItem, findNamedNpc,
  findReachablePortal, formationSpot, hasLineOfSight, homunculusSpecFor, homunculusStatements, homunculusTemplates,
  huntZones, isInstanceMap, isTowerMap, isTransitBlocked, isWalkable, jobOf, jobs, kafraSprites, kafraTeleports,
  kiteCell, lines, loadWorldWarps, nearest, nearestSpot, normalizeMapName, officialTransitNpcs, parseCommand, places,
  planRoster, planWorldRoute, portalSprites, roles, seeded, setupStatements, skills, socialReply, stepToward,
  towerGateFor, townSpots, townZones, visibleMonsters, wanderTarget, warperDungeonMenus, warperFieldMenus,
  warperSpots, warperTownPatterns, wear, worldZoneFor,
}

export { database }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Signs `count` bots in through the bridge at `url` (with the host's invite `token`) and keeps them busy until
 * `stop()` is called. `GameSession` reads the bridge's address from `globalThis.location`, so this runs in a
 * process of its own (scripts/bots.mjs).
 * @param {{ url: string, token: string, count: number, root: string, log?: (message: string) => void, cells: (map: string) => Promise<any>,
 *   roster?: any[], warps?: any, allowWarper?: boolean, battleground?: any, telemetry?: any }} options
 */
export async function runBots({
  url, token, count, root, log = console.log, cells, roster: customRoster, warps, allowWarper = true, battleground,
  telemetry,
}) {
  const { GameSession } = await import("../client/session.mjs")
  const loginCodec = await import("../client/login-codec.mjs")
  const { approachCell } = await import("../client/controls.mjs")
  // The client only reads its address, which a URL has too.
  globalThis.location = /** @type {any} */ (new URL(url))

  /** @type {{ stats?: Map<number, any>, rates?: Map<number, any>, equipment?: any }} */
  const combatData = battleground ? {} : await loadCombatData(root, !customRoster)
  const nativeWorldWarps = warps ?? await loadWorldWarps(root)
  const worldWarps = structuredClone(nativeWorldWarps)
  const travelGraph = buildTravelGraph(worldWarps)
  const castleWarps = await loadCastleWarps(root)
  // Warps that land on their own map (Geffen Tower, the mazes, caves, interiors): a walk across such a map hops through them.
  const roomWarps = await loadRoomWarps(root)
  // The cells each portal covers: bots keep off them while walking about (navigation.mjs withoutDoors).
  const nativePortalAreas = await loadPortalAreas(root)
  const portalAreas = structuredClone(nativePortalAreas)
  const updateTopology = mods => {
    for (const key of Object.keys(worldWarps)) delete worldWarps[key]
    Object.assign(worldWarps, structuredClone(nativeWorldWarps))
    for (const key of Object.keys(portalAreas)) delete portalAreas[key]
    Object.assign(portalAreas, structuredClone(nativePortalAreas))
    for (const mod of Object.values(mods)) {
      if (mod.enabled === false) continue
      for (const warp of mod.warps ?? []) {
        (worldWarps[warp.map] ??= []).push([warp.x, warp.y, warp.to]);
        (portalAreas[warp.map] ??= []).push([warp.x, warp.y, 0, 0])
      }
    }
    const graph = buildTravelGraph(worldWarps)
    travelGraph.clear()
    for (const [key, value] of graph) travelGraph.set(key, value)
    sharedMapGrids.clear()
  }

  // Single shared map walkability cache across all bots so 1,000 bots share one Uint8Array pair per map.
  const sharedMapGrids = createSharedGridCache(
    async map => {
      const grid = await cells(map).catch(() => undefined)
      return grid ? withBattlefieldWalls(map, grid) : undefined
    },
    map => {
      const clean = normalizeMapName(map)
      return portalAreas[clean] ?? worldWarps[clean]
    },
  )
  // Per-map ground protection tracker (Safety Wall 1x1 vs Pneuma 3x3) so Bio Lab / MVP Priests never overlap them.
  const groundCellsByMap = new Map()
  const groundCellsFor = map => {
    const key = normalizeMapName(map)
    let entry = groundCellsByMap.get(key)
    if (!entry) {
      entry = new Map()
      groundCellsByMap.set(key, entry)
    }
    return entry
  }
  const townMapSet = new Set(townZones.map(z => z.map))
  // Autonomous Bio Lab 3 (lhz_dun03) pro expeditions and Hocus Pocus / Bloody Branch / Dead Branch social events.
  const biolabRuns = {
    allowed: !customRoster && !battleground,
    nextAt: Date.now() + between(3 * 60000, 6 * 60000),
  }
  const socialEvents = {
    allowed: !customRoster && !battleground,
    nextHocusAt: Date.now() + between(hocusRules.firstAfterMs, hocusRules.firstAfterMs + 3 * 60000),
    nextBranchAt: Date.now() + between(branchRules.firstAfterMs, branchRules.firstAfterMs + 3 * 60000),
    recentFields: new Map(),
  }

  // Battleground bots (`battleground`: { name, tier }) are a roster of their own, kept apart from the world's.
  const file = path.join(root, ".bifrost", battleground ? "bg-bots.json" : "bots.json")
  // What changes while the bots play. It becomes part of `crew` below, so every bot reads it as it is now.
  const changing = {
    stopping: false,
    // Live Admin settings (LLM bot chat & Warper toggle/mode) read from .bifrost/admin-rates.json so toggles apply immediately.
    llmConfig: { ...defaultLlmConfig },
    warperConfig: { enabled: Boolean(allowWarper), mode: "all" },
    classSellers: false,
    // The MVP hunt under way, if any (mvpTick): one squad hunts at a time, so every bot's events can carry its number.
    /** @type {any} */
    activeHunt: undefined,
    // Numbers the hunts, for what a bot remembers about one hunt only: its deaths, sitting out, doors found shut.
    huntsStarted: 0,
  }
  // MVP hunts the world's bots start by themselves (bots/mvps.mjs worldHuntRules). Not for a roster a script made
  // (scripts/mvp-hunt.mjs runs its own squad) or a battleground host. The admin page's switch applies live.
  const worldHunts = {
    allowed: !customRoster && !battleground,
    enabled: true,
    nextAt: Date.now() + worldHuntRules.firstAfterMs,
    recent: new Map(),
    /** @type {any} */
    catalog: undefined,
  }
  let zenyRefill = false
  const ratesPath = path.join(root, ".bifrost", "admin-rates.json")
  const refreshAdminSettings = async () => {
    try {
      const saved = JSON.parse(await readFile(ratesPath, "utf8"))
      changing.llmConfig = {
        enabled: Boolean(saved?.llmEnabled),
        endpoint: typeof saved?.llmEndpoint === "string" && saved.llmEndpoint ? saved.llmEndpoint : defaultLlmConfig.endpoint,
        model: typeof saved?.llmModel === "string" && saved.llmModel ? saved.llmModel : defaultLlmConfig.model,
        apiKey: typeof saved?.llmApiKey === "string" ? saved.llmApiKey : "",
      }
      changing.warperConfig = {
        enabled: allowWarper && Boolean(saved?.npcs?.warper ?? saved?.helpers ?? true),
        mode: saved?.warperMode === "towns_only" ? "towns_only" : "all",
      }
      changing.classSellers = Boolean(saved?.npcs?.classSupplies ?? saved?.helpers)
      worldHunts.enabled = saved?.botMvpHunts !== false
      zenyRefill = saved?.botZenyRefill === true
    } catch {
      changing.llmConfig = { ...defaultLlmConfig }
      changing.warperConfig = { enabled: allowWarper, mode: "all" }
    }
  }
  await refreshAdminSettings()
  /** @type {any} */
  const llmTimer = setInterval(refreshAdminSettings, 6000)
  llmTimer.unref?.()
  const llm = createLlmResponder({ getConfig: () => changing.llmConfig, log })
  const saved = customRoster ? [] : await readRoster(file)
  // Protect recruited and pending companions when rotating in jobs added since the last launch.
  const companions = !battleground && saved.length ? (await worldStore(root).read()).companions : undefined
  const roster = customRoster ?? (battleground ? planBattlegroundRoster(count, saved, battleground.tier) : planRoster(count, saved, companions))
  const quotes = marketBook()
  const controls = new Map()
  const rosterUsers = new Set(roster.map(bot => bot.username))
  // Saved bots the roster no longer uses are kept, so their accounts are found again if it grows.
  const save = customRoster ? async () => {} : () => atomicJson(file, [...roster, ...saved.filter(old => !rosterUsers.has(old.username))])
  await save()
  // A bot that saves at a Kafra writes the roster a few seconds later, once for all that saved meanwhile.
  const { soon: saveSoon, flush: flushRoster } = saveLater(save, { report: error => reportOnce("bot roster", error) })
  // English map names for what bots say about where they go (the host's text tables; ids when there are none).
  const mapNames = JSON.parse(await readFile(path.join(root, ".bifrost", "locale", "en", "maps.json"), "utf8").catch(() => "{}"))
  const mapName = map => mapNames[map] ?? map

  const mapPacers = new Map()
  const pacerFor = map => {
    const key = map || "prontera"
    let p = mapPacers.get(key)
    if (!p) {
      p = new ChatPacer({ gap: 11000, own: 70000 })
      mapPacers.set(key, p)
    }
    return p
  }
  const partyPacer = new ChatPacer({ gap: 3500, own: 12000 })
  const greeted = new Set()
  // The last lines said in public, read once for every bot that hears them (onBuffRequest). `handled` is whether a bot
  // answers the request, undefined until the first to hear it has decided.
  const heardLines = new Map()
  const hearBuffRequest = event => {
    const now = Date.now()
    const key = `${event.id}:${event.text}`
    const known = heardLines.get(key)
    if (known && now - known.at < 3000) return known
    for (const [old, { at }] of heardLines) if (now - at >= 3000) heardLines.delete(old)
    const line = event.text.includes(" : ") ? event.text.slice(event.text.indexOf(" : ") + 3) : event.text
    const request = readBuffRequest(line, names)
    const heard = { at: now, line, request, named: request && nameIn(line, [...names]), handled: undefined }
    heardLines.set(key, heard)
    return heard
  }
  const announcedMvps = new Set()
  const aid = createAidPlan()
  const bots = []
  const population = createBotIndex(townMapSet)
  // What a bot does a moment later. An error in a bare timer ends the process, and with it every other bot.
  const later = (act, ms) => setTimeout(() => {
    if (changing.stopping) return
    try {
      act()
    } catch (error) {
      reportOnce("bot timer", error)
    }
  }, ms)
  // Every sign-in goes through one line, the first of each bot and those after a disconnect (scale.mjs).
  const quiet = roster.length > 16
  const { concurrency, staggerMs, reportEvery } = loginWaveTuning(roster.length)
  const signInLine = createSignInLine({ concurrency, staggerMs })
  // `telemetry` (bots/telemetry.mjs) is optional; without it the hooks below do nothing.
  const trace = (kind, who, data) => telemetry?.emit(kind, who, { hunt: changing.activeHunt?.id, ...data })

  // Battleground news for the host's terminal, gathered over a few seconds so a whole team is one line.
  const battleNews = new Map()
  const reportBattle = (key, line) => {
    const entry = battleNews.get(key) ?? { names: new Set(), timer: undefined }
    battleNews.set(key, entry)
    return name => {
      entry.names.add(name)
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        const said = line(entry.names.size)
        if (said) log(said)
        entry.names.clear()
      }, 4000)
      entry.timer.unref?.()
    }
  }
  // A bot that only took another's turn in a line is not news.
  const queuedNews = new Map()
  const queuedFor = name => {
    if (!queuedNews.has(name)) queuedNews.set(name, reportBattle(`queued:${name}`, count => (count > 1 ? `${count} battleground bots are waiting in the ${name} queue.` : undefined)))
    return queuedNews.get(name)
  }
  // The score of each match, said once however many bots see it (KVM: how many of each side still stand).
  let lastScore = ""
  const scoreNews = (map, lion, eagle) => {
    const line = `${map}: Guillaume ${lion}, Croix ${eagle}.`
    if (line !== lastScore) log(line)
    lastScore = line
  }
  const enteredNews = new Map()
  const enteredFor = map => {
    if (!enteredNews.has(map)) enteredNews.set(map, reportBattle(`entered:${map}`, count => `${count} battleground bot${count === 1 ? "" : "s"} went into ${queueForMap(map)?.name ?? "the battle"} on ${map}.`))
    return enteredNews.get(map)
  }
  const names = new Set(roster.map(bot => bot.name))
  // Tracks which maps currently have a human player so those maps run at 1.0x full speed while empty maps stay calm.
  // Deduplicated background error reporter: logs each unique error at most once per minute instead of hiding it or flooding.
  const reportedErrors = new Map()
  const reportOnce = (scope, error) => {
    const msg = error instanceof Error ? error.message : String(error)
    const key = `${scope}:${msg}`
    const now = Date.now()
    if (now - (reportedErrors.get(key) ?? 0) < 60000) return
    reportedErrors.set(key, now)
    log(`[${scope}] ${msg}`)
  }
  const humanMaps = new Set()
  const refreshHumanMaps = () => {
    try {
      humanMaps.clear()
      for (const bot of bots) {
        if (!bot.map || humanMaps.has(bot.map) || bot.session.idle) continue
        const members = bot.party?.members
        if (members) {
          let hasHumanMember = false
          for (const m of members instanceof Map ? members.values() : members) {
            if (m?.name && !names.has(m.name)) {
              hasHumanMember = true
              break
            }
          }
          if (hasHumanMember) {
            humanMaps.add(bot.map)
            continue
          }
        }
        for (const unit of bot.units.values()) {
          if (unit.kind === 0 && unit.id !== bot.accountId && unit.name && !names.has(unit.name)) {
            humanMaps.add(bot.map)
            break
          }
        }
      }
    } catch (error) {
      reportOnce("refreshHumanMaps", error)
    }
  }
  /** @type {any} */
  const humanMapsTimer = setInterval(refreshHumanMaps, 3000)
  humanMapsTimer.unref?.()
  // Where each team's bots last saw the other camp's objects, by map and camp (battle.mjs noteSightings).
  const sightings = new Map()
  const sightingsFor = (map, side) => {
    const key = `${map}:${side}`
    if (!sightings.has(key)) sightings.set(key, new Map())
    return sightings.get(key)
  }
  // Each team's plan for its match (battle.mjs freshTeamPlan): its called target, duties and area spells. The
  // server gives every match's teams new ids, so a plan never outlives its match.
  const teamPlans = new Map()
  const teamPlanFor = (map, camp) => {
    const key = `${map}:${camp}`
    if (!teamPlans.has(key)) teamPlans.set(key, freshTeamPlan())
    return teamPlans.get(key)
  }

  await provisionRoster({ roster, companions, names, combatData, customRoster, battleground, root, cells, log, save, zenyRefill })

  const founders = battleground || customRoster ? new Map() : guildFounders(roster, companions, sql => database(sql, root))
  const guilds = founders.size ? createGuilds(bots, founders) : undefined

  // What every bot of this run shares: the settings, the maps, the news and each other.
  const crew = Object.assign(changing, {
    token, root, log, battleground, telemetry, allowWarper, GameSession, loginCodec, approachCell, combatData, roster,
    bots, population, names, humanMaps, townMapSet, companions, founders, guilds, controls, quotes, llm, aid,
    worldWarps, travelGraph, castleWarps, roomWarps, portalAreas, sharedMapGrids, groundCellsFor, mapName,
    biolabRuns, socialEvents, worldHunts, greeted, announcedMvps, hearBuffRequest, pacerFor, partyPacer,
    sightingsFor, teamPlanFor, queuedFor, enteredFor, scoreNews, later, saveSoon, signInLine, quiet, trace, reportOnce,
  })

  // A host that stops during a match takes its battleground bots out of it, which rAthena counts as deserting:
  // ten minutes outside every queue. The bots did not choose to leave, so before they sign in again their two
  // queue penalties are lifted: SC_ENTRY_QUEUE_APPLY_DELAY (704) and SC_ENTRY_QUEUE_NOTIFY_ADMISSION_TIME_OUT
  // (705), declared one after the other in rAthena's status.hpp.
  if (battleground && roster.length) {
    const users = roster.map(plan => quote(plan.username)).join(", ")
    database(`DELETE s FROM sc_data s JOIN login l ON l.account_id = s.account_id WHERE l.userid IN (${users}) AND s.type IN (704, 705);`, root)
  }

  // Battleground bots take turns. Every few seconds each queue is sent the bots it wants (battle.mjs queueWants:
  // one short of a match while it waits for a player, then enough to fill both teams once a match is on), chosen
  // by their part in a team and by who played longest ago (chooseForQueue). A line that waits a long time for a
  // player lets one bot go now and then, so the faces in the queue and the lobby keep changing.
  const rotateAfterMs = 6 * 60000
  const rotatedAt = new Map()
  const fillQueues = () => {
    if (changing.stopping) return
    const now = Date.now()
    const online = bots.filter(bot => bot.map && !bot.session.idle)
    const ours = new Set(online.map(bot => bot.accountId))
    for (const queue of battlegroundQueues) {
      const playing = online.filter(bot => queue.maps.includes(bot.map))
      const lined = online.filter(bot => bot.assignment === queue.name && !queue.maps.includes(bot.map))
      const players = new Set()
      for (const bot of playing) {
        for (const [id, camp] of bot.camps) if (camp && !ours.has(id)) players.add(id)
      }
      const wants = queueWants(queue, { playing: playing.length, lined: lined.length, players: players.size })
      if (wants > 0) {
        const free = online.filter(bot => !isBattlegroundMap(bot.map) && !bot.assignment && bot.queue === "idle"
          && !bot.leavingSince && now >= bot.nextQueueAt)
        const picked = chooseForQueue(free.map(bot => ({ bot, group: bot.plan.group, playedAt: bot.playedAt })), wants)
        for (const { bot } of picked) bot.assignment = queue.name
        continue
      }
      if (playing.length || now - (rotatedAt.get(queue.name) ?? 0) < 90000) continue
      const longest = lined.filter(bot => bot.queue === "waiting" && now - bot.queueSince > rotateAfterMs)
        .sort((a, b) => a.queueSince - b.queueSince)[0]
      if (longest) {
        rotatedAt.set(queue.name, now)
        longest.leavingSince = now
        longest.session.battlegroundLeave(queue.name)
      }
    }
  }
  const queueTimer = battleground ? setInterval(() => {
    try { fillQueues() } catch (error) { reportOnce("battleground queues", error) }
  }, 3000) : undefined

  // Concurrent staggered login waves: smoothly brings up to 1,000 bots online across Rune-Midgarts
  // without overwhelming MariaDB or rAthena's login/char handshake.
  const worldWorker = !battleground
    ? await createWorldWorker({ root, bots, log, onTopology: updateTopology })
    : undefined
  let nextIndex = 0
  let failed = 0
  let nextReport = reportEvery
  // Every bot made so far, also those that have not got in yet.
  const everyone = []

  const worker = async slot => {
    await sleep(slot * staggerMs)
    while (!changing.stopping) {
      const idx = nextIndex++
      if (idx >= roster.length) break
      const plan = roster[idx]
      const bot = new Bot(plan, crew)
      everyone.push(bot)
      try {
        // Three tries are over in about as long as the login server remembers an account.
        await bot.signIn({ quiet, attempts: 3 })
        if (quiet && bots.length >= nextReport) {
          log(`${bots.length} / ${roster.length} bots online…`)
          nextReport += reportEvery
        }
      } catch (error) {
        if (changing.stopping) break
        failed++
        if (failed <= 10 || !quiet) log(`${plan.name} could not join yet and will keep trying: ${error.message}`)
      }
      bot.live()
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, roster.length) }, (_, i) => worker(i)))
  const guildTimer = guilds && setInterval(() => {
    try { guilds.tick() } catch (error) { log("Bot guilds: " + error.message) }
  }, 2500)
  const mapsPopulated = new Set(bots.map(b => b.map).filter(Boolean)).size
  log(`${bots.length} of ${roster.length} bots are playing across ${mapsPopulated} map${mapsPopulated === 1 ? "" : "s"}${bots.length < roster.length ? ` (${roster.length - bots.length} could not sign in yet and keep trying)` : ""}.`)

  /**
   * Sends a squad of signed-in bots after the MVPs of `campaign` (bots/mvps.mjs planCampaign): `leader` and
   * `members` are bot names, and the promise resolves with the result of each hunt once the campaign ends.
   */
  const startMvpHunt = async ({ leader: leaderName, members: memberNames, campaign, name = "MVP Hunters" }) => {
    const leader = bots.find(bot => bot.plan.name === leaderName)
    const members = memberNames.map(member => bots.find(bot => bot.plan.name === member)).filter(Boolean)
    if (!leader) throw new Error(`${leaderName} is not signed in.`)
    // A party the characters kept from an earlier run is left first; rAthena keeps parties between sign-ins.
    for (const bot of [leader, ...members]) if (bot.party) bot.session.partyLeave()
    await sleep(1500)
    const now = Date.now()
    leader.route = undefined
    for (const bot of members) {
      bot.errand = { kind: "member", party: name, leader, since: now }
      bot.invitedTo = name
      bot.route = undefined
      if (bot.sitting) bot.session.sit(false)
    }
    trace("squad.formed", "squad", { members: [leader, ...members].map(bot => ({ name: bot.plan.name, job: bot.plan.job, level: levelOf(bot.plan) })) })
    return new Promise(resolve => {
      leader.errand = { kind: "mvp", since: now, stage: "assemble", stageAt: now, name, members, campaign, index: -1, results: [], done: resolve }
    })
  }

  return {
    bots,
    startMvpHunt,
    stop() {
      const flushed = Promise.all([worldWorker?.stop().catch(error => log(error.message)), flushRoster()])
      changing.stopping = true
      clearInterval(guildTimer)
      clearInterval(queueTimer)
      clearInterval(llmTimer)
      clearInterval(humanMapsTimer)
      for (const bot of everyone) bot.stop()
      return flushed
    },
  }
}
