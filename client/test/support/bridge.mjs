// Shared test helper that spawns the compiled bifrost-host bridge binary on an ephemeral loopback port.
import { spawn } from "node:child_process"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "../../..")
const defaultExecutable = path.join(root, "host", "bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")

/**
 * Starts bifrost-host and resolves once it prints its listening address and invite token.
 * Callers are responsible for terminating `child` (for example with `t.after(() => child.kill())`).
 */
export function startBridgeProcess({
  executable = defaultExecutable,
  token,
  allow,
  webUpstream,
  cwd = root,
  timeoutMs = 5000,
} = {}) {
  const args = ["-listen", "127.0.0.1:0"]
  if (allow) args.push("-allow", allow)
  if (token) args.push("-token", token)
  if (webUpstream) args.push("-web-upstream", webUpstream)
  const child = spawn(executable, args, { cwd, stdio: ["ignore", "pipe", "inherit"] })
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error, result) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (error) reject(error)
      else resolve(result)
    }
    const timeout = setTimeout(() => {
      child.kill()
      finish(new Error("Bridge did not start."))
    }, timeoutMs)
    let output = ""
    child.stdout.on("data", chunk => {
      output += chunk
      const match = output.match(/^listening (\S+) token ([^ \r\n]+)/m)
      if (match) finish(null, { child, address: match[1], url: new URL(`http://${match[1]}/`), token: match[2] })
    })
    child.once("error", error => finish(error))
    child.once("exit", code => finish(new Error(`Bridge exited early with status ${code}.`)))
  })
}
