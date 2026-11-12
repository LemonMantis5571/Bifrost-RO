// End to end: a browser-style client logs in through the real bridge, speaking real packets.
//
//   browser-style client (Node's WebSocket)  --ws-->  bifrost-host  --tcp-->  mock login server
//
// The packets on both sides are encoded and decoded by the wasm build of Korangar's `ragnarok-packets`, so
// this proves the wasm codec, the bridge and the framing work together. It does NOT prove compatibility with
// a real rAthena: the login server here is a test double. That is the next milestone.
//
// Needs `node scripts/build.mjs` to have run first.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import net from "node:net"
import path from "node:path"
import { after, before, test } from "node:test"
import { lengths, PacketStream } from "../protocol.mjs"

const root = path.resolve(import.meta.dirname, "..", "..")
const require = createRequire(import.meta.url)
const wasm = require(path.join(root, "wasm", "pkg-node", "bifrost_wasm.js"))
const hostBinary = path.join(root, "host", "bin", process.platform === "win32" ? "bifrost-host.exe" : "bifrost-host")

const TOKEN = "e2e-token"

/** A stand-in login server: decodes the login request with the real codec and answers with a real packet. */
function startMockLoginServer() {
  const requests = []
  const server = net.createServer((socket) => {
    const stream = new PacketStream(new Map([[0x0064, 55]]))
    socket.on("error", () => socket.destroy())
    socket.on("data", (data) => {
      try {
        for (const { bytes } of stream.push(data)) {
          requests.push(wasm.decodeLoginRequest(bytes))
          const reply = wasm.encodeLoginSuccessForTests(2000001, Uint8Array.of(127, 0, 0, 1), 6121, "Bifrost")
          socket.write(reply.subarray(0, 3))
          setImmediate(() => socket.write(reply.subarray(3)))
        }
      } catch (error) {
        socket.destroy(error)
      }
    })
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, requests, address: `127.0.0.1:${server.address().port}` }))
  })
}

/** Starts the real bridge binary and resolves once it has printed where it listens. */
function startBridge(target) {
  const child = spawn(hostBinary, ["-listen", "127.0.0.1:0", "-allow", target, "-token", TOKEN], { stdio: ["ignore", "pipe", "inherit"] })
  return new Promise((resolve, reject) => {
    let output = ""
    child.stdout.on("data", (chunk) => {
      output += chunk
      const match = output.match(/^listening (\S+) token (\S+)/m)
      if (match) resolve({ child, address: match[1] })
    })
    child.once("error", reject)
    child.once("exit", (code) => reject(new Error(`bridge exited early with code ${code}`)))
  })
}

function open(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.binaryType = "arraybuffer"
    socket.addEventListener("open", () => resolve(socket), { once: true })
    socket.addEventListener("error", () => reject(new Error("connection refused")), { once: true })
  })
}

function nextPacket(socket) {
  const stream = new PacketStream(lengths.login)
  return new Promise((resolve, reject) => {
    const closed = () => reject(new Error("Socket closed before the login reply."))
    socket.addEventListener("close", closed, { once: true })
    function read({ data }) {
      try {
        const [frame] = stream.push(new Uint8Array(data))
        if (!frame) return
        socket.removeEventListener("message", read)
        socket.removeEventListener("close", closed)
        resolve(frame.bytes)
      } catch (error) {
        reject(error)
      }
    }
    socket.addEventListener("message", read)
  })
}

let mock
let bridge

before(async () => {
  mock = await startMockLoginServer()
  bridge = await startBridge(mock.address)
})

after(() => {
  bridge?.child.kill()
  mock?.server.close()
})

test("a client can log in through the bridge with a split request and reply", { timeout: 10000 }, async t => {
  const socket = await open(`ws://${bridge.address}/ws?to=${mock.address}&token=${TOKEN}`)
  t.after(() => socket.close())

  const response = nextPacket(socket)
  const request = wasm.encodeLogin("test_m", "hunter2")
  socket.send(request.subarray(0, 7))
  socket.send(request.subarray(7))
  const reply = wasm.decodeLoginReply(await response)

  assert.deepEqual(mock.requests.at(-1), { name: "test_m", password: "hunter2" })
  assert.equal(reply.kind, "success")
  assert.equal(reply.accountId, 2000001)
  assert.equal(reply.servers.length, 1)
  assert.deepEqual(
    { ip: reply.servers[0].ip, port: reply.servers[0].port, name: reply.servers[0].name },
    { ip: "127.0.0.1", port: 6121, name: "Bifrost" },
  )
})

test("the bridge refuses a wrong token", async () => {
  await assert.rejects(open(`ws://${bridge.address}/ws?to=${mock.address}&token=wrong`), /connection refused/)
})

test("the bridge refuses a target that is not on the allowlist", async () => {
  await assert.rejects(open(`ws://${bridge.address}/ws?to=127.0.0.1:9&token=${TOKEN}`), /connection refused/)
})
