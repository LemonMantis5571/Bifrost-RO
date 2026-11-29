// Bot players: ordinary accounts that sign in through the same bridge as a browser and live in the world, so a
// host can show a town that is not empty. Each bot is a GameSession (client/session.mjs) run in Node, with a
// role that decides what it does: walk about Prontera, sit and talk about trades, bless and speed up the
// players around the fountain, or hunt in the field south of the town.
//
// A bot's account and character are made once and kept (.bifrost/bots.json). On the first start its character
// is made like any other (a Novice) and then, while it is still offline, given its job, level, look and
// equipment in the database. The server checks that equipment when the character signs in and takes off
// whatever the job cannot wear, so every bot carries a weapon of its own job.
import { spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

// Names of the bots, in the order they are taken. A name a real player already has gets a number after it.
export const botNames = [
  "Aldric", "Brynn", "Cassia", "Darian", "Elowen", "Fenwick", "Galen", "Hestia", "Isolde", "Jareth", "Kaelin", "Lyra",
  "Marek", "Nerys", "Orin", "Perrin", "Quilla", "Rowan", "Sabine", "Tobin", "Una", "Vesper", "Wren", "Yara",
]

// Equipment locations (rAthena's EQP_*): which bits of `inventory.equip` an item fills when worn.
const wear = { headLow: 1, rightHand: 2, bothHands: 34, headTop: 256, headMid: 512, arrow: 32768 }

// The jobs bots take, with a weapon each job can wear in the Pre-Renewal item database. `top` are headgear
// any job wears. Job levels: 50 for second jobs, 70 for transcendent ones.
const jobs = [
  { name: "Knight", id: 7, jobLevel: 50, weapon: [1163, wear.bothHands], stats: [90, 60, 70, 1, 50, 20] },
  { name: "Priest", id: 8, jobLevel: 50, weapon: [1522, wear.rightHand], stats: [20, 30, 60, 90, 60, 30], buffer: true },
  { name: "Wizard", id: 9, jobLevel: 50, weapon: [1617, wear.rightHand], stats: [1, 30, 50, 99, 80, 20] },
  { name: "Hunter", id: 11, jobLevel: 50, weapon: [1718, wear.bothHands], arrows: true, stats: [20, 80, 40, 1, 99, 30] },
  { name: "Assassin", id: 12, jobLevel: 50, weapon: [1254, wear.bothHands], stats: [80, 99, 40, 1, 50, 30] },
  { name: "Blacksmith", id: 10, jobLevel: 50, weapon: [1351, wear.bothHands], stats: [90, 50, 60, 1, 60, 30] },
  { name: "High Priest", id: 4009, jobLevel: 70, weapon: [1522, wear.rightHand], stats: [20, 30, 70, 99, 70, 30], buffer: true },
  { name: "Lord Knight", id: 4008, jobLevel: 70, weapon: [1163, wear.bothHands], stats: [99, 70, 80, 1, 60, 20] },
  { name: "Monk", id: 15, jobLevel: 50, weapon: [1810, wear.rightHand], stats: [80, 80, 60, 30, 50, 20] },
  { name: "Sage", id: 16, jobLevel: 50, weapon: [1550, wear.rightHand], stats: [1, 40, 50, 90, 80, 20] },
  { name: "Crusader", id: 14, jobLevel: 50, weapon: [1401, wear.rightHand], stats: [80, 40, 90, 30, 50, 20] },
  { name: "Sniper", id: 4012, jobLevel: 70, weapon: [1718, wear.bothHands], arrows: true, stats: [20, 90, 40, 1, 99, 30] },
  { name: "Rogue", id: 17, jobLevel: 50, weapon: [1220, wear.rightHand], stats: [70, 90, 50, 1, 60, 30] },
  { name: "Alchemist", id: 18, jobLevel: 50, weapon: [1301, wear.rightHand], stats: [70, 40, 60, 50, 60, 20] },
  { name: "Bard", id: 19, jobLevel: 50, weapon: [1901, wear.rightHand], sex: "M", stats: [20, 60, 40, 40, 90, 30] },
  { name: "Dancer", id: 20, jobLevel: 50, weapon: [1950, wear.rightHand], sex: "F", stats: [20, 60, 40, 40, 90, 30] },
  { name: "Assassin Cross", id: 4013, jobLevel: 70, weapon: [1254, wear.bothHands], stats: [90, 99, 40, 1, 50, 30] },
  { name: "High Wizard", id: 4010, jobLevel: 70, weapon: [1617, wear.rightHand], stats: [1, 30, 50, 99, 90, 20] },
]
const headgear = [[2214, wear.headTop], [2220, wear.headTop], [2208, wear.headTop], [2211, wear.headTop], [5010, wear.headTop], [2254, wear.headTop], [2213, wear.headTop], [5016, wear.headTop], [2244, wear.headTop], [2206, wear.headTop]]
const glasses = [[2201, wear.headMid], [2203, wear.headMid], [2205, wear.headMid]]

// What each role does, and the places they do it. Hunters stand in the field south of Prontera.
export const roles = ["wanderer", "buffer", "sitter", "hunter"]
export const places = {
  town: { map: "prontera", home: { x: 156, y: 185 }, radius: 16 },
  field: { map: "prt_fild08", home: { x: 200, y: 200 }, radius: 30 },
}

// The Acolyte skills a buffer casts: Heal, Increase AGI and Blessing, each at level 10.
export const buffs = { heal: 28, agility: 29, blessing: 34 }

export const lines = {
  wanderer: [
    "Anyone up for the Orc Dungeon later?",
    "Looking for a party, I can tank.",
    "Which way is Geffen from here?",
    "Has anyone seen a Poring Card drop lately?",
    "Heading to Payon after this, anyone coming?",
    "The fountain is busy today.",
    "Good luck with your refines, everyone!",
  ],
  sitter: [
    "Selling Red Potions, cheap. Ask me!",
    "Buying Jellopy, three Zeny each.",
    "Resting for a moment, too many Porings out there.",
    "Selling a spare Katana, make me an offer.",
    "Anyone need Fly Wings? I have plenty.",
  ],
  buffer: [
    "Free Blessing and Increase AGI by the fountain!",
    "Stand still for a second and I will bless you.",
    "Need a heal? Come over here.",
    "Stay safe out there, adventurers!",
  ],
  hunter: [
    "So many Porings today.",
    "Another Jellopy. Still no card.",
    "Anyone else hunting down here?",
    "Lunatics are cute until they bite.",
  ],
  greetings: ["Hi, %s!", "Hello, %s!", "Welcome to Prontera, %s!", "Hey %s, nice to see you."],
}

/** A random number generator with a seed, so tests and a bot's look are the same every time. */
export function seeded(seed) {
  let value = seed >>> 0 || 1
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 4294967296
  }
}

