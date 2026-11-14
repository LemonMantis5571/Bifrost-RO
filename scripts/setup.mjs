// Runs before `npm start`: checks the Node version and installs the dependencies on the first run, so a fresh
// clone only needs `npm start`. It imports nothing that needs installing.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const [major, minor] = process.versions.node.split(".").map(Number)
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`Bifrost needs Node 22.12 or newer and this is Node ${process.versions.node}. Install a current version from https://nodejs.org and try again.`)
  process.exit(1)
}

if (!existsSync(path.join(root, "node_modules", "yaml", "package.json"))) {
  console.log("Installing Bifrost's dependencies (first run only)...")
  const npm = process.env.npm_execpath
  const result = npm
    ? spawnSync(process.execPath, [npm, "install", "--no-audit", "--no-fund"], { cwd: root, stdio: "inherit" })
    : spawnSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: root, stdio: "inherit", shell: true })
  if (result.status !== 0) {
    console.error("Could not install the dependencies. Run npm install, read the error above, and try again.")
    process.exit(1)
  }
}
