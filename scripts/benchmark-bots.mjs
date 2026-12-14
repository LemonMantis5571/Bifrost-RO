// Reproducible CPU benchmark for the actual bot decision engine and path planner.
// Each size gets its own process and identical seeded terrain. Network and SQL are excluded.
import { execFileSync } from "node:child_process"
import { cpus } from "node:os"
import { fileURLToPath } from "node:url"
import { buildSkills, jobs, seeded } from "../server/bots/builds.mjs"
import { planWalk } from "../server/bots/navigation.mjs"
import { decideAction } from "../server/bots/combat.mjs"

const size = Number(process.argv[2])
const rounds = 20
if (!size) {
  const results = [100, 500, 1000].map(n => JSON.parse(execFileSync(process.execPath,
    ["--expose-gc", fileURLToPath(import.meta.url), String(n)], { encoding: "utf8" })))
  console.log(JSON.stringify({ node: process.version, cpu: cpus()[0].model, seed: 901, rounds, results }, null, 2))
} else {
  const rng = seeded(901)
  const width = 96
  const grid = { width, height: width, cells: new Uint8Array(width * width).fill(1) }
  for (let x = 16; x <= 80; x += 16) for (let y = 0; y < width; y++) {
    if (Math.abs(y - (x % 32 ? 23 : 72)) > 4) grid.cells[y * width + x] = 0
  }
  const actors = Array.from({ length: size }, (_, n) => {
    const job = jobs[n % jobs.length]
    const y = 10 + Math.floor(rng() * 76)
    const units = new Map()
    for (let i = 0; i < 5; i++) {
      const id = size + 1 + i
      units.set(id, { id, kind: 5, job: 1002, position: { x: 9 + i, y: y + i }, dead: false })
    }
    return { job, grid, units, now: 100000, map: "prt_fild08", stance: "aggressive",
      self: { accountId: n + 1, position: { x: 8, y }, hp: n % 4 ? 1000 : 400, maxHp: 1000, sp: 100, maxSp: 100 },
      inventory: new Map(), statuses: new Map(), cooldowns: new Map(), aggroTargets: new Map(), learnedSkills: new Map(buildSkills(job)) }
  })
  const decisions = [], paths = [], ticks = []
  let routes = 0
  function step(round) {
    const start = performance.now()
    for (const [i, actor] of actors.entries()) {
      actor.now += 500
      let t = performance.now()
      decideAction(actor)
      decisions.push(performance.now() - t)
      if ((i + round) % 10) continue
      t = performance.now()
      const path = planWalk(grid, actor.self.position, { x: 88, y: 5 + (i + round) % 85 })
      paths.push(performance.now() - t)
      if (path?.length) routes++
    }
    ticks.push(performance.now() - start)
  }
  for (let i = 0; i < 3; i++) step(i)
  paths.length = decisions.length = ticks.length = routes = 0
  global.gc?.()
  const baseline = process.cpuUsage(), start = performance.now()
  for (let i = 0; i < rounds; i++) step(i)
  const elapsed = performance.now() - start
  const cpu = process.cpuUsage(baseline)
  const memory = process.memoryUsage()
  const ms = n => Number(n.toFixed(4))
  function summary(values) {
    values.sort((a,b) => a-b)
    const q = p => ms(values[Math.ceil(values.length * p) - 1])
    return { count: values.length, median: q(0.5), p95: q(0.95), p99: q(0.99) }
  }
  if (routes !== paths.length) throw Error("A benchmark path did not reach its goal")
  console.log(JSON.stringify({ size, cpuMs: ms((cpu.user + cpu.system) / 1000), wallMs: ms(elapsed),
    heapMiB: ms(memory.heapUsed / 1048576), rssMiB: ms(memory.rss / 1048576), peakRssMiB: ms(process.resourceUsage().maxRSS / 1024),
    decisionMs: summary(decisions), pathMs: summary(paths), roundMs: summary(ticks) }))
}