const pick = (list, random) => list[Math.floor(random() * list.length)]

/**
 * The plan for `count` bots: who they are and what they do. Bots already saved keep their account, character
 * and job; new ones are added after them.
 */
export function planRoster(count, saved = []) {
  const roster = saved.slice(0, count).map(bot => ({ ...bot }))
  for (let index = roster.length; index < count; index++) {
    const name = botNames[index % botNames.length] + (index >= botNames.length ? String(Math.floor(index / botNames.length) + 1) : "")
    const random = seeded(index * 7919 + 17)
    const job = jobs[index % jobs.length]
    // Buffers are priests; a quarter of the others hunt; the rest walk or sit in town.
    const role = job.buffer ? "buffer" : index % 4 === 3 ? "hunter" : index % 3 === 0 ? "sitter" : "wanderer"
    roster.push({
      name,
      username: `bot${name.toLowerCase()}`,
      password: randomBytes(10).toString("hex"),
      job: job.name,
      role,
      sex: job.sex ?? (random() < 0.5 ? "M" : "F"),
      hair: 1 + Math.floor(random() * 17),
      hairColor: Math.floor(random() * 9),
      headTop: random() < 0.7 ? pick(headgear, random)[0] : 0,
      headMid: random() < 0.3 ? pick(glasses, random)[0] : 0,
      ready: false,
    })
  }
  return roster
}

