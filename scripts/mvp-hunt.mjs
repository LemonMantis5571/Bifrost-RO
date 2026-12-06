// Sends a squad of bots after Pre-Renewal MVPs, one after another, and records what happens (Bifrost's own).
//
//   node scripts/mvp-hunt.mjs --list                      the campaign it would run, then exit
//   node scripts/mvp-hunt.mjs --only "orc lord,eddga"     hunt these (names or ids); without --only, every MVP a
//                                                         squad can walk to from Prontera, nearest first
//   node scripts/mvp-hunt.mjs --limit 5 --leader Turquesa --control run.control
//
// The squad is ten level 99 bots: a Champion (the leader), a Paladin and a Lord Knight in front, two High Priests,
// two High Wizards, two Snipers and an Assassin Cross. Their accounts live in .bifrost/mvp-squad.json and are set
// up again at every start, so the supplies are full. The host must be running (npm start), like the other bots.
//
// What happens goes to recordings/telemetry/<run>.jsonl (server/bots/telemetry.mjs), and when the campaign ends
// (or on Ctrl-C) the report of its defects (server/bots/mvp-report.mjs) is printed and kept as <run>.report.md.
// `--control <file>` makes the run wait for a line `go` appended to that file, and takes `mark <text>` and
// `recording.start` (the moment filming began, for lining the video up with the events) while it runs.
import { existsSync, readFileSync, statSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { runBots } from "../server/bots.mjs"
import { costumeFor, jobOf } from "../server/bots/builds.mjs"
import { analyze, formatReport, mmss } from "../server/bots/mvp-report.mjs"
import { loadMvpCatalog, planCampaign } from "../server/bots/mvps.mjs"
import { createTelemetry, readEvents } from "../server/bots/telemetry.mjs"
import { buildTravelGraph, loadWorldWarps, planWorldRoute } from "../server/bots/travel.mjs"
import { openMapCache } from "../server/mapcache.mjs"
import { customMapCells } from "../server/world/maps.mjs"

const root = path.resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const flag = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const log = message => console.log(`[mvp] ${message}`)

// Who goes: the job of each member, the leader first. Healers and a front line carry the squad, wizards and
// snipers do the damage, the Assassin Cross poisons its weapon for a burst.
const lineup = ["Champion", "Paladin", "Lord Knight", "High Priest", "High Priest", "High Wizard", "High Wizard", "Sniper", "Sniper", "Assassin Cross"]
const names = ["Skadi", "Thorgrim", "Eira", "Sigrun", "Ragnhild", "Bjorn", "Astrid", "Leif", "Ingrid"]
const squadFile = path.join(root, ".bifrost", "mvp-squad.json")
const prontera = { map: "prontera", x: 156, y: 185, radius: 14 }

/** The squad's plans: those saved before (so accounts and passwords last), or new ones. Every start relocates them to Prontera. */
async function squadPlans(leaderName) {
  const saved = JSON.parse(await readFile(squadFile, "utf8").catch(() => "[]"))
  return lineup.map((jobName, index) => {
    const name = index === 0 ? leaderName : names[index - 1]
    const old = saved.find(plan => plan.job === jobName && plan.slot === index)
    const job = jobOf(jobName)
    const random = index * 7919 + 17
    return {
      ...(old ?? {}),
      slot: index,
      name: old?.name ?? name,
      username: old?.username ?? `botmvp${index}`,
      password: old?.password ?? [...Array(20)].map(() => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join(""),
      job: jobName,
      level: 99,
      role: "hunter",
      home: { ...prontera },
      sex: old?.sex ?? job.sex ?? (index % 2 ? "M" : "F"),
      hair: old?.hair ?? 1 + (random % 17),
      hairColor: old?.hairColor ?? random % 9,
      clothesColor: old?.clothesColor ?? random % 4,
      costume: old?.costume ?? costumeFor(name),
      relocate: true,
      ready: false,
    }
  })
}

async function main() {
  const catalog = loadMvpCatalog(root)
  const warps = await loadWorldWarps(root)
  const graph = buildTravelGraph(warps)
  const travel = (from, to) => planWorldRoute(graph, from, to, { maxCost: 60 })?.cost
  const wanted = flag("--only")?.split(",").map(word => word.trim().toLowerCase()).filter(Boolean)
  const only = wanted && [...catalog.values()].filter(mob => wanted.some(word => word === String(mob.id) || mob.name.toLowerCase().includes(word))).map(mob => mob.id)
  if (wanted && !only.length) throw new Error(`No MVP matches ${wanted.join(", ")}.`)
  const limit = Number(flag("--limit") ?? (only ? Infinity : 6))
  const campaign = planCampaign(catalog, { start: "prontera", travel, only, limit })
  if (!campaign.length) throw new Error("No MVP can be reached from Prontera.")
  const plan = campaign.map(entry => `${entry.mob.name} (Lv ${entry.mob.level}, ${Math.round(entry.mob.hp / 1000)}k HP) on ${entry.spawn.map}, route cost ${entry.cost}`)
  if (args.includes("--list")) {
    console.log(plan.map((line, index) => `${index + 1}. ${line}`).join("\n"))
    return
  }

  let url = process.env.BIFROST_URL
  let token = process.env.BIFROST_TOKEN
  if (!url || !token) {
    const host = JSON.parse(await readFile(path.join(root, ".bifrost", "host.json"), "utf8").catch(() => "null"))
    if (!host) throw new Error("No Bifrost host is running. Start one with npm start.")
    ;({ url, token } = host)
  }

  const important = new Set(["squad.ready", "hunt.start", "hunt.arrived", "hunt.search", "hunt.lap", "mvp.seen", "mvp.killed", "mvp.lost", "hunt.end", "death", "stuck", "campaign.end", "bot.error"])
  const telemetry = createTelemetry({
    dir: path.join(root, "recordings", "telemetry"),
    echo: event => {
      if (!important.has(event.kind)) return
      const { t, kind, who, hunt, ...rest } = event
      log(`${mmss(t)} ${kind} ${who}${hunt ? ` #${hunt}` : ""} ${JSON.stringify(rest)}`)
    },
  })
  log(`Run ${telemetry.run}; telemetry in ${telemetry.file}.`)
  telemetry.emit("campaign.plan", "run", { targets: campaign.map(entry => ({ id: entry.mob.id, name: entry.mob.name, map: entry.spawn.map, cost: entry.cost })) })
  log(`Campaign:\n${plan.map((line, index) => `  ${index + 1}. ${line}`).join("\n")}`)

  const rathena = path.join(root, ".bifrost", "rathena")
  const mapCache = await openMapCache(["db/import/map_cache.dat", "db/pre-re/map_cache.dat", "db/map_cache.dat"].map(file => path.join(rathena, file)))
  const roster = await squadPlans(flag("--leader") ?? "Turquesa")
  const crew = await runBots({
    url, token, count: roster.length, root, log, roster, allowWarper: false, telemetry,
    cells: async name => await customMapCells(root, name) ?? mapCache.cells(name),
  })
  // The accounts are known now (runBots has made them); keep them for the next run.
  await mkdir(path.dirname(squadFile), { recursive: true })
  await writeFile(squadFile, `${JSON.stringify(roster.map(({ relocate, ...plan }) => plan), null, 2)}\n`)

  let finished = false
  const finish = async reason => {
    if (finished) return
    finished = true
    telemetry.emit("run.end", "run", { reason })
    await crew.stop()
    await telemetry.close()
    const report = formatReport(analyze(readEvents(telemetry.file)))
    await writeFile(telemetry.file.replace(/\.jsonl$/, ".report.md"), `${report}\n`)
    console.log(`\n${report}`)
    setTimeout(() => process.exit(0), 300)
  }
  process.once("SIGINT", () => finish("interrupted"))
  process.once("SIGTERM", () => finish("terminated"))

  // `--control <file>`: wait for `go`, then take `mark <text>` and `recording.start` lines while the run goes on.
  const control = flag("--control")
  let go = !control
  if (control) {
    await mkdir(path.dirname(path.resolve(control)), { recursive: true })
    if (!existsSync(control)) await writeFile(control, "")
    let seen = statSync(control).size
    log(`Waiting for a line "go" in ${control}.`)
    setInterval(() => {
      const text = readFileSync(control, "utf8")
      if (text.length <= seen) return
      for (const line of text.slice(seen).split(/\r?\n/).map(entry => entry.trim()).filter(Boolean)) {
        if (line === "go") go = true
        else if (line === "stop") finish("stop requested")
        else if (line === "recording.start") telemetry.emit("recording.start", "run", { wall: Date.now() })
        else if (line.startsWith("mark ")) telemetry.emit("mark", "run", { text: line.slice(5) })
      }
      seen = text.length
    }, 400).unref()
    while (!go) await new Promise(resolve => setTimeout(resolve, 400))
  }

  const results = await crew.startMvpHunt({ leader: roster[0].name, members: roster.slice(1).map(plan => plan.name), campaign })
  log(`Campaign over: ${results.map(entry => `${entry.name ?? "?"} ${entry.outcome}`).join(", ")}.`)
  await finish("campaign over")
}

main().catch(error => {
  console.error(`[mvp] ${error.stack ?? error.message}`)
  process.exitCode = 1
})
