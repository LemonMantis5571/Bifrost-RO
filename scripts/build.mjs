// Builds the host binary: the WebSocket bridge, written in Go.
//
//   node scripts/build.mjs
//
// The browser client is plain JavaScript and needs no build. `npm start` runs this same Go build itself.
import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const hostDir = path.join(root, "host")

function run(command, args, cwd) {
  console.log(`\n> ${command} ${args.join(" ")}   (in ${path.relative(root, cwd) || "."})`)
  const result = spawnSync(command, args, { cwd, stdio: "inherit" })
  if (result.error) {
    console.error(`\nCould not start "${command}": ${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`\n"${command} ${args.join(" ")}" failed with exit code ${result.status}`)
    process.exit(result.status ?? 1)
  }
}

const executable = process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host"
mkdirSync(path.join(hostDir, "bin"), { recursive: true })
run("go", ["build", "-o", path.join("bin", executable), "./cmd/bifrost-host"], hostDir)

console.log("\nBuilt: host/bin/" + executable)
