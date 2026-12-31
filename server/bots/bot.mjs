// @ts-check
// One bot player: an ordinary character that a script plays. It runs the browser client's own GameSession
// (client/session.mjs) in Node, keeps what the server tells it, and decides a few times a second what to do next.
// What the bots of a run share (settings, maps, news, each other) is `crew`, made by runBots in ../bots.mjs.
import { runBattleTick } from "./battle-tick.mjs"
import { applyWorldCommand, buildWorldView } from "./companion.mjs"
import { careerJob, trainingGround } from "./careers.mjs"
import { merchants } from "./market.mjs"
import { chooseLifeGoal, createLife, remember } from "../world/life.mjs"
import { huntZones, jobOf, levelOf, seeded } from "./builds.mjs"
import { freshFieldState } from "./battle.mjs"
import { companionRecovery } from "./combat.mjs"
import { normalizeMapName } from "./navigation.mjs"
import { potionCount } from "./errands.mjs"
import { stillness } from "./telemetry.mjs"
import { between } from "./random.mjs"
import { worldCostsFrom } from "./travel.mjs"
import { adaptiveTickScale, pruneTimedMap, signInWait } from "./scale.mjs"
import { livePosition, setGrid } from "./player/place.mjs"
import { sample } from "./player/trace.mjs"
import { handleCommand, partyLeader, withParty } from "./player/chat.mjs"
import { orderBuffs, shareOf } from "./player/help.mjs"
import { walkRandom, walkToward } from "./player/walking.mjs"
import { combatContext, executeAction, talkTo } from "./player/actions.mjs"
import { avoids } from "./player/travelling.mjs"
import { endErrand } from "./player/errands.mjs"
import { partyTick } from "./player/party.mjs"
import { guildTick, resetGuild } from "./player/guild.mjs"
import { roamTick, soloTick } from "./player/solo.mjs"
import { hear } from "./player/events.mjs"

/**
 * What a bot does at each kind of event (player/hears/), by the event's name in client/map-events.mjs.
 * @typedef {Record<string, (bot: Bot, event: any, now: number) => void>} Hears
 */

export class Bot {
  /** @type {Record<string, any> & { bots: Bot[] }} what the bots of this run share */
  crew
  plan
  job
  session
  accountId
  map = ""
  position
  grid
  walkGrid
  speed = 150
  walkFrom
  walkTo
  lastConfirmedFrom
  walkStart = 0
  walkEnd = 0
  walkConfirmed = false
  pendingMoveAt = 0
  moveMisses = 0
  hp = 0
  maxHp = 0
  sp = 0
  maxSp = 0
  spirits = 0
  opt1 = 0
  opt2 = 0
  sitting = false
  dead = false
  deadSince = 0
  // The map's shared grids as they were read, and the cells of raised walls this bot was told of ("x,y" -> cell
  // type): `grid` and `walkGrid` are the first with the second laid over them (raiseWalls).
  openGrids
  walls = new Map()
  wallsDue = false
  // The way to the wall that cuts the bot off from where it wants to be ({ grid, target, route }).
  wallWalk
  // Where and when this bot died lately (bots/recovery.mjs noteDeath), so it keeps away from where it keeps dying.
  deaths = []
  // When the bot last asked to walk somewhere, and how long it has stood within two cells while asking: the
  // stranded rescue in soloTick (strandedRescue).
  walkWantedAt = 0
  strandedFor = stillness({ slack: 2 })
  strandedRescueAt = 0
  // The free cell a resting bot walks to before it sits, and until when it tries.
  restSpot
  target
  units = new Map()
  groundItems = new Map()
  lootAttempts = new Map()
  inventory = new Map()
  learnedSkills = new Map()
  statuses = new Map()
  cooldowns = new Map()
  aggroTargets = new Map()
  failedResTargets = new Map()
  lastSkillSent
  pendingItemSkillTarget
  homun
  enteredMapAt = 0
  waiters = []
  companion
  life
  worldNews = []
  worldTrade
  worldResting = false
  worldSettingsKey
  worldExplore
  marketConfig
  marketPrices = {}
  marketShops = new Map()
  marketCart = new Map()
  marketHasCart = false
  marketOpen = false
  marketUntil = 0
  marketNext = 0
  // While a shop is being set up (the cart on its way, a walk to its spot, the cast): the bot starts nothing else.
  marketSetupUntil = 0
  marketCartAsked = 0
  marketSpent = 0
  marketDay = 0
  marketBrowsing
  marketStockIds = new Set()

