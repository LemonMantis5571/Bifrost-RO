// Live Bifrost world scenarios run only against the disposable project created by test-world-stack.mjs.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { writeFile, readFile } from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { database, runBots } from "../server/bots.mjs"
import { openMapCache } from "../server/mapcache.mjs"
import { createSpectateHub } from "../server/spectate.mjs"
import { worldScenarios } from "./world-scenarios.mjs"
import { createLife } from "../server/world/life.mjs"
import { homeLayout } from "../server/bots/world.mjs"
import { planRoster } from "../server/bots/builds.mjs"

const root = path.resolve(import.meta.dirname, "..")
const config = JSON.parse(execFileSync("docker", ["compose", "config", "--format", "json"], { cwd: root }))
assert.match(config.name, /^bifrost-world-e2e-[a-f0-9]+$/)
assert.equal(config.volumes.database.name, config.name + "_database")
assert.equal(path.basename(root), config.name.substring(8))
const sql = statement => database(statement, root)
const cache = await openMapCache(["db/pre-re/map_cache.dat", "db/map_cache.dat"].map(file => path.join(root, ".bifrost/rathena", file)))
const token = randomBytes(16).toString("hex")
const bridge = spawn(path.join(root, "host/bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host"),
  ["-listen", "127.0.0.1:0", "-token", token, "-web-upstream", "127.0.0.1:1"], { stdio: ["ignore", "pipe", "ignore"] })
const address = await new Promise((resolve, reject) => {
  bridge.stdout.on("data", chunk => {
    const match = String(chunk).match(/listening ([^ ]+)/)
    if (match) resolve({ url: "http://" + match[1] + "/", token })
  })
  bridge.on("exit", () => reject(Error("Bridge exited")))
  bridge.on("error", reject)
})
globalThis.location = /** @type {any} */ (new URL(address.url))
const hub = createSpectateHub({ root })
hub.connect(address)
let crew, started
async function until(condition, label, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await condition()) return console.log("PASS", label)
    await sleep(500)
  }
  throw Error("Timed out waiting for " + label)
}

async function woe(...args) {
  for (let attempt = 0; ; attempt++) {
    try { return await hub.woe(...args) } catch (error) {
      if (attempt >= 8 || !/last sign-in|already logged|camera.*in use/i.test(error.message)) throw error
      await sleep(2500)
    }
  }
}

async function recruiting() {
  const roster = planRoster(4).map((plan,i) => ({
    ...plan, name: "Trail" + i, username: "bottrail" + i, role: "wanderer",
    job: ["Hunter","Priest","Knight","Wizard"][i], level: i === 3 ? 99 : 70,
    home: { map:"prontera", x:155, y:175, radius:8 },
  }))
  const initial = Object.fromEntries(roster.map(plan => [plan.username, { ...createLife(plan.name), goalUntil: Date.now() + 90000 }]))
  await writeFile(path.join(root, ".bifrost/world/lives.json"), JSON.stringify(initial))
  const party = await runBots({ ...address, root, roster, count: roster.length, cells: name => cache.cells(name) })
  try {
    const find = name => party.bots.find(b => b.plan.name === name)
    const lead = find("Trail0")
    // Keep the three candidates free until the first recruiting turn. World goals can otherwise start
    // an unrelated quest during sign-in, before the leader can even see the last candidate.
    for (const bot of party.bots) bot.nextErrandAt = Date.now() + 90000
    await until(() => party.bots.every(b => b.life && b.position && b.inventory.size), "party candidates online")
    // Start just the leader's recruiting turn. Selection, invitations, replies, EXP and route are normal bot decisions.
    lead.errand = { kind:"party", stage:"recruit", since:Date.now() }
    await until(() => ["out","hunt"].includes(lead.errand?.stage) && lead.party?.members.size === 3, "balanced leveling party", 50000)
    assert.ok(lead.errand.ground?.map)
    assert.equal(find("Trail3").party, undefined)
    await until(() => ["Trail1","Trail2"].every(name => find(name).life.relationships.Trail0?.trust > 0),
      "members remember their new leader")
    await until(() => sql("SELECT exp FROM party WHERE leader_id=" + lead.accountId + ";").some(([exp]) => exp === "1"),
      "rAthena enabled EXP sharing")
  } finally {
    await party.stop()
  }
  const lives = JSON.parse(await readFile(path.join(root, ".bifrost/world/lives.json"), "utf8"))
  assert.ok(lives.bottrail1.relationships.Trail0.trust > 0)
  console.log("PASS party memories survived logout")
}

async function war() {
  const file = path.join(root, ".bifrost/bots.json")
  const roster = await readFile(file, "utf8").then(JSON.parse, () => planRoster(24).map((plan, i) => ({
    ...plan, name: "Watch" + i, username: "botwatch" + i, role: "wanderer", layout: homeLayout,
    job: ["Lord Knight", "Assassin Cross", "Sniper", "High Priest"][i % 4], level: 99,
    home: { map: "prt_gld", x: 180, y: 140, radius: 8 },
  })))
  await writeFile(file, JSON.stringify(roster.map(plan => ({ ...plan, relocate: true }))))
  crew = await runBots({ ...address, root, count: 24, cells: name => cache.cells(name) })
  const chiefs = crew.bots.filter(bot => bot.guildSeat !== undefined)
  assert.equal(chiefs.length, 3)
  await until(() => chiefs.every(b => b.approved && b.guildSize >= 3), "founders recruit and earn approval", 125000)
  await until(() => chiefs.some(b => b.guildAllies.size) && chiefs.some(b => b.guildRivals?.size), "diplomacy", 60000)
  assert.equal(await woe(), false, "Run outside scheduled WoE")
  started = await woe("start", 8)
  assert.ok(started)
  // No guild chat, admin warp, scripted target or damage. Leaders must notice the war and choose.
  await until(() => chiefs.every(b => b.guildOrder?.automatic), "autonomous orders")
  const assignments = chiefs.map(b => b.guildOrder.map)
  console.log("Objectives", assignments)
  assert.ok(new Set(assignments).size > 1)
  let trace = 0
  await until(() => {
    if (++trace % 20 === 0) console.log("Campaign", crew.bots.filter(b => b.guildOrder).map(b =>
      [b.guildId, b.map, b.position?.x, b.position?.y, b.guildOrder.action, b.dead ? "dead" : b.hp].join("/")).join(" "))
    const defending = chiefs.filter(b => b.guildOrder?.automatic && b.guildOrder.action === "defend")
    return defending.length && sql("SELECT guild_id FROM guild_castle WHERE guild_id > 0;")
      .some(([id]) => defending.some(b => b.guildId === Number(id)))
  }, "autonomous capture and defense", 420000)
  await woe("stop")
  started = false
  await until(() => crew.bots.every(b => !b.guildOrder?.automatic), "withdrawal", 100000)
}

try {
  const only = process.argv[2]
  if (!only || only === "--hall-only") await worldScenarios(sql, token)
  if (!only || only === "--party-only") await recruiting()
  if (!only || only === "--war-only") await war()
  assert.ok(!only || ["--hall-only", "--party-only", "--war-only"].includes(only), "Unknown world scenario")
} finally {
  try { if (started) await woe("stop") } finally { await crew?.stop(); bridge.kill() }
}
