// Provision bot accounts and inventory while characters are offline. Never rebuild a saved apprentice.
import { spawnSync } from "node:child_process"
import { batchAccountStatements, batchCharacterStatements, batchLoadoutStatements, buildInventory, buildVersion,
  huntZones, jobs, places, quote, wear, zenyRefillStatement } from "./builds.mjs"
import { trainingGround } from "./careers.mjs"
import { isWalkable, wanderTarget } from "./navigation.mjs"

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

// The game server saves a character once more when it lets go of it, over gear written in the meantime. A crew that
// has just signed out (a new battleground gear tier, server/battleground-crew.mjs) can take seconds to be let go,
// most of all a bot that was being warped out of a match, so its characters are written only once none of them is
// online (rAthena's char.cpp, char_set_char_offline), or after a minute when one never goes.
async function untilOffline(plans, root, log) {
  const users = plans.map(plan => quote(plan.username)).join(", ")
  const online = () => Number(database(`SELECT COUNT(*) FROM \`char\` c JOIN login l ON l.account_id = c.account_id WHERE l.userid IN (${users}) AND c.online > 0;`, root)[0]?.[0] ?? 0)
  let waiting = online()
  if (waiting) log(`Waiting for the game server to let go of ${waiting} bot character(s) before giving them their gear…`)
  for (let tries = 0; waiting && tries < 60; tries++) {
    await sleep(1000)
    waiting = online()
  }
}

// A zone's center may be a wall. If random sampling misses a narrow street,
// find a real cell on the cached server grid before provisioning a character there.
export function spawnCell(grid, anchor, random = Math.random) {
  if (!grid) return anchor
  const spot = wanderTarget(grid, anchor, 8, random)
  if (spot) return spot
  for (let r = 0; r <= Math.max(grid.width, grid.height); r++) {
    for (let d = -r; d <= r; d++) {
      for (const [x,y] of [[anchor.x + d, anchor.y - r], [anchor.x + d, anchor.y + r],
        [anchor.x - r, anchor.y + d], [anchor.x + r, anchor.y + d]]) {
        if (isWalkable(grid, x, y)) return { x, y }
      }
    }
  }
  throw Error("No walkable spawn near " + anchor.x + "," + anchor.y)
}

