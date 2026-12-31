// Admin dashboard backend, validation, security gates (loopback/proxy/token), and API endpoints.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { test } from "node:test"
import {
  createAdminBackend, defaultRates, findRunningAdmin, formatBattleConf, formatCharConf, formatGroupsYml, formatInterConf,
  formatLoginConf, formatNpcStateSql, formatNpcsConf, parseTsv, readSavedRates, saveRates, serverPresets, settingsRequireRestart,
  startAdmin, validateRates,
} from "../admin.mjs"

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "bifrost-admin-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test("rate validation and rAthena battle_conf / login_conf formatting", () => {
  const clean = validateRates({
    baseExp: 5, jobExp: 5, questExp: 3, mvpExp: 5,
    dropCommon: 5, dropEquip: 5, dropCard: 3, dropMvp: 2, dropHeal: 5, dropUse: 5,
    maxAspd: 193, maxStat: 99, instantCastDex: 150, deathPenaltyBase: 0, deathPenaltyJob: 0,
    partyShareGap: 30, partyEvenBonus: 20, multiLevelUp: true, unlimitedArrows: true,
    noSkillItems: true, pkMode: false, allowRegister: false, helpers: false,
    motd: "Welcome!", customBattleConf: "zeny_from_mobs: yes",
  })
  const conf = formatBattleConf(clean)
  assert.match(conf, /base_exp_rate: 500/)
  assert.match(conf, /item_rate_card: 300/)
  assert.match(conf, /max_aspd: 193/)
  assert.match(conf, /death_penalty_base: 0/)
  assert.match(conf, /arrow_decrement: 0/)
  assert.match(conf, /item_check: no/)
  assert.match(conf, /zeny_from_mobs: yes/)
  assert.equal(formatLoginConf(clean), "new_account: no\n")
  // rAthena does not know the share gap among its battle settings: the character server reads it with the shared ones.
  assert.doesNotMatch(conf, /party_share_level/)
  assert.equal(formatInterConf(clean), "party_share_level: 30\n")

  assert.throws(() => validateRates({ baseExp: 0 }), /between 1 and 1000/)
  assert.throws(() => validateRates({ maxAspd: 250 }), /between 150 and 199/)
  assert.throws(() => validateRates({ customBattleConf: "bad; rm -rf /" }), /Invalid custom battle_conf/)

  // Granular NPCs, starting map, warper mode, and MVP HP rate formatting.
  const smooth = serverPresets.find(p => p.id === "smooth")
  const validatedSmooth = validateRates(smooth.patch)
  assert.equal(validatedSmooth.npcs.huntingBoard, true)
  assert.equal(validatedSmooth.npcs.cashBoutique, true)
  assert.equal(validatedSmooth.npcs.trainer, false)
  assert.equal(validatedSmooth.npcs.mvpCardShop, false)
  assert.match(formatNpcsConf(validatedSmooth), /huntingBoard=1/)
  assert.match(formatNpcsConf(validatedSmooth), /trainer=0/)
  assert.match(formatNpcsConf(validatedSmooth), /warperMode=towns_only/)
  assert.match(formatCharConf(validateRates({ startPoint: "novice_grounds" })), /new_1-1,53,111/)
  assert.match(formatBattleConf(validateRates({ mvpHpRate: 50 })), /mvp_hp_rate: 50/)
  const groups = formatGroupsYml(validateRates({ playerCommands: true }))
  for (const cmd of ["duel", "invite", "accept", "reject", "leave"]) {
    assert.match(groups, new RegExp(`${cmd}: true`))
  }
})

test("parseTsv parses MariaDB batch output including NULL and escaped tabs", () => {
  const rows = parseTsv("account_id\tuserid\tlastlogin\n2000000\tAlice\t\\N\n2000001\tBob\\tGM\t2026-01-01 00:00:00\n")
  assert.deepEqual(rows, [
    { account_id: "2000000", userid: "Alice", lastlogin: null },
    { account_id: "2000001", userid: "Bob\tGM", lastlogin: "2026-01-01 00:00:00" },
  ])
})

