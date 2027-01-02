// Everything the player can see about their character and the world, kept up to date from map events.
// The renderer and the windows subscribe to topics and read plain data; neither parses packets.

import { castleDefenders, isMvpMob } from "./mvp.mjs"
import { parseLeveling } from "./leveling.mjs"
import { parsePartyVitals } from "./party-vitals.mjs"
import { parseGates } from "./skill-gates.mjs"

export const equipSlots = {
  headTop: 0x100, headMid: 0x200, headBottom: 0x001, weapon: 0x002, shield: 0x020, armor: 0x010,
  garment: 0x004, shoes: 0x040, accessoryLeft: 0x008, accessoryRight: 0x080, ammo: 0x8000,
  costumeTop: 0x0400, costumeMid: 0x0800, costumeLow: 0x1000, costumeGarment: 0x2000,
}

const chatLimit = 300
// Statuses the server keeps on a character that are nothing to show: the pause after a skill (EFST_POSTDELAY), which
// lasts a moment, and the count of the day's mails (EFST_DAILYSENDMAILCNT), which has no picture in the client either.
const silentStatuses = new Set([46, 824])
// The name rAthena gives the guild's storage when it lists it (clif_storagelist in storage.cpp).
export const guildStorageName = "Guild Storage"
export const hotkeyCount = 38
// Equipment item kinds that never stack (armor, weapon, pet egg, pet armor, shadowgear). Ammo (10) stacks.
export const nonStackableKinds = new Set([4, 5, 7, 8, 12])

/** Compact status pills for a visible party or battleground teammate (Frozen, Stunned, Silenced, Devoted, etc.). */
// Key Pre-Renewal support buffs tracked per visible player for compact Party window pills.
const partyBuffLabels = Object.freeze({
  10: { code: "BLS", label: "Blessing" },
  12: { code: "AGI", label: "Increase AGI" },
  110: { code: "ASM", label: "Assumptio" },
  19: { code: "KYR", label: "Kyrie Eleison" },
  21: { code: "GLO", label: "Gloria" },
  20: { code: "MAG", label: "Magnificat" },
  15: { code: "IMP", label: "Impositio Manus" },
  9: { code: "ANG", label: "Angelus" },
})

export function statusBadgesFor(entry) {
  if (!entry) return []
  const badges = []
  const opt1 = entry.opt1 ?? 0
  if (opt1 === 1) badges.push({ code: "STO", label: "Stone Curse", tone: "cc" })
  else if (opt1 === 2) badges.push({ code: "FRZ", label: "Frozen", tone: "cc" })
  else if (opt1 === 3) badges.push({ code: "STN", label: "Stunned", tone: "cc" })
  else if (opt1 === 4) badges.push({ code: "SLP", label: "Sleep", tone: "cc" })
  const opt2 = entry.opt2 ?? 0
  if (opt2 & 0x0004) badges.push({ code: "SIL", label: "Silenced", tone: "debuff" })
  if (opt2 & 0x0010) badges.push({ code: "BLD", label: "Blinded", tone: "debuff" })
  if (opt2 & 0x0002) badges.push({ code: "CRS", label: "Cursed", tone: "debuff" })
  if (opt2 & 0x0001 || opt2 & 0x0080) badges.push({ code: "PSN", label: "Poisoned", tone: "debuff" })
  if (opt2 & 0x0040) badges.push({ code: "BLE", label: "Bleeding", tone: "debuff" })
  if (entry.devoted) badges.push({ code: "DEV", label: "Devoted", tone: "buff" })
  if (entry.buffs?.size) {
    for (const id of entry.buffs) {
      const info = partyBuffLabels[id]
      if (info) badges.push({ code: info.code, label: info.label, tone: "buff" })
    }
  }
  return badges
}

const emptyOffer = () => ({ items: [], zeny: 0, locked: false })
const blankCombat = () => ({
  fightStart: 0, lastEventAt: 0, totalTaken: 0, hitsTaken: 0, recentTaken: [],
  totalDealt: 0, hitsDealt: 0, biggestHit: undefined, dealtByTarget: new Map(),
})
// Idle gap (ms) after which a fresh engagement resets the live combat recap counters.
const combatIdleResetMs = 20000

// Battlegrounds: the queue this character waits in, its own team (the server's bg_id, 0 outside a battleground),
// everyone else's team, teammates' HP and places, and the score. Teams come in their own packet (0x02dd), before
// or after the character itself appears, so they are kept apart from `entities`.
const blankBattleground = () => ({ queue: undefined, camp: 0, camps: new Map(), team: new Map(), score: undefined })

// What rAthena says of a map in ZC_MAPPROPERTY_R2 (enum map_property in clif.hpp): players fight players on a PvP
// map, in a guild dungeon or in a duel (1), and guilds fight guilds in a castle while a War of Emperium is on (3).
export const mapProperty = { nothing: 0, pvp: 1, siege: 3 }

const blankSelf = () => ({
  name: "", job: 0, hair: 0, hairColor: 0, clothesColor: 0, sex: "Male", level: 1, jobLevel: 1,
  hp: 0, maxHp: 0, sp: 0, maxSp: 0, baseExp: 0, nextBaseExp: 0, jobExp: 0, nextJobExp: 0,
  zeny: 0, weight: 0, maxWeight: 0, statusPoints: 0, skillPoints: 0, dead: false, sitting: false,
  spirits: 0,
  stats: { str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1 },
  bonus: { str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0 },
  costs: { str: 2, agi: 2, vit: 2, int: 2, dex: 2, luk: 2 },
  derived: {},
})

export class GameState {
  #listeners = new Map()
  self = blankSelf()
  accountId = 0
  map = ""
  position = { x: 0, y: 0 }
  items = new Map()
  skills = new Map()
  // When the tabs of the Skill Tree open, as the server last said: { job, steps } (client/skill-gates.mjs).
  skillGates = undefined
  // Whether the server has told the party's HP and SP since the sign-in (client/party-vitals.mjs).
  partyVitals = false
  questMarkers = new Map()
  quests = new Map()
  chat = []
  entities = new Map()
  npc = undefined
  cutin = undefined
  inventoryReady = false
  // How many cells away the character can hit with what it is holding.
  attackRange = 1
  // The NPC shop that is open: { npcId, mode: "choose" | "buy" | "sell", items }.
  shop = undefined
  // A trade with another player: { partner: { name, level }, phase: "incoming" | "waiting" | "open",
  // mine: { items, zeny, locked }, theirs: { items, zeny, locked } }.
  trade = undefined
  // The party the character is in: { name, members: Map(accountId -> member) }.
  party = undefined
  // The skill bar the server keeps with the character: 38 slots of { skill, id, count } or null.
  hotkeys = new Array(hotkeyCount).fill(null)
  // Status effects on the character: Map(status id -> { id, since, until, total }), times in Date.now()
  // milliseconds; `until` is undefined for a status without an end.
  statuses = new Map()
  // The storage that is open: { name, items: Map(index -> item), count, max, ready, guild }. `guild` is the guild's
  // own storage, which rAthena lists as a storage called "Guild Storage" (storage_guild_storageopen).
  storage = undefined
  // Active card compounding flow: { cardIndex, targets: number[] | undefined }.
  cardCompound = undefined
  // Unidentified item indices offered by Magnifier / Appraisal (0x0177).
  identifyList = undefined
  // Teleport / Warp Portal destinations offered by the server (0x011c / 0x0abe).
  warpList = undefined
  // Active skill cooldowns: Map(skillId -> { until, total }) in Date.now() milliseconds.
  cooldowns = new Map()
  // Live combat telemetry for the current engagement, and the snapshot taken upon death.
  combat = blankCombat()
  // Who made each cell of a skill lying on the ground: Map(cell id -> actor id). A Storm Gust's damage carries the id
  // of the cell that dealt it, not its caster's (rAthena's skill_attack passes the cell on as `dsrc`).
  #cellMakers = new Map()
  deathRecap = undefined
  // Active Convex Mirror boss location ({ name, x, y, updatedAt }) and NPC guide minimap markers.
  bossMark = undefined
  minimapMarks = new Map()
  // Active quest/NPC progress bar (0x02f0) and official memorial dungeon / instance state (0x02cb-0x02ce).
  progress = undefined
  instance = undefined
  // Who the last whisper came from or went to, so it can be answered without typing the name again.
  whisperPartner = ""
  battleground = blankBattleground()
  // Who may fight whom on this map (`mapProperty`), as the server last said.
  mapProperty = mapProperty.nothing
  // Whether only the party is safe here: the map's flag for attacking everyone outside it, which rAthena sets for the
  // PvP rooms (clif_map_property). Each of those has the mapflag pvp_noguild, so guild members fight there as well.
  partyOnly = false
  // Bifrost's leveling help, as its server script last said (client/leveling.mjs): { guide, rested } where
  // rested is { pool, cap } or undefined; undefined until the server has answered.
  leveling = undefined
  // The character in play (its char id): guild notices name members by it.
  characterId = 0
  // The guild the character belongs to: { id, name, emblem, master (this character leads it), mode (its own rights),
  // level, online, max, members: Map(charId -> member), positions: Map(id -> position), notice, relations, skills, bans,
  // places: Map(accountId -> {x, y}) }.
  guild = undefined
  // Friends: Map(charId -> { accountId, charId, name, online }).
  friends = new Map()
  // The chat room signs over characters nearby: Map(owner account id -> { owner, id, limit, users, kind, title }), kind 0
  // private, 1 public, 2 an NPC's waiting room, 3 one that cannot be clicked.
  chatRooms = new Map()
  // The chat room this character is in: { id (0 until the server names it), title, limit, kind, users,
  // members: [{ name, owner }], lines: [{ text, self }] }.
  chatRoom = undefined
  // The room this character asked to open, until the server answers.
  #pendingRoom
  // The character's cart, while it has one: { items: Map(index -> item), count, max, weight, maxWeight, ready }.
  cart = undefined
  // The shop this character sets up or runs from its cart: { phase: "setup", slots } after the Vending skill, then
  // { phase: "open", title, items: [{ index, id, count, price, ... }], sales: [{ id, amount, zeny }] }.
  vending = undefined
  // Shop signs nearby: Map(owner account id -> title).
  shops = new Map()
  // Another player's shop being looked at: { owner, shopId, title, items }.
  browsing = undefined
  #pendingShopTitle = ""
  // This character's buying store: { phase: "setup", slots } or { phase: "open", title, zenyLimit, items, purchases }.
  buying = undefined
  // Buying store signs nearby: Map(owner account id -> title).
  buyingShops = new Map()
  // Another player's buying store being viewed: { owner, storeId, title, zenyLimit, items }.
  buyingBrowsing = undefined
  #pendingBuyingTitle = ""
  // Universal Catalog / Search Store state: { kind, uses, results, nextPage }.
  searchStore = undefined
  // Auction House state: { open, pages, count, items, selectedItem }. The selected item is out of the bag while it
  // waits to be put up.
  auction = undefined
  // The mailbox: { unread, mails: [{ inbox, id, read, zeny, items, npc, from, expires, title }], reading (the mail open:
  // { inbox, id, text, zeny, items }), writing (a mail being written: { items: Map(bag index -> item), weight,
  // receiver: { charId, job, level, name } once the name was checked }) }.
  mail = { unread: false, mails: [], reading: undefined, writing: undefined }
  // The party booking board, as far as this character has seen it: { ads: Map(number -> { index, name, posted, level,
  // map, jobs }), more (the last search had more to show), mine (the number of this character's own entry) }.
  booking = { ads: new Map(), more: false, mine: undefined }
  // The character's Homunculus (Alchemist / Creator), while active or vaporized.
  homunculus = undefined
  // The character's pet while it is out of its egg: { gid, name, renamed, level, hunger (0-100), intimacy
  // (0-1000), accessory, job }. petEggs: the inventory indexes the last Pet Incubator offered.
  pet = undefined
  petEggs = []
  // The character's mercenary while one is hired: what ZC_MER_INIT says, plus its skills.
  mercenary = undefined
  // Whether other players may inspect this character's worn equipment (/eq).
  showEquip = false
  // Whether the character turns down invitations to a party (ZC_PARTY_CONFIG); the server keeps it with the character.
  refusesParty = false
  // Last inspected player equipment (0x0b37) and last Wizard Sense monster card (0x018c).
  inspect = undefined
  sense = undefined
  // Live ailment/devotion telemetry for visible actors (party/BG teammates): Map(id -> { opt1, opt2, devoted }).
  entityStates = new Map()
  #devotions = new Map()