  // Party & Endless Tower state.
  party
  partyOrder = "follow" // "follow" | "stay" | "sit"
  stance = "balanced"   // "balanced" | "aggressive" | "passive"
  wantTower = false
  portalRequested = false
  floorCleared = false
  towerCooldownUntil = 0
  nextNpcAttemptAt = 0
  busyDialog = false
  npcQueue = []
  npcWake
  sleepWake
  // The ways out this bot found shut, each until it is tried again (travel.mjs blockedForMs).
  blockedShortcuts = new Map()
  blockedEdges = new Map()
  blockedEdgesHunt = 0
  noWarperMaps = new Map()
  homeUnreachableUntil = 0
  // Whether the bot is signing in now, and how many sign-ins in a row have failed (scale.mjs signInWait).
  entering = false
  signInFailures = 0
  // Until when a bot that fell gathers with its party again (combat.mjs regroupAfterDefeat).
  recoverUntil = 0
  // What a bot with a workshop is making now (bots/workshop.mjs).
  crafting
  route
  unreachableWarnedMap = ""

  // Pacing & combat timestamps.
  // Pre-Renewal Gravitation Field holds its caster in place for the field's life (rAthena status.cpp gives
  // SC_GRAVITATION with val3 BCT_SELF a movement restriction) and makes the caster's other skills deal no damage
  // (skill.cpp skill_attack). The bot treats that time as one long cast: every check that waits for a cast to
  // end also waits for the field. Bjorn and Ragnhild sent walks into it and counted them as refused.
  castEnd = 0
  castingSkill
  anchoredUntil = 0
  // The after-cast delay of the bot's last skill (combat.mjs afterCastDelays), and which send it was counted for:
  // a skill that hits many times (Meteor Storm's meteors) starts it once.
  actDelayUntil = 0
  actDelayFor = 0
  get castingUntil() {
    return Math.max(this.castEnd, this.anchoredUntil)
  }
  set castingUntil(value) {
    this.castEnd = value
  }
  lastActionAt = 0
  lastMoveAt = 0
  lastItemAt = 0
  lastAttack = 0
  lastSafetyWallAt = 0
  lastPneumaAt = 0
  lastWebAt = 0
  lastSanctuaryAt = 0
  lastMagniAt = 0
  lastMobSeenAt = 0
  lastFlyWingAt = 0
  lastPruneAt = 0
  cityDistrict
  cityTourEndsAt = 0
  lastLexAt = 0
  lastExhaleAt = 0
  lastLpAt = 0
  lastSongAt = 0
  performingUntil = 0
  catchingUp = false
  lastQuagAt = 0
  lastFogAt = 0
  lastDispellAt = 0
  lastJokeAt = 0
  lastMemorizeAt = 0
  lastGloriaAt = 0
  lastPressureAt = 0
  lastGrandCrossAt = 0
  lastHeadCrushAt = 0
  lastHammerAt = 0
  lastDemoAt = 0
  lastPitcherAt = 0
  lastCoatAt = 0
  aoeCycle = 0
  // What players asked this bot to cast (bots/buffs.mjs), oldest first, and how long a song asked for plays on
  // without a fight to play it for.
  buffOrders = []
  lastBuffOrder
  lastBuffOrderAt = 0
  encoreUntil = 0
  forceHealUntil = 0
  forceResUntil = 0
  forceSpUntil = 0
  nextTownPauseUntil = 0
  townGoal