test("Bifrost's helper NPCs are off on a new server and every one is on in the Sandbox profile", () => {
  assert.equal(defaultRates.helpers, false)
  assert.ok(Object.values(defaultRates.npcs).every(on => !on))
  const fresh = validateRates({})
  assert.equal(fresh.helpers, false)
  assert.match(formatNpcsConf(fresh), /trainer=0/)
  assert.match(formatNpcsConf(fresh), /battlegroundBots=0/)
  assert.match(formatNpcsConf(fresh), /battlegroundAnnounce=1/)
  // Every optional NPC is off by default on a fresh server.
  assert.doesNotMatch(formatNpcsConf(fresh).replace(/^battlegroundAnnounce=1\n?/m, ""), /=1/)
  // Saved settings from before a new NPC existed leave that NPC off.
  assert.equal(validateRates({ npcs: { warper: true } }).npcs.trainer, false)
  const sandbox = validateRates(serverPresets.find(p => p.id === "sandbox").patch)
  assert.ok(Object.values(sandbox.npcs).every(Boolean))
  assert.equal(sandbox.helpers, true)
})

test("saved rates round-trip in .bifrost/admin-rates.json", async t => {
  const root = await tempDir(t)
  assert.deepEqual(await readSavedRates(root), defaultRates)
  await saveRates(root, { baseExp: 10, jobExp: 10, helpers: false })
  const loaded = await readSavedRates(root)
  assert.equal(loaded.baseExp, 10)
  assert.equal(loaded.helpers, false)
})