export const jobOf = name => jobs.find(job => job.name === name)

/**
 * A random cell within `radius` of `home` that can be stood on and that `avoid` does not turn down (bots keep
 * away from portals), or undefined after a few tries.
 */
export function wanderTarget(grid, home, radius, random = Math.random, tries = 40, avoid = () => false) {
  for (let attempt = 0; attempt < tries; attempt++) {
    const x = Math.round(home.x + (random() * 2 - 1) * radius)
    const y = Math.round(home.y + (random() * 2 - 1) * radius)
    if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) continue
    if (grid.cells[y * grid.width + x] && !avoid({ x, y })) return { x, y }
  }
  return undefined
}

// Sprites of the portals that move whoever steps on them to another map (rAthena's WARPNPC, HIDDEN_WARP_NPC).
export const portalSprites = new Set([45, 139])

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/** The closest unit that passes `filter` within `range` cells of `from`. */
export function nearest(units, from, filter, range = Infinity) {
  let best
  let bestDistance = range
  for (const unit of units) {
    if (!filter(unit) || !unit.position) continue
    const away = distance(from, unit.position)
    if (away <= bestDistance) {
      best = unit
      bestDistance = away
    }
  }
  return best
}

/**
 * Keeps the bots from talking over each other: one public line every `gap` milliseconds across all bots, and
 * one every `own` milliseconds per bot.
 */
export class ChatPacer {
  #last = -Infinity
  #byBot = new Map()
  constructor({ gap = 9000, own = 60000 } = {}) {
    this.gap = gap
    this.own = own
  }

