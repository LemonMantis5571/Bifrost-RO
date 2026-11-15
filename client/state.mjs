// Everything the player can see about their character and the world, kept up to date from map events.
// The renderer and the windows subscribe to topics and read plain data; neither parses packets.

import { parseGates } from "./skill-gates.mjs"

export const equipSlots = {
  headTop: 0x100, headMid: 0x200, headBottom: 0x001, weapon: 0x002, shield: 0x020, armor: 0x010,
  garment: 0x004, shoes: 0x040, accessoryLeft: 0x008, accessoryRight: 0x080, ammo: 0x8000,
}

const chatLimit = 300
export const hotkeyCount = 38

const emptyOffer = () => ({ items: [], zeny: 0, locked: false })

const blankSelf = () => ({
  name: "", job: 0, hair: 0, hairColor: 0, clothesColor: 0, sex: "Male", level: 1, jobLevel: 1,
  hp: 0, maxHp: 0, sp: 0, maxSp: 0, baseExp: 0, nextBaseExp: 0, jobExp: 0, nextJobExp: 0,
  zeny: 0, weight: 0, maxWeight: 0, statusPoints: 0, skillPoints: 0, dead: false, sitting: false,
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
  quests = new Map()
  chat = []
  entities = new Map()
  npc = undefined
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
  // The storage that is open: { name, items: Map(index -> item), count, max, ready }.
  storage = undefined
  // Who the last whisper came from or went to, so it can be answered without typing the name again.
  whisperPartner = ""

  reset(accountId = 0) {
    this.self = blankSelf()
    this.accountId = accountId
    this.map = ""
    this.items = new Map()
    this.skills = new Map()
    this.skillGates = undefined
    this.quests = new Map()
    this.chat = []
    this.entities = new Map()
    this.npc = undefined
    this.inventoryReady = false
    this.attackRange = 1
    this.shop = undefined
    this.trade = undefined
    this.party = undefined
    this.hotkeys = new Array(hotkeyCount).fill(null)
    this.statuses = new Map()
    this.storage = undefined
    this.whisperPartner = ""
    for (const topic of ["self", "inventory", "skills", "quests", "chat", "npc", "entities", "shop", "trade", "party", "hotkeys", "statuses", "storage"]) this.#emit(topic)
  }

  on(topic, listener) {
    const set = this.#listeners.get(topic) ?? new Set()
    this.#listeners.set(topic, set)
    set.add(listener)
    return () => set.delete(listener)
  }

  #emit(topic, detail) {
    for (const listener of this.#listeners.get(topic) ?? []) listener(detail)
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
      case "changeMap":
      case "map":
        this.map = event.map.replace(/\.gat$/i, "")
        this.entities.clear()
        this.#emit("entities")
        // Arriving somewhere means standing there; a character that is still dead is reported again.
        if (this.self.dead || this.self.sitting) this.#setSelf({ dead: false, sitting: false })
        return true
      // The server lists the character's own bag and a storage with the same packets; `inventory` tells
      // them apart (0 the bag, 2 a storage). A storage's list must never touch the bag.
      case "inventoryStart":
        if (event.inventory === 2) {
          this.storage = { name: event.name || "Storage", items: new Map(), count: 0, max: 0, ready: false }
          this.#emit("storage")
          return true
        }
        if (event.inventory !== 0) return false
        this.items.clear()
        this.inventoryReady = false
        return false
      case "inventoryItems":
        if (event.inventory === 2 && this.storage) {
          for (const item of event.items) this.storage.items.set(item.index, item)
          return true
        }
        if (event.inventory !== 0) return false
        for (const item of event.items) this.items.set(item.index, item)
        this.#emit("inventory")
        return true
      case "inventoryEnd":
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
      case "storageClosed":
        this.storage = undefined
        this.#emit("storage")
        return true
      case "statusEffect": {
        // Other players' statuses are announced too; the icons are the character's own. The pause after
        // a skill is sent as a status as well (46); it lasts a moment and is not one to show.
        if (event.id !== this.accountId || event.status === 46) return false
        if (event.on) {
          const now = Date.now()
          // The server writes 9999 milliseconds for a status that does not end by itself.
          const timed = event.total > 0 && event.total !== 9999
          this.statuses.set(event.status, { id: event.status, since: now, total: timed ? event.total : undefined, until: timed ? now + event.remaining : undefined })
        } else if (!this.statuses.delete(event.status)) {
          return false
        }
        this.#emit("statuses")
        return true
      }
      case "whisper":
        this.whisperPartner = event.from
        this.addChat({ channel: "whisper", text: event.text, from: event.from })
        return true
      case "itemAdded": {
        const { item } = event
        const known = this.items.get(item.index)
        this.items.set(item.index, known && known.id === item.id && !item.location ? { ...known, count: known.count + item.count } : item)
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
      case "itemRemoved": {
        const known = this.items.get(event.index)
        if (known && !known.location && known.count > event.count) known.count -= event.count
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
        if (event.result === 0 && pending.index === 0) trade.mine.zeny = pending.amount
        else if (event.result === 0) {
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
        this.trade = undefined
        this.#emit("trade", event)
        return true
      // ---- parties ----
      case "party": {
        const known = this.party?.members ?? new Map()
        const members = new Map(event.members.map(member => [member.accountId, { ...known.get(member.accountId), ...member }]))
        this.party = members.has(this.accountId) ? { name: event.name, members } : undefined
        this.#emit("party")
        return true
      }
      case "partyMember": {
        const party = this.party ?? { name: event.name, members: new Map() }
        party.name = event.name || party.name
        party.members.set(event.member.accountId, { ...party.members.get(event.member.accountId), ...event.member })
        this.party = party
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
      case "partyPosition": {
        const member = this.party?.members.get(event.accountId)
        if (!member) return false
        if (event.type === "partyHealth") Object.assign(member, { hp: event.hp, maxHp: event.maxHp })
        else Object.assign(member, { x: event.x, y: event.y })
        this.#emit("party", member)
        return true
      }
      case "partyChat":
        this.addChat({ channel: "party", text: event.text, id: event.accountId })
        return true
      // ---- the skill bar ----
      case "hotkeys":
        if (event.tab !== 0) return false
        this.hotkeys = event.keys.slice(0, hotkeyCount).map(key => (key.id ? key : null))
        while (this.hotkeys.length < hotkeyCount) this.hotkeys.push(null)
        this.#emit("hotkeys")
        return true
      case "quests":
        if (event.replace) this.quests.clear()
        for (const quest of event.quests) this.quests.set(quest.id, { ...this.quests.get(quest.id), ...quest })
        this.#emit("quests")
        return true
      case "questRemoved":
        this.quests.delete(event.id)
        this.#emit("quests")
        return true
      case "chat":
        this.addChat({ channel: event.self ? "self" : "public", text: event.text, id: event.id })
        return true
      case "message": {
        // Bifrost's own server answers a question about the Skill Tree's tabs in a line that is not for reading.
        const steps = parseGates(event.text)
        if (steps) {
          this.skillGates = { job: this.self.job, steps }
          this.#emit("skills")
          return true
        }
        this.addChat({ channel: event.channel, text: event.text })
        return true
      }
      case "npcSay": {
        const npc = this.npc?.id === event.id && !this.npc.closed ? this.npc : { id: event.id, lines: [], menu: undefined, waiting: false, closed: false }
        if (npc.waiting || npc.menu) {
          npc.lines = []
          npc.waiting = false
          npc.menu = undefined
        }
        npc.lines.push(event.text)
        this.npc = npc
        this.#emit("npc")
        return true
      }
      case "npcNext":
        if (this.npc?.id === event.id) this.npc.waiting = true
        else this.npc = { id: event.id, lines: [], waiting: true, closed: false }
        this.#emit("npc")
        return true
      case "npcMenu":
        this.npc = { ...(this.npc?.id === event.id ? this.npc : { id: event.id, lines: [], closed: false }), menu: event.options, waiting: false }
        this.#emit("npc")
        return true
      case "npcClose":
        if (this.npc?.id === event.id) this.npc.closed = true
        this.#emit("npc")
        return true
      case "npcInput":
        this.npc = { ...(this.npc?.id === event.id ? this.npc : { id: event.id, lines: [], closed: false }), input: event.kind, waiting: false }
        this.#emit("npc")
        return true
      case "name": {
        const entity = this.entities.get(event.id)
        if (entity) {
          entity.name = event.name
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
        return true
      }
      case "vanish":
        if (event.id === this.accountId) {
          if (event.reason === 1) this.#setSelf({ dead: true, sitting: false })
          return true
        }
        this.entities.delete(event.id)
        this.#emit("entities", { id: event.id, vanished: true })
        return true
      case "revive":
        if (event.id === this.accountId) this.#setSelf({ dead: false })
        return true
      case "recovery": {
        // A potion or a heal is reported as an amount gained; the server sends no new total with it.
        const self = this.self
        const limit = event.stat === "sp" ? self.maxSp : self.maxHp
        this.#setSelf({ [event.stat]: Math.min(limit || Infinity, self[event.stat] + Math.max(0, event.amount)) })
        return true
      }
      case "look":
        // Part 0 of a character's look is its body, which changes with its job.
        if (event.id === this.accountId && event.part === 0) this.#setSelf({ job: event.value })
        return true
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
      default:
        return false
    }
  }

  // Records an offer sent to the trade so the server's answer can be matched to it.
  offerToTrade(index, amount) {
    if (!this.trade) return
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

  // Drops statuses whose time ran out a while ago. The server says when a status ends; this is for the
  // few it never ends by word, and for a notice that got lost.
  expireStatuses(now = Date.now(), grace = 2000) {
    let dropped = false
    for (const [id, status] of this.statuses) {
      if (status.until !== undefined && now > status.until + grace) dropped = this.statuses.delete(id) || dropped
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

  #setSelf(changes) {
    Object.assign(this.self, changes)
    this.#emit("self")
  }

  // Display name for NPCs, which the server sends as "Name#identifier".
  static displayName(name) {
    return name.split("#")[0]
  }
}