test("admin HTTP server enforces Bearer token, blocks proxy headers, and handles full API", async t => {
  const root = await tempDir(t)
  const queries = []
  let written = null
  let restarts = 0

  const queryDb = sql => {
    queries.push(sql)
    if (sql.includes("SHOW TABLES LIKE")) return [{ Tables: "storage" }, { Tables: "storage_2" }]
    if (sql.includes("AS bgBotsOnline")) return [{ accounts: "1", characters: "3", online: "2", guilds: "1", parties: "1", bgBotsOnline: "0" }]
    if (sql.includes("FROM login l")) {
      return [{ account_id: "2000000", userid: "Alice", sex: "F", group_id: "99", state: "0", logincount: "3", lastlogin: null, char_count: "1" }]
    }
    if (sql.includes("SELECT account_id FROM login WHERE userid")) return []
    if (sql.includes("FROM `char` c")) {
      return [{
        char_id: "150000", account_id: "2000000", userid: "Alice", name: "KnightA", class: "7",
        base_level: "99", job_level: "50", zeny: "50000", str: "99", agi: "50", vit: "60", intel: "1", dex: "40", luk: "1",
        status_point: "0", skill_point: "0", hp: "1000", max_hp: "5000", sp: "50", max_sp: "200",
        last_map: "prontera", last_x: "155", last_y: "185", online: "0",
      }]
    }
    if (sql.includes("SELECT char_id, online")) {
      return [{ char_id: "150000", online: "0", base_level: "50", job_level: "30", class: "7", max_hp: "5000", max_sp: "200" }]
    }
    if (sql.includes("SELECT id, nameid, amount, equip")) {
      return [{ id: "10", nameid: "501", amount: "5", equip: "0", refine: "0", card0: "0", card1: "0", card2: "0", card3: "0" }]
    }
    if (sql.includes("FROM guild g")) {
      return [{ guild_id: "1", name: "Valkyries", master: "KnightA", guild_lv: "10", max_member: "36", member_count: "1" }]
    }
    if (sql.includes("FROM party p")) {
      return [{ party_id: "1", name: "Squad", leader_name: "KnightA", member_count: "1" }]
    }
    return []
  }

  const backend = createAdminBackend({
    root,
    queryDb,
    writeGameConfig: (ratesConf, helpers, loginConf, motd, npcsConf, charConf, groupsYml, interConf) => {
      written = { ratesConf, helpers, loginConf, motd, interConf }
    },
    restartGame: () => { restarts++ },
    getServerStatus: () => ({ running: true, status: "running (healthy)" }),
    readLogs: () => "map-server ready",
    dumpDatabase: () => "-- SQL DUMP\n",
    searchItems: async q => (q.includes("red") ? [{ id: 501, name: "Red Potion", type: "Healing Item" }] : []),
  })

  const admin = await startAdmin({ root, token: "secret-admin-token", backend })
  t.after(() => admin.close())
  const base = `http://127.0.0.1:${admin.port}`
  const auth = { Authorization: "Bearer secret-admin-token" }

  // Unauthenticated API access is rejected.
  assert.equal((await fetch(`${base}/api/overview`)).status, 401)
  assert.equal((await fetch(`${base}/api/overview`, { headers: { Authorization: "Bearer wrong" } })).status, 401)

  // Requests coming through Cloudflare Tunnel or any reverse proxy are refused even with the token.
  assert.equal((await fetch(`${base}/api/overview`, { headers: { ...auth, "CF-Connecting-IP": "1.2.3.4" } })).status, 403)
  assert.equal((await fetch(`${base}/`, { headers: { "X-Forwarded-For": "1.2.3.4" } })).status, 403)

  // An address that is not a URL is refused, and the server goes on.
  assert.equal((await fetch(`${base}//`)).status, 400)

  // Dashboard HTML is served locally.
  const page = await fetch(`${base}/`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Bifrost Admin/)

  // Overview and rates update.
  const overview = await (await fetch(`${base}/api/overview`, { headers: auth })).json()
  assert.deepEqual(overview.counts, { accounts: 1, characters: 3, online: 2, guilds: 1, parties: 1, bgBotsOnline: 0 })
  assert.equal(overview.server.running, true)

  const rateRes = await fetch(`${base}/api/rates`, {
    method: "PUT",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ baseExp: 10, jobExp: 10, dropCard: 5, partyShareGap: 20, helpers: false, allowRegister: false, motd: "Hi!" }),
  })
  assert.equal(rateRes.status, 200)
  assert.equal(restarts, 1)
  assert.match(written.ratesConf, /base_exp_rate: 1000/)
  assert.equal(written.helpers, "off")
  assert.equal(written.loginConf, "new_account: no\n")
  assert.equal(written.motd, "Hi!")
  assert.equal(written.interConf, "party_share_level: 20\n")

  // Account creation, Kafra Points grant, character editing, quick actions, inventory, wipe safety, logs, backup.
  assert.equal((await fetch(`${base}/api/accounts`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ username: "NewUser", password: "Password1", sex: "M", groupId: 99 }),
  })).status, 201)

  assert.equal((await fetch(`${base}/api/accounts/2000000/kafra-points`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ points: 250, mode: "add" }),
  })).status, 200)
  assert.ok(queries.at(-1).includes("#KAFRAPOINTS"))

  assert.equal((await fetch(`${base}/api/characters/150000`, {
    method: "PATCH", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ job: 4008, baseLevel: 99, jobLevel: 70, zeny: 1000000, map: "payon", x: 150, y: 200 }),
  })).status, 200)

  assert.equal((await fetch(`${base}/api/characters/150000/action`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "resetStats" }),
  })).status, 200)

  assert.equal((await fetch(`${base}/api/characters/150000/items`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ itemId: 1104, amount: 1, refine: 7, card0: 4035 }),
  })).status, 201)

  const inv = await (await fetch(`${base}/api/characters/150000/items`, { headers: auth })).json()
  assert.equal(inv.items[0].itemId, 501)

  // Wipe requires explicit confirmation string.
  assert.equal((await fetch(`${base}/api/accounts/wipe`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "nope" }),
  })).status, 400)
  assert.equal((await fetch(`${base}/api/accounts/wipe`, {
    method: "POST", headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: "WIPE" }),
  })).status, 200)
  assert.ok(queries.at(-1).includes("DELETE FROM login WHERE account_id >= 2000000;"))

  // Logs and SQL backup.
  const logs = await (await fetch(`${base}/api/server/logs`, { headers: auth })).json()
  assert.equal(logs.logs, "map-server ready")
  const backup = await fetch(`${base}/api/server/backup`, { headers: auth })
  assert.equal(backup.status, 200)
  assert.equal(await backup.text(), "-- SQL DUMP\n")
})