  reset(accountId = 0) {
    this.self = blankSelf()
    this.accountId = accountId
    this.characterId = 0
    this.guild = undefined
    this.friends = new Map()
    this.chatRooms = new Map()
    this.chatRoom = undefined
    this.#pendingRoom = undefined
    this.cart = undefined
    this.vending = undefined
    this.shops = new Map()
    this.browsing = undefined
    this.buying = undefined
    this.buyingShops = new Map()
    this.buyingBrowsing = undefined
    this.#pendingBuyingTitle = ""
    this.searchStore = undefined
    this.auction = undefined
    this.mail = { unread: false, mails: [], reading: undefined, writing: undefined }
    this.booking = { ads: new Map(), more: false, mine: undefined }
    this.homunculus = undefined
    this.pet = undefined
    this.petEggs = []
    this.mercenary = undefined
    this.showEquip = false
    this.refusesParty = false
    this.inspect = undefined
    this.sense = undefined
    this.entityStates = new Map()
    this.#devotions = new Map()
    this.map = ""
    this.items = new Map()
    this.skills = new Map()
    this.skillGates = undefined
    this.partyVitals = false
    this.questMarkers = new Map()
    this.quests = new Map()
    this.chat = []
    this.entities = new Map()
    this.npc = undefined
    this.cutin = undefined
    this.inventoryReady = false
    this.attackRange = 1
    this.shop = undefined
    this.trade = undefined
    this.party = undefined
    this.hotkeys = new Array(hotkeyCount).fill(null)
    this.statuses = new Map()
    this.storage = undefined
    this.cardCompound = undefined
    this.identifyList = undefined
    this.warpList = undefined
    this.cooldowns = new Map()
    this.combat = blankCombat()
    this.#cellMakers.clear()
    this.deathRecap = undefined
    this.bossMark = undefined
    this.minimapMarks = new Map()
    this.progress = undefined
    this.instance = undefined
    this.whisperPartner = ""
    this.leveling = undefined
    this.battleground = blankBattleground()
    for (const topic of ["self", "inventory", "skills", "quests", "chat", "npc", "cutin", "entities", "shop", "trade", "party", "hotkeys", "statuses", "storage", "cardCompound", "identify", "warp", "cooldowns", "progress", "instance", "battleground", "guild", "friends", "leveling", "chatRoom", "cart", "vending", "buying", "searchStore", "auction", "mail", "booking", "homunculus", "pet", "mercenary"]) this.#emit(topic)
  }

  on(topic, listener) {
    const set = this.#listeners.get(topic) ?? new Set()
    this.#listeners.set(topic, set)
    set.add(listener)
    return () => set.delete(listener)
  }

