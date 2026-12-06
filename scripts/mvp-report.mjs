// Prints the report of an MVP hunt run from its telemetry file (see scripts/mvp-hunt.mjs), also while it is
// still being written:
//
//   node scripts/mvp-report.mjs                       the newest run in recordings/telemetry
//   node scripts/mvp-report.mjs path/to/run.jsonl --json
import { readdirSync } from "node:fs"
import path from "node:path"
import { analyze, formatReport } from "../server/bots/mvp-report.mjs"
import { readEvents } from "../server/bots/telemetry.mjs"

const root = path.resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const dir = path.join(root, "recordings", "telemetry")
const file = args.find(arg => !arg.startsWith("--")) ?? path.join(dir, readdirSync(dir).filter(name => name.endsWith(".jsonl")).sort().at(-1) ?? "")
const analysis = analyze(readEvents(file))
console.log(args.includes("--json") ? JSON.stringify(analysis, null, 2) : formatReport(analysis))