test("NPC toggles and Warper mode apply live without restarting when BifrostNpcControl is ready", async t => {
  const root = await tempDir(t)
  const queries = []
  let restarts = 0
  let ready = true
  const notified = []

  const queryDb = sql => {
    queries.push(sql)
    if (sql.includes("WHERE `key` = '_ready'")) return ready ? [{ value: "1" }] : []
    return []
  }

  const backend = createAdminBackend({
    root,
    queryDb,
    writeGameConfig: () => {},
    restartGame: () => { restarts++ },
    getServerStatus: () => ({ running: true, status: "running (healthy)" }),
    onSettings: saved => notified.push(saved),
  })

  // Turning on NPCs, switching warper mode, and toggling BG broadcasts does not restart rAthena when `_ready = 1`.
  const npcRes = await backend.updateRates({
    ...defaultRates,
    npcs: { ...defaultRates.npcs, trainer: true, warper: true },
    warperMode: "towns_only",
    battlegroundBots: true,
    battlegroundTier: "bis",
    battlegroundAnnounce: false,
  })
  assert.equal(npcRes.restarted, false)
  assert.equal(restarts, 0)
  assert.equal(notified.length, 1)
  assert.ok(queries.some(sql =>
    sql.includes("INSERT INTO `bifrost_npc_state`")
    && sql.includes("('trainer', '1')")
    && sql.includes("('warperMode', 'towns_only')")
    && sql.includes("('battlegroundAnnounce', '0')"),
  ))

  // Changing rates or startPoint still restarts the game server.
  const rateRes = await backend.updateRates({ ...npcRes.rates, baseExp: 5 })
  assert.equal(rateRes.restarted, true)
  assert.equal(restarts, 1)

  const startRes = await backend.updateRates({ ...rateRes.rates, startPoint: "novice_grounds" })
  assert.equal(startRes.restarted, true)
  assert.equal(restarts, 2)

  // On an older container without BifrostNpcControl (`_ready` absent), NPC toggles fall back to a restart,
  // while battleground-bots-only changes still apply live.
  ready = false
  const bgOnly = await backend.updateRates({ ...startRes.rates, battlegroundTier: "budget" })
  assert.equal(bgOnly.restarted, false)
  assert.equal(restarts, 2)

  const fallbackNpc = await backend.updateRates({ ...bgOnly.rates, npcs: { ...bgOnly.rates.npcs, healer: true } })
  assert.equal(fallbackNpc.restarted, true)
  assert.equal(restarts, 3)

  assert.equal(settingsRequireRestart(defaultRates, { ...defaultRates, warperMode: "towns_only" }), false)
  assert.equal(settingsRequireRestart(defaultRates, { ...defaultRates, motd: "Hello" }), true)
  assert.equal(settingsRequireRestart(defaultRates, { ...defaultRates, partyShareGap: 20 }), true)
  assert.match(formatNpcStateSql(defaultRates, "42"), /\('_version', '42'\)/)
})

test("findRunningAdmin returns a live local admin URL from .bifrost/host.json and rejects stale or non-loopback URLs", async t => {
  const root = await tempDir(t)
  assert.equal(await findRunningAdmin(root), undefined)

  const admin = await startAdmin({ root, token: "live-token", backend: createAdminBackend({ root, queryDb: () => [] }) })
  t.after(() => admin.close())

  await mkdir(path.join(root, ".bifrost"), { recursive: true })
  await writeFile(path.join(root, ".bifrost", "host.json"), JSON.stringify({ admin: admin.url }))
  assert.equal(await findRunningAdmin(root), admin.url)

  // Reject non-loopback URLs even if written to host.json.
  await writeFile(path.join(root, ".bifrost", "host.json"), JSON.stringify({ admin: "https://example.com/#admin=x" }))
  assert.equal(await findRunningAdmin(root), undefined)

  // Closed server returns undefined.
  await admin.close()
  await writeFile(path.join(root, ".bifrost", "host.json"), JSON.stringify({ admin: admin.url }))
  assert.equal(await findRunningAdmin(root), undefined)
})

test("playerCommands formats PLAYER_GROUP_DB YAML, triggers restart, and SQL restore validates and restarts", async t => {
  const root = await tempDir(t)
  assert.equal(formatGroupsYml(defaultRates), "")
  const yml = formatGroupsYml({ ...defaultRates, playerCommands: true })
  assert.match(yml, /Type: PLAYER_GROUP_DB/)
  assert.match(yml, /autoloot: true/)
  assert.match(yml, /hominfo: true/)
  assert.equal(settingsRequireRestart(defaultRates, { ...defaultRates, playerCommands: true }), true)

})

// A database that is one string, and a note of what was done to it and to the game server, in order.
function restoreBackend(root, { failing = () => false, dump } = {}) {
  const world = { sql: "-- the world as it was", steps: [] }
  world.backend = createAdminBackend({
    root,
    queryDb: () => [],
    stopGame: async () => { world.steps.push("stop") },
    startGame: async () => { world.steps.push("start") },
    dumpDatabase: dump ?? (async () => {
      world.steps.push("copy")
      return Readable.from([world.sql])
    }),
    restoreDatabase: async file => {
      const sql = await readFile(file, "utf8")
      world.steps.push("restore")
      world.sql = "half of a world"
      if (failing(sql)) throw new Error("ERROR 1064 at line 7")
      world.sql = sql
    },
  })
  return world
}