  take(bot, now = Date.now()) {
    if (now - this.#last < this.gap || now - (this.#byBot.get(bot) ?? -Infinity) < this.own) return false
    this.#last = now
    this.#byBot.set(bot, now)
    return true
  }
}

const quote = value => `'${String(value).replaceAll("\\", "\\\\").replaceAll("'", "''")}'`

/**
 * The SQL that makes (or repairs) a bot's account: rAthena's login table has no unique key on the name, so the
 * row is changed when it is there and added when it is not.
 */
export function accountStatements(bot) {
  return [
    `UPDATE login SET user_pass=${quote(bot.password)}, sex=${quote(bot.sex)} WHERE userid=${quote(bot.username)};`,
    `INSERT INTO login (userid, user_pass, sex, group_id) SELECT ${quote(bot.username)}, ${quote(bot.password)}, ${quote(bot.sex)}, 0`
      + ` FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM login WHERE userid=${quote(bot.username)});`,
  ].join("\n")
}

/** The SQL that turns a freshly made Novice into the bot's character. The character must be offline. */
export function setupStatements(bot, charId, spawn) {
  const job = jobOf(bot.job)
  const [str, agi, vit, int, dex, luk] = job.stats
  const items = [[job.weapon[0], 1, job.weapon[1]]]
  if (job.arrows) items.push([1750, 2000, wear.arrow])
  if (bot.headTop) items.push([bot.headTop, 1, wear.headTop])
  if (bot.headMid) items.push([bot.headMid, 1, wear.headMid])
  const statements = [
    `UPDATE \`char\` SET class=${job.id}, base_level=99, job_level=${job.jobLevel}, str=${str}, agi=${agi}, vit=${vit}, \`int\`=${int}, dex=${dex}, luk=${luk},`
      + ` status_point=0, skill_point=0, hair=${bot.hair}, hair_color=${bot.hairColor}, clothes_color=0, zeny=50000, hp=99999, sp=99999,`
      + ` last_map=${quote(spawn.map)}, last_x=${spawn.x}, last_y=${spawn.y}, save_map='prontera', save_x=156, save_y=185 WHERE char_id=${charId};`,
    `DELETE FROM inventory WHERE char_id=${charId};`,
    `INSERT INTO inventory (char_id, nameid, amount, equip, identify) VALUES ${items.map(([id, amount, equip]) => `(${charId}, ${id}, ${amount}, ${equip}, 1)`).join(", ")};`,
  ]
  if (job.buffer) {
    statements.push(`DELETE FROM skill WHERE char_id=${charId};`)
    statements.push(`INSERT INTO skill (char_id, id, lv, flag) VALUES ${Object.values(buffs).map(id => `(${charId}, ${id}, 10, 0)`).join(", ")};`)
  }
  return statements.join("\n")
}

/** Runs SQL in the Compose database and gives back its rows (tab-separated, no header). */
export function database(statement, root) {
  const result = spawnSync("docker", [
    "compose", "exec", "-T", "-e", "MYSQL_PWD=ragnarok", "db", "mariadb", "--user=ragnarok", "-N", "-B", "ragnarok",
  ], { cwd: root, encoding: "utf8", input: statement })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`The database refused a bot's setup: ${result.stderr.trim()}`)
  return result.stdout.trim().split(/\r?\n/).filter(Boolean).map(line => line.split("\t"))
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const between = (low, high, random = Math.random) => low + random() * (high - low)

/**
 * Signs `count` bots in through the bridge at `url` (with the host's invite `token`) and keeps them busy until
 * `stop()` is called. `GameSession` reads the bridge's address from `globalThis.location`, so this runs in a
 * process of its own (scripts/bots.mjs).
 */
export async function runBots({ url, token, count, root, log = console.log, cells }) {
  const { GameSession } = await import("../client/session.mjs")
  const loginCodec = await import("../client/login-codec.mjs")
  const { approachCell } = await import("../client/controls.mjs")
  globalThis.location = new URL(url)

  const file = path.join(root, ".bifrost", "bots.json")
  const saved = JSON.parse(await readFile(file, "utf8").catch(() => "[]"))
  const roster = planRoster(count, saved)
  const save = async () => {
    const all = [...roster, ...saved.slice(roster.length)]
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, `${JSON.stringify(all, null, 2)}\n`)
  }
  await save()

  const pacer = new ChatPacer()
  const greeted = new Set()
  const bots = []
  let stopping = false
  const names = new Set(roster.map(bot => bot.name))

  class Bot {
    plan
    session
    accountId
    map
    position
    sitting = false
    dead = false
    target
    units = new Map()
    waiters = []
    lastAttack = 0

