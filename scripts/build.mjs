// Builds the host binary: the WebSocket bridge, written in Go.
//
//   node scripts/build.mjs
//
// The browser client is plain JavaScript and needs no build. `npm start` downloads the bridge from the release
// that matches host/, or runs this same Go build when none does (server/bridge.mjs).
import path from "node:path"
import { buildBridge } from "../server/bridge.mjs"

const root = path.resolve(import.meta.dirname, "..")
const executable = process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host"

try {
  console.log("\n> go build ./cmd/bifrost-host   (in host)")
  const placed = await buildBridge({ hostDir: path.join(root, "host"), binary: path.join(root, "host", "bin", executable) })
  console.log(placed
    ? `\nBuilt: host/bin/${executable}`
    : `\nThe build worked, but host/bin/${executable} is running (another Bifrost uses it), so it was left as it was.`)
} catch (error) {
  console.error(`\nCould not build the bridge: ${error.message}`)
  process.exit(1)
}
