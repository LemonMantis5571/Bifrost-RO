import { mapPacketLengths } from "./map-packets.mjs"

const variable = -1
export const lengths = {
  login: new Map([[0x0ac4, variable], [0x0081, 3], [0x083e, 26], [0x006a, 23]]),
  char: new Map([
    [0x006b, variable], [0x006c, 3], [0x006e, 3], [0x0081, 3], [0x020d, variable],
    [0x082d, variable], [0x0840, variable], [0x08b9, 12], [0x09a0, 6], [0x0ac5, 156],
    [0x0b18, 4], [0x0b6f, 177], [0x0b72, variable],
  ]),
  map: mapPacketLengths,
}

export function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export class PacketStream {
  #pending = new Uint8Array()
  #account
  #table

  constructor(table, account) {
    this.#table = table
    this.#account = account
  }

  *push(chunk) {
    const bytes = new Uint8Array(this.#pending.length + chunk.length)
    bytes.set(this.#pending)
    bytes.set(chunk, this.#pending.length)
    this.#pending = new Uint8Array()
    const data = view(bytes)
    let offset = 0
    if (this.#account !== undefined) {
      if (bytes.length < 4) {
        this.#pending = bytes
        return
      }
      if (data.getUint32(0, true) !== this.#account) throw new Error("Character server returned a different account ID.")
      this.#account = undefined
      offset = 4
    }
    while (bytes.length - offset >= 2) {
      const id = data.getUint16(offset, true)
      let length = this.#table.get(id)
      if (length === undefined) throw new Error(`Unsupported packet 0x${id.toString(16).padStart(4, "0")}.`)
      if (length === variable) {
        if (bytes.length - offset < 4) break
        length = data.getUint16(offset + 2, true)
        if (length < 4) throw new Error("Invalid packet length.")
      }
      if (bytes.length - offset < length) break
      yield { id, bytes: bytes.subarray(offset, offset + length) }
      offset += length
    }
    this.#pending = bytes.slice(offset)
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
export function stringAt(bytes, offset, width) {
  const field = bytes.subarray(offset, offset + width)
  const end = field.indexOf(0)
  return decoder.decode(end < 0 ? field : field.subarray(0, end))
}

function packet(id, size) {
  const bytes = new Uint8Array(size)
  view(bytes).setUint16(0, id, true)
  return bytes
}

export function characterLogin(account) {
  const bytes = packet(0x0065, 17)
  const data = view(bytes)
  data.setUint32(2, account.accountId, true)
  data.setUint32(6, account.loginId1, true)
  data.setUint32(10, account.loginId2, true)
  bytes[16] = sexCode(account.sex)
  return bytes
}

export function selectCharacter(slot) {
  const bytes = packet(0x0066, 3)
  bytes[2] = slot
  return bytes
}

export function characterKeepalive() { return packet(0x0187, 6) }

export function createCharacter(name, slot, sex) {
  const encoded = encoder.encode(name)
  if (encoded.length < 4 || encoded.length > 23 || name.includes("\0")) {
    throw new Error("Use a character name between 4 and 23 UTF-8 bytes.")
  }
  const bytes = packet(0x0a39, 36)
  bytes.set(encoded, 2)
  bytes[26] = slot
  view(bytes).setUint16(29, 1, true)
  bytes[35] = sexCode(sex)
  return bytes
}

function sexCode(sex) {
  if (sex === "Female") return 0
  if (sex === "Male") return 1
  throw new Error("This account has an unsupported sex value.")
}

const characterSize = 175
export function readCharacters(bytes, offset) {
  if (bytes.length < offset || (bytes.length - offset) % characterSize !== 0) {
    throw new Error("Character list does not match PACKETVER 20220406.")
  }
  const data = view(bytes)
  const characters = []
  for (let start = offset; start < bytes.length; start += characterSize) {
    characters.push({
      id: data.getUint32(start, true),
      name: stringAt(bytes, start + 108, 24),
      slot: bytes[start + 138],
      level: data.getUint16(start + 92, true),
      map: stringAt(bytes, start + 142, 16),
      zeny: data.getInt32(start + 12, true),
      jobLevel: data.getInt32(start + 24, true),
      hp: Number(data.getBigInt64(start + 50, true)),
      maxHp: Number(data.getBigInt64(start + 58, true)),
      sp: Number(data.getBigInt64(start + 66, true)),
      maxSp: Number(data.getBigInt64(start + 74, true)),
      job: data.getUint16(start + 84, true),
      hair: data.getUint16(start + 86, true),
      weapon: data.getUint16(start + 90, true),
      headBottom: data.getUint16(start + 96, true),
      shield: data.getUint16(start + 98, true),
      headTop: data.getUint16(start + 100, true),
      headMid: data.getUint16(start + 102, true),
      hairColor: bytes[start + 139],
      clothesColor: data.getInt16(start + 106, true),
      sex: bytes[start + 174] === 1 ? "Male" : "Female",
    })
  }
  return characters
}

export function readMapServer(bytes) {
  const data = view(bytes)
  return {
    characterId: data.getUint32(2, true),
    map: stringAt(bytes, 6, 16),
    ip: bytes.subarray(22, 26).join("."),
    port: data.getUint16(26, true),
  }
}

export function mapLogin(account, characterId, tick) {
  const bytes = packet(0x0436, 23)
  const data = view(bytes)
  data.setUint32(2, account.accountId, true)
  data.setUint32(6, characterId, true)
  data.setUint32(10, account.loginId1, true)
  data.setUint32(14, tick, true)
  bytes[22] = sexCode(account.sex)
  return bytes
}

export function mapReady() { return packet(0x007d, 2) }

export function mapTick(tick) {
  const bytes = packet(0x0360, 6)
  view(bytes).setUint32(2, tick, true)
  return bytes
}

export function readPosition(bytes, offset) {
  return { x: (bytes[offset] << 2) | (bytes[offset + 1] >> 6), y: ((bytes[offset + 1] & 63) << 4) | (bytes[offset + 2] >> 4) }
}

export function readDestination(bytes, offset) {
  return { x: ((bytes[offset + 2] & 15) << 6) | (bytes[offset + 3] >> 2), y: ((bytes[offset + 3] & 3) << 8) | bytes[offset + 4] }
}

export function walkTo(x, y) {
  if (![x, y].every(value => Number.isInteger(value) && value >= 0 && value <= 1023)) {
    throw new Error("Tile is outside the coordinate range.")
  }
  const bytes = packet(0x035f, 5)
  bytes[2] = x >> 2
  bytes[3] = (x << 6) | (y >> 4)
  bytes[4] = y << 4
  return bytes
}

// Client requests sent to the map server. Packet ids follow rAthena's table for PACKETVER 20220406
// and were each confirmed against a live server (see client/test/rathena.test.mjs).
const latin1 = text => Uint8Array.from(text, character => {
  const code = character.charCodeAt(0)
  return code < 256 ? code : 63
})

export function chatMessage(name, message) {
  const body = latin1(`${name} : ${message}`)
  if (body.length > 200) throw new Error("Chat messages are limited to 200 characters.")
  const bytes = packet(0x00f3, 5 + body.length)
  view(bytes).setUint16(2, bytes.length, true)
  bytes.set(body, 4)
  return bytes
}

function withId(code, id, extra = 0) {
  const bytes = packet(code, 6 + extra)
  view(bytes).setUint32(2, id, true)
  return bytes
}

export const requestName = id => withId(0x088a, id)
export const npcClick = id => { const bytes = withId(0x0090, id, 1); bytes[6] = 1; return bytes }
export const npcNext = id => withId(0x00b9, id)
export const npcClose = id => withId(0x0146, id)
export function npcChoose(id, choice) {
  const bytes = withId(0x00b8, id, 1)
  bytes[6] = choice
  return bytes
}

export function raiseStat(stat) {
  const code = { str: 13, agi: 14, vit: 15, int: 16, dex: 17, luk: 18 }[stat]
  if (!code) throw new Error("Unknown stat.")
  const bytes = packet(0x00bb, 5)
  view(bytes).setUint16(2, code, true)
  bytes[4] = 1
  return bytes
}

export function raiseSkill(skillId) {
  const bytes = packet(0x0112, 4)
  view(bytes).setUint16(2, skillId, true)
  return bytes
}

export function useItem(index, accountId) {
  const bytes = packet(0x0439, 8)
  view(bytes).setUint16(2, index, true)
  view(bytes).setUint32(4, accountId, true)
  return bytes
}

export function equipItem(index, location) {
  const bytes = packet(0x0998, 8)
  view(bytes).setUint16(2, index, true)
  view(bytes).setUint32(4, location, true)
  return bytes
}

export function unequipItem(index) {
  const bytes = packet(0x00ab, 4)
  view(bytes).setUint16(2, index, true)
  return bytes
}

export function npcNumber(id, value) {
  const bytes = packet(0x0143, 10)
  view(bytes).setUint32(2, id, true)
  view(bytes).setInt32(6, value, true)
  return bytes
}

export function npcText(id, value) {
  const body = latin1(value)
  const bytes = packet(0x01d5, 9 + body.length)
  view(bytes).setUint16(2, bytes.length, true)
  view(bytes).setUint32(4, id, true)
  bytes.set(body, 8)
  return bytes
}
