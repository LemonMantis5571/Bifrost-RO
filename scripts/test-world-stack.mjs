// A disposable Compose project keeps scripted player fixtures and practice wars off the host's database.
// A busy game port makes Compose fail before any test player can sign in.
import { randomBytes } from "node:crypto"
import { cp, mkdir, realpath, rm } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fetchRathenaData } from "../server/locale/rathena-data.mjs"

const repo = path.resolve(import.meta.dirname, "..")
const name = "world-e2e-" + randomBytes(6).toString("hex")
const project = "bifrost-" + name
const parent = path.join(repo, ".bifrost")
await mkdir(parent, { recursive: true })
const root = path.join(await realpath(parent), name)
await mkdir(root)
const options = { cwd: root, stdio: "inherit", env: { ...process.env, COMPOSE_PROJECT_NAME: project, BIFROST_HELPERS: "on" } }
const compose = (...args) => execFileSync("docker", ["compose", "-p", project, ...args], options)
let created = false
try {
  for (const file of ["client", "server", "rathena", "scripts", "package.json", "compose.yml"]) {
    await cp(path.join(repo, file), path.join(root, file), { recursive: true })
  }
  await mkdir(path.join(root, "host/bin"), { recursive: true })
  const binary = path.join(root, "host/bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")
  execFileSync("go", ["-C", path.join(repo, "host"), "build", "-o", binary, "./cmd/bifrost-host"], options)
  await mkdir(path.join(root, ".bifrost/world/runtime"), { recursive: true })
  created = true
  compose("up", "-d", "--build", "--wait", "--wait-timeout", "120")
  await fetchRathenaData({ cacheDir: path.join(root, ".bifrost/rathena"), projectDir: root,
    container: execFileSync("docker", ["compose", "-p", project, "ps", "-q", "game"], { cwd: root }).toString().trim() })
  execFileSync(process.execPath, ["scripts/test-world.mjs", ...process.argv.slice(2)], options)
} finally {
  if (created) compose("down", "--volumes", "--rmi", "local")
  if (await realpath(root) === root && path.basename(root) === name) await rm(root, { recursive: true })
}
