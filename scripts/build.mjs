// Builds everything: the wasm codec (plus its JS bindings) and the host binary.
//
//   node scripts/build.mjs
//
// Prerequisites are listed in the README (Rust with the wasm32 target, wasm-bindgen-cli, Go).
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const wasmDir = path.join(root, "wasm")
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

// 1. The packet codec, compiled to wasm and wrapped for Node (tests) and for the browser (the client).
run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], wasmDir)
const wasmFile = path.join("target", "wasm32-unknown-unknown", "release", "bifrost_wasm.wasm")
run("wasm-bindgen", ["--target", "nodejs", "--out-dir", "pkg-node", wasmFile], wasmDir)
// The generated Node bindings are CommonJS, but this repo is "type": "module": without this marker Node
// would load them as ES modules and fail on `exports`.
writeFileSync(path.join(wasmDir, "pkg-node", "package.json"), JSON.stringify({ type: "commonjs" }) + "\n")
run("wasm-bindgen", ["--target", "web", "--out-dir", "pkg-web", wasmFile], wasmDir)

// 2. The host: the WebSocket bridge.
const executable = process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host"
mkdirSync(path.join(hostDir, "bin"), { recursive: true })
run("go", ["build", "-o", path.join("bin", executable), "./cmd/bifrost-host"], hostDir)

console.log("\nBuilt: wasm/pkg-node, wasm/pkg-web, host/bin/" + executable)