  // Errands (bots/errands.mjs): the one under way ({ kind: "town" | "party" | "member", ... }), when the next
  // may start, the party this bot was asked to join, its Zeny and weight (in tenths, as rAthena sends them),
  // when a hunter last came out of town and how long it hunts before going back, and its town for errands.
  #errand
  get errand() { return this.#errand }
  set errand(value) {
    const previous = this.#errand?.kind
    this.#errand = value
    this.crew.population.changeErrand(this, previous)
  }
  nextErrandAt = 0
  invitedTo
  zeny = 0
  weight = 0
  maxWeight = 0
  huntStartedAt = Date.now()
  huntLengthMs = 0
  baseTown
  keepIds
  // Quests (bots/quests.mjs): the Quest Log as the server sends it (quest id -> { objectives }), the monsters its
  // quests forbid killing, when the next quest may be looked for, and quest givers left alone for a while
  // (npc name -> until), such as one that did not hand out its quest.
  questLog = new Map()
  spared = new Set()
  adventureProgress
  adventureCheckedAt = 0
  nextAdventureAt = 0
  adventureCooldowns = new Map()
  lastHuntWake = 0
  nextQuestAt = 0
  giversOff = new Map()

  // Battleground state: this bot's team (the server's bg_id), everyone's team, teammates' HP and their places
  // on the minimap (also out of sight), the other team's base, and where it stands with the queue ("idle",
  // "applying", "waiting" or "entering").
  camp = 0
  // The War of Emperium: this bot's guild (0 for none) and the guilds allied with it.
  guildOrder
  // The map this bot found no way to its guild's war from.
  /** @type {string | undefined} */
  stranded = undefined
  guildId = 0
  guildAllies = new Set()
  // Whether guilds fight on this map now, as the server says (ZC_MAPPROPERTY_R2, MAPPROPERTY_AGITZONE).
  siege = false
  camps = new Map()
  teamHealth = new Map()
  teamPositions = new Map()
  enemyBase
  ownBase
  // The other team's area spells this bot has seen (battle.mjs, noteDanger), the enemy it is going after, how
  // long it takes to notice a casting circle, and where in a line of its team it walks.
  dangers = new Map()
  focus
  reactionMs = 0
  lane = 0
  // The last Body Relocation (Snap) sent and where the bot stood then; whether it is backing off hurt (battle.mjs
  // retreating), when and where it started falling back to its healer, and until when it does not try again
  // after a fall-back that got nowhere.
  snapTried
  backingOff = false
  fallingBack
  fallBackAfter = 0
  // In a match: its duty in the team (battle.mjs dutyFor), its row and spot in the formation, until when it
  // gathers with its respawn wave, since when a front line has waited for its rows on the march, and when it
  // last used each skill (playbooks.mjs battleMove `every`).
  duty
  line
  spot
  regroupUntil = 0
  waitingSince = 0
  march = {}
  marchPatience = 5000
  independentFocus = false
  lastMoves = new Map()
  // When something last hit this bot or cut its cast off (battle.mjs castWindowMs), how long each skill's cast
  // bar lasted last time (combat.mjs castWouldBreak), and the status a skill it is casting was counted on to give
  // (a Devotion, a buff), taken back if the cast is cut off or refused.
  lastHitAt = 0
  castTimes = new Map()
  pendingMark
  queue = "idle"
  queueSince = 0
  nextQueueAt = 0
  // The battleground this bot was sent to queue for (the roster's turns, `fillQueues` below), when it last
  // fought in one, and when it was asked to step out of a line that waited too long.
  assignment
  playedAt = 0
  leavingSince = 0
  // In Tierra Gorge and Flavius: the camp it fights for ("guillaume" or "croix"), what it has heard of the
  // battle (battle.mjs noteAnnouncement), and the route of a long walk across the field.
  side
  field = freshFieldState()
  longWalk
  // Hunt telemetry: when this bot's vitals were last written, how long it has stood on one cell (and the length at
  // which that is next reported, which grows so a bot stuck for minutes is not reported every few seconds), and
  // how long it has trailed its party's leader.
  lastSampleAt = 0
  stillFor = stillness()
  stuckMark = 12000
  // The last branch of a party member's turn and of its route step, for the telemetry's stuck events.
  /** @type {string | undefined} */
  tickBranch = undefined
  /** @type {string | undefined} */
  routeNote = undefined
  lagSince = 0
  lagMark = 20000

  // Its look for the Field Journal, its own chances (random.mjs), and its job level and attribute points (careers.mjs).
  look
  random
  jobLevel
  training
  // Its place among the founders of a bot guild and until when it waits to found it; what the server says of its guild
  // (bots/guilds.mjs), and whether it said no to a war its guild was called to.
  guildSeat
  foundingUntil = 0
  guildName
  guildMaster
  guildEmblem
  guildRivals
  guildSize
  guildPoints
  guildRefresh
  approved
  knownRelations
  lastCampaign
  declinedWar
  // The guild hall: when it is next asked for, and whether the server has none.
  nextHallAt
  hallUnavailable
  // The living world: when it last left a party, and the leader it last remembered (world/life.mjs).
  worldLeaveAt
  lastRememberedLeader
  // The cast the server has not answered and how often ({ key, count }), the gate it tries to get through ({ key,
  // since }), and the danger it last stepped out of, the way it last wrote down and the NPC whose doorstep it last
  // answered, each so that it is done once.
  unanswered
  gateTry
  dodged
  routeTraced
  touchedNpc
  // When it last ran from a corner, picked something up or changed its ammunition.
  lastEscapeAt
  lastLootAt
  nextAmmoAt
  // Better gear, supplies and the workshop: when it next looks after each.
  nextUpgradeAt
  nextGearAt
  nextSupplyAt
  workshopTripAt
  workshopAt
  abyssStarted
  // In an MVP hunt: how often it died in it ({ hunt, count }), the hunt it sits out, and when the squad's wait was
  // last added up.
  huntDeaths
  sittingOut
  lastWaitSample

  constructor(plan, crew) {
    this.crew = crew
    this.plan = plan
    this.guildSeat = this.crew.founders.get(plan.username)
    this.foundingUntil = this.guildSeat === undefined ? 0 : Date.now() + 100000
    this.companion = this.crew.companions?.[plan.username]
    this.job = jobOf(plan.job)
    // Live appearance for the Field Journal's companion portraits; refined on sign-in and `look` packets.
    this.look = {
      job: this.job.id, sex: plan.sex === "F" ? "Female" : "Male", hair: plan.hair ?? 1,
      hairColor: plan.hairColor ?? 0, clothesColor: plan.clothesColor ?? 0,
      weapon: 0, shield: 0, headTop: 0, headMid: 0, headBottom: 0, robe: 0,
    }
    // Seeded from the whole name, so no two bots move in step.
    this.random = seeded([...plan.name].reduce((hash, letter) => Math.imul(hash ^ letter.charCodeAt(0), 16777619), 2166136261) ^ Date.now())
    this.reactionMs = between(250, 750, this.random)
    this.lane = Math.round((this.random() - 0.5) * 12)
    this.marchPatience = between(2500, 6500, this.random)
    this.independentFocus = this.random() < 0.55
    // The first errand comes a few minutes in, at a different moment for each bot, so a town does not empty at once.
    this.nextErrandAt = Date.now() + between(15000, 90000, this.random)
    this.huntLengthMs = between(10 * 60000, 30 * 60000, this.random)
    this.session = new this.crew.GameSession(this.crew.loginCodec, event => hear(this, event))
  }

  pause(ms, { fixed = false } = {}) {
    const scale = fixed ? 1 : adaptiveTickScale({
      hasHuman: Boolean(this.map && this.crew.humanMaps.has(this.map)),
      inHumanParty: withParty(this),
      inActiveEvent: this.plan.role === "battleground"
        || Boolean(this.guildOrder)
        || ["mvp", "biolab", "hocus", "branch"].includes(this.errand?.kind)
        || (this.errand?.kind === "member" && ["mvp", "biolab", "hocus", "branch"].includes(this.errand.leader?.errand?.kind)),
      isTown: this.crew.townMapSet.has(this.map),
      totalBots: this.crew.bots.length,
    })
    const delay = Math.max(50, Math.round(ms * scale))
    return /** @type {Promise<void>} */ (new Promise(resolve => {
      const timer = setTimeout(() => {
        this.sleepWake = undefined
        resolve()
      }, delay)
      this.sleepWake = () => {
        clearTimeout(timer)
        this.sleepWake = undefined
        resolve()
      }
    }))
  }

  wake() {
    this.sleepWake?.()
  }

  until(predicate, description, ms = 15000) {
    return new Promise((resolve, reject) => {
      const done = (error, event) => {
        clearTimeout(timer)
        this.waiters = this.waiters.filter(item => item !== listen)
        if (error) reject(error)
        else resolve(event)
      }
      const listen = event => {
        if (event.type === "error") done(new Error(event.message))
        else if (predicate(event)) done(null, event)
      }
      const timer = setTimeout(() => done(new Error(`${this.plan.name} timed out waiting for ${description}.`)), ms)
      this.waiters.push(listen)
    })
  }

  say(text) {
    this.session.say(this.plan.name, text)
  }

  partySay(text) {
    this.session.partySay(this.plan.name, text)
  }

  // Bifrost's host-side controls operate through this bot's ordinary packets, never by editing live inventory rows.
  worldView() {
    return buildWorldView(this, partyLeader(this))
  }

  worldPulse(companion, savedLife) {
    this.life ??= createLife(this.plan.name, savedLife)
    const key = JSON.stringify([companion?.owner, companion?.benched, companion?.settings, this.party?.name])
    this.companion = companion
    if (key !== this.worldSettingsKey) {
      this.worldSettingsKey = key
      this.stance = companion && !companion.benched ? companion.settings?.stance ?? "balanced" : "balanced"
      this.partyOrder = companion && !companion.benched && companion.settings?.movement === "stay" ? "stay" : "follow"
    }
    if (companion?.benched && this.party && Date.now() - (this.worldLeaveAt ?? 0) > 3000) {
      this.worldLeaveAt = Date.now()
      this.session.partyLeave()
    }
    const actualLeader = partyLeader(this)
    if (companion?.owner && actualLeader && !this.crew.names.has(actualLeader.name) && actualLeader.accountId !== companion.owner.accountId && Date.now() - (this.worldLeaveAt ?? 0) > 3000) {
      this.worldLeaveAt = Date.now()
      this.session.partyLeave()
    }
    if (this.marketOpen && this.party) {
      this.session.vendingClose()
      this.marketOpen = false
    }
    const now = Date.now()
    const inTown = this.crew.townMapSet.has(this.map)
    const previousGoal = this.life.goal
    const goal = chooseLifeGoal(this.life, {
      name: this.plan.name,
      inTown,
      resting: this.sitting,
      bagFull: this.maxWeight > 0 && this.weight / this.maxWeight > 0.45,
      canQuest: !withParty(this),
    }, now)
    if (withParty(this)) this.worldExplore = undefined
    if (now >= this.foundingUntil && goal !== previousGoal && goal === "explore" && !this.party && !this.errand && this.hp > this.maxHp * 0.6 && this.weight < this.maxWeight * 0.45) {
      const cost = worldCostsFrom(this.crew.travelGraph, this.map, { maxCost: 4 })
      // Never without potions, and never where it keeps dying: Lighthalzen's bots set out with none and died over and over.
      const zone = potionCount(this.inventory) < 10
        ? undefined
        : huntZones
          .filter(zone => zone.map !== this.map && zone.level <= levelOf(this.plan) && zone.level >= levelOf(this.plan) - 25 && !avoids(this, zone.map, now))
          .sort((a, b) => (this.life.visits[a.map] ?? 0) - (this.life.visits[b.map] ?? 0))
          .slice(0, 6)
          .find(zone => cost(zone.map) !== undefined)
      if (zone) this.worldExplore = { zone, until: this.life.goalUntil }
    }
    // A merchant in the mood to trade opens its own shop; the errand would take the same loot to a Tool Dealer first.
    if (goal !== previousGoal && goal === "market" && this.marketConfig?.enabled && merchants.has(this.job.name)) {
      this.marketNext = Math.min(this.marketNext, now)
    } else if (goal !== previousGoal && (goal === "story" || goal === "market")) {
      this.nextErrandAt = Math.min(this.nextErrandAt, now)
    }
    if (this.map && !this.life.visits[this.map]) {
      this.life.visits[this.map] = now
      this.life.visits = Object.fromEntries(Object.entries(this.life.visits).slice(-48))
      remember(this.life, { kind: "discovery", map: this.map }, now)
      if (Object.keys(this.life.visits).length > 1) {
        this.worldNews.push({ kind: "discovery", map: this.map, text: `reached ${this.crew.mapName(this.map)} for the first time.` })
      }
    }
    const leader = partyLeader(this)
    if (!leader) this.lastRememberedLeader = undefined
    if (leader && leader.name !== this.plan.name && leader.name !== this.lastRememberedLeader) {
      remember(this.life, { kind: "party", who: leader.name, map: this.map }, now)
      this.lastRememberedLeader = leader.name
    }
  }

  async worldCommand(command) {
    return applyWorldCommand(this, command, partyLeader(this), (order, from) => handleCommand(this, order, from))
  }

  /** Renews this bot's share of the common buffs on a whole squad of bots, before a fight. */
  refreshBuffs(squad, until) {
    const buffs = shareOf(this, { buffs: [], common: true }, squad)
    const coats = Boolean(this.job.coats)
    if (buffs.length || coats) orderBuffs(this, buffs, { askerId: this.accountId, everyone: true, coats, until })
  }

  /**
   * Signs the bot in when its turn in the line comes, and after a failure again, up to `attempts` times with a
   * growing wait between them. The login server remembers an account for a few seconds after it leaves, and
   * refuses it meanwhile.
   */
  async signIn({ quiet = false, attempts = 1 } = {}) {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.crew.signInLine(() => this.enter(quiet))
        break
      } catch (error) {
        this.session.close()
        this.signInFailures++
        if (this.crew.stopping || attempt >= attempts) throw error
      } finally {
        this.entering = false
      }
      await this.pause(signInWait(this.signInFailures, this.random), { fixed: true })
    }
    this.signInFailures = 0
    // The others (the guilds, the world's snapshot, the errands) only ever meet bots that have been in the world.
    if (!this.crew.bots.includes(this)) {
      this.crew.bots.push(this)
      this.crew.population.add(this)
    }
  }

  async enter(quiet) {
    // A host that stops while bots wait in the line signs no more of them in.
    const goOn = () => {
      if (this.crew.stopping) throw new Error("The bots are signing out.")
    }
    goOn()
    this.entering = true
    // A disconnected bot may have been expelled while offline. Re-establish membership from server
    // packets before accepting new orders, rather than retaining a stale guild or its orders.
    resetGuild(this)
    const { plan } = this
    this.session.connect(this.crew.token, plan.username, plan.password)
    const list = await this.until(event => event.type === "characters", "the character list")
    goOn()
    const mine = list.characters.find(character => character.name === plan.name) ?? list.characters[0]
    if (!mine) throw new Error(`${plan.name} has no character on this account.`)
    // The map server only sends Zeny when it changes; the character list carries what the bot starts with.
    this.zeny = mine.zeny ?? 0
    if (plan.career) {
      this.job = careerJob(plan, mine.job, this.job)
      this.jobLevel = mine.jobLevel
      this.training = {}
      this.plan.level = mine.level
      this.plan.home = trainingGround(mine.level, huntZones)
    }
    this.look = {
      job: mine.job ?? this.job.id, sex: plan.sex === "F" ? "Female" : "Male", hair: mine.hair ?? plan.hair ?? 1,
      hairColor: mine.hairColor ?? plan.hairColor ?? 0, clothesColor: mine.clothesColor ?? plan.clothesColor ?? 0,
      weapon: mine.weapon ?? 0, shield: mine.shield ?? 0,
      headTop: mine.headTop ?? 0, headMid: mine.headMid ?? 0, headBottom: mine.headBottom ?? 0, robe: mine.robe ?? 0,
    }
    // A new session is in no battleground queue, whatever the last one was waiting for.
    this.queue = "idle"
    this.assignment = undefined
    this.leavingSince = 0
    this.session.select(mine.slot)
    // A character server that never sends the bot on to the map (seen when 500 bots signed in again at once after
    // a game server restart) left the session between servers, neither playing nor idle, so `live` never signed
    // the bot in again. `signIn` closes the session of any sign-in that fails, so the next one starts afresh.
    await this.until(event => event.type === "map", "the map")
    this.entering = false
    setGrid(this, this.map, await this.crew.sharedMapGrids.get(this.map))
    if (!quiet) this.crew.log(`${plan.name} the ${plan.job} is in ${this.map} at ${this.position.x},${this.position.y} (${plan.role}/${this.job.archetype}).`)
  }

  campaignOrder(order) {
    if (order && this.errand) endErrand(this)
    this.guildOrder = order
    this.route = undefined
    this.target = undefined
    if (order && this.sitting && !this.dead) this.session.sit(false)
    this.wake()
  }

  // ---- errands (bots/errands.mjs) ----

  // ---- MVP hunting (bots/mvps.mjs; Bifrost's own) ----

  // ---- hunting quests (bots/quests.mjs) ----

  /** A battleground bot: waits in the lobby queue, and in a match fights the other team with its class AI. */
  async battleTick() {
    return runBattleTick(this, {
      isStopping: () => this.crew.stopping,
      teamPlanFor: this.crew.teamPlanFor,
      sightingsFor: this.crew.sightingsFor,
      pause: ms => this.pause(ms),
      livePosition: now => livePosition(this, now),
      talkNpc: id => talkTo(this, id),
      combatContext: (now, here) => combatContext(this, now, here),
      executeAction: (action, now) => executeAction(this, action, now),
      walkRandom: (center, radius) => walkRandom(this, center, radius),
      walkToward: goal => walkToward(this, goal),
    })
  }

  stop() {
    this.wake()
    this.session.close()
  }

  async live() {
    await this.pause(between(1000, 5000, this.random))
    while (!this.crew.stopping) {
      try {
        if (this.session.idle) {
          if (this.signInFailures) await this.pause(signInWait(this.signInFailures, this.random), { fixed: true })
          else await this.pause(between(12000, 22000, this.random))
          // An outage fails for every bot alike, so its reason is said once a minute and not once a bot.
          if (!this.crew.stopping) await this.signIn({ quiet: this.crew.quiet }).catch(error => {
            if (!this.crew.stopping) this.crew.reportOnce("bot sign-in", `${this.crew.quiet ? "Bots" : this.plan.name} cannot sign in and will keep trying: ${error.message.replace(`${this.plan.name} timed`, "Timed")}`)
          })
          continue
        }
        if (this.worldTrade) {
          if (Date.now() - this.worldTrade.at > 30000) {
            this.session.tradeCancel()
            this.worldTrade = undefined
          } else {
            await this.pause(500)
            continue
          }
        }
        if (this.crew.telemetry && this.crew.activeHunt && (this.errand?.kind === "mvp" || this.errand?.kind === "member")) sample(this, Date.now())
        if (this.plan.role === "battleground") {
          if (this.dead) {
            // Back on the feet at the team's base; KVM has already counted the loss.
            await this.pause(between(2500, 5000, this.random))
            if (this.crew.stopping) break
            this.session.respawn()
            await this.until(event => event.type === "changeMap" || event.type === "map" || event.type === "revive", "a respawn", 10000).catch(() => {})
            continue
          }
          await this.battleTick()
        } else if (this.guildOrder && this.guildId) {
          await guildTick(this)
        } else if (withParty(this)) {
          const settings = this.companion?.settings
          const now = Date.now()
          const owner = partyLeader(this)
          const recovery = settings && companionRecovery(combatContext(this, now, this.position), {
            settings, owner, besideOwner: Boolean(owner && normalizeMapName(owner.map) === this.map),
            resting: this.worldResting, castingUntil: this.castingUntil,
          })
          if (recovery?.type === "wait") {
            await this.pause(250)
          } else if (recovery?.type === "rest") {
            this.worldResting = true
            if (!this.sitting) this.session.sit(true)
            await this.pause(900)
          } else if (recovery) {
            this.worldResting = true
            executeAction(this, recovery, now)
            await this.pause(450)
          } else {
            this.worldResting = false
            if (this.sitting && !this.dead && settings && this.partyOrder !== "sit") {
              this.session.sit(false)
              await this.pause(250)
            } else if (settings?.movement === "roam" && !this.dead) await roamTick(this)
            else await partyTick(this)
          }
        } else {
          // Periodically prune timed maps so long 1,000-bot sessions stay flat in memory.
          const loopNow = Date.now()
          if (loopNow - this.lastPruneAt > 60000) {
            this.lastPruneAt = loopNow
            pruneTimedMap(this.lootAttempts, loopNow, v => v?.after ?? 0)
            pruneTimedMap(this.failedResTargets, loopNow, v => v ?? 0)
            pruneTimedMap(this.dangers, loopNow, v => v?.until ?? 0)
          }
          // In a hunting / event party of bots a fallen bot waits for its healer, as in a player's party (partyTick).
          const inParty = this.errand?.kind === "member" || ["mvp", "biolab", "hocus", "branch"].includes(this.errand?.kind) || (this.errand?.kind === "party" && this.errand.stage === "hunt")
          if (this.dead && !inParty) {
            await this.pause(4000)
            if (this.crew.stopping) break
            this.session.respawn()
            await this.until(event => event.type === "changeMap" || event.type === "map", "the save point", 10000).catch(() => {})
            continue
          }
          await soloTick(this)
        }
      } catch (error) {
        if (!this.crew.stopping) this.crew.log(`${this.plan.name}: ${error.message}`)
        await this.pause(5000)
      }
    }
  }
}