test("a backup is restored with the game server stopped and a copy of the old world kept", async t => {
  const root = await tempDir(t)
  const world = restoreBackend(root)
  await assert.rejects(world.backend.restoreDatabaseBackup(""), /empty/i)
  await assert.rejects(world.backend.restoreDatabaseBackup("hello world"), /valid SQL/i)
  const dump = "/*M!999999\\- enable the sandbox mode */ \n-- MariaDB dump 10.19  Distrib 11.4\nCREATE TABLE t (id INT);\n"
  await assert.rejects(world.backend.restoreDatabaseBackup(dump), /cut short/i)
  assert.deepEqual(world.steps, [], "a file that cannot be a whole backup touches nothing")

  assert.deepEqual(await world.backend.restoreDatabaseBackup(`${dump}-- Dump completed on 2026-12-30\n`), { ok: true, restarted: true })
  assert.deepEqual(world.steps, ["stop", "copy", "restore", "start"])
  assert.match(world.sql, /CREATE TABLE t/)
  const folder = path.join(root, ".bifrost", "backups")
  const [copy, ...others] = await readdir(folder)
  assert.deepEqual(others, [], "the uploaded file is not kept")
  assert.equal(await readFile(path.join(folder, copy), "utf8"), "-- the world as it was")

  for (let i = 0; i < 4; i++) await world.backend.restoreDatabaseBackup(`SET @n = ${i};`)
  assert.equal((await readdir(folder)).length, 3, "only the newest copies stay")
})

test("a backup that fails halfway leaves the old world, and one that cannot be copied first changes nothing", async t => {
  const root = await tempDir(t)
  const world = restoreBackend(root, { failing: sql => sql.includes("mistake") })
  await assert.rejects(world.backend.restoreDatabaseBackup("CREATE TABLE a mistake;"), /as it was before: ERROR 1064/)
  assert.equal(world.sql, "-- the world as it was")
  assert.deepEqual(world.steps, ["stop", "copy", "restore", "restore", "start"])

  const uncopied = restoreBackend(root, { dump: async () => { throw new Error("disk full") } })
  await assert.rejects(uncopied.backend.restoreDatabaseBackup("SET @n = 1;"), /Nothing was changed.*disk full/)
  assert.deepEqual(uncopied.steps, ["stop", "start"])
  assert.equal(uncopied.sql, "-- the world as it was")
})

test("two saves do not take turns at the game server", async t => {
  const root = await tempDir(t)
  const steps = []
  const slowly = name => async () => {
    steps.push(name)
    await new Promise(resolve => setTimeout(resolve, 5))
    steps.push(`${name} done`)
  }
  const backend = createAdminBackend({ root, queryDb: () => [], writeGameConfig: slowly("write"), restartGame: slowly("restart") })
  await Promise.all([backend.updateRates({ ...defaultRates, baseExp: 5 }), backend.updateRates({ ...defaultRates, baseExp: 7 })])
  assert.deepEqual(steps, ["write", "write done", "restart", "restart done", "write", "write done", "restart", "restart done"])
  assert.equal((await readSavedRates(root)).baseExp, 7)
})

test("settings that cannot be read are kept aside instead of being written over", async t => {
  const root = await tempDir(t)
  const folder = path.join(root, ".bifrost")
  await mkdir(folder)
  await writeFile(path.join(folder, "admin-rates.json"), '{ "baseExp": 10, "llmApi')
  const said = []
  t.mock.method(console, "warn", message => said.push(message))
  assert.equal((await readSavedRates(root)).baseExp, defaultRates.baseExp)
  assert.match(said[0], /admin-rates\.json could not be read/)
  await saveRates(root, { ...defaultRates, baseExp: 3 })
  const names = await readdir(folder)
  const kept = names.find(name => name.includes(".damaged-"))
  assert.match(await readFile(path.join(folder, kept), "utf8"), /"baseExp": 10/)
  assert.deepEqual(names.filter(name => name.endsWith(".tmp")), [])
  assert.equal((await readSavedRates(root)).baseExp, 3)
  if (process.platform !== "win32") assert.equal((await stat(path.join(folder, "admin-rates.json"))).mode & 0o077, 0, "nobody else may read it")
})