export async function provisionRoster({ roster, companions, names, combatData, customRoster, battleground, root, cells, log, save, zenyRefill }) {
  // Batch-provision all new, outdated, or DB-missing bots in MariaDB in ~1 second.
  const existingLogins = new Set(database("SELECT LOWER(userid) FROM login WHERE userid LIKE 'bot%';", root).map(([u]) => u))
  // A new home needs an offline position update, but a current build keeps its progress.
  const toProvision = roster.filter(plan => !plan.ready || plan.relocate || (plan.version ?? 1) < buildVersion || !existingLogins.has(plan.username.toLowerCase()))
  if (toProvision.length) {
    log(`Preparing ${toProvision.length} bot account(s) and character(s) across Rune-Midgarts…`)
    await untilOffline(toProvision, root, log)
    database(batchAccountStatements(toProvision), root)
    const userList = toProvision.map(p => quote(p.username)).join(", ")
    const accountRows = database(`SELECT userid, account_id FROM login WHERE userid IN (${userList});`, root)
    const accountByUser = new Map(accountRows.map(([u, id]) => [u.toLowerCase(), Number(id)]))
    const existingChars = database("SELECT char_id, account_id, name FROM `char`;", root)
    const charByAccount = new Map()
    const takenNames = new Set()
    for (const [cid, aid, cname] of existingChars) {
      const accountId = Number(aid)
      if (!charByAccount.has(accountId)) charByAccount.set(accountId, { charId: Number(cid), name: cname })
      takenNames.add(cname.toLowerCase())
    }

    const creates = []
    const updates = []
    const moved = new Set()
    const starters = new Set()
    const gridCache = new Map()
    // A cell to stand on near the bot's home: where a new character starts, or a moved one is put.
    const spawnFor = async plan => {
      const home = plan.home ?? places.town.home
      const mapName = plan.home?.map ?? (plan.role === "hunter" ? places.field.map : places.town.map)
      if (!gridCache.has(mapName)) gridCache.set(mapName, await cells(mapName).catch(() => undefined))
      const grid = gridCache.get(mapName)
      const anchor = { x: home.x ?? 156, y: home.y ?? 185 }
      const cell = spawnCell(grid, anchor)
      return { map: mapName, x: cell.x, y: cell.y }
    }
    for (const plan of toProvision) {
      const accountId = accountByUser.get(plan.username.toLowerCase())
      if (!accountId) continue
      if (!Number.isInteger(plan.clothesColor)) plan.clothesColor = Math.floor(Math.random() * 4)
      const existing = charByAccount.get(accountId)
      if (existing) {
        if (existing.name !== plan.name) {
          names.delete(plan.name)
          plan.name = existing.name
          names.add(plan.name)
        }
        const moveOnly = Boolean(plan.career) || plan.relocate && plan.ready && plan.version >= buildVersion
        if (moveOnly) moved.add(plan)
        updates.push({ bot: plan, moveOnly, charId: existing.charId, spawn: plan.relocate ? await spawnFor(plan) : undefined })
      } else {
        // Avoid colliding with any existing player or bot character name.
        if (takenNames.has(plan.name.toLowerCase())) {
          const base = plan.name.replace(/[0-9]+$/, "")
          names.delete(plan.name)
          for (let suffix = 2; suffix <= 999; suffix++) {
            const candidate = `${base}${suffix}`
            if (!takenNames.has(candidate.toLowerCase())) {
              plan.name = candidate
              break
            }
          }
          names.add(plan.name)
        }
        takenNames.add(plan.name.toLowerCase())
        // A new character's save point is Prontera's (batchCharacterStatements), whatever an old one saved.
        delete plan.saveMap
        // Preserve one established bot of each class and never reset an existing character.
        if (!customRoster && !battleground && !companions?.[plan.username] && roster.indexOf(plan) >= jobs.length
          && ["Knight", "Assassin"].includes(plan.job) && roster.find(other => other.job === plan.job) !== plan) {
          plan.career = plan.hair % 2 ? "agile" : "sturdy"
          plan.level = 1
          plan.role = "hunter"
          plan.home = trainingGround(1, huntZones)
        }
        if (combatData.equipment && !companions?.[plan.username] && plan.role !== "buffer") {
          const armor = buildInventory(plan).find(row => row[2] === wear.armor)
          if (combatData.equipment.items.get(armor?.[0])?.slots) starters.add(plan)
        }
        creates.push({ bot: plan, accountId, spawn: await spawnFor(plan) })
      }
    }

    const charSql = batchCharacterStatements(creates, updates)
    if (charSql) database(charSql, root)

    const accountIds = toProvision.map(p => accountByUser.get(p.username.toLowerCase())).filter(Boolean)
    if (accountIds.length) {
      const idRows = database(`SELECT account_id, char_id FROM \`char\` WHERE account_id IN (${accountIds.join(", ")}) AND char_num = 0;`, root)
      const charIdByAccount = new Map(idRows.map(([aid, cid]) => [Number(aid), Number(cid)]))
      const loadouts = []
      const seenCharIds = new Set()
      for (const plan of toProvision) {
        const accountId = accountByUser.get(plan.username.toLowerCase())
        const charId = accountId ? charIdByAccount.get(accountId) : undefined
        if (charId && !seenCharIds.has(charId)) {
          seenCharIds.add(charId)
          if (!moved.has(plan)) loadouts.push({ bot: plan, charId, starter: starters.has(plan) })
          plan.ready = true
          plan.version = buildVersion
          delete plan.relocate
        }
      }
      const loadoutSql = batchLoadoutStatements(loadouts)
      if (loadoutSql) database(loadoutSql, root)
      await save()
      log(`Prepared ${seenCharIds.size} bot(s) (${creates.length} created, ${updates.length - moved.size} upgraded, ${moved.size} moved).`)
    }
  }

  if(!battleground && roster.length){
    database("CREATE TABLE IF NOT EXISTS bifrost_world_bots (account_id INT PRIMARY KEY);" +
      `INSERT IGNORE INTO bifrost_world_bots (account_id) SELECT account_id FROM login WHERE userid IN (${roster.map(plan=>quote(plan.username)).join(",")});`, root)
  }

  // Bifrost's own: the bots signed out below their starting zeny get it back before they sign in (Admin "Bot zeny").
  if (zenyRefill && !customRoster && roster.length) {
    database(zenyRefillStatement(roster), root)
    log("Bots signed out below their starting zeny have it back.")
  }
}
