import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import path from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { accountStatements, findBrowser, keyEvent, tools } from "../../scripts/director.mjs"

const script = path.resolve(import.meta.dirname, "../../scripts/director.mjs")

// Starts the director as an MCP client would, and gives back a function that sends a request.
function connect(t) {
  const child = spawn(process.execPath, [script], { stdio: ["pipe", "pipe", "ignore"] })
  t.after(() => child.kill())
  const pending = new Map()
  let id = 0
  createInterface({ input: child.stdout }).on("line", line => {
    const message = JSON.parse(line)
    pending.get(message.id)?.(message)
  })
  return (method, params) => new Promise(resolve => {
    pending.set(++id, resolve)
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
  })
}

test("the director answers an MCP client: its name, its tools, and a clear error before the game is open", async t => {
  const request = connect(t)
  const hello = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } })
  assert.equal(hello.result.serverInfo.name, "bifrost-director")
  assert.equal(hello.result.protocolVersion, "2025-06-18")
  assert.ok(hello.result.capabilities.tools)
  const listed = await request("tools/list", {})
  const names = listed.result.tools.map(tool => tool.name)
  for (const name of ["open", "screenshot", "walk", "say", "camera", "orbit", "interface", "record_start", "record_stop", "close"]) assert.ok(names.includes(name), name)
  for (const tool of listed.result.tools) {
    assert.equal(tool.inputSchema.type, "object", `${tool.name} takes an object`)
    assert.ok(tool.description.length > 20, `${tool.name} says what it does`)
    assert.equal(tool.run, undefined, "the code of a tool is not sent")
  }
  const early = await request("tools/call", { name: "status", arguments: {} })
  assert.equal(early.result.isError, true)
  assert.match(early.result.content[0].text, /not open/)
  const unknown = await request("tools/call", { name: "fly", arguments: {} })
  assert.equal(unknown.result.isError, true)
  assert.equal((await request("ping", {})).result !== undefined, true)
  assert.equal((await request("resources/list", {})).error.code, -32601)
})

test("every tool's required arguments are among its properties", () => {
  for (const tool of tools) {
    for (const name of tool.inputSchema.required ?? []) assert.ok(tool.inputSchema.properties[name], `${tool.name}: ${name}`)
  }
})

test("keys are sent as a keyboard sends them", () => {
  assert.deepEqual(keyEvent("F1"), { key: "F1", code: "F1", windowsVirtualKeyCode: 112 })
  assert.deepEqual(keyEvent("F12"), { key: "F12", code: "F12", windowsVirtualKeyCode: 123 })
  assert.deepEqual(keyEvent("Insert"), { key: "Insert", code: "Insert", windowsVirtualKeyCode: 45 })
  assert.deepEqual(keyEvent("S"), { key: "s", code: "KeyS", windowsVirtualKeyCode: 83, text: "s" })
  assert.deepEqual(keyEvent("7"), { key: "7", code: "Digit7", windowsVirtualKeyCode: 55, text: "7" })
  assert.throws(() => keyEvent("Hyper"), /Unknown key/)
})

test("the browser is the one asked for, or Chrome, or Edge", () => {
  const env = { ProgramFiles: "C:/Program Files", "ProgramFiles(x86)": "C:/Program Files (x86)" }
  const edge = path.join("C:/Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe")
  const chrome = path.join("C:/Program Files", "Google", "Chrome", "Application", "chrome.exe")
  assert.equal(findBrowser(env, "win32", file => file === edge), edge)
  assert.equal(findBrowser(env, "win32", file => file === edge || file === chrome), chrome)
  assert.equal(findBrowser({ ...env, BIFROST_BROWSER: "D:/brave.exe" }, "win32", () => false), "D:/brave.exe")
  assert.equal(findBrowser(env, "win32", () => false), undefined)
})

test("the director's account may use @commands only when asked", () => {
  assert.match(accountStatements({ username: "bifrostdirector", password: "abc", group: 99 }), /group_id=99 WHERE userid='bifrostdirector'/)
  assert.match(accountStatements({ username: "bifrostdirector", password: "abc", group: 0 }), /'M', 0 FROM DUAL WHERE NOT EXISTS/)
})
