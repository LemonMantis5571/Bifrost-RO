// Tests for the worker's console hiding (worker/hide-consoles.mjs): every form child_process accepts gets
// windowsHide, the caller's options win, and promisify(execFile) still resolves { stdout, stderr }.
import { promisify } from "node:util"
import { describe, expect, it } from "vitest"
import { hiddenArgs, hideConsoles, wrapped } from "../worker/hide-consoles.mjs"

const callback = () => {}

describe("hiddenArgs", () => {
  it("adds windowsHide to an options object and keeps the caller's own choice", () => {
    expect(hiddenArgs("spawn", ["docker", ["ps"], { cwd: "x" }])).toEqual(["docker", ["ps"], { windowsHide: true, cwd: "x" }])
    expect(hiddenArgs("spawn", ["docker", ["ps"], { windowsHide: false }])).toEqual(["docker", ["ps"], { windowsHide: false }])
    expect(hiddenArgs("spawn", ["docker", { cwd: "x" }])).toEqual(["docker", { windowsHide: true, cwd: "x" }])
  })

  it("inserts options where none were given, before a callback", () => {
    expect(hiddenArgs("execFile", ["docker", ["ps"], callback])).toEqual(["docker", ["ps"], { windowsHide: true }, callback])
    expect(hiddenArgs("execFile", ["docker", callback])).toEqual(["docker", [], { windowsHide: true }, callback])
    expect(hiddenArgs("spawnSync", ["docker"])).toEqual(["docker", [], { windowsHide: true }])
    expect(hiddenArgs("exec", ["docker ps", callback])).toEqual(["docker ps", { windowsHide: true }, callback])
    expect(hiddenArgs("execSync", ["docker ps"])).toEqual(["docker ps", { windowsHide: true }])
  })
})

describe("hideConsoles", () => {
  // A stand-in for node:child_process that records how each function was called.
  const fake = () => {
    const calls = []
    const module = {}
    for (const name of wrapped) module[name] = (...args) => { calls.push([name, ...args]); return name }
    // Node's own execFile resolves { stdout, stderr } when promisified, through a form of its own.
    module.execFile[promisify.custom] = async (...args) => { calls.push(["execFile.promise", ...args]); return { stdout: "out\n", stderr: "" } }
    return { module, calls }
  }

  it("hides the window of every program started through the module", () => {
    const { module, calls } = fake()
    hideConsoles(module)
    for (const name of wrapped) expect(name.startsWith("exec") && !name.startsWith("execFile") ? module[name]("tool a") : module[name]("tool", ["a"])).toBe(name)
    for (const call of calls) expect(call.at(-1)).toEqual({ windowsHide: true })
  })

  it("keeps promisify(execFile) resolving stdout and stderr", async () => {
    const { module, calls } = fake()
    hideConsoles(module)
    const result = await promisify(module.execFile)("docker", ["version"])
    expect(result.stdout.trim()).toBe("out")
    expect(calls).toEqual([["execFile.promise", "docker", ["version"], { windowsHide: true }]])
  })
})
