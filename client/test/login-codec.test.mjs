// The login codec is checked against bytes produced elsewhere, so that it cannot only agree with itself:
//   - the requests and the mock reply were produced by Korangar's ragnarok-packets (the Rust codec that this
//     JavaScript replaced) before it was removed;
//   - login-success.bin is a login reply captured from a real rAthena (PACKETVER 20220406).
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { decodeLoginReply, encodeLogin } from "../login-codec.mjs"
import { decodeLoginRequest, encodeLoginSuccess } from "./support/login-packets.mjs"

const fixture = name => new Uint8Array(readFileSync(path.join(import.meta.dirname, "fixtures", name)))
const hex = bytes => Buffer.from(bytes).toString("hex")
const mojibake = text => Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join("")

test("a login request is 55 bytes, byte for byte what Korangar writes", () => {
  assert.equal(hex(encodeLogin("test_m", "secret")),
    "640000000000746573745f6d00000000000000000000000000000000000073656372657400000000000000000000000000000000000000")
  const name = `Zo${String.fromCharCode(0xeb)}_m`
  const password = `p${String.fromCharCode(0xe4)}ssword`
  assert.equal(hex(encodeLogin(name, password)),
    "6400000000005a6fc3ab5f6d00000000000000000000000000000000000070c3a47373776f726400000000000000000000000000000000")
})

test("a login request can be read back, so the test doubles stay honest", () => {
  assert.deepEqual(decodeLoginRequest(encodeLogin("test_m", "hunter2")), { name: "test_m", password: "hunter2" })
})

test("names and passwords of 24 bytes or more are refused instead of cut short", () => {
  assert.equal(encodeLogin("a".repeat(23), "b".repeat(23)).length, 55)
  assert.throws(() => encodeLogin("a".repeat(24), "secret"), /account name is longer than 23 bytes/)
  assert.throws(() => encodeLogin("name", "b".repeat(24)), /password is longer than 23 bytes/)
  assert.throws(() => encodeLogin("é".repeat(12), "secret"), /account name/)
})

test("a login reply captured from rAthena is decoded", () => {
  assert.deepEqual(decodeLoginReply(fixture("login-success.bin")), {
    kind: "success",
    accountId: 2000005,
    loginId1: 4272660658,
    loginId2: 3016001320,
    sex: "Male",
    authToken: "3131373733333635306434666636653600",
    servers: [{ ip: "127.0.0.1", port: 6121, name: "rAthena", users: 0, kind: 0 }],
  })
})

test("the mock login reply used by the tests is byte for byte Korangar's and decodes", () => {
  const reply = encodeLoginSuccess(2000001, Uint8Array.of(127, 0, 0, 1), 6121, "Bifrost")
  assert.equal(hex(reply), hex(fixture("login-success-mock.bin")))
  assert.deepEqual(decodeLoginReply(reply), {
    kind: "success",
    accountId: 2000001,
    loginId1: 0x11111111,
    loginId2: 0x22222222,
    sex: "Male",
    authToken: "07".repeat(17),
    servers: [{ ip: "127.0.0.1", port: 6121, name: "Bifrost", users: 0, kind: 0 }],
  })
})

test("several character servers, in the order they were sent", () => {
  const one = encodeLoginSuccess(5, Uint8Array.of(10, 0, 0, 1), 6121, "First")
  const two = encodeLoginSuccess(5, Uint8Array.of(10, 0, 0, 2), 6122, "Second")
  const reply = new Uint8Array(64 + 320)
  reply.set(one.subarray(0, 224))
  reply.set(two.subarray(64), 224)
  new DataView(reply.buffer).setUint16(2, reply.length, true)
  const { servers } = decodeLoginReply(reply)
  assert.deepEqual(servers.map(server => [server.ip, server.port, server.name]), [["10.0.0.1", 6121, "First"], ["10.0.0.2", 6122, "Second"]])
})

test("server names are read as UTF-8, not as Latin-1", () => {
  const reply = encodeLoginSuccess(5, Uint8Array.of(127, 0, 0, 1), 6121, "Bifröst")
  assert.equal(decodeLoginReply(reply).servers[0].name, "Bifröst")
  assert.notEqual(decodeLoginReply(reply).servers[0].name, mojibake("Bifröst"))
})

test("refusals are decoded with their reason code", () => {
  assert.deepEqual(decodeLoginReply(Uint8Array.of(0x81, 0x00, 0x01)), { kind: "failed", code: 1 })
  const withDate = new Uint8Array(26)
  new DataView(withDate.buffer).setUint16(0, 0x083e, true)
  new DataView(withDate.buffer).setUint32(2, 6, true)
  withDate.set(new TextEncoder().encode("2026-12-31 23:59:59"), 6)
  assert.deepEqual(decodeLoginReply(withDate), { kind: "failed", code: 6, until: "2026-12-31 23:59:59" })
})

test("a packet that is not a login reply is reported, and damaged ones are refused", () => {
  assert.deepEqual(decodeLoginReply(Uint8Array.of(0x34, 0x12, 0, 0)), { kind: "unknown", header: 0x1234 })
  assert.throws(() => decodeLoginReply(Uint8Array.of(1)), /shorter than its 2 byte header/)
  const reply = fixture("login-success.bin")
  assert.throws(() => decodeLoginReply(reply.subarray(0, 40)), /truncated/)
  assert.throws(() => decodeLoginReply(reply.subarray(0, 200)), /unexpected size/)
  const wrongLength = reply.slice()
  new DataView(wrongLength.buffer).setUint16(2, 100, true)
  assert.throws(() => decodeLoginReply(wrongLength), /unexpected size/)
})

test("an ArrayBuffer is accepted as well as a Uint8Array", () => {
  const reply = fixture("login-success.bin")
  assert.equal(decodeLoginReply(reply.buffer.slice(reply.byteOffset, reply.byteOffset + reply.byteLength)).accountId, 2000005)
})
