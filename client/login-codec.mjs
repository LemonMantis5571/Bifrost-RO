// The two login server packets Bifrost needs, in plain JavaScript for the browser and for Node.
//
//   0x0064  client -> server   header(2) version(4) name(24) password(24) clientType(1)          55 bytes
//   0x0ac4  server -> client   header(2) length(2) loginId1(4) accountId(4) loginId2(4) ip(4)
//                              name(24) unknown(2) sex(1) webToken(17), then one 160 byte record
//                              per character server: ip(4) port(2) name(20) users(2) type(2) new(2)
//                              unknown(128)
//
// Text is UTF-8, padded with zeros. The layouts were checked byte for byte against Korangar's
// ragnarok-packets and against a real rAthena (PACKETVER 20220406), see client/test/login-codec.test.mjs.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const requestHeader = 0x0064
const successHeader = 0x0ac4
const failedHeader = 0x0081
const failedWithDateHeader = 0x083e
const successFixedSize = 64
const serverRecordSize = 160

const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function text(bytes, offset, width) {
  const field = bytes.subarray(offset, offset + width)
  const end = field.indexOf(0)
  return decoder.decode(end < 0 ? field : field.subarray(0, end))
}

function put(bytes, offset, value, width, label) {
  const encoded = encoder.encode(value)
  if (encoded.length >= width) throw new Error(`The ${label} is longer than ${width - 1} bytes.`)
  bytes.set(encoded, offset)
}

// The very first packet of a session: sign in to the login server.
export function encodeLogin(name, password) {
  const bytes = new Uint8Array(55)
  view(bytes).setUint16(0, requestHeader, true)
  put(bytes, 6, name, 24, "account name")
  put(bytes, 30, password, 24, "password")
  return bytes
}

// What the login server answered: success with its character servers, a refusal, or something else.
export function decodeLoginReply(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (bytes.length < 2) throw new Error("The packet is shorter than its 2 byte header.")
  const data = view(bytes)
  const header = data.getUint16(0, true)

  if (header === failedHeader && bytes.length >= 3) return { kind: "failed", code: bytes[2] }
  if (header === failedWithDateHeader && bytes.length >= 6) return { kind: "failed", code: data.getUint32(2, true), until: text(bytes, 6, 20) }
  if (header !== successHeader) return { kind: "unknown", header }

  if (bytes.length < successFixedSize) throw new Error("The login reply is truncated.")
  const length = data.getUint16(2, true)
  if (length !== bytes.length || (length - successFixedSize) % serverRecordSize !== 0) {
    throw new Error("The login reply has an unexpected size.")
  }
  const servers = []
  for (let start = successFixedSize; start < length; start += serverRecordSize) {
    servers.push({
      ip: Array.from(bytes.subarray(start, start + 4)).join("."),
      port: data.getUint16(start + 4, true),
      name: text(bytes, start + 6, 20),
      users: data.getUint16(start + 26, true),
      kind: data.getUint16(start + 28, true),
    })
  }
  return {
    kind: "success",
    accountId: data.getUint32(8, true),
    loginId1: data.getUint32(4, true),
    loginId2: data.getUint32(12, true),
    sex: bytes[46] === 1 ? "Male" : bytes[46] === 0 ? "Female" : "Unknown",
    authToken: Array.from(bytes.subarray(47, 64), byte => byte.toString(16).padStart(2, "0")).join(""),
    servers,
  }
}