    constructor(plan) {
      this.plan = plan
      // Seeded from the whole name, so no two bots move in step.
      this.random = seeded([...plan.name].reduce((hash, letter) => Math.imul(hash ^ letter.charCodeAt(0), 16777619), 2166136261) ^ Date.now())
      this.session = new GameSession(loginCodec, event => this.#event(event))
    }

    #event(event) {
      switch (event.type) {
        case "map":
          this.accountId = event.accountId
          this.map = event.map.replace(/[.]gat$/, "")
          this.position = event.position
          this.units.clear()
          this.dead = false
          break
        case "changeMap": {
          const map = event.map.replace(/[.]gat$/, "")
          this.map = map
          this.position = { x: event.x, y: event.y }
          this.units.clear()
          this.dead = false
          this.sitting = false
          // The new map's cells; until they come the bot stands still.
          this.grid = undefined
          cells(map).then(grid => { if (this.map === map) this.grid = grid }).catch(() => {})
          break
        }
        case "selfWalk":
          this.position = event.position
          this.sitting = false
          break
        case "entity":
          if (event.id === this.accountId) break
          this.units.set(event.id, { id: event.id, kind: event.kind, job: event.job, name: event.name || this.units.get(event.id)?.name || "", position: event.to ?? event.from, hp: event.hp, dead: event.dead })
          if (event.kind === 0 && event.name) this.#greet(event)
          break
        case "name": {
          const unit = this.units.get(event.id)
          if (unit) unit.name = event.name
          break
        }
        case "walk":
        case "stop": {
          const unit = this.units.get(event.id)
          if (unit) unit.position = event.position
          break
        }
        case "vanish":
          if (event.id === this.accountId) {
            if (event.reason === 1) this.dead = true
          } else {
            this.units.delete(event.id)
            if (this.target === event.id) this.target = undefined
          }
          break
        case "posture":
          if (event.id === this.accountId) this.sitting = event.sitting
          break
        case "attackOutOfRange":
          // The server does not walk a character into range: the client does, then asks again.
          if (this.target) {
            const cell = approachCell(event.position, event.targetPosition, event.range, (x, y) => this.#walkable(x, y))
            this.session.move(cell.x, cell.y)
            setTimeout(() => this.target && this.session.attack(this.target), 700)
          }
          break
        case "error":
          if (!stopping) log(`${this.plan.name}: ${event.message}`)
          break
      }
      for (const waiter of [...this.waiters]) waiter(event)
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

    #walkable(x, y) {
      const grid = this.grid
      return Boolean(grid && x >= 0 && y >= 0 && x < grid.width && y < grid.height && grid.cells[y * grid.width + x])
    }

    #greet(unit) {
      if (names.has(unit.name) || greeted.has(unit.name) || this.plan.role === "hunter") return
      if (!this.position || !unit.to || distance(this.position, unit.to) > 10 || this.random() > 0.5) return
      if (!pacer.take(this.plan.name)) return
      greeted.add(unit.name)
      setTimeout(() => this.say(pick(lines.greetings, this.random).replace("%s", unit.name)), between(1500, 4000, this.random))
    }

    say(text) {
      this.session.say(this.plan.name, text)
    }

    #chat(chance = 0.25) {
      if (this.random() < chance && pacer.take(this.plan.name)) this.say(pick(lines[this.plan.role], this.random))
    }

