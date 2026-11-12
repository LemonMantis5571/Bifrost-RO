// Starts everything a Bifrost session needs on the host: the rAthena stack, the English text tables, the
// web server that serves the client and the game's own resources, and the WebSocket bridge in front.
import { spawn, spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import path from "node:path"
import { openAssets } from "../server/assets.mjs"
import { buildLocale, localeIsCurrent } from "../server/locale/build.mjs"
import { fetchRathenaData } from "../server/locale/rathena-data.mjs"
import { startWeb } from "../server/web.mjs"

const root = path.resolve(import.meta.dirname, "..")
const args = process.argv.slice(2)
const share = args.includes("--share")
const portFlag = args.indexOf("--port")
const port = portFlag === -1 ? "8099" : args[portFlag + 1]
const assetFlag = args.indexOf("--assets")
const game = assetFlag === -1 ? process.env.BIFROST_GAME_ASSETS : args[assetFlag + 1]
const binary = path.join(root, "host", "bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")
const wasm = path.join(root, "wasm", "pkg-web")

function run(command, commandArgs, cwd = root) {
  const result = spawnSync(command, commandArgs, { cwd, stdio: "inherit" })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}.`)
}

function readLine(stream, pattern, onMatch) {
  let pending = ""
  stream.setEncoding("utf8")
  stream.on("data", chunk => {
    const lines = (pending + chunk).split(/\r?\n/)
    pending = lines.pop()
    for (const line of lines) {
      const match = line.match(pattern)
      if (match) onMatch(match)
    }
  })
}

async function start() {
  if (!game || game.startsWith("--")) {
    throw new Error("Supply your Ragnarok client folder with npm run host -- --assets <folder>.")
  }
  if (share) run("cloudflared", ["--version"])
  if (!existsSync(path.join(wasm, "bifrost_wasm_bg.wasm"))) {
    throw new Error("The packet codec is not built. Run npm run build first.")
  }
  run("go", ["build", "-o", binary, "./cmd/bifrost-host"], path.join(root, "host"))
  run("docker", ["compose", "up", "-d", "--build", "--wait", "--wait-timeout", "180"])

  const assets = await openAssets(path.resolve(game), { log: console.log })
  const localeDir = path.join(root, ".bifrost", "locale", "en")
  const rathena = await fetchRathenaData({ cacheDir: path.join(root, ".bifrost", "rathena"), projectDir: root, log: console.log })
  if (!(await localeIsCurrent({ assets, rathenaDir: rathena, outDir: localeDir }))) {
    console.log("Building the English text tables…")
    await buildLocale({ assets, rathenaDir: rathena, outDir: localeDir, log: console.log })
  }

  const token = randomBytes(16).toString("hex")
  const web = await startWeb({
    assets, client: path.join(root, "client"), wasm, locale: path.dirname(localeDir), token, log: console.warn,
  })
  const bridge = spawn(binary, ["-listen", `127.0.0.1:${port}`, "-token", token, "-web-upstream", `127.0.0.1:${web.address().port}`], {
    cwd: root, stdio: ["ignore", "pipe", "inherit"],
  })
  let tunnel
  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    tunnel?.kill()
    bridge.kill()
    web.close()
    assets.close()
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  bridge.on("error", error => {
    console.error(error.message)
    process.exitCode = 1
    stop()
  })
  bridge.on("exit", code => {
    if (!stopping && code !== 0) process.exitCode = code ?? 1
    stop()
  })
  readLine(bridge.stdout, /^listening (\S+) token (\S+)$/, ([, address, bridgeToken]) => {
    const invite = new URLSearchParams({ invite: bridgeToken })
    console.log(`Local invite: http://${address}/#${invite}`)
    console.log("Create a player account in another terminal with npm run account -- PlayerName")
    if (!share) return
    tunnel = spawn("cloudflared", ["tunnel", "--url", `http://${address}`], {
      cwd: root, stdio: ["ignore", "pipe", "pipe"],
    })
    let publicURL
    const report = ([url]) => {
      if (publicURL) return
      publicURL = url
      console.log(`Invite link: ${url}/#${invite}`)
    }
    const quickURL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i
    readLine(tunnel.stdout, quickURL, report)
    readLine(tunnel.stderr, quickURL, report)
    tunnel.stderr.pipe(process.stderr, { end: false })
    tunnel.on("error", error => {
      console.error(error.message)
      process.exitCode = 1
      stop()
    })
    tunnel.on("exit", code => {
      if (stopping) return
      console.error("The share tunnel closed.")
      process.exitCode = code || 1
      stop()
    })
  })
}

try {
  await start()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
