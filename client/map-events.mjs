// Turns packets from the rAthena map server (PACKETVER 20220406) into plain events for the game
// state. Layouts follow rAthena's packets_struct.hpp; offsets are noted where they are not obvious.
import { readDestination, readPosition, view } from "./protocol.mjs"

const windows1252 = new TextDecoder("windows-1252")

// Text from the server is raw bytes in the server's code page, not UTF-8.
export function text(bytes, offset = 0, end = bytes.length) {
  const field = bytes.subarray(offset, end)
  const stop = field.indexOf(0)
  return windows1252.decode(stop < 0 ? field : field.subarray(0, stop))
}

// Parameter ids shared by the status packets (SP_* in rAthena).
export const parameter = {
  0: "speed", 1: "baseExp", 2: "jobExp", 5: "hp", 6: "maxHp", 7: "sp", 8: "maxSp", 9: "statusPoints",
  11: "baseLevel", 12: "skillPoints", 13: "str", 14: "agi", 15: "vit", 16: "int", 17: "dex", 18: "luk",
  20: "zeny", 22: "nextBaseExp", 23: "nextJobExp", 24: "weight", 25: "maxWeight", 41: "atk", 42: "atk2",
  43: "matk", 44: "matk2", 45: "def", 46: "def2", 47: "mdef", 48: "mdef2", 49: "hit", 50: "flee", 51: "flee2",
  52: "critical", 53: "aspd", 55: "jobLevel",
}

const bonusStats = { 13: "str", 14: "agi", 15: "vit", 16: "int", 17: "dex", 18: "luk" }
const pointCosts = { 32: "str", 33: "agi", 34: "vit", 35: "int", 36: "dex", 37: "luk" }

function item(data, bytes, start, equip) {
  const base = {
    index: data.getUint16(start, true), id: data.getUint32(start + 2, true), kind: bytes[start + 6],
  }
  if (!equip) {
    return {
      ...base, count: data.getInt16(start + 7, true), equipped: data.getUint32(start + 9, true),
      cards: [0, 1, 2, 3].map(slot => data.getUint32(start + 13 + slot * 4, true)),
      identified: Boolean(bytes[start + 33] & 1),
    }
  }
  return {
    ...base, count: 1, location: data.getUint32(start + 7, true), equipped: data.getUint32(start + 11, true),
    cards: [0, 1, 2, 3].map(slot => data.getUint32(start + 15 + slot * 4, true)),
    refine: bytes[start + 65], identified: Boolean(bytes[start + 67] & 1),
  }
}

const normalItemSize = 34
const equipItemSize = 68
const skillSize = 37

function entity(id, bytes) {
  const data = view(bytes)
  const walking = id === 0x09fd
  const spawn = id === 0x09fe
  const at = (idle, spawnOffset, walk) => (walking ? walk : spawn ? spawnOffset : idle)
  const position = walking
    ? { from: readPosition(bytes, 67), to: readDestination(bytes, 67) }
    : { from: readPosition(bytes, 63), to: readPosition(bytes, 63) }
  const nameOffset = at(84, 83, 90)
  return {
    type: "entity",
    kind: bytes[4],
    id: data.getUint32(5, true),
    speed: data.getUint16(13, true),
    effect: data.getInt32(19, true),
    job: data.getUint16(23, true),
    hair: data.getUint16(25, true),
    weapon: data.getUint32(27, true),
    shield: data.getUint32(31, true),
    headBottom: data.getUint16(35, true),
    headTop: data.getUint16(at(37, 37, 41), true),
    headMid: data.getUint16(at(39, 39, 43), true),
    hairColor: data.getInt16(at(41, 41, 45), true),
    clothesColor: data.getInt16(at(43, 43, 47), true),
    headDirection: data.getInt16(at(45, 45, 49), true),
    robe: data.getUint16(at(47, 47, 51), true),
    sex: bytes[at(62, 62, 66)],
    direction: walking ? undefined : bytes[65] & 15,
    level: data.getInt16(at(69, 68, 75), true),
    maxHp: data.getInt32(at(73, 72, 79), true),
    hp: data.getInt32(at(77, 76, 83), true),
    name: text(bytes, nameOffset, nameOffset + 24),
    walking,
    ...position,
  }
}