    // The login server remembers an account for a few seconds after it leaves, and refuses it meanwhile.
    async #characters() {
      for (let attempt = 1; ; attempt++) {
        this.session.connect(token, this.plan.username, this.plan.password)
        try {
          return await this.until(event => event.type === "characters", "the character list")
        } catch (error) {
          this.session.close()
          if (attempt >= 5) throw error
          await sleep(4000)
        }
      }
    }

    async signIn() {
      const { plan } = this
      if (!plan.ready) database(accountStatements(plan), root)
      let roster = await this.#characters()
      let mine = roster.characters.find(character => character.name === plan.name)
      if (!mine && !plan.ready) {
        // A name a real player already has gets a number after it.
        for (let suffix = 2; !mine && suffix <= 6; suffix++) {
          this.session.create(plan.name)
          roster = await this.until(event => event.type === "characters", "the new character")
          mine = roster.characters.find(character => character.name === plan.name)
          if (!mine) {
            names.delete(plan.name)
            plan.name = `${plan.name.replace(/[0-9]+$/, "")}${suffix}`
            names.add(plan.name)
          }
        }
        if (!mine) throw new Error(`${plan.name} could not be made: ${roster.message ?? "the server said no"}`)
        // Signed out again, so the database can make the Novice into the bot while it is offline.
        this.session.close()
        await sleep(3500)
        const [[charId] = []] = database(`SELECT char_id FROM \`char\` WHERE name=${quote(plan.name)};`, root)
        const place = plan.role === "hunter" ? places.field : places.town
        const grid = await cells(place.map)
        const spawn = { map: place.map, ...(wanderTarget(grid, place.home, 6) ?? place.home) }
        database(setupStatements(plan, Number(charId), spawn), root)
        plan.ready = true
        await save()
        roster = await this.#characters()
        mine = roster.characters.find(character => character.name === plan.name)
      }
      if (!mine) throw new Error(`${plan.name} has no character on this account.`)
      this.session.select(mine.slot)
      await this.until(event => event.type === "map", "the map")
      this.grid = await cells(this.map)
      log(`${plan.name} the ${plan.job} is in ${this.map} at ${this.position.x},${this.position.y} (${plan.role}).`)
    }

    async live() {
      await sleep(between(1000, 5000, this.random))
      while (!stopping) {
        try {
          if (this.session.idle) {
            await sleep(15000)
            if (!stopping) await this.signIn()
            continue
          }
          if (this.dead) {
            await sleep(4000)
            this.session.respawn()
            await this.until(event => event.type === "changeMap" || event.type === "map", "the save point", 10000).catch(() => {})
            continue
          }
          const role = this.plan.role === "hunter" && this.map !== places.field.map ? "wanderer" : this.plan.role
          await this[role]()
        } catch (error) {
          if (!stopping) log(`${this.plan.name}: ${error.message}`)
          await sleep(5000)
        }
      }
    }

    async #walk(radius) {
      if (!this.grid || !this.position) return
      // Back towards its place now and then, so it does not drift away; on another map, from where it stands.
      const place = this.plan.role === "hunter" ? places.field : places.town
      const home = this.map === place.map && this.random() >= 0.6 ? place.home : this.position
      const portals = [...this.units.values()].filter(unit => portalSprites.has(unit.job) && unit.kind !== 0 && unit.kind !== 5)
      const nearPortal = cell => portals.some(portal => distance(cell, portal.position) <= 4)
      const cell = wanderTarget(this.grid, home, radius, this.random, 40, nearPortal)
      if (cell) this.session.move(cell.x, cell.y)
    }

    async wanderer() {
      if (this.random() < 0.75) await this.#walk(9)
      this.#chat(0.2)
      await sleep(between(4000, 12000, this.random))
    }

    async sitter() {
      await this.#walk(6)
      await sleep(between(3000, 6000, this.random))
      this.session.sit(true)
      const end = Date.now() + between(30000, 90000, this.random)
      while (!stopping && Date.now() < end && !this.session.idle) {
        this.#chat(0.35)
        await sleep(between(8000, 16000, this.random))
      }
      this.session.sit(false)
      await sleep(1500)
    }

    async buffer() {
      if (this.random() < 0.3) await this.#walk(3)
      const players = [...this.units.values()].filter(unit => unit.kind === 0 && unit.position && distance(unit.position, this.position) <= 8)
      const target = players.length && this.random() < 0.85 ? pick(players, this.random) : { id: this.accountId }
      const skill = this.random() < 0.15 ? buffs.heal : this.random() < 0.5 ? buffs.agility : buffs.blessing
      this.session.useSkill(skill, 10, target.id)
      this.#chat(0.15)
      await sleep(between(9000, 20000, this.random))
    }

    async hunter() {
      const alive = this.target && this.units.get(this.target)
      if (!alive) {
        const prey = nearest(this.units.values(), this.position, unit => unit.kind === 5 && !unit.dead, 15)
        this.target = prey?.id
        if (prey) {
          this.session.attack(prey.id)
          this.lastAttack = Date.now()
        } else {
          await this.#walk(10)
          this.#chat(0.1)
          await sleep(between(4000, 8000, this.random))
          return
        }
      } else if (Date.now() - this.lastAttack > 6000) {
        // Asked again now and then, in case the first order was lost while walking.
        this.session.attack(this.target)
        this.lastAttack = Date.now()
      }
      await sleep(1500)
    }
  }

  // One at a time and a few seconds apart: all players share the bridge's address, and a game server that has
  // not been given rathena/start.sh's flood-guard settings takes quick connections from one address for an attack.
  for (const plan of roster) {
    if (stopping) break
    const bot = new Bot(plan)
    try {
      await bot.signIn()
      bots.push(bot)
      bot.live()
    } catch (error) {
      log(`${plan.name} could not join: ${error.message}`)
      bot.session.close()
    }
    await sleep(4000)
  }
  log(`${bots.length} of ${roster.length} bots are playing.`)

  return {
    bots,
    stop() {
      stopping = true
      for (const bot of bots) bot.session.close()
    },
  }
}