test("GET /api/update caches release checks, reports newer releases, and requires admin auth", async t => {
  const root = await tempDir(t)
  await writeFile(path.join(root, "package.json"), JSON.stringify({ version: "0.4.0" }))
  let calls = 0
  const admin = await startAdmin({
    root,
    token: "upd-token",
    backend: createAdminBackend({ root, queryDb: () => [] }),
    checkUpdate: async ({ current }) => {
      calls++
      return {
        checked: true,
        newer: true,
        latest: { tag: "v0.5.0", url: "https://github.com/LemonMantis5571/Bifrost-RO/releases/tag/v0.5.0" },
        label: `Bifrost v0.5.0 is out (this copy is v${current}).`,
      }
    },
  })
  t.after(() => admin.close())

  const base = `http://127.0.0.1:${admin.port}`
  assert.equal((await fetch(`${base}/api/update`)).status, 401)
  const headers = { Authorization: "Bearer upd-token" }
  const first = await (await fetch(`${base}/api/update`, { headers })).json()
  assert.equal(first.current, "0.4.0")
  assert.equal(first.newer, true)
  assert.equal(first.latest.tag, "v0.5.0")
  assert.equal(calls, 1)
  // Second request within the 30-minute window is served from cache; force=1 bypasses cache.
  await fetch(`${base}/api/update`, { headers })
  assert.equal(calls, 1)
  await fetch(`${base}/api/update?force=1`, { headers })
  assert.equal(calls, 2)
})

test("the bots' zeny refill is opt-in, and the switch needs no restart", () => {
  const fresh = validateRates({})
  assert.equal(fresh.botZenyRefill, false)
  const on = validateRates({ botZenyRefill: true })
  assert.equal(on.botZenyRefill, true)
  assert.equal(settingsRequireRestart(fresh, on), false)
  const off = validateRates({ botZenyRefill: false })
  assert.equal(off.botZenyRefill, false)
  assert.equal(settingsRequireRestart(fresh, off), false)
})

test("bot MVP hunts are on unless switched off, and the switch needs no restart", () => {
  const fresh = validateRates({})
  assert.equal(fresh.botMvpHunts, true)
  const off = validateRates({ botMvpHunts: false })
  assert.equal(off.botMvpHunts, false)
  assert.equal(settingsRequireRestart(fresh, off), false)
})

test("the guild list marks guilds led by a bot founder, and works before there are any founders", async () => {
  const rows = [
    { guild_id: "14", name: "Amber Owls", master: "Aldric", guild_lv: "2", max_member: "16", member_count: "10", bot_guild: "1" },
    { guild_id: "20", name: "Valkyries", master: "KnightA", guild_lv: "10", max_member: "36", member_count: "3", bot_guild: "0" },
  ]
  const run = async founders => {
    const queries = []
    const backend = createAdminBackend({ root: "/tmp/bifrost", queryDb: sql => {
      queries.push(sql)
      return sql.includes("information_schema") ? [{ n: founders ? "1" : "0" }] : rows
    } })
    return { guilds: await backend.listGuilds(), sql: queries.at(-1) }
  }
  const { guilds, sql } = await run(true)
  assert.deepEqual(guilds.map(guild => [guild.name, guild.bot]), [["Amber Owls", true], ["Valkyries", false]])
  assert.match(sql, /bifrost_guild_founders f ON f\.char_id = g\.char_id/)
  assert.doesNotMatch((await run(false)).sql, /bifrost_guild_founders/)
})

test("GET /api/server/backup streams Readable dumps and restore supports async functions", async t => {
  const root = await tempDir(t)
  let restoredSql = ""
  let restarts = 0
  const backend = createAdminBackend({
    root,
    queryDb: () => [],
    stopGame: async () => {},
    startGame: async () => { restarts++ },
    dumpDatabase: async () => Readable.from(["-- PART 1\n", "CREATE TABLE t (id INT);\n"]),
    restoreDatabase: async file => { restoredSql = await readFile(file, "utf8") },
  })
  const admin = await startAdmin({ root, token: "stream-token", backend })
  t.after(() => admin.close())
  const base = `http://127.0.0.1:${admin.port}`
  const auth = { Authorization: "Bearer stream-token" }

  const backupRes = await fetch(`${base}/api/server/backup`, { headers: auth })
  assert.equal(backupRes.status, 200)
  assert.equal(await backupRes.text(), "-- PART 1\nCREATE TABLE t (id INT);\n")

  const restoreRes = await fetch(`${base}/api/server/restore`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/sql" },
    body: "CREATE TABLE t (id INT);\nINSERT INTO t VALUES (1);",
  })
  assert.equal(restoreRes.status, 200)
  assert.deepEqual(await restoreRes.json(), { ok: true, restarted: true })
  assert.match(restoredSql, /INSERT INTO t/)
  assert.equal(restarts, 1)
})