export function decodeMapPacket(id, bytes) {
  const data = view(bytes)
  switch (id) {
    case 0x02eb:
      return { type: "accepted", position: readPosition(bytes, 6), xSize: bytes[9], ySize: bytes[10] }
    case 0x0091:
      return { type: "changeMap", map: text(bytes, 2, 18), x: data.getUint16(18, true), y: data.getUint16(20, true) }
    case 0x0087:
      return { type: "selfWalk", position: readDestination(bytes, 6), from: readPosition(bytes, 6) }
    case 0x0086:
      return { type: "walk", id: data.getUint32(2, true), position: readDestination(bytes, 6), from: readPosition(bytes, 6) }
    case 0x0088:
      return { type: "stop", id: data.getUint32(2, true), position: { x: data.getUint16(6, true), y: data.getUint16(8, true) } }
    case 0x09fd:
    case 0x09fe:
    case 0x09ff:
      return entity(id, bytes)
    case 0x0080:
      return { type: "vanish", id: data.getUint32(2, true), reason: bytes[6] }
    case 0x0095:
      return { type: "name", id: data.getUint32(2, true), name: text(bytes, 6, 30) }
    case 0x0195:
    case 0x0a30:
      return { type: "name", id: data.getUint32(2, true), name: text(bytes, 6, 30), party: text(bytes, 30, 54), guild: text(bytes, 54, 78) }
    case 0x0adf:
      return { type: "name", id: data.getUint32(2, true), name: text(bytes, 10, 34), title: text(bytes, 34, 58) }
    case 0x00bd:
      return {
        type: "stats", statusPoints: data.getUint16(2, true),
        str: bytes[4], agi: bytes[6], vit: bytes[8], int: bytes[10], dex: bytes[12], luk: bytes[14],
        costs: { str: bytes[5], agi: bytes[7], vit: bytes[9], int: bytes[11], dex: bytes[13], luk: bytes[15] },
        atk: data.getInt16(16, true), atkBonus: data.getInt16(18, true), matk: data.getInt16(20, true), matkBonus: data.getInt16(22, true),
        def: data.getInt16(24, true), defBonus: data.getInt16(26, true), mdef: data.getInt16(28, true), mdefBonus: data.getInt16(30, true),
        hit: data.getInt16(32, true), flee: data.getInt16(34, true), fleeBonus: data.getInt16(36, true),
        critical: data.getInt16(38, true), aspd: data.getInt16(40, true),
      }
    case 0x00b0:
    case 0x00b1: {
      const key = parameter[data.getUint16(2, true)]
      return key ? { type: "parameter", values: { [key]: data.getInt32(4, true) } } : undefined
    }
    case 0x0acb: {
      const key = parameter[data.getUint16(2, true)]
      return key ? { type: "parameter", values: { [key]: Number(data.getBigInt64(4, true)) } } : undefined
    }
    case 0x0141: {
      const key = bonusStats[data.getUint32(2, true)]
      return key ? { type: "stats", [key]: data.getInt32(6, true), bonus: { [key]: data.getInt32(10, true) } } : undefined
    }
    case 0x00be: {
      const key = pointCosts[data.getUint16(2, true)]
      return key ? { type: "stats", costs: { [key]: bytes[4] } } : undefined
    }
    case 0x00bc: {
      const key = bonusStats[data.getUint16(2, true)]
      return bytes[4] === 1 && key ? { type: "stats", [key]: bytes[5] } : { type: "message", channel: "system", text: "You do not have enough status points." }
    }
    case 0x0b08:
      return { type: "inventoryStart", inventory: bytes[4] }
    case 0x0b0b:
      return { type: "inventoryEnd", inventory: bytes[2] }
    case 0x0b09:
    case 0x0b39: {
      const equip = id === 0x0b39
      const size = equip ? equipItemSize : normalItemSize
      const items = []
      for (let start = 5; start + size <= bytes.length; start += size) items.push(item(data, bytes, start, equip))
      return { type: "inventoryItems", inventory: bytes[4], equip, items }
    }
    case 0x0b41:
      return bytes[33] === 0
        ? {
          type: "itemAdded",
          item: {
            index: data.getUint16(2, true), count: data.getUint16(4, true), id: data.getUint32(6, true), kind: bytes[32],
            equipped: 0, location: data.getUint32(28, true), identified: bytes[10] === 1,
            cards: [0, 1, 2, 3].map(slot => data.getUint32(12 + slot * 4, true)), refine: bytes[68],
          },
        }
        : { type: "message", channel: "system", text: bytes[33] === 2 ? "You cannot carry any more items." : bytes[33] === 4 ? "That item cannot be picked up yet." : "You cannot pick up that item." }
    case 0x01c8:
      return { type: "itemUsed", index: data.getUint16(2, true), id: data.getUint32(4, true), remaining: data.getInt16(12, true), ok: bytes[14] === 1 }
    case 0x00af:
      return { type: "itemRemoved", index: data.getUint16(2, true), count: data.getUint16(4, true) }
    case 0x07fa:
      return { type: "itemRemoved", index: data.getUint16(4, true), count: data.getUint16(6, true) }
    // PACKETVER 20220406: 0999 <index>.W <location>.L <sprite>.W <result>.B and 099a <index>.W <location>.L <result>.B
    case 0x0999:
      return { type: "equipResult", index: data.getUint16(2, true), location: data.getUint32(4, true), ok: bytes[10] === 0 }
    case 0x099a:
      return { type: "unequipResult", index: data.getUint16(2, true), location: data.getUint32(4, true), ok: bytes[8] === 0 }
    case 0x010f: {
      const skills = []
      for (let start = 4; start + skillSize <= bytes.length; start += skillSize) skills.push(skill(data, bytes, start))
      return { type: "skills", replace: true, skills }
    }
    case 0x010e:
      return { type: "skills", replace: false, skills: [{ id: data.getUint16(2, true), level: data.getUint16(4, true), sp: data.getUint16(6, true), range: data.getUint16(8, true), upgradable: bytes[10] === 1 }] }
    case 0x0441:
      return { type: "skillRemoved", id: data.getUint16(2, true) }
    case 0x008d:
      return { type: "chat", id: data.getUint32(4, true), text: text(bytes, 8) }
    case 0x008e:
      return { type: "chat", self: true, text: text(bytes, 4) }
    case 0x009a:
      return { type: "message", channel: "broadcast", text: text(bytes, 4) }
    case 0x01c3:
      return { type: "message", channel: "broadcast", text: text(bytes, 16) }
    case 0x02c1:
      return { type: "message", channel: "system", text: text(bytes, 12) }
    case 0x0291:
      return { type: "clientMessage", id: data.getUint16(2, true) }
    case 0x00b4:
      return { type: "npcSay", id: data.getUint32(4, true), text: text(bytes, 8) }
    case 0x00b5:
      return { type: "npcNext", id: data.getUint32(2, true) }
    case 0x00b6:
      return { type: "npcClose", id: data.getUint32(2, true) }
    case 0x00b7:
      return { type: "npcMenu", id: data.getUint32(4, true), options: text(bytes, 8).split(":").filter(Boolean) }
    case 0x0142:
      return { type: "npcInput", id: data.getUint32(2, true), kind: "number" }
    case 0x01d4:
      return { type: "npcInput", id: data.getUint32(2, true), kind: "text" }
    case 0x01d7:
      return { type: "look", id: data.getUint32(2, true), part: bytes[6], value: data.getUint32(7, true) }
    case 0x00c0:
      return { type: "emote", id: data.getUint32(2, true), emote: bytes[6] }
    case 0x09f8: {
      const quests = []
      let start = 8
      for (let i = 0; i < data.getInt32(4, true) && start + 15 <= bytes.length; i++) {
        const count = data.getUint16(start + 13, true)
        const objectives = []
        // Observed on the live server: four 32-bit ids, the two counters, then a 24 byte monster name.
        for (let j = 0; j < count && start + 15 + (j + 1) * 44 <= bytes.length; j++) {
          const at = start + 15 + j * 44
          objectives.push({ monster: text(bytes, at + 20, at + 44), count: data.getUint16(at + 16, true), max: data.getUint16(at + 18, true) })
        }
        quests.push({ id: data.getUint32(start, true), active: bytes[start + 4] === 1, expires: data.getInt32(start + 9, true), objectives })
        start += 15 + count * 44
      }
      return { type: "quests", replace: true, quests }
    }
    case 0x09f9:
      return { type: "quests", replace: false, quests: [{ id: data.getUint32(2, true), active: bytes[6] === 1, expires: data.getInt32(11, true), objectives: [] }] }
    case 0x02b4:
      return { type: "questRemoved", id: data.getUint32(2, true) }
    case 0x0977:
      return { type: "health", id: data.getUint32(2, true), hp: data.getInt32(6, true), maxHp: data.getInt32(10, true) }
    case 0x0ade:
      return { type: "weight", critical: data.getUint32(2, true) }
    case 0x0acc:
      return { type: "experience", id: data.getUint32(2, true), amount: Number(data.getBigInt64(6, true)), kind: data.getUint16(14, true) }
    default:
      return undefined
  }
}

function skill(data, bytes, start) {
  return {
    id: data.getUint16(start, true), kind: data.getUint32(start + 2, true), level: data.getUint16(start + 6, true),
    sp: data.getUint16(start + 8, true), range: data.getUint16(start + 10, true), name: text(bytes, start + 12, start + 36),
    upgradable: bytes[start + 36] === 1,
  }
}
