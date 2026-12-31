// Opt-in live siege regression against a running host. Uses isolated accounts, and restores guilds,
// parties, castle ownership, WoE and account rights in finally, including after a failed assertion.
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { GameSession } from "../client/session.mjs"
import * as codec from "../client/login-codec.mjs"
import { database, planRoster, runBots } from "../server/bots.mjs"
import { openMapCache } from "../server/mapcache.mjs"
import { provisionAccount, setAccountGroup } from "./account.mjs"

const root = path.resolve(import.meta.dirname, "..")
const host = JSON.parse(await readFile(path.join(root, ".bifrost/host.json"), "utf8"))
globalThis.location = /** @type {any} */ (new URL(host.url))
const admin = new URL(host.admin)
const adminToken = new URLSearchParams(admin.hash.slice(1)).get("admin")
async function woe(action, minutes = 15) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(new URL("/api/woe", admin), {
      method: action ? "POST" : "GET",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: action ? JSON.stringify({ action, minutes }) : undefined,
      signal: AbortSignal.timeout(20000),
    })
    const data = await response.json()
    if (response.ok) return data.on
    if (attempt < 10 && /last sign-in|already logged|camera.*in use/i.test(data.error ?? "")) {
      await pause(2000)
      continue
    }
    throw new Error(data.error ?? "The admin WoE API failed")
  }
}
const sql = (text) => database(text, root)
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let interrupted = false
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    interrupted = true
  })
async function until(predicate, label, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (interrupted) throw new Error("Siege test interrupted")
    if (await predicate()) return
    await pause(400)
  }
  throw new Error(`Timed out: ${label}`)
}
const suffix = randomBytes(4).toString("hex")
const guildA = `SiegeA${suffix}`,
  guildB = `SiegeB${suffix}`
const accounts = [],
  players = []
let crew,
  started = false,
  guildId,
  tankId,
  rivalId,
  leader,
  rival
