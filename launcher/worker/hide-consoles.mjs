// Hides the console windows of the programs the desktop app's worker starts on Windows. A program started from a
// desktop app has no console, so every console program it starts (docker, the bridge, cloudflared) would open a
// window of its own and take the focus from the game. Bifrost's modules start many with child_process; wrapping
// its functions here keeps those modules as the terminal runs them.

import { syncBuiltinESMExports } from "node:module"
import { promisify } from "node:util"

export const wrapped = ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]

// The same arguments with windowsHide on, in whichever of the forms child_process accepts: an options object
// after the command (and its arguments), or none, before a callback or at the end.
export function hiddenArgs(name, args) {
  const result = [...args]
  const index = result.findIndex((arg, at) => at > 0 && arg && typeof arg === "object" && !Array.isArray(arg))
  if (index >= 0) result[index] = { windowsHide: true, ...result[index] }
  else if (name === "exec" || name === "execSync") result.splice(1, 0, { windowsHide: true })
  else if (Array.isArray(result[1])) result.splice(2, 0, { windowsHide: true })
  else result.splice(1, 0, [], { windowsHide: true })
  return result
}

// Replaces the functions on the module object and refreshes the ESM bindings, so `import { spawn }` sees them.
export function hideConsoles(childProcess) {
  for (const name of wrapped) {
    const original = childProcess[name]
    const hidden = function (...args) { return original.apply(this, hiddenArgs(name, args)) }
    // exec and execFile have promisified forms of their own that resolve { stdout, stderr }. Without them
    // promisify(execFile) resolves the output alone, and server/locale/rathena-data.mjs reads .stdout.
    const promised = original[promisify.custom]
    if (promised) hidden[promisify.custom] = function (...args) { return promised.apply(this, hiddenArgs(name, args)) }
    childProcess[name] = hidden
  }
  syncBuiltinESMExports()
}
