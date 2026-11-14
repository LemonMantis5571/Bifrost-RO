// The other half of the login conversation, for tests that stand in for rAthena: read a login request and
// answer with a login success. The client itself never needs these.
const decoder = new TextDecoder()
const encoder = new TextEncoder()

function text(bytes, offset, width) {
  const field = bytes.subarray(offset, offset + width)
  const end = field.indexOf(0)
  return decoder.decode(end < 0 ? field : field.subarray(0, end))
}

// 0x0064: header(2) version(4) name(24) password(24) clientType(1)
export function decodeLoginRequest(bytes) {
  if (bytes.length !== 55 || bytes[0] !== 0x64 || bytes[1] !== 0x00) throw new Error("This is not a login request.")
  return { name: text(bytes, 6, 24), password: text(bytes, 30, 24) }
}

// 0x0ac4 with one character server, with fixed ids and token so that replies are the same every time.
export function encodeLoginSuccess(accountId, ip, port, serverName) {
  const bytes = new Uint8Array(64 + 160)
  const view = new DataView(bytes.buffer)
  view.setUint16(0, 0x0ac4, true)
  view.setUint16(2, bytes.length, true)
  view.setUint32(4, 0x11111111, true)
  view.setUint32(8, accountId, true)
  view.setUint32(12, 0x22222222, true)
  bytes[46] = 1
  bytes.fill(7, 47, 64)
  bytes.set(ip, 64)
  view.setUint16(68, port, true)
  bytes.set(encoder.encode(serverName), 70)
  return bytes
}