  #emit(topic, detail) {
    // One window that fails must not keep the others from hearing of a change, nor the state from being whole.
    for (const listener of this.#listeners.get(topic) ?? []) {
      try {
        listener(detail)
      } catch (error) {
        console.error(`Bifrost could not show a change of "${topic}":`, error)
      }
    }
  }

  chooseCharacter(character) {
    Object.assign(this.self, {
      name: character.name, job: character.job, hair: character.hair, hairColor: character.hairColor,
      clothesColor: character.clothesColor, sex: character.sex, level: character.level, jobLevel: character.jobLevel,
      hp: character.hp, maxHp: character.maxHp, sp: character.sp, maxSp: character.maxSp, zeny: character.zeny,
      weapon: character.weapon, shield: character.shield, headTop: character.headTop, headMid: character.headMid,
      headBottom: character.headBottom,
    })
    this.#emit("self")
  }

  get equipment() {
    return [...this.items.values()].filter(item => item.equipped)
  }

  /** What goes along with the character and can be let go of: "riding", "falcon", "cart", or undefined. */
  get attached() {
    // EFST_RIDING and EFST_FALCON, which rAthena sends the character itself (pc_setoption) and again on every map. The
    // server lets go of these before the cart (clif_parse_RemoveOption).
    if (this.statuses.has(27)) return "riding"
    if (this.statuses.has(28)) return "falcon"
    return this.cart ? "cart" : undefined
  }

  addChat(entry) {
    this.chat.push({ time: Date.now(), ...entry })
    if (this.chat.length > chatLimit) this.chat.splice(0, this.chat.length - chatLimit)
    this.#emit("chat", entry)
  }

  // Applies one decoded map event. Returns true when it changed something the UI shows.
  apply(event) {
    switch (event.type) {
      case "parameter": {
        const { values } = event
        const self = this.self
        for (const [key, value] of Object.entries(values)) {
          if (key === "baseLevel") self.level = value
          else if (key in self && typeof self[key] === "number") self[key] = value
          else if (["str", "agi", "vit", "int", "dex", "luk"].includes(key)) self.stats[key] = value
          else self.derived[key] = value
        }
        this.#emit("self")
        return true
      }
      case "stats": {
        const { type, costs, bonus, ...rest } = event
        const self = this.self
        for (const [key, value] of Object.entries(rest)) {
          if (key in self.stats) self.stats[key] = value
          else if (key === "statusPoints") self.statusPoints = value
          else self.derived[key] = value
        }
        if (costs) Object.assign(self.costs, costs)
        if (bonus) Object.assign(self.bonus, bonus)
        this.#emit("self")
        return true
      }
      // The character's own place on a PvP map (ZC_NOTIFY_RANKING); others' places are not shown.
      case "pvpRank": {
        if (event.id !== this.accountId) return false
        this.pvpRank = { rank: event.rank, total: event.total }
        this.#emit("pvpRank")
        return true
      }
      case "mapProperty":
        this.mapProperty = event.property
        this.partyOnly = Boolean(event.flags & 1)
        this.#emit("mapProperty")
        return true
      case "changeMap":
      case "map": {
        const map = event.map.replace(/\.gat$/i, "")
        const sameMap = map === this.map
        this.map = map
        // Told again on every arrival, a respawn on the same map too (clif_parse_LoadEndAck).
        this.mapProperty = mapProperty.nothing
        this.entities.clear()
        this.#cellMakers.clear()
        // Nobody who was in view still is, and rAthena ends a Devotion when its two sides part.
        this.#devotions.clear()
        for (const id of [...this.entityStates.keys()]) if (id !== this.accountId) this.entityStates.delete(id)
        this.#emit("entityStates")
        this.questMarkers.clear()
        this.#endDialogs()
        // SC_BOSSMAPINFO (Convex Mirror) stays active on same-map Fly Wing / Teleport and ends on cross-map warps.
        if (!sameMap) {
          this.bossMark = undefined
          this.#emit("boss")
        }
        // A PvP place belongs to the map it was given on; rAthena sends it again on a PvP map.
        if (this.pvpRank) {
          this.pvpRank = undefined
          this.#emit("pvpRank")
        }
        this.minimapMarks.clear()
        this.guild?.places.clear()
        // A character that leaves the map leaves its chat room too (pc_setpos calls chat_leavechat).
        this.chatRooms.clear()
        if (this.chatRoom) {
          this.chatRoom = undefined
          this.#emit("chatRoom", { type: "left" })
        }
        this.#emit("chatRoom")
        this.shops.clear()
        this.browsing = undefined
        this.vending = undefined
        this.#emit("vending")
        this.buyingShops.clear()
        this.buyingBrowsing = undefined
        this.buying = undefined
        this.#emit("buying")
        if (this.searchStore) {
          this.searchStore = undefined
          this.#emit("searchStore")
        }
        if (this.auction) {
          this.auction = undefined
          this.#emit("auction")
        }
        // The server tells the team again on arrival; a map without one is not a battleground. A respawn moves
        // the character on the same map and keeps team and score: Flavius and Tierra Gorge send the score only
        // when a round ends (bg_updatescore in npc/battleground/flavius/flavius01.txt).
        if (!sameMap) this.battleground = { ...blankBattleground(), queue: this.battleground.queue }
        this.#emit("battleground")
        this.#emit("entities")
        this.#emit("map")
        if (this.cutin) {
          this.cutin = undefined
          this.#emit("cutin")
        }
        // Arriving somewhere means standing there; a character that is still dead is reported again.
        if (this.self.dead || this.self.sitting) {
          if (this.self.dead) this.combat = blankCombat()
          this.#setSelf({ dead: false, sitting: false })
        }
        return true
      }
      // The server lists the character's own bag and a storage with the same packets; `inventory` tells
      // them apart (0 the bag, 2 a storage). A storage's list must never touch the bag.
      case "inventoryStart":
        if (event.inventory === 1) {
          this.cart = { count: 0, max: 0, weight: 0, maxWeight: 0, ...this.cart, items: new Map(), ready: false }
          this.#emit("cart")
          return true
        }
        if (event.inventory === 2) {
          this.storage = { name: event.name || "Storage", items: new Map(), count: 0, max: 0, ready: false, guild: event.name === guildStorageName }
          this.#emit("storage")
          return true
        }
        if (event.inventory !== 0) return false
        this.items.clear()
        this.inventoryReady = false
        return false
      case "inventoryItems":
        if (event.inventory === 1 && this.cart) {
          for (const item of event.items) this.cart.items.set(item.index, item)
          return true
        }
        if (event.inventory === 2 && this.storage) {
          for (const item of event.items) this.storage.items.set(item.index, item)
          return true
        }
        if (event.inventory !== 0) return false
        for (const item of event.items) this.items.set(item.index, item)
        this.#emit("inventory")
        return true
      case "inventoryEnd":
        if (event.inventory === 1) {
          if (this.cart) this.cart.ready = true
          this.#emit("cart")
          return true
        }
        if (event.inventory === 2) {
          if (this.storage) this.storage.ready = true
          this.#emit("storage")
          return true
        }
        if (event.inventory !== 0) return false
        this.inventoryReady = true
        this.#emit("inventory")
        return true
      case "storageCount":
        if (!this.storage) return false
        this.storage.count = event.count
        this.storage.max = event.max
        this.#emit("storage")
        return true
      case "storageAdded": {
        if (!this.storage) return false
        const { item } = event
        const known = this.storage.items.get(item.index)
        this.storage.items.set(item.index, known ? { ...known, count: known.count + item.count } : item)
        this.#emit("storage")
        return true
      }
      case "storageRemoved": {
        const known = this.storage?.items.get(event.index)
        if (!known) return false
        if (known.count > event.amount) this.storage.items.set(event.index, { ...known, count: known.count - event.amount })
        else this.storage.items.delete(event.index)
        this.#emit("storage")
        return true
      }
      case "cartInfo":
      case "cartAdded":
      case "cartRemoved":
      case "cartOff":
      case "cartRefused":
        return this.#cartEvent(event)
      case "vendingSetup":
      case "vendingOpened":
      case "vendingResult":
      case "vendingSold":
      case "vendingSign":
      case "vendingSignGone":
      case "vendingList":
      case "vendingBuyFailed":
        return this.#vendingEvent(event)
      case "buyingSetup":
      case "buyingOpenFailed":
      case "buyingOpened":
      case "buyingSign":
      case "buyingSignGone":
      case "buyingList":
      case "buyingClosedReason":
      case "buyingSoldItem":
      case "buyingSellFailed":
      case "buyingUpdate":
      case "searchStoreOpen":
      case "searchStoreFailed":
      case "searchStoreResults":
      case "searchStorePin":
      case "cashShopList":
      case "cashShopResult":
      case "mainCashShopPoints":
      case "mainCashShopTab":
      case "mainCashShopResult":
      case "marketShopList":
      case "marketShopResult":
      case "auctionOpen":
      case "auctionResult":
      case "auctionEnded":
      case "auctionItemAdded":
      case "auctionResults":
        return this.#commerceEvent(event)
      case "mailUnread":
      case "mailList":
      case "mailRead":
      case "mailSent":
      case "mailWriting":
      case "mailReceiver":
      case "mailAttached":
      case "mailDetached":
      case "mailTaken":
      case "mailDeleted":
      case "mailNpcOnly":
        return this.#mailEvent(event)
      case "bookingPosted":
      case "bookingList":
      case "bookingTakenDown":
      case "bookingAdded":
      case "bookingChanged":
      case "bookingRemoved":
        return this.#bookingEvent(event)
      case "storageClosed":
        this.storage = undefined
        this.#emit("storage")
        return true
      case "statusEffect": {
        // Track key party support buffs on visible actors (including party members) for Party window pills.
        let partyChanged = false
        if (event.status in partyBuffLabels && event.id) {
          const prev = this.entityStates.get(event.id) ?? { opt1: 0, opt2: 0, devoted: false }
          const buffs = prev.buffs ?? new Set()
          if (event.on && !buffs.has(event.status)) {
            buffs.add(event.status)
            this.entityStates.set(event.id, { ...prev, buffs })
            partyChanged = true
          } else if (!event.on && buffs.delete(event.status)) {
            this.entityStates.set(event.id, { ...prev, buffs })
            partyChanged = true
          }
          if (partyChanged) this.#emit("entityStates", event.id)
        }
        // Other players' statuses are announced too; the icons are the character's own.
        if (event.id !== this.accountId || silentStatuses.has(event.status)) return false
        if (event.on) {
          const now = Date.now()
          // The server writes 9999 milliseconds for a status that does not end by itself.
          const timed = event.total > 0 && event.total !== 9999
          this.statuses.set(event.status, { id: event.status, since: now, total: timed ? event.total : undefined, until: timed ? now + event.remaining : undefined })
          // Avoid duplicate opt2 badges if the server also sends the timed EFST for Bleeding (124) or Angelus (9).
          if (event.status === 124) this.statuses.delete(-107)
          if (event.status === 9) this.statuses.delete(-106)
        } else if (!this.statuses.delete(event.status)) {
          return false
        } else if (event.status === 253 && this.bossMark) {
          // EFST_CASH_BOSS_ALARM (Convex Mirror) ended; drop the radar marker so it never freezes stale.
          this.bossMark = undefined
          this.#emit("boss")
        }
        this.#emit("statuses")
        return true
      }
      case "stateChange": {
        const prev = this.entityStates.get(event.id)
        const opt1 = event.opt1 ?? 0
        const opt2 = event.opt2 ?? 0
        if (!prev || prev.opt1 !== opt1 || prev.opt2 !== opt2) {
          this.entityStates.set(event.id, { opt1, opt2, devoted: Boolean(prev?.devoted), ...(prev?.buffs ? { buffs: prev.buffs } : {}) })
          this.#emit("entityStates", event.id)
        }
        if (event.id !== this.accountId) return false
        return this.#syncOptStatuses(opt1, opt2)
      }
      case "devotion": {
        if (event.targets?.length) this.#devotions.set(event.id, new Set(event.targets))
        else this.#devotions.delete(event.id)
        const active = new Set()
        for (const targets of this.#devotions.values()) for (const id of targets) active.add(id)
        const ids = new Set([...this.entityStates.keys(), ...active])
        for (const id of ids) {
          const prev = this.entityStates.get(id) ?? { opt1: 0, opt2: 0, devoted: false }
          const devoted = active.has(id)
          if (prev.devoted !== devoted) this.entityStates.set(id, { ...prev, devoted })
        }
        this.#emit("entityStates")
        return true
      }
      case "whisper":
        this.whisperPartner = event.from
        this.addChat({ channel: "whisper", text: event.text, from: event.from })
        return true
      case "itemAdded": {
        const { item } = event
        const known = this.items.get(item.index)
        const stackable = !nonStackableKinds.has(item.kind)
        this.items.set(item.index, known && known.id === item.id && stackable ? { ...known, count: known.count + item.count } : item)
        this.#emit("inventory", item)
        return true
      }
      case "itemUsed": {
        // The server tells everyone nearby that an item was used; only the player's own use changes the bag.
        if (event.user !== undefined && event.user !== this.accountId) return true
        const known = this.items.get(event.index)
        if (known && event.ok) {
          if (event.remaining > 0) known.count = event.remaining
          else this.items.delete(event.index)
          this.#emit("inventory")
        }
        return true
      }
      case "favoriteItem": {
        const item = this.items.get(event.index)
        if (!item) return false
        item.favorite = event.favorite
        this.#emit("inventory")
        return true
      }
      case "itemRemoved": {
        const known = this.items.get(event.index)
        const stackable = known && !nonStackableKinds.has(known.kind)
        if (stackable && known.count > event.count) known.count -= event.count
        else this.items.delete(event.index)
        this.#emit("inventory")
        return true
      }
      case "equipResult":
      case "unequipResult": {
        const known = this.items.get(event.index)
        if (known && event.ok) known.equipped = event.type === "equipResult" ? event.location : 0
        this.#emit("inventory")
        return true
      }
      case "ammoEquipped": {
        for (const entry of this.items.values()) {
          if (entry.equipped === equipSlots.ammo) entry.equipped = 0
        }
        if (event.index > 0) {
          const ammo = this.items.get(event.index)
          if (ammo) ammo.equipped = equipSlots.ammo
        }
        this.#emit("inventory")
        return true
      }
      case "cardTargets": {
        if (!this.cardCompound) return false
        this.cardCompound = { ...this.cardCompound, targets: event.indices }
        this.#emit("cardCompound")
        return true
      }
      case "cardCompounded": {
        if (event.ok) {
          const card = this.items.get(event.cardIndex)
          const equip = this.items.get(event.equipIndex)
          if (equip && card) {
            const cards = [...(equip.cards ?? [0, 0, 0, 0])]
            while (cards.length < 4) cards.push(0)
            const free = cards.findIndex(id => !id)
            if (free >= 0) cards[free] = card.id
            equip.cards = cards
          }
          if (card) {
            if (card.count > 1) card.count--
            else this.items.delete(event.cardIndex)
          }
          this.#emit("inventory")
        }
        this.cardCompound = undefined
        this.#emit("cardCompound", event)
        return true
      }
      case "identifyList": {
        this.identifyList = event.indices
        this.#emit("identify")
        return true
      }
      case "itemIdentified": {
        if (event.ok) {
          const item = this.items.get(event.index)
          if (item) {
            item.identified = true
            this.#emit("inventory")
          }
        }
        this.identifyList = undefined
        this.#emit("identify", event)
        return true
      }
      case "warpList": {
        this.warpList = { skill: event.skill, maps: event.maps }
        this.#emit("warp")
        return true
      }
      case "skillCooldown": {
        if (event.duration > 0) this.cooldowns.set(event.skill, { until: Date.now() + event.duration, total: event.duration })
        else this.cooldowns.delete(event.skill)
        this.#emit("cooldowns")
        return true
      }
      case "actionFailure": {
        if (event.reason === 0) this.addChat({ channel: "system", text: "You need arrows or ammunition equipped to attack." })
        return true
      }
      case "skills":
        if (event.replace) this.skills.clear()
        for (const skill of event.skills) this.skills.set(skill.id, { ...this.skills.get(skill.id), ...skill })
        this.#emit("skills")
        return true
      case "skillRemoved":
        this.skills.delete(event.id)
        this.#emit("skills")
        return true
      // ---- NPC shops ----
      case "shopChoice":
        this.shop = { npcId: event.id, mode: "choose", items: [] }
        this.#emit("shop")
        return true
      case "shopBuy":
      case "shopSell":
        this.shop = { npcId: this.shop?.npcId, mode: event.type === "shopBuy" ? "buy" : "sell", items: event.items }
        this.#emit("shop")
        return true
      // ---- trading ----
      case "tradeRequest":
        this.trade = { partner: { name: event.name, level: event.level }, phase: "incoming", mine: emptyOffer(), theirs: emptyOffer() }
        this.#emit("trade")
        return true
      case "tradeReply":
        if (event.result === 3 && this.trade) {
          this.trade = { ...this.trade, phase: "open", mine: emptyOffer(), theirs: emptyOffer() }
        } else {
          this.trade = undefined
        }
        this.#emit("trade", event)
        return true
      case "tradeItem":
        if (!this.trade) return false
        if (event.item.id === 0) this.trade.theirs.zeny = event.item.count
        else this.trade.theirs.items.push(event.item)
        this.#emit("trade")
        return true
      case "tradeItemAck": {
        const trade = this.trade
        const pending = trade?.pending?.shift()
        if (!trade || !pending) return false
        if (event.result === 0) {
          const item = this.items.get(pending.index)
          if (item) trade.mine.items.push({ ...item, count: pending.amount })
        }
        this.#emit("trade", event)
        return true
      }
      case "tradeLocked":
        if (!this.trade) return false
        this.trade[event.self ? "mine" : "theirs"].locked = true
        this.#emit("trade")
        return true
      case "tradeCancelled":
      case "tradeDone":
        // The game never tells the one who gave an item that it left the bag (the other player is told of what
        // arrives); the client drops what was offered when the trade went through. A slot that now holds another
        // item was already given a new one by the game, and is left alone.
        if (event.type === "tradeDone" && event.ok) {
          for (const offered of this.trade?.mine.items ?? []) {
            const known = this.items.get(offered.index)
            if (!known || known.id !== offered.id) continue
            if (known.count > offered.count) known.count -= offered.count
            else this.items.delete(offered.index)
          }
          this.#emit("inventory")
        }
        this.trade = undefined
        this.#emit("trade", event)
        return true
      // ---- parties ----
      case "party": {
        const known = this.party?.members ?? new Map()
        const members = new Map(event.members.map(member => [member.accountId, { ...known.get(member.accountId), ...member }]))
        this.party = members.has(this.accountId)
          ? { name: event.name, members, options: this.party?.options ?? { expShare: false, itemPickup: false, itemShare: false } }
          : undefined
        this.#emit("party")
        return true
      }
      case "partyOption": {
        if (!this.party) return false
        const current = this.party.options ?? { expShare: false, itemPickup: false, itemShare: false }
        this.party.options = {
          expShare: event.expShare === 1,
          itemPickup: event.itemPickup !== undefined ? event.itemPickup : current.itemPickup,
          itemShare: event.itemShare !== undefined ? event.itemShare : current.itemShare,
        }
        this.#emit("party")
        return true
      }
      case "partyMember": {
        const party = this.party ?? { name: event.name, members: new Map(), options: { expShare: false, itemPickup: false, itemShare: false } }
        party.name = event.name || party.name
        party.members.set(event.member.accountId, { ...party.members.get(event.member.accountId), ...event.member })
        this.party = party
        this.#emit("party")
        return true
      }
      case "partyLeader": {
        const next = this.party?.members.get(event.to)
        if (!next) return false
        for (const member of this.party.members.values()) member.leader = member === next
        this.#emit("party")
        return true
      }
      case "partyLeave":
        // Results 2 and 3 mean leaving or expelling is not allowed on this map.
        if (event.result > 1) return false
        if (event.accountId === this.accountId) this.party = undefined
        else this.party?.members.delete(event.accountId)
        this.#emit("party")
        return true
      case "partyHealth":
      case "partyAlive":
      case "partyJobLevel":
      case "partyPosition": {
        const member = this.party?.members.get(event.accountId)
        if (!member) return false
        if (event.type === "partyHealth") Object.assign(member, { hp: event.hp, maxHp: event.maxHp })
        // Someone back on their feet has a new health, unknown until it is sent (only to members on the same map).
        else if (event.type === "partyAlive") {
          if (event.dead) member.hp = 0
          else if (member.hp === 0) Object.assign(member, { hp: undefined, maxHp: undefined })
        }
        else if (event.type === "partyJobLevel") Object.assign(member, { job: event.job, level: event.level })
        else Object.assign(member, { x: event.x, y: event.y })
        this.#emit("party", member)
        return true
      }
      case "partyRefuse":
        this.refusesParty = event.refuse
        this.#emit("partyRefuse")
        return true
      case "partyChat":
        this.addChat({ channel: "party", text: event.text, id: event.accountId })
        return true
      case "teamChat":
        this.addChat({ channel: "team", text: event.text, id: event.accountId })
        return true
      // ---- the skill bar ----
      case "hotkeys":
        if (event.tab !== 0) return false
        this.hotkeys = event.keys.slice(0, hotkeyCount).map(key => (key.id ? key : null))
        while (this.hotkeys.length < hotkeyCount) this.hotkeys.push(null)
        this.#emit("hotkeys")
        return true
      case "questMarker":
        if (event.effect === 9999) this.questMarkers.delete(event.id)
        else this.questMarkers.set(event.id, event)
        this.#emit("questMarkers", event)
        return true
      case "quests":
        if (event.replace) this.quests.clear()
        for (const quest of event.quests) this.quests.set(quest.id, { ...this.quests.get(quest.id), ...quest })
        this.#emit("quests")
        return true
      case "questHunts": {
        // A hunt is named by quest id * 1000 + its place in the quest (clif_quest_update_objective).
        const done = []
        for (const hunt of event.hunts) {
          const objective = this.quests.get(hunt.quest ?? Math.floor(hunt.hunt / 1000))?.objectives?.find(entry => entry.hunt === hunt.hunt)
          if (!objective) continue
          const before = objective.count
          objective.count = hunt.count
          if (hunt.max) objective.max = hunt.max
          if (objective.max > 0 && before < objective.max && objective.count >= objective.max) done.push(objective)
        }
        this.#emit("quests", { done })
        return true
      }
      case "questState": {
        const quest = this.quests.get(event.id)
        if (!quest) return false
        quest.active = event.active
        this.#emit("quests")
        return true
      }
      case "questRemoved":
        this.quests.delete(event.id)
        this.#emit("quests")
        return true
      // ---- guilds and friends ----
      case "guildBelong":
      case "guildInfo":
      case "guildMembers":
      case "guildPositions":
      case "guildMemberPositions":
      case "guildMemberOnline":
      case "guildNotice":
      case "guildLeave":
      case "guildBroken":
      case "guildRelations":
      case "guildRelationRemoved":
      case "guildSkills":
      case "guildBans":
      case "guildMemberPlace":
      case "guildMenu":
        return this.#guildEvent(event)
      case "guildChat":
        this.addChat({ channel: "guild", text: event.text })
        return true
      case "guildChange": {
        // Someone nearby joined or left a guild, or its emblem changed.
        const entity = this.entities.get(event.id)
        if (entity) {
          Object.assign(entity, { guildId: event.guildId, emblem: event.emblem })
          if (!event.guildId) Object.assign(entity, { guild: "", position: "" })
          this.#emit("entities", entity)
        }
        if (event.id === this.accountId && this.guild && event.guildId === this.guild.id) {
          this.guild.emblem = event.emblem
          this.#emit("guild")
        }
        return true
      }
      case "guildTitle": {
        const entity = this.entities.get(event.id)
        if (entity) {
          entity.position = event.position
          this.#emit("entities", entity)
        }
        return true
      }
      case "friends":
        this.friends = new Map(event.friends.map(entry => [entry.charId, { ...entry, online: this.friends.get(entry.charId)?.online ?? false }]))
        this.#emit("friends")
        return true
      case "friendOnline": {
        const known = this.friends.get(event.charId)
        this.friends.set(event.charId, { ...known, accountId: event.accountId, charId: event.charId, name: event.name || known?.name || "", online: event.online })
        this.#emit("friends", { ...event, name: event.name || known?.name || "" })
        return true
      }
      case "friendAdded":
        if (event.result === 0) {
          this.friends.set(event.charId, { accountId: event.accountId, charId: event.charId, name: event.name, online: true })
          this.#emit("friends")
        }
        return true
      case "friendRemoved":
        if (!this.friends.delete(event.charId)) return false
        this.#emit("friends")
        return true
      case "chat":
        this.addChat({ channel: event.self ? "self" : "public", text: event.text, id: event.id })
        // In a chat room everything said reaches only its members (rAthena sends it to CHAT_WOS), so every line is the room's.
        if (this.chatRoom) {
          this.chatRoom.lines.push({ text: event.text, self: Boolean(event.self) })
          if (this.chatRoom.lines.length > 100) this.chatRoom.lines.shift()
          this.#emit("chatRoom")
        }
        return true
      case "chatRoomCreated":
      case "chatRoom":
      case "chatRoomGone":
      case "chatRoomRefused":
      case "chatRoomEntered":
      case "chatRoomJoined":
      case "chatRoomLeft":
      case "chatRoomRole":
        return this.#roomEvent(event)
      case "message": {
        // Bifrost's own server answers a question about the Skill Tree's tabs in a line that is not for reading.
        const steps = parseGates(event.text)
        if (steps) {
          this.skillGates = { job: this.self.job, steps }
          this.#emit("skills")
          return true
        }
        // Bifrost's leveling script says whether the guide is on and how much Rested EXP is left.
        const leveling = parseLeveling(event.text)
        if (leveling) {
          const before = this.leveling
          this.leveling = leveling
          this.#emit("leveling", { before, after: leveling })
          return true
        }
        // Bifrost's party vitals script sends live HP and SP for party members in hidden system lines.
        const partyVitals = parsePartyVitals(event.text)
        if (partyVitals) {
          this.partyVitals = true
          if (this.party) {
            let changed = false
            for (const entry of partyVitals) {
              const member = this.party.members.get(entry.accountId)
              if (!member) continue
              if (member.hp !== entry.hp || member.maxHp !== entry.maxHp || member.sp !== entry.sp || member.maxSp !== entry.maxSp) {
                Object.assign(member, { hp: entry.hp, maxHp: entry.maxHp, sp: entry.sp, maxSp: entry.maxSp })
                changed = true
              }
            }
            if (changed) this.#emit("party")
          }
          return true
        }
        this.addChat(event.blue ? { channel: event.channel, text: event.text, blue: true } : { channel: event.channel, text: event.text })
        return true
      }
      case "npcSay": {
        const npc = this.npc?.id === event.id && !this.npc.closed ? this.npc : { id: event.id, lines: [], menu: undefined, waiting: false, closed: false, page: 0 }
        if (npc.waiting || npc.menu || npc.input || npc.turnOnNextSay) {
          npc.lines = []
          npc.waiting = false
          npc.menu = undefined
          npc.input = undefined
          npc.turnOnNextSay = false
        }
        npc.lines.push(event.text)
        this.npc = npc
        this.#emit("npc")
        return true
      }
      case "npcNext":
        if (this.npc?.id === event.id) {
          this.npc.waiting = true
          this.npc.menu = undefined
          this.npc.input = undefined
          this.npc.turnOnNextSay = false
          this.npc.page = (this.npc.page ?? 0) + 1
        } else {
          this.npc = { id: event.id, lines: [], waiting: true, closed: false, page: 1 }
        }
        this.#emit("npc")
        return true
      case "npcMenu":
        this.npc = { ...(this.npc?.id === event.id ? this.npc : { id: event.id, lines: [], closed: false, page: 0 }), menu: event.options, input: undefined, waiting: false, closed: false, turnOnNextSay: false }
        this.#emit("npc")
        return true
      case "npcClose":
        if (this.npc?.id === event.id) {
          this.npc.closed = true
          this.npc.waiting = false
          this.npc.menu = undefined
          this.npc.input = undefined
          this.npc.turnOnNextSay = false
        }
        this.#emit("npc")
        return true
      case "npcInput":
        this.npc = { ...(this.npc?.id === event.id ? this.npc : { id: event.id, lines: [], closed: false, page: 0 }), input: event.kind, waiting: false, turnOnNextSay: true }
        this.#emit("npc")
        return true
      case "cutin":
        this.cutin = event.position === 255 || !event.name ? undefined : { name: event.name, position: event.position }
        this.#emit("cutin")
        return true
      case "spirits":
        if (event.id === this.accountId) this.#setSelf({ spirits: event.count })
        return true
      case "name": {
        const entity = this.entities.get(event.id)
        if (entity) {
          entity.name = event.name
          if (event.party !== undefined) entity.party = event.party
          if (event.guild !== undefined) entity.guild = event.guild
          if (event.position !== undefined) entity.position = event.position
          entity.title = event.title ?? entity.title
          this.#emit("entities", entity)
        }
        return true
      }
      case "entity": {
        const old = this.entities.get(event.id)
        const entity = { ...old, ...event, name: event.name || old?.name || "" }
        this.entities.set(event.id, entity)
        this.#emit("entities", entity)
        // A unit comes into view with the state it is in; what was known of it before may have ended meanwhile.
        if (event.opt1 !== undefined || event.opt2 !== undefined) {
          const known = this.entityStates.get(event.id)
          const opt1 = event.opt1 ?? 0, opt2 = event.opt2 ?? 0
          if (known ? known.opt1 !== opt1 || known.opt2 !== opt2 : opt1 || opt2) {
            const devoted = [...this.#devotions.values()].some(targets => targets.has(event.id))
            this.entityStates.set(event.id, { devoted, ...known, opt1, opt2 })
            this.#emit("entityStates", event.id)
          }
        }
        if (event.id === this.accountId && (event.opt1 !== undefined || event.opt2 !== undefined)) {
          this.#syncOptStatuses(event.opt1 ?? 0, event.opt2 ?? 0)
        }
        return true
      }
      case "vanish":
        if (event.id === this.accountId) {
          if (event.reason === 1) {
            this.deathRecap = this.#buildDeathRecap(Date.now())
            this.#setSelf({ dead: true, sitting: false })
            this.#endDialogs()
          }
          return true
        }
        this.entities.delete(event.id)
        // The server tells of a unit's states and buffs only while it is in view, so nothing would end them here.
        if (this.entityStates.delete(event.id)) this.#emit("entityStates", event.id)
        // A pet goes back into its egg by leaving the map; rAthena tells the owner nothing else.
        if (this.pet && event.id === this.pet.gid) {
          this.pet = undefined
          this.#emit("pet")
        }
        // So does a mercenary whose contract ends, who dies or who is dismissed.
        if (this.mercenary && event.id === this.mercenary.gid) {
          this.mercenary = undefined
          this.#emit("mercenary")
        }
        if (this.chatRooms.delete(event.id)) this.#emit("chatRoom")
        if (this.shops.delete(event.id)) this.#emit("vending")
        if (this.buyingShops.delete(event.id)) this.#emit("buying")
        this.#emit("entities", { id: event.id, vanished: true })
        return true
      case "revive":
        if (event.id === this.accountId) {
          this.combat = blankCombat()
          this.#setSelf({ dead: false })
        }
        return true
      case "attack":
        return this.#recordAttack({ ...event, source: this.#cellMakers.get(event.source) ?? event.source }, Date.now())
      case "skillUnit":
        this.#cellMakers.set(event.id, event.creator)
        return true
      case "skillUnitGone":
        this.#cellMakers.delete(event.id)
        return true
      case "camp":
      case "campPosition":
      case "campHealth":
      case "battlegroundScore":
      case "battlegroundApplied":
      case "battlegroundQueue":
      case "battlegroundReady":
      case "battlegroundAccepted":
      case "battlegroundCancelled":
      case "battlegroundQueueEnded":
        return this.#battlegroundEvent(event, Date.now())
      case "bossInfo": {
        // rAthena e_bossmap_info (src/map/clif.hpp):
        //   0 = BOSS_INFO_NOT (no boss on this map)
        //   1 = BOSS_INFO_ALIVE (periodic 1s position update while SC_BOSSMAPINFO is active)
        //   2 = BOSS_INFO_ALIVE_WITHMSG (initial announce with position when Convex Mirror is used)
        //   3 = BOSS_INFO_DEAD (defeated; carries respawn countdown in minHour/minMinute)
        const now = Date.now()
        const name = event.name || "Boss"
        if (event.infoType === 1 || event.infoType === 2) {
          const prev = this.bossMark
          const fresh = event.infoType === 2 || !prev || prev.name !== name || now - prev.updatedAt > 15000
          const teleported = !fresh && prev && Math.hypot(event.x - prev.x, event.y - prev.y) >= 25
          this.bossMark = { name, x: event.x, y: event.y, updatedAt: now }
          if (fresh) this.addChat({ channel: "system", text: `[Convex Mirror] ${name} detected at (${event.x}, ${event.y}) — marked on minimap!` })
          else if (teleported) this.addChat({ channel: "system", text: `[Convex Mirror] ${name} relocated to (${event.x}, ${event.y}).` })
          this.#emit("boss", this.bossMark)
        } else if (event.infoType === 3) {
          this.bossMark = undefined
          const fmt = (h, m) => (h > 0 ? `${h}h ${m}m` : `${m}m`)
          const hasMax = event.maxHour > 0 || event.maxMinute > 0
          const windowText = hasMax && (event.minHour !== event.maxHour || event.minMinute !== event.maxMinute)
            ? `${fmt(event.minHour, event.minMinute)} ~ ${fmt(event.maxHour, event.maxMinute)}`
            : fmt(event.minHour, event.minMinute)
          this.addChat({ channel: "system", text: `[Convex Mirror] ${name} is defeated. Respawns in ${windowText}.` })
          this.#emit("boss")
        } else {
          this.bossMark = undefined
          this.addChat({ channel: "system", text: "[Convex Mirror] No boss monster found on this map." })
          this.#emit("boss")
        }
        return true
      }
      case "minimapMark": {
        if (event.action === 2) this.minimapMarks.delete(event.id)
        else {
          const until = event.action === 0 ? Date.now() + 15000 : Infinity
          const hex = `#${(event.color & 0xffffff).toString(16).padStart(6, "0")}`
          this.minimapMarks.set(event.id, { id: event.id, x: event.x, y: event.y, color: hex, until })
        }
        return true
      }
      case "mvp": {
        if (this.bossMark) {
          this.bossMark = undefined
          this.#emit("boss")
        }
        const winner = event.id === this.accountId
          ? (this.self?.name || "You")
          : (this.entities.get(event.id)?.name || "A player")
        this.addChat({ channel: "system", text: `MVP! ${winner} claimed the MVP!` })
        return true
      }
      case "mvpExp": {
        if (event.exp > 0) this.addChat({ channel: "system", text: `MVP Bonus EXP: +${event.exp.toLocaleString("en-US")}` })
        return true
      }
      case "progressStart": {
        const ms = Math.max(100, event.duration || 1000)
        const hex = `#${(event.color & 0xffffff).toString(16).padStart(6, "0")}`
        this.progress = { start: Date.now(), duration: ms, color: hex }
        this.#emit("progress")
        return true
      }
      case "progressCancel": {
        if (this.progress) {
          this.progress = undefined
          this.#emit("progress")
        }
        return true
      }
      case "instanceQueue": {
        const name = event.name || this.instance?.name || "Instance"
        this.instance = { ...this.instance, name, queue: event.queue }
        this.addChat({ channel: "system", text: `[Instance] ${name} reserved (queue position: #${event.queue}).` })
        this.#emit("instance")
        return true
      }
      case "instanceInfo": {
        const nowSec = Math.floor(Date.now() / 1000)
        const destroyAt = event.destroyTime > nowSec ? event.destroyTime * 1000 : Date.now() + Math.max(0, event.destroyTime) * 1000
        const enterUntil = event.enterTimeout > nowSec ? event.enterTimeout * 1000 : (event.enterTimeout > 0 ? Date.now() + event.enterTimeout * 1000 : 0)
        this.instance = { name: event.name || "Instance", destroyAt, enterUntil, queue: 0 }
        this.addChat({ channel: "system", text: `[Instance] ${this.instance.name} is open and ready!` })
        this.#emit("instance")
        return true
      }
      case "instanceNotify": {
        const msgs = {
          1: "Memorial Dungeon has been destroyed.",
          2: "Memorial Dungeon will close soon.",
          3: "You have been removed from the Memorial Dungeon.",
          4: "Memorial Dungeon creation cancelled.",
        }
        if (event.kind === 1 || event.kind === 3 || event.kind === 4) {
          this.instance = undefined
          this.#emit("instance")
        }
        this.addChat({ channel: "system", text: `[Instance] ${msgs[event.kind] ?? `Status update (${event.kind}).`}` })
        return true
      }
      case "recovery": {
        // A potion or a heal is reported as an amount gained; the server sends no new total with it.
        const self = this.self
        const limit = event.stat === "sp" ? self.maxSp : self.maxHp
        this.#setSelf({ [event.stat]: Math.min(limit || Infinity, self[event.stat] + Math.max(0, event.amount)) })
        return true
      }
      case "look": {
        if (event.id !== this.accountId) return false
        const lookKeys = { 0: "job", 1: "hair", 2: "weapon", 3: "headBottom", 4: "headTop", 5: "headMid", 6: "hairColor", 7: "clothesColor", 8: "shield", 12: "robe" }
        const key = lookKeys[event.part]
        if (!key) return false
        const changes = { [key]: event.value }
        if (key === "weapon" && event.value2 !== undefined) changes.shield = event.value2
        this.#setSelf(changes)
        return true
      }
      case "posture":
        if (event.id === this.accountId) this.#setSelf({ sitting: event.sitting })
        return true
      case "selfWalk":
        if (this.self.sitting) this.#setSelf({ sitting: false })
        return false
      case "attackRange":
        this.attackRange = Math.max(1, event.range)
        return false
      case "health": {
        const entity = this.entities.get(event.id)
        if (entity) Object.assign(entity, { hp: event.hp, maxHp: event.maxHp })
        return false
      }
      case "homunInfo": {
        const prev = this.homunculus
        this.homunculus = {
          gid: prev?.gid ?? 0,
          skills: prev?.skills ?? [],
          ...event,
        }
        this.#emit("homunculus")
        return true
      }
      case "homunParam": {
        if (!this.homunculus) return false
        const map = { 1: "exp", 3: "hunger", 4: "intimacy", 5: "hp", 6: "maxHp", 7: "sp", 8: "maxSp", 11: "level", 12: "skillPoints", 22: "nextExp" }
        const field = map[event.stat]
        if (!field) return false
        this.homunculus = { ...this.homunculus, [field]: event.value, ...(field === "hp" ? { alive: event.value > 0 } : {}) }
        this.#emit("homunculus")
        return true
      }
      case "homunFed":
        this.#emit("homunculus", { type: "fed", success: event.success, itemId: event.itemId })
        return true
      case "homunState": {
        if (event.kind !== 0) return false
        if (event.state === 2 || event.state === 4) {
          // Vaporized (2) or deleted (4).
          if (event.state === 4) this.homunculus = undefined
          else if (this.homunculus) this.homunculus = { ...this.homunculus, vaporized: true, gid: 0 }
        } else if (event.gid) {
          this.homunculus = { ...(this.homunculus ?? { name: "Homunculus", level: 1, hp: 1, maxHp: 1, sp: 0, maxSp: 0, hunger: 100, intimacy: 0, skills: [] }), gid: event.gid, vaporized: false }
        }
        this.#emit("homunculus")
        return true
      }
      case "homunSkills": {
        this.homunculus = { ...(this.homunculus ?? { name: "Homunculus", level: 1, hp: 1, maxHp: 1, sp: 0, maxSp: 0, hunger: 100, intimacy: 0 }), skills: event.skills }
        this.#emit("homunculus")
        return true
      }
      // The player's mercenary, hired with a Mercenary Scroll. rAthena sends it whole on every map entered.
      case "mercInfo":
        this.mercenary = { skills: this.mercenary?.skills ?? [], ...event }
        delete this.mercenary.type
        this.#emit("mercenary")
        return true
      case "mercParam": {
        // rAthena's SP_ numbers (map.hpp) for the figures ZC_MER_PAR_CHANGE carries.
        const field = { 5: "hp", 6: "maxHp", 7: "sp", 8: "maxSp", 41: "atk", 43: "matk", 45: "def", 47: "mdef", 49: "hit", 52: "crit", 53: "aspd", 165: "flee", 189: "kills", 190: "faith" }[event.stat]
        if (!this.mercenary || !field) return false
        this.mercenary = { ...this.mercenary, [field]: event.value }
        this.#emit("mercenary")
        return true
      }
      case "mercSkills":
        if (!this.mercenary) this.mercenary = { gid: 0, name: "", level: 1, hp: 0, maxHp: 0, sp: 0, maxSp: 0 }
        this.mercenary = { ...this.mercenary, skills: event.skills }
        this.#emit("mercenary")
        return true
      // The player's own pet. rAthena names its unit with state 0 on every map the player enters and when
      // the pet hatches; the rest of what it is comes with petInfo.
      case "petInfo":
        this.pet = { gid: this.pet?.gid ?? 0, ...event }
        delete this.pet.type
        this.#emit("pet")
        return true
      case "petState": {
        if (event.kind === 0) {
          this.pet = { ...(this.pet ?? {}), gid: event.id }
        } else if (this.pet && event.id === this.pet.gid && (event.kind === 1 || event.kind === 2)) {
          this.pet = { ...this.pet, [event.kind === 1 ? "intimacy" : "hunger"]: event.value }
        } else {
          return false
        }
        this.#emit("pet")
        return true
      }
      case "petEggs":
        this.petEggs = event.indexes
        this.#emit("petEggs")
        return true
      case "showEquip":
        this.showEquip = Boolean(event.open)
        this.#emit("showEquip")
        return true
      case "inspectEquip":
        this.inspect = event
        this.#emit("inspect")
        return true
      case "monsterInfo":
        this.sense = event
        this.#emit("sense")
        return true
      default:
        return false
    }
  }

  // Records an offer sent to the trade so the server's answer can be matched to it.
  #battlegroundEvent(event, now) {
    const bg = this.battleground
    switch (event.type) {
      case "camp":
        if (event.id === this.accountId) bg.camp = event.camp
        if (event.camp) bg.camps.set(event.id, event.camp)
        else bg.camps.delete(event.id)
        this.#emit("entities", this.entities.get(event.id))
        break
      case "campPosition":
        if (!event.position) bg.team.delete(event.id)
        else bg.team.set(event.id, { ...bg.team.get(event.id), id: event.id, name: event.name, job: event.job, position: event.position })
        break
      case "campHealth":
        bg.team.set(event.id, { ...bg.team.get(event.id), id: event.id, hp: event.hp, maxHp: event.maxHp })
        break
      case "battlegroundScore":
        bg.score = { lion: event.lion, eagle: event.eagle }
        break
      case "battlegroundApplied":
        // A late duplicate reply must not overwrite an existing ready call or accepted entry.
        if (event.result === "duplicate") {
          if (!bg.queue || bg.queue.status === "refused") bg.queue = { name: event.name, status: "waiting", since: now }
          break
        }
        bg.queue = event.result === "accepted"
          ? { name: event.name, status: "waiting", waiting: bg.queue?.waiting ?? 1, since: now }
          : { name: event.name, status: "refused", reason: event.result, since: now }
        break
      case "battlegroundQueue":
        bg.queue = { ...bg.queue, name: event.name, status: bg.queue?.status === "ready" ? "ready" : "waiting", waiting: event.waiting, since: bg.queue?.since ?? now }
        break
      case "battlegroundReady":
        bg.queue = { ...bg.queue, name: event.name, lobby: event.lobby, status: "ready", readyAt: now }
        break
      case "battlegroundAccepted":
        if (bg.queue) bg.queue = { ...bg.queue, status: "accepted" }
        break
      case "battlegroundCancelled":
        if (event.ok) bg.queue = undefined
        break
      case "battlegroundQueueEnded":
        bg.queue = undefined
        break
    }
    this.#emit("battleground", event)
    return true
  }

  // The guild packets (map-events.mjs decodeGuildPacket). The detail sent with the "guild" topic names what
  // happened to whom, for the chat log.
  #guildEvent(event) {
    const blank = () => ({
      id: 0, name: "", emblem: 0, master: false, mode: 0, members: new Map(), positions: new Map(), places: new Map(),
      notice: undefined, relations: [], skills: undefined, bans: [],
    })
    let detail
    switch (event.type) {
      case "guildBelong": {
        const guild = this.guild?.id === event.guildId ? this.guild : blank()
        this.guild = Object.assign(guild, { id: event.guildId, name: event.name, emblem: event.emblem, mode: event.mode, master: event.master, masterCharId: event.masterCharId })
        break
      }
      case "guildInfo": {
        const guild = this.guild?.id === event.guildId ? this.guild : { ...blank(), ...this.guild }
        const { type, guildId, ...info } = event
        this.guild = Object.assign(guild, info, { id: guildId })
        break
      }
      case "guildMenu":
        if (!this.guild) return false
        this.guild.menu = event.flags
        break
      case "guildMembers": {
        if (!this.guild) return false
        this.guild.members = new Map(event.members.map(member => [member.charId, member]))
        break
      }
      case "guildPositions": {
        if (!this.guild) return false
        for (const position of event.positions) this.guild.positions.set(position.id, { ...this.guild.positions.get(position.id), ...position })
        break
      }
      case "guildMemberPositions": {
        if (!this.guild) return false
        for (const entry of event.members) {
          const member = this.guild.members.get(entry.charId)
          if (member) member.position = entry.position
        }
        break
      }
      case "guildMemberOnline": {
        const member = this.guild?.members.get(event.charId)
        if (!member) return false
        if (member.online === event.online) return true
        member.online = event.online
        detail = { type: "online", name: member.name, online: event.online }
        break
      }
      case "guildNotice":
        if (!this.guild) return false
        this.guild.notice = { subject: event.subject, notice: event.notice }
        break
      case "guildLeave": {
        if (!this.guild) return false
        const self = event.charId === this.characterId
        const member = this.guild.members.get(event.charId)
        detail = { type: event.expelled ? "expelled" : "left", self, name: self ? this.self.name : member?.name ?? "", reason: event.reason }
        if (self) this.guild = undefined
        else this.guild.members.delete(event.charId)
        break
      }
      case "guildBroken":
        if (event.result !== 0) return false
        this.guild = undefined
        detail = { type: "broken" }
        break
      case "guildRelations":
        if (!this.guild) return false
        this.guild.relations = event.relations
        break
      case "guildRelationRemoved":
        if (!this.guild) return false
        this.guild.relations = this.guild.relations.filter(entry => entry.guildId !== event.guildId || entry.relation !== event.relation)
        break
      case "guildSkills":
        if (!this.guild) return false
        this.guild.skills = { points: event.points, list: event.skills }
        break
      case "guildBans":
        if (!this.guild) return false
        this.guild.bans = event.bans
        break
      case "guildMemberPlace":
        // Sent every time a member on the map moves: the minimap reads it, the guild window need not be redrawn.
        if (!this.guild) return false
        if (event.x < 0 || event.y < 0) this.guild.places.delete(event.accountId)
        else this.guild.places.set(event.accountId, { x: event.x, y: event.y })
        return true
    }
    this.#emit("guild", detail)
    return true
  }

  // Chat rooms. The detail sent with the "chatRoom" topic says what happened to this character, for the chat log.
  #roomEvent(event) {
    let detail
    const room = this.chatRoom
    switch (event.type) {
      case "chatRoomCreated":
        // The owner is told only that it worked; what the room is like is what it asked for.
        if (event.result === 0 && this.#pendingRoom) {
          const { title, limit, pub } = this.#pendingRoom
          this.chatRoom = { id: 0, title, limit, kind: pub ? 1 : 0, users: 1, members: [{ name: this.self.name, owner: true }], lines: [] }
          detail = { type: "opened" }
        } else if (event.result !== 0) detail = { type: "createFailed", result: event.result }
        this.#pendingRoom = undefined
        break
      case "chatRoom": {
        const { type, ...sign } = event
        for (const [owner, other] of this.chatRooms) if (other.id === sign.id) this.chatRooms.delete(owner)
        this.chatRooms.set(sign.owner, sign)
        if (room && (room.id === sign.id || (!room.id && sign.owner === this.accountId))) {
          Object.assign(room, { id: sign.id, title: sign.title, limit: sign.limit, kind: sign.kind, users: sign.users })
        }
        break
      }
      case "chatRoomGone":
        for (const [owner, other] of this.chatRooms) if (other.id === event.id) this.chatRooms.delete(owner)
        break
      case "chatRoomRefused":
        detail = { type: "refused", result: event.result }
        break
      case "chatRoomEntered": {
        const sign = [...this.chatRooms.values()].find(other => other.id === event.id)
        this.chatRoom = {
          id: event.id, title: sign?.title ?? "", limit: sign?.limit ?? event.members.length, kind: sign?.kind ?? 1,
          users: event.members.length, members: event.members, lines: [],
        }
        detail = { type: "joined" }
        break
      }
      case "chatRoomJoined":
        if (!room) return false
        room.members = [...room.members.filter(member => member.name !== event.name), { name: event.name, owner: false }]
        room.users = event.users
        detail = { type: "memberJoined", name: event.name }
        break
      case "chatRoomLeft":
        if (!room) return false
        if (event.name === this.self.name) {
          this.chatRoom = undefined
          detail = { type: event.kicked ? "kicked" : "left" }
        } else {
          room.members = room.members.filter(member => member.name !== event.name)
          room.users = event.users
          detail = { type: event.kicked ? "memberKicked" : "memberLeft", name: event.name }
        }
        break
      case "chatRoomRole": {
        const member = room?.members.find(entry => entry.name === event.name)
        if (!member) return false
        member.owner = event.owner
        // The owner is listed first, as the server keeps them.
        room.members = [...room.members.filter(entry => entry.owner), ...room.members.filter(entry => !entry.owner)]
        if (event.owner) detail = { type: "owner", name: event.name }
        break
      }
    }
    // Comings and goings are written into the room's own lines, as the original client's room window shows them.
    if (["memberJoined", "memberLeft", "memberKicked", "owner"].includes(detail?.type)) this.chatRoom?.lines.push({ note: detail })
    this.#emit("chatRoom", detail)
    return true
  }

  // The cart. The detail of the "cart" topic names a refusal, for the chat log.
  #cartEvent(event) {
    let detail
    switch (event.type) {
      case "cartInfo": {
        const { type, ...info } = event
        this.cart = Object.assign(this.cart ?? { items: new Map(), ready: false }, info)
        break
      }
      case "cartAdded": {
        if (!this.cart) return false
        const known = this.cart.items.get(event.item.index)
        const stackable = !nonStackableKinds.has(event.item.kind)
        this.cart.items.set(event.item.index, known && known.id === event.item.id && stackable ? { ...known, count: known.count + event.item.count } : event.item)
        break
      }
      case "cartRemoved": {
        const known = this.cart?.items.get(event.index)
        if (!known) return false
        if (known.count > event.amount) this.cart.items.set(event.index, { ...known, count: known.count - event.amount })
        else this.cart.items.delete(event.index)
        break
      }
      case "cartOff":
        this.cart = undefined
        break
      case "cartRefused":
        detail = { type: "refused", result: event.result }
        break
    }
    this.#emit("cart", detail)
    return true
  }

  // Vending. The detail of the "vending" topic says what happened, for the chat log.
  #vendingEvent(event) {
    let detail
    switch (event.type) {
      case "vendingSetup":
        this.vending = { phase: "setup", slots: event.slots }
        detail = { type: "setup" }
        break
      case "vendingOpened":
        this.vending = { phase: "open", title: this.#pendingShopTitle, items: event.items, sales: [] }
        detail = { type: "opened" }
        break
      case "vendingResult":
        if (event.result === 0) return false
        this.vending = undefined
        detail = { type: "failed", result: event.result }
        break
      case "vendingSold": {
        const shop = this.vending
        const ware = shop?.items.find(item => item.index === event.index)
        if (!ware) return false
        ware.count -= event.amount
        shop.items = shop.items.filter(item => item.count > 0)
        shop.sales.push({ id: ware.id, amount: event.amount, zeny: event.zeny })
        detail = { type: "sold", item: ware, amount: event.amount, zeny: event.zeny, soldOut: shop.items.length === 0 }
        break
      }
      case "vendingSign":
        this.shops.set(event.owner, event.title)
        break
      case "vendingSignGone":
        if (!this.shops.delete(event.owner)) return false
        if (this.browsing?.owner === event.owner) this.browsing = undefined
        break
      case "vendingList":
        this.browsing = { owner: event.owner, shopId: event.shopId, title: this.shops.get(event.owner) ?? "", items: event.items }
        detail = { type: "browsing" }
        break
      case "vendingBuyFailed":
        detail = { type: "buyFailed", result: event.result }
        break
    }
    this.#emit("vending", detail)
    return true
  }

  // Buying stores, Universal Catalog Search, Cash/Market shops, and Auction House.
  #commerceEvent(event) {
    switch (event.type) {
      // ---- Buying Stores ----
      case "buyingSetup":
        this.buying = { phase: "setup", slots: event.slots }
        this.#emit("buying", { type: "setup" })
        return true
      case "buyingOpenFailed":
        this.buying = undefined
        this.#emit("buying", { type: "failed", result: event.result, weight: event.weight })
        return true
      case "buyingOpened":
        this.buying = { phase: "open", title: this.#pendingBuyingTitle, zenyLimit: event.zenyLimit, items: event.items, purchases: [] }
        this.#emit("buying", { type: "opened" })
        return true
      case "buyingSign":
        this.buyingShops.set(event.owner, event.title)
        this.#emit("buying")
        return true
      case "buyingSignGone":
        if (!this.buyingShops.delete(event.owner) && this.buyingBrowsing?.owner !== event.owner) return false
        if (this.buyingBrowsing?.owner === event.owner) this.buyingBrowsing = undefined
        this.#emit("buying")
        return true
      case "buyingList":
        this.buyingBrowsing = {
          owner: event.owner, storeId: event.storeId, title: this.buyingShops.get(event.owner) ?? "",
          zenyLimit: event.zenyLimit, items: event.items,
        }
        this.#emit("buying", { type: "browsing" })
        return true
      case "buyingClosedReason":
        this.buying = undefined
        this.#emit("buying", { type: "closed", result: event.result })
        return true
      case "buyingSoldItem":
        this.#emit("buying", { type: "sold", index: event.index, amount: event.amount, zeny: event.zeny })
        return true
      case "buyingSellFailed":
        this.#emit("buying", { type: "sellFailed", result: event.result, id: event.id })
        return true
      case "buyingUpdate": {
        const shop = this.buying
        if (shop?.phase === "open") {
          shop.zenyLimit = event.zenyLimit
          const item = shop.items.find(entry => entry.id === event.id)
          if (item) {
            item.count = Math.max(0, item.count - event.amount)
            shop.items = shop.items.filter(entry => entry.count > 0)
          }
          shop.purchases.push({ id: event.id, amount: event.amount, zeny: event.zeny })
        }
        this.#emit("buying", { type: "bought", id: event.id, amount: event.amount, zeny: event.zeny, zenyLimit: event.zenyLimit })
        return true
      }
      // ---- Universal Catalog / Search Store ----
      case "searchStoreOpen":
        this.searchStore = { kind: event.kind, uses: event.uses, results: [], nextPage: false }
        this.#emit("searchStore", { type: "open" })
        return true
      case "searchStoreFailed":
        this.#emit("searchStore", { type: "failed", reason: event.reason })
        return true
      case "searchStoreResults": {
        const cur = this.searchStore ?? { kind: 0, uses: event.uses, results: [], nextPage: false }
        cur.uses = event.uses
        cur.nextPage = event.nextPage
        cur.results = event.firstPage ? [...event.items] : [...cur.results, ...event.items]
        this.searchStore = cur
        this.#emit("searchStore", { type: "results" })
        return true
      }
      case "searchStorePin": {
        // Place a highlighted temporary minimap mark at the located vendor's cell.
        this.minimapMarks.set(-900, { id: -900, x: event.x, y: event.y, color: "#ffd84d", until: Date.now() + 20000 })
        this.#emit("searchStore", { type: "pin", x: event.x, y: event.y })
        return true
      }
      // ---- Cash Shops & NPC Market Shops ----
      case "cashShopList":
        this.shop = { mode: "cash", cashPoints: event.cashPoints, kafraPoints: event.kafraPoints, items: event.items }
        this.#emit("shop")
        return true
      case "cashShopResult":
        if (this.shop?.mode === "cash") {
          this.shop.cashPoints = event.cashPoints
          this.shop.kafraPoints = event.kafraPoints
        }
        this.#emit("shop", { type: "cashResult", error: event.error, cashPoints: event.cashPoints, kafraPoints: event.kafraPoints })
        return true
      case "mainCashShopPoints":
        this.shop = {
          mode: "mainCash",
          cashPoints: event.cashPoints,
          kafraPoints: event.kafraPoints,
          tabs: this.shop?.mode === "mainCash" ? this.shop.tabs : new Map(),
        }
        this.#emit("shop")
        return true
      case "mainCashShopTab": {
        if (this.shop?.mode !== "mainCash") {
          this.shop = { mode: "mainCash", cashPoints: 0, kafraPoints: 0, tabs: new Map() }
        }
        this.shop.tabs.set(event.tab, event.items)
        this.#emit("shop")
        return true
      }
      case "mainCashShopResult":
        this.#emit("shop", { type: "mainCashResult", id: event.id, result: event.result, price: event.price })
        return true
      case "marketShopList":
        this.shop = { mode: "market", items: event.items.map(item => ({ ...item })) }
        this.#emit("shop")
        return true
      case "marketShopResult": {
        if (this.shop?.mode === "market" && event.items.length) {
          for (const bought of event.items) {
            const entry = this.shop.items.find(item => item.id === bought.id)
            if (entry) entry.qty = bought.qty
          }
        }
        this.#emit("shop", { type: "marketResult", result: event.result, items: event.items })
        return true
      }
      // ---- Auction House ----
      case "auctionOpen":
        this.auction = event.flag === 0 ? { open: true, pages: 0, count: 0, items: [], selectedItem: undefined } : undefined
        this.#emit("auction", { type: event.flag === 0 ? "open" : "closed" })
        return true
      case "auctionResult": {
        // Result 1 answers a bid and an item put up alike; only the second one has an item waiting.
        const listed = event.result === 1 && Boolean(this.auction?.selectedItem)
        // Put up (1), or given back because there are 5 already (4): the server holds it no longer.
        if (this.auction && (event.result === 1 || event.result === 4)) this.auction.selectedItem = undefined
        this.#emit("auction", { type: "result", result: event.result, listed })
        return true
      }
      case "auctionEnded":
        this.#emit("auction", { type: "ended", result: event.result })
        return true
      case "auctionItemAdded":
        // The item taken for an auction leaves the bag here, without a word from the server; it says so only when it
        // gives the item back (clif_additem in clif_parse_Auction_cancelreg).
        if (this.auction && !event.failed) {
          const item = this.items.get(event.index)
          this.auction.selectedItem = item && { ...item, count: 1 }
          if (item?.count > 1) this.items.set(event.index, { ...item, count: item.count - 1 })
          else this.items.delete(event.index)
          this.#emit("inventory")
        }
        this.#emit("auction", { type: "itemAdded", index: event.index, failed: event.failed })
        return true
      case "auctionResults":
        if (!this.auction) this.auction = { open: true, pages: 0, count: 0, items: [], selectedItem: undefined }
        this.auction.pages = event.pages
        this.auction.count = event.count
        this.auction.items = event.items
        this.#emit("auction", { type: "results" })
        return true
      default:
        return false
    }
  }

  // Mail. The detail of the "mail" topic says what happened, for the chat log.
  #mailEvent(event) {
    const mail = this.mail
    let detail
    switch (event.type) {
      case "mailUnread":
        if (event.unread && !mail.unread) detail = { type: "unread" }
        mail.unread = event.unread
        break
      case "mailList":
        mail.mails = event.mails
        break
      case "mailRead": {
        const { type, ...reading } = event
        mail.reading = reading
        const listed = mail.mails.find(entry => entry.id === event.id)
        if (listed) listed.read = true
        break
      }
      case "mailTaken":
        if (event.result !== 0) {
          detail = { type: "takeFailed", what: event.what, result: event.result }
          break
        }
        if (mail.reading?.id === event.id) {
          if (event.what === "zeny") mail.reading.zeny = 0
          else mail.reading.items = []
        }
        for (const entry of mail.mails) if (entry.id === event.id) entry[event.what] = false
        detail = { type: "taken", what: event.what }
        break
      case "mailDeleted":
        mail.mails = mail.mails.filter(entry => entry.id !== event.id)
        if (mail.reading?.id === event.id) mail.reading = undefined
        detail = { type: "deleted" }
        break
      case "mailWriting":
        if (event.ok) mail.writing = { items: new Map(), weight: 0, receiver: mail.writing?.receiver }
        else detail = { type: "writeRefused" }
        break
      case "mailReceiver":
        if (!mail.writing) return false
        mail.writing.receiver = event.charId ? { charId: event.charId, job: event.job, level: event.level, name: event.name } : undefined
        if (!event.charId) detail = { type: "noReceiver" }
        break
      case "mailAttached": {
        const writing = mail.writing
        if (!writing) return false
        if (event.result !== 0) {
          detail = { type: "attachFailed", result: event.result }
          break
        }
        const known = writing.items.get(event.item.index)
        writing.items.set(event.item.index, known ? { ...known, count: known.count + event.item.count } : event.item)
        writing.weight = event.weight
        break
      }
      case "mailDetached": {
        const writing = mail.writing
        const known = writing?.items.get(event.index)
        if (!known || !event.ok) return false
        if (known.count > event.count) writing.items.set(event.index, { ...known, count: known.count - event.count })
        else writing.items.delete(event.index)
        writing.weight = event.weight
        break
      }
      case "mailSent":
        if (event.result === 0) mail.writing = undefined
        detail = { type: event.result === 0 ? "sent" : "sendFailed", result: event.result }
        break
      case "mailNpcOnly":
        detail = { type: "npcOnly" }
        break
    }
    this.#emit("mail", detail)
    return true
  }

  // The party booking board. The detail of the "booking" topic says what happened to this character's own entry.
  #bookingEvent(event) {
    const booking = this.booking
    let detail
    switch (event.type) {
      case "bookingPosted":
        detail = { type: event.result === 0 ? "posted" : "postFailed", result: event.result }
        break
      case "bookingList":
        for (const ad of event.ads) booking.ads.set(ad.index, ad)
        booking.more = event.more
        break
      case "bookingTakenDown":
        if (event.result <= 1 && booking.mine !== undefined) booking.ads.delete(booking.mine)
        if (event.result !== 2) booking.mine = undefined
        detail = { type: event.result <= 1 ? "takenDown" : "takeDownFailed", result: event.result }
        break
      case "bookingAdded":
        booking.ads.set(event.ad.index, event.ad)
        if (event.ad.name === this.self.name) booking.mine = event.ad.index
        break
      case "bookingChanged": {
        const ad = booking.ads.get(event.index)
        if (!ad) return false
        ad.jobs = event.jobs
        break
      }
      case "bookingRemoved":
        if (!booking.ads.delete(event.index) && booking.mine !== event.index) return false
        if (booking.mine === event.index) booking.mine = undefined
        break
    }
    this.#emit("booking", detail)
    return true
  }

  // A new search of the booking board starts from nothing but this character's own entry.
  clearBooking() {
    const own = this.booking.ads.get(this.booking.mine)
    this.booking.ads = new Map(own ? [[own.index, own]] : [])
    this.booking.more = false
    this.#emit("booking")
  }

  // The player stopped writing a mail (the server is told by mailCancel).
  stopWritingMail() {
    if (!this.mail.writing) return
    this.mail.writing = undefined
    this.#emit("mail")
  }

  // The name of the shop this character is opening (the server does not repeat it to its owner).
  openingShop(title) {
    this.#pendingShopTitle = title
  }

  // This character gave up the shop it was setting up, or closed the one it ran (the server tells its owner nothing).
  stopVending() {
    if (!this.vending) return
    this.vending = undefined
    this.#emit("vending", { type: "closed" })
  }

  // The player stopped looking at another's shop.
  stopBrowsing() {
    if (!this.browsing) return
    this.browsing = undefined
    this.#emit("vending")
  }

  openingBuyingShop(title) {
    this.#pendingBuyingTitle = title
  }

  stopBuying() {
    if (!this.buying) return
    this.buying = undefined
    this.#emit("buying", { type: "closed" })
  }

  stopBuyingBrowsing() {
    if (!this.buyingBrowsing) return
    this.buyingBrowsing = undefined
    this.#emit("buying")
  }

  closeSearchStore() {
    if (!this.searchStore) return
    this.searchStore = undefined
    this.#emit("searchStore")
  }

  // The item waiting to be put up goes back to the bag; the server adds it there itself.
  releaseAuctionItem() {
    if (this.auction) this.auction.selectedItem = undefined
  }

  closeAuction() {
    if (!this.auction) return
    this.auction = undefined
    this.#emit("auction")
  }

  // The room this character just asked the server to open: { title, limit, pub }.
  requestChatRoom(settings) {
    this.#pendingRoom = settings
  }

  // Whether this character owns the chat room it is in.
  get ownsChatRoom() {
    return Boolean(this.chatRoom?.members.find(member => member.name === this.self.name)?.owner)
  }

  // The position a member holds in the guild, by name.
  guildPositionOf(member) {
    return this.guild?.positions.get(member?.position)?.name ?? ""
  }

  // Whether `id` is a player this character may fight here: one of the other team in a battleground, or where the
  // server lets players fight (a castle in a War of Emperium, a PvP map, a guild dungeon) anyone who is not a friend
  // there (`#friendly`), players of no guild included (battle_check_target, battle.cpp).
  isEnemy(id) {
    if (id === this.accountId) return false
    const { camp, camps } = this.battleground
    if (camp) return Boolean(camps.get(id)) && camps.get(id) !== camp
    return this.#versus && this.entities.get(id)?.kind === 0 && !this.#friendly(id)
  }

  isTeammate(id) {
    const { camp, camps } = this.battleground
    if (camp) return camps.get(id) === camp
    return this.#versus && id !== this.accountId && this.entities.get(id)?.kind === 0 && this.#friendly(id)
  }

  // Whether `id` is the Emperium, a guardian or a barricade of a castle this guild or an ally holds, which rAthena
  // does not let them hurt: not a target, though it is a monster.
  isOwnDefender(id) {
    const entity = this.entities.get(id)
    return castleDefenders.has(entity?.job) && this.#ownGuild(entity.guildId)
  }

  get #versus() {
    return this.mapProperty === mapProperty.siege || this.mapProperty === mapProperty.pvp
  }

  // Whom rAthena does not let this character hurt where players fight (battle_check_target): the party, and its guild
  // and allies too in the castles and guild dungeons, but not in the PvP rooms (`partyOnly`).
  #friendly(id) {
    if (this.party?.members.has(id)) return true
    return !this.partyOnly && this.#ownGuild(this.entities.get(id)?.guildId)
  }

  // This character's guild, or one allied with it (relation 0).
  #ownGuild(guildId) {
    if (!guildId || !this.guild) return false
    return guildId === this.guild.id || this.guild.relations.some(entry => entry.relation === 0 && entry.guildId === guildId)
  }

  offerToTrade(index, amount) {
    if (!this.trade) return
    // The game tells only the other player about an offer of Zeny and never answers the one who makes it, so
    // it counts at once. An item counts when the game answers (a refusal never reaches the offer).
    if (index === 0) {
      this.trade.mine.zeny = amount
      this.#emit("trade")
      return
    }
    ;(this.trade.pending ??= []).push({ index, amount })
  }

  // Remembers a skill bar change the client just sent, so the bar shows it at once.
  setHotkey(slot, key) {
    if (slot < 0 || slot >= hotkeyCount) return
    this.hotkeys[slot] = key?.id ? { skill: Boolean(key.skill), id: key.id, count: key.count ?? 0 } : null
    this.#emit("hotkeys")
  }

  closeShop() {
    this.shop = undefined
    this.#emit("shop")
  }

  // Dying and changing maps end a conversation, a shop visit and an open Magnifier list on the server, which says
  // nothing about it (rAthena's pc_dead, unit_remove_map and clif_parse_LoadEndAck). A conversation kept here would
  // wait for its next page for ever, and it blocks clicks on the world.
  #endDialogs() {
    if (this.npc) {
      this.npc = undefined
      this.#emit("npc")
    }
    if (this.shop) this.closeShop()
    this.closeIdentify()
  }

  startCardCompound(cardIndex) {
    this.cardCompound = { cardIndex, targets: undefined }
    this.#emit("cardCompound")
  }

  closeCardCompound() {
    if (!this.cardCompound) return
    this.cardCompound = undefined
    this.#emit("cardCompound")
  }

  closeIdentify() {
    if (!this.identifyList) return
    this.identifyList = undefined
    this.#emit("identify")
  }

  closeWarpList() {
    if (!this.warpList) return
    this.warpList = undefined
    this.#emit("warp")
  }

  // Drops statuses whose time ran out a while ago. The server says when a status ends; this is for the
  // few it never ends by word, and for a notice that got lost.
  expireStatuses(now = Date.now(), grace = 2000) {
    let dropped = false
    for (const [id, status] of this.statuses) {
      if (status.until !== undefined && now > status.until + grace) {
        if (this.statuses.delete(id)) {
          dropped = true
          if (id === 253 && this.bossMark) {
            this.bossMark = undefined
            this.#emit("boss")
          }
        }
      }
    }
    if (dropped) this.#emit("statuses")
    return dropped
  }

  // A whisper the player has just sent: shown at once, and remembered as the one to carry on with.
  sentWhisper(to, text) {
    this.whisperPartner = to
    this.addChat({ channel: "whisper", text, to })
  }

  // The player asked someone to trade and waits for the answer.
  requestTrade(partner) {
    this.trade = { partner, phase: "waiting", mine: emptyOffer(), theirs: emptyOffer() }
    this.#emit("trade")
  }

  // The player turned a trade request down or backed out before the server answered.
  dropTrade() {
    this.trade = undefined
    this.#emit("trade")
  }

  // Total damage the player has dealt to `entityId` during the current engagement.
  dealtTo(entityId) {
    return this.combat.dealtByTarget.get(entityId)?.damage ?? 0
  }

  #recordAttack(event, now) {
    if (!this.accountId || !(event.damage > 0)) return false
    const incoming = event.target === this.accountId
    const outgoing = event.source === this.accountId
    if (!incoming && !outgoing) return false
    if (this.combat.lastEventAt && now - this.combat.lastEventAt > combatIdleResetMs && !this.self.dead) {
      this.combat = blankCombat()
    }
    if (!this.combat.fightStart) this.combat.fightStart = now
    this.combat.lastEventAt = now
    if (incoming) {
      const attacker = this.entities.get(event.source)
      // Someone who has stepped out of sight since is still known by the hits before.
      const before = this.combat.recentTaken.findLast(hit => hit.sourceId === event.source)
      const name = attacker?.name ? GameState.displayName(attacker.name) : before?.sourceName ?? ""
      const job = attacker?.job ?? before?.sourceJob
      const maxHp = attacker?.maxHp ?? 0
      const hit = {
        time: now, sourceId: event.source, sourceName: name, sourceJob: job, mvp: isMvpMob(job, maxHp),
        skill: event.skill || 0, damage: event.damage, hits: Math.max(1, event.hits || 1), critical: Boolean(event.critical),
      }
      this.combat.totalTaken += event.damage
      this.combat.hitsTaken++
      this.combat.recentTaken.push(hit)
      if (this.combat.recentTaken.length > 10) this.combat.recentTaken.shift()
    }
    if (outgoing && event.target !== this.accountId) {
      const target = this.entities.get(event.target)
      const name = target?.name ? GameState.displayName(target.name) : ""
      const job = target?.job
      const maxHp = target?.maxHp ?? 0
      const mvp = isMvpMob(job, maxHp)
      let row = this.combat.dealtByTarget.get(event.target)
      if (!row) {
        row = { id: event.target, name, job, mvp, damage: 0, hits: 0, maxHit: 0, maxSkill: 0, maxHp }
        this.combat.dealtByTarget.set(event.target, row)
      } else {
        if (target?.name) row.name = name
        if (maxHp > row.maxHp) row.maxHp = maxHp
        if (mvp) row.mvp = true
      }
      row.damage += event.damage
      row.hits++
      if (event.damage > row.maxHit) {
        row.maxHit = event.damage
        row.maxSkill = event.skill || 0
      }
      this.combat.totalDealt += event.damage
      this.combat.hitsDealt++
      if (!this.combat.biggestHit || event.damage > this.combat.biggestHit.damage) {
        this.combat.biggestHit = { damage: event.damage, skill: event.skill || 0, targetName: row.name, mvp: row.mvp }
      }
    }
    return false
  }

  #buildDeathRecap(now) {
    const c = this.combat
    const recent = c.recentTaken.slice(-5).map(hit => ({ ...hit, agoMs: Math.max(0, now - hit.time) }))
    const killer = recent.at(-1)
    const durationMs = c.fightStart ? Math.max(0, (c.lastEventAt || now) - c.fightStart) : 0
    const targets = [...c.dealtByTarget.values()]
      .map(row => {
        const live = this.entities.get(row.id)
        const maxHp = Math.max(row.maxHp, live?.maxHp ?? 0)
        const hp = live?.hp
        return { ...row, maxHp, hp, mvp: row.mvp || isMvpMob(row.job, maxHp) }
      })
      .sort((a, b) => Number(b.mvp) - Number(a.mvp) || b.damage - a.damage)
    return {
      at: now,
      durationMs,
      killer,
      totalTaken: c.totalTaken,
      hitsTaken: c.hitsTaken,
      recentTaken: recent,
      totalDealt: c.totalDealt,
      hitsDealt: c.hitsDealt,
      biggestHit: c.biggestHit ? { ...c.biggestHit } : undefined,
      targets,
    }
  }

  #setSelf(changes) {
    Object.assign(this.self, changes)
    this.#emit("self")
  }

  // Maps rAthena's opt1 / opt2 ailment bitfields (which carry Stone, Freeze, Stun, Sleep, Poison, Curse,
  // Silence, Blind, Bleeding, and Deadly Poison without sending 0x0983 EFST icons) into negative status IDs.
  #syncOptStatuses(opt1, opt2) {
    const active = new Set()
    if (opt1 === 1) active.add(-1) // Stone Curse
    else if (opt1 === 2) active.add(-2) // Frozen
    else if (opt1 === 3) active.add(-3) // Stun
    else if (opt1 === 4) active.add(-4) // Sleep
    else if (opt1 === 6) active.add(-6) // Petrifying
    else if (opt1 === 7) active.add(-7) // Burning
    else if (opt1 === 8) active.add(-8) // White Imprison
    if (opt2 & 0x0001) active.add(-101) // Poison
    if (opt2 & 0x0002) active.add(-102) // Curse
    if (opt2 & 0x0004) active.add(-103) // Silence
    if (opt2 & 0x0008) active.add(-104) // Signum Crucis
    if (opt2 & 0x0010) active.add(-105) // Blind
    if ((opt2 & 0x0020) && !this.statuses.has(9)) active.add(-106) // Angelus
    if ((opt2 & 0x0040) && !this.statuses.has(124)) active.add(-107) // Bleeding
    if (opt2 & 0x0080) active.add(-108) // Deadly Poison

    let changed = false
    for (const id of [...this.statuses.keys()]) {
      if (id < 0 && !active.has(id)) {
        this.statuses.delete(id)
        changed = true
      }
    }
    const now = Date.now()
    for (const id of active) {
      if (!this.statuses.has(id)) {
        this.statuses.set(id, { id, since: now, total: undefined, until: undefined })
        changed = true
      }
    }
    if (changed) this.#emit("statuses")
    return changed
  }

  // Display name for NPCs, which the server sends as "Name#identifier".
  static displayName(name) {
    return name.split("#")[0]
  }
}
