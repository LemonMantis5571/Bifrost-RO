// Checks that the Electron the app is built with runs Node 22.12 or newer, which Bifrost's host needs
// (server/launcher.mjs, minimumNode). Run by npm run check-node and the launcher's CI job.
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { minimumNode, nodeVersionOk } from "../../server/launcher.mjs"

const electron = createRequire(import.meta.url)("electron")
const result = spawnSync(electron, ["-p", "process.versions.node"], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8" })
const version = result.stdout.trim()
if (!nodeVersionOk(version)) {
  console.error(`Electron runs Node ${version || "(unknown)"}, and Bifrost needs ${minimumNode.join(".")} or newer. Use a newer Electron.`)
  process.exit(1)
}
console.log(`Electron runs Node ${version}: new enough for Bifrost.`)