const log = (...args) => console.log("[siege test]", ...args)
function player(account, name) {
  let session
  const p = { account, name, events: [] }
  session = p.session = new GameSession(codec, (e) => {
    p.events.push(e)
    if (e.type === "characters") {
      if (!e.characters.length) session.create(name)
      else session.select(e.characters[0].slot)
    }
    if (e.type === "map") {
      p.map = e.map
      p.position = e.position
      log(name, "in", e.map)
    }
    if (["message", "guildInviteResult", "error"].includes(e.type)) log(name, e.type, e.text ?? e.message ?? e.result)
    if (e.type === "guildBelong") p.guildId = e.guildId
    if (e.type === "guildMembers") p.members = e.members
    if (e.type === "attack" && e.source === tankId && e.target === rivalId) p.hitRival = true
  })
  players.push(p)
  session.connect(host.token, account.username, account.password)
  return p
}
function command(p, text) {
  p.session.say(p.name, text)
}
try {
  assert.equal(await woe(), false, "Run this test outside a scheduled or practice WoE")
  assert.equal(
    Number(sql("SELECT COUNT(*) FROM guild_castle WHERE castle_id=15 AND guild_id<>0;")[0][0]),
    0,
    "Kriemhild must be unowned",
  )
  assert.equal(
    Number(sql("SELECT COUNT(*) FROM `char` WHERE online>0 AND last_map='prtg_cas01';")[0][0]),
    0,
    "Kriemhild must be empty",
  )
  for (const role of ["lead", "rival"]) {
    const account = provisionAccount(`siege${role}${suffix}`, undefined, { group: 99 })
    accounts.push(account)
    const p = player(account, `${role}${suffix}`)
    if (role === "lead") leader = p
    else rival = p
  }
  await until(() => leader.map && rival.map, "stand-in logins")
  for (const p of players) {
    command(p, "@allskill")
    command(p, "@item 714 1")
  }
  await pause(1200)
  leader.session.guildCreate(guildA)
  rival.session.guildCreate(guildB)
  await until(() => leader.guildId && rival.guildId, "rival guild creation")
  guildId = leader.guildId
  command(leader, "@guildlevelup 2")
  await pause(1000)
  leader.session.addSkillPoint(10000)
  const roster = planRoster(2).map((p, i) => ({ ...p, username: `botsiege${i}${suffix}`, name: `Siege${i}${suffix}` }))
  const cache = await openMapCache([path.join(root, ".bifrost/rathena/db/map_cache.dat")])
  accounts.push(...roster)
  crew = await runBots({ ...host, root, count: 2, roster, cells: (name) => cache.cells(name), log })
  const [tank, healer] = crew.bots
  tankId = tank.accountId
  rivalId = rival.session.accountId
  for (const bot of crew.bots) {
    leader.session.guildInvite(bot.plan.name)
    await pause(700)
  }
  leader.session.partyCreate(`SiegeP${suffix}`)
  await until(() => crew.bots.every((b) => b.guildId === guildId), "bot guild invitations")
  await pause(1000)
  for (const bot of crew.bots) leader.session.partyInvite(bot.plan.name)
  await until(() => crew.bots.every((b) => b.party), "bot party invitations")
  log("Guild and party invitations accepted")
  started = true
  assert.equal(await woe("start", 15), true)
  // Recall only onto the realm field. The bots must walk through the actual castle entrance.
  command(leader, "@warp prt_gld 134 65")
  await until(() => leader.map === "prt_gld.gat", "leader at guild realm")
  command(leader, `@guildrecall ${guildA}`)
  await until(() => crew.bots.every((b) => b.map === "prt_gld"), "bots recalled to realm")
  command(leader, "@warp prtg_cas01 99 32")
  await until(() => crew.bots.every((b) => b.map === "prtg_cas01"), "bots walk through castle gate", 60000)
  log("Both bots entered through the gate")
  command(rival, "@warp prtg_cas01 197 192")
  // A guild order must cross the interior rooms without any further recalls or leader movement.
  leader.session.guildSay(leader.name, "siege prtg_cas01")
  await until(() => crew.bots.every((b) => b.guildOrder?.action === "siege"), "guild order received")
  await until(() => rival.hitRival, "bot attacks rival guild player", 180000)
  log("The Knight attacked the rival using decoded guild IDs")
  await until(
    () => Number(sql("SELECT guild_id FROM guild_castle WHERE castle_id=15;")[0]?.[0]) === guildId,
    "Emperium destroyed and castle captured",
    240000,
  )
  log("Castle 15 captured by test guild")
  leader.session.guildSay(leader.name, "defend prtg_cas01")
  await until(() => tank.guildOrder?.action === "defend", "defend order")
  leader.session.guildSay(leader.name, "rally prtg_cas01 198 184")
  await until(() => tank.guildOrder?.action === "rally", "rally order")
  await until(() => Math.hypot(tank.position.x - 198, tank.position.y - 184) <= 6, "rally point reached", 30000)
  leader.session.guildSay(leader.name, "retreat")
  await until(() => crew.bots.every((b) => b.map === "prontera"), "retreat through castle rooms to town", 180000)
  await pause(2000)
  assert.ok(
    crew.bots.every((b) => b.guildOrder?.action === "retreat" && b.map === "prontera"),
    "Retreat holds town even when the party leader stays in the castle",
  )
  leader.session.guildSay(leader.name, "cancel")
  await until(() => crew.bots.every((b) => !b.guildOrder), "cancel guild order")
  log("Defend, rally, retreat and cancel accepted")
} finally {
  // Cleanup must run even after Ctrl+C; do not use the interrupted test polling helper here.
  let cleanupError
  if (started) {
    try {
      assert.equal(await woe("stop"), false, "Practice WoE must stop")
    } catch (error) {
      cleanupError = error
      log("Could not stop WoE:", error.message)
    }
  }
  try {
    if (leader?.guildId) {
      command(leader, "@warp prontera 156 185")
      await pause(1000)
      command(leader, `@guildrecall ${guildA}`)
      leader.session.guildMenu()
      leader.session.guildPage(1)
      await pause(1500)
      const members = sql(`SELECT account_id,char_id,name FROM \`char\` WHERE guild_id=${leader.guildId};`).map(
        ([accountId, charId, name]) => ({ accountId: Number(accountId), charId: Number(charId), name }),
      )
      for (const member of members)
        if (member.name !== leader.name) {
          leader.session.guildExpel(leader.guildId, member, "Siege regression complete")
          leader.session.partyExpel(member.accountId, member.name)
        }
      await pause(1000)
      leader.session.guildBreak(guildA)
      leader.session.partyLeave()
    }
    if (rival?.guildId) rival.session.guildBreak(guildB)
    await pause(1200)
  } finally {
    // A schema or protocol failure above must never leave temporary administrator rights behind.
    crew?.stop()
    for (const p of players) p.session.close()
    for (const account of accounts) setAccountGroup(account.username, 0)
  }
  await pause(2000)
  // These accounts are uniquely named for this run. Delete only their rows after every session is closed.
  const users = accounts.map((a) => `'${a.username}'`).join(",")
  if (users) {
    const ids = sql(`SELECT account_id FROM login WHERE userid IN (${users});`).map((r) => Number(r[0]))
    const chars = sql(`SELECT char_id FROM \`char\` WHERE account_id IN (${ids.join(",")});`).map((r) => Number(r[0]))
    if (ids.length) {
      const deadline = Date.now() + 15000
      while (
        Number(sql(`SELECT COUNT(*) FROM \`char\` WHERE account_id IN (${ids.join(",")}) AND online>0;`)[0][0]) &&
        Date.now() < deadline
      )
        await pause(500)
      assert.equal(
        Number(sql(`SELECT COUNT(*) FROM \`char\` WHERE account_id IN (${ids.join(",")}) AND online>0;`)[0][0]),
        0,
        "Test sessions must be offline before removing their data",
      )
      const tables = sql(
        "SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND COLUMN_NAME IN ('account_id','char_id');",
      )
      const statements = tables
        .filter(([table, col]) => /^\w+$/.test(table) && (col === "account_id" || chars.length))
        .map(
          ([table, col]) =>
            `DELETE FROM \`${table}\` WHERE \`${col}\` IN (${(col === "account_id" ? ids : chars).join(",")});`,
        )
      sql(statements.join("\n"))
    }
  }
  assert.equal(
    Number(sql(`SELECT COUNT(*) FROM guild WHERE name IN ('${guildA}','${guildB}');`)[0][0]),
    0,
    "Test guilds must be removed",
  )
  log("Test accounts, guilds and parties cleaned up; temporary admin rights removed")
  if (cleanupError) throw cleanupError
}
log("PASS")
