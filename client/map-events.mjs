// Turns packets from the rAthena map server (PACKETVER 20220406) into plain events for the game
// state. Layouts follow rAthena's packets_struct.hpp; offsets are noted where they are not obvious.
import { classifyChannelMessage } from "./chat-commands.mjs"
import { readDestination, readPosition, view } from "./protocol.mjs"

const windows1252 = new TextDecoder("windows-1252")

// Text from the server is raw bytes in the server's code page, not UTF-8.
export function text(bytes, offset = 0, end = bytes.length) {
  const field = bytes.subarray(offset, end)
  const stop = field.indexOf(0)
  return windows1252.decode(stop < 0 ? field : field.subarray(0, stop))
}

// rAthena's clif_broadcast puts "blue" in front of a blue announcement and "ssss" in front of a War of
// Emperium one: markers the original client reads and never shows. Without them a broadcast is yellow.
function broadcast(message) {
  if (message.startsWith("blue")) return { type: "message", channel: "broadcast", text: message.slice(4), blue: true }
  if (message.startsWith("ssss")) return { type: "message", channel: "broadcast", text: message.slice(4) }
  return { type: "message", channel: "broadcast", text: message }
}

// Parameter ids shared by the status packets (SP_* in rAthena).
export const parameter = {
  0: "speed", 1: "baseExp", 2: "jobExp", 4: "manner", 5: "hp", 6: "maxHp", 7: "sp", 8: "maxSp", 9: "statusPoints",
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
    // In 0x0b09 (NORMALITEM_INFO), offset +9 is WearState, where rAthena puts the place the item could go
    // (id->equip in clif_item_normal, src/map/clif.cpp), not whether it is worn: the headgears a card fits, and
    // 0x8000 for every arrow. Which arrows are worn comes after the list, in ZC_EQUIP_ARROW (0x013c).
    const wearState = data.getUint32(start + 9, true)
    return {
      ...base, count: data.getInt16(start + 7, true),
      location: base.kind === 10 ? 0x8000 : base.kind === 6 ? wearState : 0,
      equipped: 0,
      cards: [0, 1, 2, 3].map(slot => data.getUint32(start + 13 + slot * 4, true)),
      identified: Boolean(bytes[start + 33] & 1),
      // The Flag byte's second bit is PlaceETCTab: the item sits in the inventory's favorites (pstruct.hpp).
      favorite: Boolean(bytes[start + 33] & 2),
    }
  }
  return {
    ...base, count: 1, location: data.getUint32(start + 7, true), equipped: data.getUint32(start + 11, true),
    cards: [0, 1, 2, 3].map(slot => data.getUint32(start + 15 + slot * 4, true)),
    refine: bytes[start + 65], identified: Boolean(bytes[start + 67] & 1), damaged: Boolean(bytes[start + 67] & 2),
    favorite: Boolean(bytes[start + 67] & 4),
  }
}

// What ZC_NOTIFY_ACT reports besides plain damage (its type byte).
const actionKinds = { pickUp: 1, sit: 2, stand: 3, splash: 5, multiHit: 8, critical: 10, luckyDodge: 11, criticalMultiHit: 13 }

function action(source, target, kind, hit) {
  if (kind === actionKinds.pickUp) return { type: "pickUp", id: source, item: target }
  if (kind === actionKinds.sit || kind === actionKinds.stand) return { type: "posture", id: source, sitting: kind === actionKinds.sit }
  return {
    type: "attack", source, target, ...hit,
    critical: kind === actionKinds.critical || kind === actionKinds.criticalMultiHit, lucky: kind === actionKinds.luckyDodge,
  }
}

// The four "an item is lying here" packets differ in whether they carry the item type and where the count sits.
function groundItem(data, bytes, { typed = false, countFirst = false } = {}) {
  const at = typed ? 12 : 10
  return {
    type: "groundItem", id: data.getUint32(2, true), item: data.getUint32(6, true), identified: bytes[at] === 1,
    x: data.getUint16(at + 1, true), y: data.getUint16(at + 3, true),
    offsetX: bytes[at + (countFirst ? 7 : 5)], offsetY: bytes[at + (countFirst ? 8 : 6)],
    count: data.getUint16(at + (countFirst ? 5 : 7), true),
  }
}

// ZC_BROADCASTING_SPECIAL_ITEM_OBTAIN (0x07fd): a player got an item flagged DropAnnounce, told to everyone
// online (clif_broadcast_obtain_special_item in rAthena's clif.cpp). Bifrost flags every card
// (rathena/card-announce.py). At PACKETVER 20220406 the item id is 4 bytes. The type byte picks the rest:
//   0 (a box):     <len>.W <type>.B <item>.L <nameLen>.B <name>.24B <boxLen>.B <box item>.L       (39 bytes)
//   1 (a monster): <len>.W <type>.B <item>.L <nameLen>.B <name>.24B <sourceLen>.B <monster>.24B  (60 bytes)
//   2 (an NPC):    <len>.W <type>.B <item>.L <nameLen>.B <name>.24B <sourceLen>.B=0              (36 bytes)
// rAthena's length for types 1 and 2 counts one byte past its struct, so the fields are read by their own
// lengths and the tail is ignored.
const announcedSources = ["box", "monster", "npc"]

function itemAnnouncement(data, bytes) {
  const source = announcedSources[bytes[4]]
  if (!source || bytes.length < 11) return undefined
  const nameEnd = Math.min(bytes.length, 10 + bytes[9])
  const event = { type: "itemAnnounce", source, itemId: data.getUint32(5, true), name: text(bytes, 10, nameEnd) }
  const sourceLength = bytes[nameEnd] ?? 0
  const sourceAt = nameEnd + 1
  if (source === "box" && sourceLength >= 4 && sourceAt + 4 <= bytes.length) event.box = data.getUint32(sourceAt, true)
  if (source === "monster" && sourceLength > 0) event.monster = text(bytes, sourceAt, Math.min(bytes.length, sourceAt + sourceLength))
  return event
}

const normalItemSize = 34
const equipItemSize = 68
const skillSize = 37

// A homunculus's or a mercenary's skills (ZC_HOSKILLINFO_LIST, ZC_MER_SKILLINFO_LIST): 37 bytes a skill.
function skillList(bytes, data) {
  const skills = []
  for (let at = 4; at + skillSize <= bytes.length; at += skillSize) {
    skills.push({
      id: data.getUint16(at, true),
      kind: data.getUint16(at + 2, true),
      level: data.getUint16(at + 6, true),
      sp: data.getUint16(at + 8, true),
      range: data.getUint16(at + 10, true),
      name: text(bytes, at + 12, at + 36),
      upgradable: bytes[at + 36] === 1,
    })
  }
  return skills
}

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
    // rAthena clif.cpp sets GID to the character id in idle, walking and spawn packets.
    ...(bytes[4] === 0 ? { characterId: data.getUint32(9, true) } : {}),
    speed: data.getUint16(13, true),
    opt1: data.getInt16(15, true),
    opt2: data.getInt16(17, true),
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
    // Only the "already standing there" packet says whether the unit is lying dead (1) or sitting (2).
    dead: id === 0x09ff && bytes[68] === 1,
    sitting: id === 0x09ff && bytes[68] === 2,
    // A player's guild and the version of its emblem (GUID and GEmblemVer of ZC_SET_UNIT_IDLE).
    guildId: data.getUint32(at(49, 49, 53), true),
    emblem: data.getInt16(at(53, 53, 57), true),
    level: data.getInt16(at(69, 68, 75), true),
    maxHp: data.getInt32(at(73, 72, 79), true),
    hp: data.getInt32(at(77, 76, 83), true),
    name: text(bytes, nameOffset, nameOffset + 24),
    walking,
    // Only the spawn packet says that the unit has just come to this spot (rAthena's clif_spawn): by a warp, a
    // teleport or signing in. One that walks into sight, or stood there already, comes in the other two.
    appeared: spawn,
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
    // ZC_UPDATE_MAPINFO (clif_changemapcell in rAthena's clif.cpp): the server changed what a cell is while the map
    // runs. <x>.W <y>.W <type>.W <map name>.16B, the type being a .gat cell type (map_cell2gat in map.cpp).
    case 0x0192:
      return {
        type: "cellChange", x: data.getInt16(2, true), y: data.getInt16(4, true), cellType: data.getInt16(6, true),
        map: text(bytes, 8, 24),
      }
    case 0x0087:
      return { type: "selfWalk", position: readDestination(bytes, 6), from: readPosition(bytes, 6) }
    case 0x0086:
      return { type: "walk", id: data.getUint32(2, true), position: readDestination(bytes, 6), from: readPosition(bytes, 6) }
    case 0x0088:
      return { type: "stop", id: data.getUint32(2, true), position: { x: data.getUint16(6, true), y: data.getUint16(8, true) } }
    // ZC_HIGHJUMP (0x01ff: High Jump / Back Slide) and ZC_FASTMOVE (0x08d2: Body Relocation / Snap)
    case 0x01ff:
      return { type: "jump", id: data.getUint32(2, true), position: { x: data.getInt16(6, true), y: data.getInt16(8, true) } }
    case 0x08d2:
      return { type: "fastMove", id: data.getUint32(2, true), position: { x: data.getInt16(6, true), y: data.getInt16(8, true) } }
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
      // ZC_ACK_REQNAMEALL2: <id>.L <name>.24B <party>.24B <guild>.24B <position in the guild>.24B <title>.L
      return { type: "name", id: data.getUint32(2, true), name: text(bytes, 6, 30), party: text(bytes, 30, 54), guild: text(bytes, 54, 78), position: text(bytes, 78, 102) }
    case 0x0adf:
      return { type: "name", id: data.getUint32(2, true), name: text(bytes, 10, 34), title: text(bytes, 34, 58) }
    case 0x00bd:
      return {
        type: "stats", statusPoints: data.getUint16(2, true),
        str: bytes[4], agi: bytes[6], vit: bytes[8], int: bytes[10], dex: bytes[12], luk: bytes[14],
        costs: { str: bytes[5], agi: bytes[7], vit: bytes[9], int: bytes[11], dex: bytes[13], luk: bytes[15] },
        atk: data.getInt16(16, true), atk2: data.getInt16(18, true), matk: data.getInt16(20, true), matk2: data.getInt16(22, true),
        def: data.getInt16(24, true), def2: data.getInt16(26, true), mdef: data.getInt16(28, true), mdef2: data.getInt16(30, true),
        hit: data.getInt16(32, true), flee: data.getInt16(34, true), flee2: data.getInt16(36, true),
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
    // Item lists: `inventory` says whose list it is (0 the character's own bag, 1 the cart, 2 a storage,
    // 3 the guild's storage). A storage also gives its name.
    case 0x0b08:
      return { type: "inventoryStart", inventory: bytes[4], name: text(bytes, 5) }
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
            equipped: 0, location: data.getUint32(28, true), identified: bytes[10] === 1, damaged: bytes[11] === 1,
            cards: [0, 1, 2, 3].map(slot => data.getUint32(12 + slot * 4, true)), refine: bytes[68],
            favorite: bytes[65] === 1,
          },
        }
        : { type: "message", channel: "system", text: bytes[33] === 2 ? "You cannot carry any more items." : bytes[33] === 4 ? "That item cannot be picked up yet." : "You cannot pick up that item." }
    case 0x01c8:
      // Sent to everyone nearby when it worked, so `user` says whose inventory `index` and `remaining` mean.
      return { type: "itemUsed", index: data.getUint16(2, true), id: data.getUint32(4, true), user: data.getUint32(8, true), remaining: data.getInt16(12, true), ok: bytes[14] === 1 }
    case 0x00af:
      return { type: "itemRemoved", index: data.getUint16(2, true), count: data.getUint16(4, true) }
    case 0x07fa:
      return { type: "itemRemoved", index: data.getUint16(4, true), count: data.getUint16(6, true) }
    // PACKETVER 20220406: 0999 <index>.W <location>.L <sprite>.W <result>.B and 099a <index>.W <location>.L <result>.B
    case 0x0999:
      return { type: "equipResult", index: data.getUint16(2, true), location: data.getUint32(4, true), ok: bytes[10] === 0 }
    case 0x099a:
      return { type: "unequipResult", index: data.getUint16(2, true), location: data.getUint32(4, true), ok: bytes[8] === 0 }
    case 0x013c:
      return { type: "ammoEquipped", index: data.getUint16(2, true) }
    // ZC_MONSTER_INFO (0x018c, 29B): Wizard Sense / Estimation popup.
    case 0x018c:
      return {
        type: "monsterInfo",
        job: data.getInt16(2, true),
        level: data.getInt16(4, true),
        size: data.getInt16(6, true),
        hp: data.getInt32(8, true),
        def: data.getInt16(12, true),
        race: data.getInt16(14, true),
        mdef: data.getInt16(16, true),
        element: data.getInt16(18, true),
        table: {
          water: bytes[20], earth: bytes[21], fire: bytes[22], wind: bytes[23],
          poison: bytes[24], holy: bytes[25], dark: bytes[26], ghost: bytes[27], undead: bytes[28],
        },
      }
    // ZC_MAKABLEITEMLIST (0x018d, variable): Blacksmith forging & Alchemist pharmacy recipes (16B each at PACKETVER >= 20181121).
    case 0x018d: {
      const items = []
      for (let at = 4; at + 16 <= bytes.length; at += 16) {
        const itemId = data.getUint32(at, true)
        if (itemId) {
          items.push({
            itemId,
            materials: [data.getUint32(at + 4, true), data.getUint32(at + 8, true), data.getUint32(at + 12, true)],
          })
        }
      }
      return { type: "makableItems", items }
    }
    // ZC_MAKINGITEM_LIST (0x025a, variable): the dishes a cooking kit can make now (clif_cooking_list): its kind (1 for
    // cooking), then 4-byte item ids.
    case 0x025a: {
      const items = []
      for (let at = 6; at + 4 <= bytes.length; at += 4) items.push(data.getUint32(at, true))
      return { type: "cookingList", kind: data.getUint16(4, true), items }
    }
    // rAthena src/map/skill.cpp calls clif_produceeffect with separate pairs for forging,
    // Pharmacy, cooking and mixing. Each pair has an even success and an odd failure.
    case 0x018f:
      return { type: "makingResult", ok: [0, 2, 4, 6].includes(data.getInt16(2, true)), itemId: data.getUint32(4, true) }
    // Whether others may inspect this character's equipment: ZC_CONFIG_NOTIFY (0x02da, 3B) reminds of it on every map
    // (clif_equipcheckbox), ZC_CONFIG (0x02d9, 10B) answers a change of it. Its other settings (the kind in bytes 2 to 5)
    // are calls, feeding and costumes, which the client does not change.
    case 0x02da:
      return { type: "showEquip", open: bytes[2] === 1, changed: false }
    case 0x02d9:
      if (data.getUint32(2, true) === 0) return { type: "showEquip", open: data.getUint32(6, true) !== 0, changed: true }
      break
    // ZC_EQUIPWIN_MICROSCOPE_V7 (0x0b37, variable): another player's worn equipment (47B header + 68B items).
    case 0x0b37: {
      const items = []
      for (let start = 47; start + equipItemSize <= bytes.length; start += equipItemSize) {
        items.push(item(data, bytes, start, true))
      }
      return {
        type: "inspectEquip",
        name: text(bytes, 4, 28),
        job: data.getInt16(28, true),
        head: data.getInt16(30, true),
        sex: bytes[46],
        items,
      }
    }
    case 0x01ad: {
      const items = []
      for (let at = 4; at + 4 <= bytes.length; at += 4) items.push(data.getUint32(at, true))
      return { type: "arrowMaterials", items }
    }
    // ZC_ITEMIDENTIFY_LIST: <length>.W <index>.W*
    case 0x0177: {
      const indices = []
      for (let at = 4; at + 2 <= bytes.length; at += 2) indices.push(data.getUint16(at, true))
      return { type: "identifyList", indices }
    }
    // ZC_ACK_ITEMIDENTIFY: <index>.W <result>.B (0 = ok)
    case 0x0179:
      return { type: "itemIdentified", index: data.getUint16(2, true), ok: bytes[4] === 0 }
    // ZC_ITEMCOMPOSITION_LIST: <length>.W <equip index>.W*
    case 0x017b: {
      const indices = []
      for (let at = 4; at + 2 <= bytes.length; at += 2) indices.push(data.getUint16(at, true))
      return { type: "cardTargets", indices }
    }
    // ZC_ACK_ITEMCOMPOSITION: <equip index>.W <card index>.W <result>.B (0 = ok, 1 = failed)
    case 0x017d:
      return { type: "cardCompounded", equipIndex: data.getUint16(2, true), cardIndex: data.getUint16(4, true), ok: bytes[6] === 0 }
    // ZC_WARPLIST (0x011c: 4 fixed 16-byte map names) and ZC_WARPLIST2 (0x0abe: variable length)
    case 0x011c: {
      const maps = []
      for (let at = 4; at + 16 <= bytes.length; at += 16) {
        const name = text(bytes, at, at + 16)
        if (name) maps.push(name)
      }
      return { type: "warpList", skill: data.getUint16(2, true), maps }
    }
    case 0x0abe: {
      const maps = []
      for (let at = 6; at + 16 <= bytes.length; at += 16) {
        const name = text(bytes, at, at + 16)
        if (name) maps.push(name)
      }
      return { type: "warpList", skill: data.getUint16(4, true), maps }
    }
    // ZC_ACK_REMEMBER_WARPPOINT: 0 = saved, 1 = too close / blocked, 2 = map forbids memo
    case 0x011e:
      return { type: "memoResult", result: bytes[2] }
    // ZC_SKILL_POSTDELAY: <skill>.W <duration ms>.L
    case 0x043d:
      return { type: "skillCooldown", skill: data.getUint16(2, true), duration: data.getUint32(4, true) }
    case 0x013b:
      return { type: "actionFailure", reason: data.getUint16(2, true) }
    case 0x01b9:
      return { type: "castCancel", id: data.getUint32(2, true) }
    case 0x010f: {
      const skills = []
      for (let start = 4; start + skillSize <= bytes.length; start += skillSize) skills.push(skill(data, bytes, start))
      return { type: "skills", replace: true, skills }
    }
    case 0x010e:
      return { type: "skills", replace: false, skills: [{ id: data.getUint16(2, true), level: data.getUint16(4, true), sp: data.getUint16(6, true), range: data.getInt16(8, true), upgradable: bytes[10] === 1 }] }
    case 0x0111:
      return { type: "skills", replace: false, skills: [skill(data, bytes, 2)] }
    // ZC_AUTORUN_SKILL: one-shot skill granted by a Delayconsume item (Butterfly Wing, Fly Wing, Magnifier, scrolls).
    case 0x0147:
      return { type: "itemSkill", skill: skill(data, bytes, 2) }
    case 0x07e1:
      return {
        type: "skills", replace: false, skills: [{
          id: data.getUint16(2, true), kind: data.getUint32(4, true), level: data.getUint16(8, true), sp: data.getUint16(10, true),
          range: data.getInt16(12, true), upgradable: bytes[14] === 1,
        }],
      }
    case 0x0441:
      return { type: "skillRemoved", id: data.getUint16(2, true) }
    case 0x008d:
      return { type: "chat", id: data.getUint32(4, true), text: text(bytes, 8) }
    case 0x008e:
      return { type: "chat", self: true, text: text(bytes, 4) }
    case 0x009a:
      return broadcast(text(bytes, 4))
    case 0x01c3:
      return { type: "message", channel: "broadcast", text: text(bytes, 16) }
    case 0x07fd:
      return itemAnnouncement(data, bytes)
    case 0x02c1: {
      const msg = text(bytes, 12)
      return { type: "message", channel: classifyChannelMessage(msg), text: msg }
    }
    case 0x0291:
    case 0x09cd:
      return { type: "clientMessage", id: data.getUint16(2, true) }
    case 0x07e2:
      return { type: "clientMessage", id: data.getUint16(2, true), value: data.getInt32(4, true) }
    case 0x07e6:
      return { type: "clientMessage", id: data.getUint32(4, true), skill: data.getUint16(2, true) }
    case 0x09da: {
      // ZC_ACK_GUILDSTORAGE_LOG (PACKETVER >= 20181121): 93 bytes per entry.
      const result = data.getUint16(4, true)
      const entries = []
      for (let at = 8; at + 93 <= bytes.length; at += 93) {
        entries.push({
          id: data.getUint32(at, true),
          itemId: data.getUint32(at + 4, true),
          amount: data.getInt32(at + 8, true),
          action: bytes[at + 12] ? "put" : "take",
          refine: data.getInt32(at + 13, true),
          identified: bytes[at + 25] !== 0,
          name: text(bytes, at + 44, at + 68),
          time: text(bytes, at + 68, at + 92),
        })
      }
      return { type: "guildStorageLog", result, entries }
    }
    // PACKETVER 20220406 uses QTYPE_QUEST=0, QTYPE_QUEST2=1 and QTYPE_NONE=9999 (script.hpp).
    case 0x0446:
      return { type: "questMarker", id: data.getUint32(2, true), x: data.getUint16(6, true), y: data.getUint16(8, true), effect: data.getUint16(10, true), color: data.getUint16(12, true) }
    case 0x00b4:
      return { type: "npcSay", id: data.getUint32(4, true), text: text(bytes, 8) }
    case 0x00b5:
      return { type: "npcNext", id: data.getUint32(2, true) }
    case 0x00b6:
      return { type: "npcClose", id: data.getUint32(2, true) }
    case 0x00b7:
      return { type: "npcMenu", id: data.getUint32(4, true), options: text(bytes, 8).split(":") }
    case 0x0142:
      return { type: "npcInput", id: data.getUint32(2, true), kind: "number" }
    case 0x01d4:
      return { type: "npcInput", id: data.getUint32(2, true), kind: "text" }
    case 0x01b3:
      return { type: "cutin", name: text(bytes, 2, 66), position: bytes[66] }
    case 0x01d0:
      return { type: "spirits", id: data.getUint32(2, true), count: data.getUint16(6, true), kind: "spirit" }
    case 0x01e1:
      return { type: "spirits", id: data.getUint32(2, true), count: data.getUint16(6, true), kind: "coin" }
    case 0x08cf:
      return { type: "spirits", id: data.getUint32(2, true), count: data.getUint16(6, true), kind: "charm", element: data.getUint16(8, true) }
    case 0x01f3:
      return { type: "specialEffect", id: data.getUint32(2, true), effect: data.getUint32(6, true) }
    case 0x0119:
      return { type: "stateChange", id: data.getUint32(2, true), opt1: data.getInt16(6, true), opt2: data.getInt16(8, true), option: data.getInt16(10, true) }
    case 0x0229:
      return { type: "stateChange", id: data.getUint32(2, true), opt1: data.getInt16(6, true), opt2: data.getInt16(8, true), option: data.getInt32(10, true) }
    case 0x01d7:
      // Part 2 (weapon) carries the shield's view in the second value.
      return { type: "look", id: data.getUint32(2, true), part: bytes[6], value: data.getUint32(7, true), value2: data.getUint32(11, true) }
    case 0x00c0:
      return { type: "emote", id: data.getUint32(2, true), emote: bytes[6] }
    // ZC_ALL_QUEST_LIST3 (clif_quest_send_list): { <quest>.L <active>.B <time left>.L <ends at>.L <hunts>.W
    // { <hunt id>.L <mob type>.L <mob>.L <min level>.W <max level>.W <killed>.W <total>.W <name>.24B }* }*
    case 0x09f8: {
      const quests = []
      let start = 8
      for (let i = 0; i < data.getInt32(4, true) && start + 15 <= bytes.length; i++) {
        const count = data.getUint16(start + 13, true)
        const objectives = []
        for (let j = 0; j < count && start + 15 + (j + 1) * 44 <= bytes.length; j++) {
          const at = start + 15 + j * 44
          objectives.push({
            hunt: data.getUint32(at, true), mob: data.getUint32(at + 8, true), monster: text(bytes, at + 20, at + 44),
            count: data.getUint16(at + 16, true), max: data.getUint16(at + 18, true),
          })
        }
        quests.push({ id: data.getUint32(start, true), active: bytes[start + 4] === 1, expires: data.getUint32(start + 9, true), objectives })
        start += 15 + count * 44
      }
      return { type: "quests", replace: true, quests }
    }
    // ZC_ADD_QUEST_EX (clif_quest_add): <quest>.L <active>.B ... <ends at>.L (at 11) <hunts>.W, then three
    // { <hunt id>.L <mob type>.L <mob>.L <min level>.W <max level>.W <killed>.W <name>.24B }. The totals come
    // in the ZC_HUNTING_QUEST_INFO that follows it.
    case 0x09f9: {
      const objectives = []
      for (let j = 0; j < data.getUint16(15, true) && 17 + (j + 1) * 42 <= bytes.length; j++) {
        const at = 17 + j * 42
        objectives.push({ hunt: data.getUint32(at, true), mob: data.getUint32(at + 8, true), monster: text(bytes, at + 18, at + 42), count: data.getUint16(at + 16, true), max: 0 })
      }
      return { type: "quests", replace: false, added: true, quests: [{ id: data.getUint32(2, true), active: bytes[6] === 1, expires: data.getUint32(11, true), objectives }] }
    }
    // ZC_HUNTING_QUEST_INFO: { <hunt id>.L <mob>.L <total>.W <killed>.W }*
    case 0x08fe: {
      const hunts = []
      for (let at = 4; at + 12 <= bytes.length; at += 12) {
        hunts.push({ hunt: data.getUint32(at, true), max: data.getUint16(at + 8, true), count: data.getUint16(at + 10, true) })
      }
      return { type: "questHunts", hunts }
    }
    // ZC_UPDATE_MISSION_HUNT_EX (clif_quest_update_objective): <hunts>.W { <quest>.L <hunt id>.L <total>.W <killed>.W }*
    case 0x09fa: {
      const hunts = []
      for (let at = 6; at + 12 <= bytes.length; at += 12) {
        hunts.push({ quest: data.getUint32(at, true), hunt: data.getUint32(at + 4, true), max: data.getUint16(at + 8, true), count: data.getUint16(at + 10, true) })
      }
      return { type: "questHunts", hunts }
    }
    // ZC_ACTIVE_QUEST: the answer to CZ_ACTIVE_QUEST, a quest put on hold or taken up again.
    case 0x02b7:
      return { type: "questState", id: data.getUint32(2, true), active: bytes[6] === 1 }
    case 0x02b4:
      return { type: "questRemoved", id: data.getUint32(2, true) }
    case 0x0977:
      return { type: "health", id: data.getUint32(2, true), hp: data.getInt32(6, true), maxHp: data.getInt32(10, true) }
    case 0x0ade:
      return { type: "weight", critical: data.getUint32(2, true) }
    case 0x08c8:
      return action(data.getUint32(2, true), data.getUint32(6, true), bytes[29], {
        attackMotion: data.getInt32(14, true), damageMotion: data.getInt32(18, true),
        damage: data.getInt32(22, true) + Math.max(0, data.getInt32(30, true)), hits: data.getUint16(27, true),
      })
    case 0x008a:
      return action(data.getUint32(2, true), data.getUint32(6, true), bytes[26], {
        attackMotion: data.getInt32(14, true), damageMotion: data.getInt32(18, true),
        damage: data.getInt16(22, true) + Math.max(0, data.getInt16(27, true)), hits: data.getUint16(24, true),
      })
    case 0x01de:
      return {
        type: "attack", skill: data.getUint16(2, true), source: data.getUint32(4, true), target: data.getUint32(8, true),
        attackMotion: data.getInt32(16, true), damageMotion: data.getInt32(20, true), damage: data.getInt32(24, true),
        hits: data.getUint16(30, true), critical: false, lucky: false,
        ...(bytes[32] === actionKinds.splash ? { splash: true } : {}),
      }
    case 0x09cb:
      return {
        type: "skillEffect", skill: data.getUint16(2, true), amount: data.getInt32(4, true),
        target: data.getUint32(8, true), source: data.getUint32(12, true), ok: bytes[16] !== 0,
      }
    case 0x0b1a:
    case 0x07fb:
      return {
        type: "cast", source: data.getUint32(2, true), target: data.getUint32(6, true),
        x: data.getUint16(10, true), y: data.getUint16(12, true), skill: data.getUint16(14, true),
        element: data.getUint32(16, true), duration: data.getUint32(20, true),
      }
    case 0x0110:
      return bytes[12] === 0 ? { type: "skillFailed", skill: data.getUint16(2, true), detail: data.getInt32(4, true), cause: bytes[13] } : undefined
    case 0x0a27:
      return { type: "recovery", stat: data.getUint16(2, true) === 7 ? "sp" : "hp", amount: data.getInt32(4, true) }
    case 0x0139:
      return {
        type: "attackOutOfRange", target: data.getUint32(2, true), targetPosition: { x: data.getInt16(6, true), y: data.getInt16(8, true) },
        position: { x: data.getInt16(10, true), y: data.getInt16(12, true) }, range: data.getInt16(14, true),
      }
    case 0x013a:
      return { type: "attackRange", range: data.getUint16(2, true) }
    case 0x0148:
      return { type: "revive", id: data.getUint32(2, true) }
    case 0x0144:
      return {
        type: "minimapMark", id: bytes[18], action: data.getInt32(6, true),
        x: data.getInt32(10, true), y: data.getInt32(14, true), color: data.getUint32(19, true),
      }
    case 0x0293:
      return {
        type: "bossInfo", infoType: bytes[2], x: data.getUint32(3, true), y: data.getUint32(7, true),
        minHour: data.getUint16(11, true), minMinute: data.getUint16(13, true),
        maxHour: data.getUint16(15, true), maxMinute: data.getUint16(17, true),
        name: text(bytes, 19, 70),
      }
    case 0x009c:
      // ZC_CHANGE_DIRECTION: the head's direction (0 straight, 1 right, 2 left) comes before the body's.
      return { type: "turn", id: data.getUint32(2, true), direction: bytes[8] & 7, headDirection: data.getUint16(6, true) }
    case 0x02cb:
      return { type: "instanceQueue", name: text(bytes, 2, 63), queue: data.getInt16(63, true) }
    case 0x02cc:
      return { type: "instanceQueue", queue: data.getInt16(2, true) }
    case 0x02cd:
      return { type: "instanceInfo", name: text(bytes, 2, 63), destroyTime: data.getUint32(63, true), enterTimeout: data.getUint32(67, true) }
    case 0x02ce:
      return { type: "instanceNotify", kind: data.getInt32(2, true), limit: data.getUint32(6, true) }
    case 0x02f0:
      return { type: "progressStart", color: data.getUint32(2, true), duration: data.getUint32(6, true) }
    case 0x02f2:
      return { type: "progressCancel" }
    case 0x010a:
      return { type: "mvpItem", itemId: data.getUint32(2, true) }
    case 0x010b:
      return { type: "mvpExp", exp: data.getUint32(2, true) }
    case 0x010c:
      return { type: "mvp", id: data.getUint32(2, true) }
    case 0x019b: {
      const effect = data.getUint32(6, true)
      if (effect <= 1) return { type: "levelUp", id: data.getUint32(2, true), job: effect === 1 }
      if (effect === 2) return { type: "specialEffect", id: data.getUint32(2, true), effect: 155 }
      if (effect === 3) return { type: "specialEffect", id: data.getUint32(2, true), effect: 154 }
      if (effect === 5 || effect === 6) return { type: "specialEffect", id: data.getUint32(2, true), effect: 300 + effect }
      return undefined
    }
    case 0x0191:
      return { type: "talkieBox", id: data.getUint32(2, true), text: text(bytes, 6) }
    case 0x01cf: {
      const targets = []
      for (let at = 6; at < 26; at += 4) {
        const id = data.getUint32(at, true)
        if (id) targets.push(id)
      }
      return { type: "devotion", id: data.getUint32(2, true), targets, range: data.getUint16(26, true) }
    }
    case 0x009d:
      return groundItem(data, bytes, { countFirst: true })
    case 0x009e:
      return groundItem(data, bytes)
    case 0x084b:
    case 0x0add:
      return groundItem(data, bytes, { typed: true })
    case 0x00a1:
      return { type: "groundItemGone", id: data.getUint32(2, true) }
    // ---- NPC shops ----
    case 0x00c4:
      return { type: "shopChoice", id: data.getUint32(2, true) }
    case 0x0b77: {
      const items = []
      for (let at = 4; at + 19 <= bytes.length; at += 19) {
        items.push({
          id: data.getUint32(at, true), price: data.getUint32(at + 4, true), discount: data.getUint32(at + 8, true),
          kind: bytes[at + 12], location: data.getUint32(at + 15, true),
        })
      }
      return { type: "shopBuy", items }
    }
    case 0x00c7: {
      const items = []
      for (let at = 4; at + 10 <= bytes.length; at += 10) {
        items.push({ index: data.getUint16(at, true), price: data.getUint32(at + 2, true), overcharge: data.getUint32(at + 6, true) })
      }
      return { type: "shopSell", items }
    }
    case 0x00ca:
      return { type: "shopResult", action: "buy", result: bytes[2] }
    case 0x00cb:
      return { type: "shopResult", action: "sell", result: bytes[2] }
    // ---- trading with another player ----
    case 0x01f4:
      return { type: "tradeRequest", name: text(bytes, 2, 26), charId: data.getUint32(26, true), level: data.getUint16(30, true) }
    case 0x01f5:
      return { type: "tradeReply", result: bytes[2], charId: data.getUint32(3, true), level: data.getUint16(7, true) }
    case 0x0b42:
      return {
        type: "tradeItem",
        item: {
          id: data.getUint32(2, true), kind: bytes[6], count: data.getInt32(7, true), identified: bytes[11] === 1,
          cards: [0, 1, 2, 3].map(slot => data.getUint32(13 + slot * 4, true)), location: data.getUint32(54, true), refine: bytes[60],
        },
      }
    case 0x00ea:
      return { type: "tradeItemAck", index: data.getUint16(2, true), result: bytes[4] }
    case 0x00ec:
      return { type: "tradeLocked", self: bytes[2] === 0 }
    case 0x00ee:
      return { type: "tradeCancelled" }
    case 0x00f0:
      return { type: "tradeDone", ok: bytes[2] === 0 }
    // ---- parties ----
    case 0x00fa:
      return { type: "partyCreated", result: data.getInt8(2) }
    case 0x0ae5: {
      const members = []
      for (let at = 28; at + 54 <= bytes.length; at += 54) {
        members.push({
          accountId: data.getUint32(at, true), charId: data.getUint32(at + 4, true), name: text(bytes, at + 8, at + 32),
          map: text(bytes, at + 32, at + 48).replace(/[.]gat$/i, ""), leader: bytes[at + 48] === 0, online: bytes[at + 49] === 0,
          job: data.getInt16(at + 50, true), level: data.getInt16(at + 52, true),
        })
      }
      return { type: "party", name: text(bytes, 4, 28), members }
    }
    case 0x0ae4:
      return {
        type: "partyMember", name: text(bytes, 23, 47),
        member: {
          accountId: data.getUint32(2, true), charId: data.getUint32(6, true), leader: data.getUint32(10, true) === 0,
          job: data.getInt16(14, true), level: data.getInt16(16, true), x: data.getInt16(18, true), y: data.getInt16(20, true),
          online: bytes[22] === 0, name: text(bytes, 47, 71), map: text(bytes, 71, 87).replace(/[.]gat$/i, ""),
        },
      }
    case 0x02c6:
      return { type: "partyInvite", partyId: data.getUint32(2, true), name: text(bytes, 6, 30) }
    case 0x02c5:
      return { type: "partyInviteResult", name: text(bytes, 2, 26), result: data.getInt32(26, true) }
    case 0x0105:
      return { type: "partyLeave", accountId: data.getUint32(2, true), name: text(bytes, 6, 30), result: bytes[30] }
    case 0x0101:
      return { type: "partyOption", expShare: data.getUint32(2, true) }
    case 0x07d8:
      return { type: "partyOption", expShare: data.getUint32(2, true), itemPickup: bytes[6] !== 0, itemShare: bytes[7] !== 0 }
    // ZC_CHANGE_GROUP_MASTER (clif_party_leaderchanged): the old leader, then the new one. The party's list follows it.
    case 0x07fc:
      return { type: "partyLeader", from: data.getUint32(2, true), to: data.getUint32(6, true) }
    // ZC_ITEM_PICKUP_PARTY (clif_party_show_picker): a member on this map got a weapon, an armor or a card, which are
    // the kinds rAthena tells of (show_picker.item_type in conf/battle/party.conf).
    case 0x0b67:
      return {
        type: "partyPickUp", accountId: data.getUint32(2, true),
        item: {
          id: data.getUint32(6, true), identified: bytes[10] === 1, damaged: bytes[11] === 1,
          cards: [0, 1, 2, 3].map(slot => data.getUint32(12 + slot * 4, true)), location: data.getUint16(28, true), kind: bytes[30], refine: bytes[31],
        },
      }
    // ZC_PARTY_CONFIG (0x02c9, clif_partyinvitationstate): whether the character turns down invitations to a party, on
    // entering the game and after every change.
    case 0x02c9:
      return { type: "partyRefuse", refuse: bytes[2] !== 0 }
    case 0x080e:
      return { type: "partyHealth", accountId: data.getUint32(2, true), hp: data.getInt32(6, true), maxHp: data.getInt32(10, true) }
    // ZC_GROUP_ISALIVE (clif_party_dead): a party member fell or stands again. Its health is only sent to members
    // on the same map, this to all of them.
    case 0x0ab2:
      return { type: "partyAlive", accountId: data.getUint32(2, true), dead: bytes[6] !== 0 }
    // ZC_NOTIFY_MEMBERINFO_TO_GROUPM (clif_party_job_and_level): a party member's job or level changed.
    case 0x0abd:
      return { type: "partyJobLevel", accountId: data.getUint32(2, true), job: data.getUint16(6, true), level: data.getUint16(8, true) }
    case 0x0107:
      return { type: "partyPosition", accountId: data.getUint32(2, true), x: data.getInt16(6, true), y: data.getInt16(8, true) }
    case 0x0109:
      return { type: "partyChat", accountId: data.getUint32(4, true), text: text(bytes, 8) }
    // ---- the skill bar, saved on the server ----
    case 0x0b20: {
      const keys = []
      for (let at = 5; at + 7 <= bytes.length; at += 7) {
        keys.push({ skill: bytes[at] === 1, id: data.getUint32(at + 1, true), count: data.getInt16(at + 5, true) })
      }
      return { type: "hotkeys", rotate: bytes[2], tab: data.getUint16(3, true), keys }
    }
    // ---- skills placed on the ground (Fire Wall, Safety Wall, traps, ...) ----
    case 0x011f:
      return {
        type: "skillUnit", id: data.getUint32(2, true), creator: data.getUint32(6, true), x: data.getUint16(10, true), y: data.getUint16(12, true),
        unit: bytes[14], visible: bytes[15] === 1,
      }
    case 0x099f:
    case 0x09ca:
      return {
        type: "skillUnit", id: data.getUint32(4, true), creator: data.getUint32(8, true), x: data.getUint16(12, true), y: data.getUint16(14, true),
        unit: data.getUint32(16, true), range: bytes[20], visible: bytes[21] === 1, level: bytes[22],
      }
    // ZC_SKILL_ENTRY2 (0x01c9, clif_graffiti): <id>.L <creator>.L <x>.W <y>.W <unit>.B <visible>.B <has words>.B <words>.80B
    case 0x01c9:
      return {
        type: "skillUnit", id: data.getUint32(2, true), creator: data.getUint32(6, true), x: data.getUint16(10, true), y: data.getUint16(12, true),
        unit: bytes[14], visible: bytes[15] === 1, text: bytes[16] ? text(bytes, 17) : "",
      }
    case 0x0120:
      return { type: "skillUnitGone", id: data.getUint32(2, true) }
    case 0x0117:
      return {
        type: "groundSkill", skill: data.getUint16(2, true), source: data.getUint32(4, true), level: data.getInt16(8, true),
        x: data.getInt16(10, true), y: data.getInt16(12, true),
      }
    // ---- status effects (the icons under the map) ----
    // ZC_MSG_STATE_CHANGE3: a status begins, with its whole and its remaining time in milliseconds.
    // The server writes 9999 for a status without an end. `value` is the status's first value, which
    // rAthena sends for statuses flagged SendVal1 in status.yml (Push Cart's cart type, for one).
    case 0x0983:
      return {
        type: "statusEffect", status: data.getUint16(2, true), id: data.getUint32(4, true), on: bytes[8] !== 0,
        total: data.getUint32(9, true), remaining: data.getUint32(13, true), value: data.getInt32(17, true),
      }
    // ZC_MSG_STATE_CHANGE2: a status begins/ends with remaining time (no separate total).
    case 0x043f:
      return {
        type: "statusEffect", status: data.getUint16(2, true), id: data.getUint32(4, true), on: bytes[8] !== 0,
        total: data.getUint32(9, true), remaining: data.getUint32(9, true), value: data.getInt32(13, true),
      }
    // ZC_MSG_STATE_CHANGE: a status ends (or begins on a server that sends no times).
    case 0x0196:
      return { type: "statusEffect", status: data.getUint16(2, true), id: data.getUint32(4, true), on: bytes[8] !== 0 }
    // ZC_EFST_SET_ENTER: someone who comes into sight already has this status.
    case 0x0984:
      return {
        type: "statusEffect", id: data.getUint32(2, true), status: data.getUint16(6, true), on: true,
        total: data.getUint32(8, true), remaining: data.getUint32(12, true), value: data.getInt32(16, true),
      }
    // ---- whispers ----
    // ZC_WHISPER: <length>.W <sender id>.L <sender>.24B <is admin>.B <message>
    case 0x09de:
      return { type: "whisper", from: text(bytes, 8, 32), text: text(bytes, 33) }
    // ZC_ACK_WHISPER: 0 delivered, 1 nobody of that name is online, 2 and 3 they do not take whispers.
    case 0x09df:
      return { type: "whisperResult", result: bytes[2] }
    // ---- storage ----
    // ZC_ADD_ITEM_TO_STORE: <index>.W <amount>.L <item>.L <kind>.B <identified>.B <damaged>.B <cards>.4L
    // <options>.25B <refine>.B <grade>.B
    case 0x0b44:
      return {
        type: "storageAdded",
        item: {
          index: data.getUint16(2, true), count: data.getUint32(4, true), id: data.getUint32(8, true), kind: bytes[12],
          identified: bytes[13] === 1, equipped: 0, location: 0, refine: bytes[56],
          cards: [0, 1, 2, 3].map(slot => data.getUint32(15 + slot * 4, true)),
        },
      }
    case 0x00f6:
      return { type: "storageRemoved", index: data.getUint16(2, true), amount: data.getUint32(4, true) }
    case 0x00f2:
      return { type: "storageCount", count: data.getUint16(2, true), max: data.getUint16(4, true) }
    case 0x00f8:
      return { type: "storageClosed" }
    case 0x0acc:
      return { type: "experience", id: data.getUint32(2, true), amount: Number(data.getBigInt64(6, true)), kind: data.getUint16(14, true) }
    // ---- homunculus (PACKETVER 20220406) ----
    // ZC_PROPERTY_HOMUN (0x0ba4, 85B): full homunculus stats & alive/vaporized flags.
    case 0x0ba4: {
      const flags = bytes[26]
      const hp = data.getUint32(49, true)
      return {
        type: "homunInfo",
        name: text(bytes, 2, 26),
        renamed: Boolean(flags & 0x01),
        vaporized: Boolean(flags & 0x02),
        alive: hp > 0 && Boolean(flags & 0x04),
        level: data.getUint16(27, true),
        hunger: data.getUint16(29, true),
        intimacy: data.getUint16(31, true),
        atk: data.getUint16(33, true),
        matk: data.getUint16(35, true),
        hit: data.getUint16(37, true),
        crit: data.getUint16(39, true),
        def: data.getUint16(41, true),
        mdef: data.getUint16(43, true),
        flee: data.getUint16(45, true),
        aspd: data.getUint16(47, true),
        hp,
        maxHp: data.getUint32(53, true),
        sp: data.getUint32(57, true),
        maxSp: data.getUint32(61, true),
        exp: Number(data.getBigUint64(65, true)),
        nextExp: Number(data.getBigUint64(73, true)),
        skillPoints: data.getUint16(81, true),
        attackRange: data.getUint16(83, true),
      }
    }
    // ZC_HO_PAR_CHANGE (0x0ba5, 12B): live homunculus HP/SP/hunger/intimacy updates.
    case 0x0ba5:
      return { type: "homunParam", stat: data.getUint16(2, true), value: Number(data.getBigUint64(4, true)) }
    // ZC_CHANGESTATE_MER (0x0230, 12B): binds the owner's active homunculus entity GID (`type === 0`).
    case 0x0230:
      return { type: "homunState", kind: bytes[2], state: bytes[3], gid: data.getUint32(4, true), value: data.getUint32(8, true) }
    // ZC_HOSKILLINFO_LIST (0x0235, variable): homunculus skill tree (37 bytes per entry).
    case 0x0235:
      return { type: "homunSkills", skills: skillList(bytes, data) }
    // ---- mercenaries (rAthena clif.cpp: clif_mercenary_info, clif_mercenary_updatestatus, clif_mercenary_skillblock) ----
    // ZC_MER_INIT (0x029b, 80B): the player's mercenary. `expires` is the Unix time its contract ends; `faith`
    // is its loyalty and `calls` how many times one of its guild has been hired.
    case 0x029b:
      return {
        type: "mercInfo", gid: data.getUint32(2, true),
        atk: data.getUint16(6, true), matk: data.getUint16(8, true), hit: data.getUint16(10, true), crit: data.getUint16(12, true),
        def: data.getUint16(14, true), mdef: data.getUint16(16, true), flee: data.getUint16(18, true), aspd: data.getUint16(20, true),
        name: text(bytes, 22, 46), level: data.getUint16(46, true),
        hp: data.getUint32(48, true), maxHp: data.getUint32(52, true), sp: data.getUint32(56, true), maxSp: data.getUint32(60, true),
        expires: data.getUint32(64, true), faith: data.getUint16(68, true), calls: data.getUint32(70, true), kills: data.getUint32(74, true),
        attackRange: data.getUint16(78, true),
      }
    // ZC_MER_PAR_CHANGE (0x02a2, 8B): one of its figures, by rAthena's SP_ number.
    case 0x02a2:
      return { type: "mercParam", stat: data.getUint16(2, true), value: data.getUint32(4, true) }
    // ZC_MER_SKILLINFO_LIST (0x029d): its skills, 37 bytes each as the homunculus's.
    case 0x029d:
      return { type: "mercSkills", skills: skillList(bytes, data) }
    // ---- pets (rAthena clif.cpp: clif_catch_process, clif_pet_roulette, clif_send_petstatus, clif_pet_food,
    // clif_send_petdata, clif_sendegg and clif_pet_emotion; layouts from packets_struct.hpp) ----
    // ZC_START_CAPTURE (0x019e): a taming item was used; the next monster clicked is the one to tame.
    case 0x019e:
      return { type: "petCapture" }
    // ZC_TRYCAPTURE_MONSTER (0x01a0): whether the taming worked. The egg itself arrives as an inventory item.
    case 0x01a0:
      return { type: "petCaptured", success: bytes[2] === 1 }
    // ZC_PROPERTY_PET (0x01a2): the player's own pet. Hunger runs 0 to 100 and intimacy 0 to 1000.
    case 0x01a2:
      return {
        type: "petInfo", name: text(bytes, 2, 26), renamed: bytes[26] === 1, level: data.getUint16(27, true),
        hunger: data.getUint16(29, true), intimacy: data.getUint16(31, true), accessory: data.getUint16(33, true),
        job: data.getUint16(35, true),
      }
    // ZC_FEED_PET (0x01a3): the item id is 4 bytes from PACKETVER 20181121; it names the food the pet wanted.
    case 0x01a3:
      return { type: "petFed", success: bytes[2] === 1, itemId: data.getUint32(3, true) }
    case 0x022f:
      return { type: "homunFed", success: bytes[2] === 1, itemId: data.getUint32(3, true) }
    // ZC_CHANGESTATE_PET (0x01a4): 0 = the pet is (re)born and `id` is its unit, 1 = intimacy, 2 = hunger,
    // 3 = accessory, 4 = performance (1 to 3, or 4 for the special one), 5 = hair style, 6 = the egg list closes.
    case 0x01a4:
      return { type: "petState", kind: bytes[2], id: data.getUint32(3, true), value: data.getInt32(7, true) }
    // ZC_PETEGG_LIST (0x01a6): the inventory indexes of the eggs a Pet Incubator can hatch.
    case 0x01a6: {
      const indexes = []
      for (let at = 4; at + 2 <= bytes.length; at += 2) indexes.push(data.getUint16(at, true))
      return { type: "petEggs", indexes }
    }
    // ZC_PET_ACT (0x01aa): a pet's emotion. Values from 100 up name a line of the pet talk table, which the
    // client would say over the pet; those are not shown.
    case 0x01aa: {
      const value = data.getInt32(6, true)
      return value >= 0 && value < 100 ? { type: "emote", id: data.getUint32(2, true), emote: value } : { type: "petTalk", id: data.getUint32(2, true), value }
    }
    // Skills that ask the player to choose (rAthena clif.cpp). ZC_AUTOSPELLLIST (0x0afb from PACKETVER 20181128):
    // the spells a Sage's Auto Spell may take, as 4-byte skill ids (clif_autospell).
    case 0x0afb: {
      const skills = []
      for (let at = 4; at + 4 <= bytes.length; at += 4) skills.push(data.getUint32(at, true))
      return { type: "autoSpellList", skills }
    }
    // ZC_ACK_ITEMREFINING (0x0188): how a refiner's work went, with the item's index and its new refine (clif_refine).
    case 0x0188:
      return { type: "smithResult", ok: data.getUint16(2, true) === 0, index: data.getUint16(4, true), refine: data.getUint16(6, true) }
    // ZC_NOTIFY_WEAPONITEMLIST (0x0221): the weapons Weapon Refine can work on, 23 bytes each: index, 4-byte item
    // id, refine, then the cards (clif_item_refine_list). The index is the client's, sent back as it is.
    case 0x0221: {
      const items = []
      for (let at = 4; at + 23 <= bytes.length; at += 23) {
        items.push({ index: data.getInt16(at, true), id: data.getUint32(at + 2, true), refine: bytes[at + 6] })
      }
      return { type: "refineList", items }
    }
    // ZC_ACK_PVPPOINT (0x0210, clif_PVPInfo): <char>.L <account>.L <won>.L <lost>.L <points>.L, the answer to /pvpinfo.
    case 0x0210:
      return { type: "pvpInfo", won: data.getUint32(10, true), lost: data.getUint32(14, true), points: data.getInt32(18, true) }
    // ZC_COUPLENAME (0x01e6, clif_callpartner): <name>.24B of whoever the one about to use I Miss You is married to. It names
    // no caller; the skill follows it. Empty when there is no husband or wife, or they are not online.
    case 0x01e6:
      return { type: "partnerName", name: text(bytes, 2, 26) }
    // ZC_ACK_ITEMREPAIR (0x01fe, clif_item_repaireffect): <index>.W <result>.B, 0 when Weapon Repair mended the item. The one
    // who mends hears it, and so does the owner.
    case 0x01fe:
      return { type: "itemRepaired", ok: bytes[4] === 0 }
    // ZC_CASH_TIME_COUNTER (0x0298, clif_rental_time): <item>.L <seconds>.L until a rented item goes. The server says it on
    // entering the game, when one is received, and every hour after.
    case 0x0298:
      return { type: "rentalTime", itemId: data.getUint32(2, true), seconds: data.getUint32(6, true) }
    // ZC_CASH_ITEM_DELETE (0x0299, clif_rental_expired): <index>.W <item>.L, just before the item is taken away.
    case 0x0299:
      return { type: "rentalEnded", index: data.getUint16(2, true), itemId: data.getUint32(4, true) }
    // ZC_REPAIRITEMLIST (0x0b65 from PACKETVER 20200916): the broken items Weapon Repair can mend, 24 bytes each:
    // index, 4-byte item id, the cards, refine and grade (clif_item_repair_list). The items may be another
    // player's, and the index is rAthena's own; the reply carries the entry back as it came.
    case 0x0b65: {
      const items = []
      for (let at = 4; at + 24 <= bytes.length; at += 24) {
        items.push({ index: data.getInt16(at, true), id: data.getUint32(at + 2, true), refine: bytes[at + 22] })
      }
      return { type: "repairList", items }
    }
    // ZC_ACK_WEAPONREFINE (0x0223): how Weapon Refine went, with the weapon's 4-byte item id
    // (clif_upgrademessage). skill_weaponrefine sends 0 when it worked and 1 when the weapon broke.
    case 0x0223:
      return { type: "refineResult", result: data.getUint32(2, true), itemId: data.getUint32(6, true) }
    // ZC_STARPLACE (0x0253): Feeling of the Sun, Moon and Stars asks whether this map becomes the place of the
    // Sun (0), the Moon (1) or the Stars (2) (clif_feel_req).
    case 0x0253:
      return { type: "starPlaceAsk", star: bytes[2] }
    // ZC_STARSKILL (0x020e): a Star Gladiator's places and targets, and the Taekwon mission (clif_starskill). The
    // name is a map, a job or a monster; the result says which message it is.
    case 0x020e:
      return { type: "starSkill", name: text(bytes, 2, 26), monster: data.getUint32(26, true), star: bytes[30], result: bytes[31] }
    // ---- manners and mutes (rAthena clif.cpp: clif_manner_message, clif_GM_silence, clif_changemanner) ----
    // ZC_ACK_GIVE_MANNER_POINT (0x014a): <result>.L, 0 a mute given, 3 and 4 chat blocks, 5 a point received
    // (its giver follows in 0x014b).
    case 0x014a:
      return { type: "mannerResult", result: data.getUint32(2, true) }
    // ZC_NOTIFY_MANNER_POINT_GIVEN (0x014b): <muted>.B <by>.24B, who muted the character or lifted the mute.
    case 0x014b:
      return { type: "mannerGiven", muted: bytes[2] === 1, by: text(bytes, 3, 27) }
    // ZC_PAR_CHANGE_USER (0x01ab): <account>.L <parameter>.W <value>.L, another player's manners (SP_MANNER);
    // below 0 they are muted for that many minutes.
    case 0x01ab:
      return { type: "mannerChange", id: data.getUint32(2, true), parameter: data.getInt16(6, true), value: data.getInt32(8, true) }
    // ---- adoption (rAthena clif.cpp: clif_Adopt_request and clif_Adopt_reply) ----
    // ZC_REQ_BABY (0x01f6): <asker's account>.L <partner's account>.L <asker's name>.24B: a married couple asks
    // to adopt the character.
    case 0x01f6:
      return { type: "adoptAsk", account: data.getUint32(2, true), partner: data.getUint32(6, true), name: text(bytes, 10, 34) }
    // ZC_BABYMSG (0x0216): <reason>.L why an adoption could not be asked (pc.hpp e_adopt_responses).
    case 0x0216:
      return { type: "adoptRefused", reason: data.getUint32(2, true) }
    // ---- rankings (rAthena clif.cpp: clif_ranklist, clif_update_rankingpoint and clif_solved_charname) ----
    // ZC_ACK_RANKING2 (0x0af6): <ranking>.W { <char id>.L }*10 { <points>.L }*10 <own points>.L. A place nobody
    // holds has char id 0. The ranking is a number of client/protocol.mjs `rankings`.
    case 0x0af6: {
      const ranks = []
      for (let n = 0; n < 10; n++) {
        const charId = data.getUint32(4 + 4 * n, true)
        if (charId) ranks.push({ charId, points: data.getUint32(44 + 4 * n, true) })
      }
      return { type: "ranking", ranking: data.getUint16(2, true), ranks, own: data.getUint32(84, true) }
    }
    // ZC_UPDATE_RANKING_POINT (0x097e): <ranking>.W <points gained>.L <total>.L.
    case 0x097e:
      return { type: "rankingPoints", ranking: data.getUint16(2, true), points: data.getUint32(4, true), total: data.getUint32(8, true) }
    // ZC_ACK_REQNAME_BYGID (0x0af7): <flag>.W <char id>.L <name>.24B, the answer to CZ_REQNAME_BYGID2.
    case 0x0af7:
      return { type: "characterName", charId: data.getUint32(4, true), name: text(bytes, 8, 32) }
    // ZC_SOUND (0x01d3): <file>.24B <act>.B <term>.L <unit>.L. A script's soundeffect: act 0 plays the file
    // once from the unit (an NPC, mostly); rAthena notes that 1 (repeat) and 2 (stop) do nothing in the
    // original client.
    case 0x01d3:
      return { type: "soundEffect", file: text(bytes, 2, 26), act: bytes[26], id: data.getUint32(31, true) }
    // ZC_NOTIFY_MAPINFO (0x0189, clif_skill_teleportmessage): <type>.W. Why a teleport, a memo, a skill or an
    // item was refused on this map (e_notify_mapinfo_result: 0 teleport, 1 memo, 2 skill, 3 item).
    // ZC_INVENTORY_TAB (0x0908, clif_favorite_item): <index>.W <favorite>.B. An item moved to or from the
    // inventory's favorites; rAthena writes 0 for a favorite and 1 for the normal tab.
    case 0x0908:
      return { type: "favoriteItem", index: data.getUint16(2, true), favorite: bytes[4] === 0 }
    case 0x0189:
      return { type: "mapRefused", reason: data.getUint16(2, true) }
    // ZC_EQUIPITEM_DAMAGED (0x02bb, clif_item_damaged): <equip location>.W <account id>.L. A worn piece broke.
    case 0x02bb:
      return { type: "equipDamaged", location: data.getUint16(2, true), id: data.getUint32(4, true) }
    // ZC_COMBODELAY (0x01d2, clif_combo_delay): <account id>.L <delay>.L. A combo skill landed and the next
    // one in the chain may follow within the delay (skill_combo in skill.cpp starts SC_COMBO with it).
    case 0x01d2:
      return { type: "comboDelay", id: data.getUint32(2, true), delay: data.getUint32(6, true) }
    // ZC_BLADESTOP (0x01d1, clif_bladestop): <source>.L <target>.L <active>.L. Root (Blade Stop) holds both.
    case 0x01d1:
      return { type: "bladeStop", source: data.getUint32(2, true), target: data.getUint32(6, true), active: data.getUint32(10, true) !== 0 }
    // ZC_CONGRATULATION (0x01ea, clif_wedding_effect): <id>.L. The wedding's celebration over a character.
    case 0x01ea:
      return { type: "wedding", id: data.getUint32(2, true) }
    // ZC_DIVORCE (0x0205, clif_divorced): <partner name>.24B.
    case 0x0205:
      return { type: "divorced", name: text(bytes, 2, 26) }
    // ZC_NPCSPRITE_CHANGE (0x01b0, clif_class_change): <id>.L <type>.B <class>.L. A monster or NPC takes another
    // look (a script's setnpcdisplay, a monster's metamorphosis); the type byte is unused.
    case 0x01b0:
      return { type: "spriteChange", id: data.getUint32(2, true), job: data.getUint32(7, true) }
    // ZC_NPC_SHOWEFST_UPDATE (0x028a, clif_changeoption2): <id>.L <option>.L <level>.L <opt3>.L. A monster's or
    // NPC's option (hidden, cloaked and the rest) changed.
    case 0x028a:
      return { type: "optionChange", id: data.getUint32(2, true), option: data.getInt32(6, true) }
    // ZC_SKILLMSG (0x0215, clif_gospel_info): <message>.L. Gospel's blessing or curse, or Full Strip failing.
    case 0x0215:
      return { type: "skillMessage", message: data.getUint32(2, true) }
    // ZC_THROW_MVPITEM (0x010d, clif_mvp_noitem): the MVP reward fell to the ground, the MVP being overweight.
    case 0x010d:
      return { type: "mvpNoItem" }
    // ZC_NOTIFY_RANKING (0x019a, clif_pvpset): <id>.L <rank>.L <total>.L. A character's place on a PvP map;
    // a rank of 0xffffffff is a hidden character, shown as "--".
    case 0x019a:
      return { type: "pvpRank", id: data.getUint32(2, true), rank: data.getUint32(6, true), total: data.getUint32(10, true) }
    // ZC_MAPPROPERTY_R2 (0x099b, clif_map_property): <property>.W <flags>.L, on arriving and whenever the map's
    // rules change under the player's feet (GvgOn and GvgOff at the start and end of a War of Emperium).
    case 0x099b:
      return { type: "mapProperty", property: data.getUint16(2, true), flags: data.getUint32(4, true) }
    // Battlegrounds (rAthena clif.cpp). ZC_BATTLEFIELD_NOTIFY_CAMPINFO (0x02dd): which battleground team (its
    // bg_id) a character nearby fights for; 0 when it left the battleground.
    case 0x02dd:
      return { type: "camp", id: data.getUint32(2, true), name: text(bytes, 6, 30), camp: data.getUint16(30, true) }
    // ZC_BATTLEFIELD_CHAT (0x02dc, clif_bg_message): <account>.L <name>.24B <"name : message">, to the speaker's team only.
    case 0x02dc:
      return { type: "teamChat", accountId: data.getUint32(4, true), text: text(bytes, 32) }
    // ZC_BATTLEFIELD_NOTIFY_POINT (0x02de): the two teams' scores (KVM: how many of each team are still standing).
    case 0x02de:
      return { type: "battlegroundScore", lion: data.getUint16(2, true), eagle: data.getUint16(4, true) }
    // ZC_BATTLEFIELD_NOTIFY_POSITION (0x02df): a teammate's place for the minimap; x and y are -1 when it leaves.
    case 0x02df: {
      const x = data.getInt16(32, true)
      const y = data.getInt16(34, true)
      return { type: "campPosition", id: data.getUint32(2, true), name: text(bytes, 6, 30), job: data.getUint16(30, true), position: x < 0 || y < 0 ? undefined : { x, y } }
    }
    // ZC_BATTLEFIELD_NOTIFY_HP2 (0x0a0e): a teammate's HP.
    case 0x0a0e:
      return { type: "campHealth", id: data.getUint32(2, true), hp: data.getUint32(6, true), maxHp: data.getUint32(10, true) }
    // ZC_ACK_ENTRY_QUEUE_APPLY (0x08d8): the answer to joining a queue (e_bg_queue_apply_ack; 1 accepted).
    case 0x08d8:
      return { type: "battlegroundApplied", result: battlegroundResults[bytes[2]] ?? "refused", name: text(bytes, 3, 27) }
    // ZC_NOTIFY_ENTRY_QUEUE_APPLY (0x08d9): how many players wait in the queue, this one included.
    case 0x08d9:
      return { type: "battlegroundQueue", name: text(bytes, 2, 26), waiting: data.getUint32(26, true) }
    // ZC_ACK_ENTRY_QUEUE_CANCEL (0x08db)
    case 0x08db:
      return { type: "battlegroundCancelled", ok: bytes[2] === 1, name: text(bytes, 3, 27) }
    // ZC_NOTIFY_LOBBY_ADMISSION (0x08df): the match is ready; accept within 20 seconds or lose the place.
    case 0x08df:
      return { type: "battlegroundReady", name: text(bytes, 2, 26), lobby: text(bytes, 26, 50) }
    // ZC_REPLY_ACK_LOBBY_ADMISSION (0x08e1): someone accepted (the original client plays a gong).
    case 0x08e1:
      return { type: "battlegroundAccepted", name: text(bytes, 3, 27) }
    // ZC_ENTRY_QUEUE_INIT (0x090e): the queue is over for this player, joined or not.
    case 0x090e:
      return { type: "battlegroundQueueEnded" }
    default:
      return decodeGuildPacket(id, bytes, data) ?? decodeFriendPacket(id, bytes, data) ?? decodeRoomPacket(id, bytes, data) ?? decodeVendingPacket(id, bytes, data) ?? decodeMailPacket(id, bytes, data) ?? decodeBookingPacket(id, bytes, data) ?? decodeCommercePacket(id, bytes, data)
  }
}

// Guilds, as rAthena's clif.cpp sends them to a PACKETVER 20220406 client (clif_guild_*; layouts from
// packets.hpp and packets_struct.hpp at the pinned commit).
function decodeGuildPacket(id, bytes, data) {
  switch (id) {
    // ZC_RESULT_MAKE_GUILD: 0 made, 1 already in a guild, 2 the name is taken, 3 no Emperium.
    case 0x0167:
      return { type: "guildCreated", result: bytes[2] }
    // ZC_UPDATE_GDID: the character belongs to this guild (main clients from 2022-02-16 add the master's char id).
    case 0x02f7:
      return {
        type: "guildBelong", guildId: data.getUint32(2, true), emblem: data.getInt32(6, true), mode: data.getUint32(10, true),
        master: bytes[14] === 1, name: text(bytes, 19, 43), masterCharId: data.getUint32(43, true),
      }
    // ZC_ACK_GUILD_MENUINTERFACE: which tabs of the guild window this member may open (0xd7 for the master).
    case 0x014e:
      return { type: "guildMenu", flags: data.getInt32(2, true) }
    // ZC_GUILD_INFO (0x0b7b from 2020-09-02).
    case 0x0b7b:
      return {
        type: "guildInfo", guildId: data.getUint32(2, true), level: data.getInt32(6, true), online: data.getInt32(10, true),
        max: data.getInt32(14, true), averageLevel: data.getInt32(18, true), exp: data.getInt32(22, true), nextExp: data.getInt32(26, true),
        tax: data.getInt32(30, true), emblem: data.getInt32(42, true), name: text(bytes, 46, 70), territory: text(bytes, 70, 86),
        masterCharId: data.getUint32(90, true), masterName: text(bytes, 94, 118),
      }
    // ZC_MEMBERMGR_INFO (0x0b7d): 58 bytes a member.
    case 0x0b7d: {
      const members = []
      for (let at = 4; at + 58 <= bytes.length; at += 58) {
        members.push({
          accountId: data.getUint32(at, true), charId: data.getUint32(at + 4, true), hair: data.getInt16(at + 8, true),
          hairColor: data.getInt16(at + 10, true), sex: data.getInt16(at + 12, true), job: data.getInt16(at + 14, true),
          level: data.getInt16(at + 16, true), exp: data.getInt32(at + 18, true), online: data.getInt32(at + 22, true) === 1,
          position: data.getInt32(at + 26, true), lastLogin: data.getUint32(at + 30, true), name: text(bytes, at + 34, at + 58),
        })
      }
      return { type: "guildMembers", members }
    }
    // ZC_POSITION_ID_NAME_INFO: { <position>.L <name>.24B }*
    case 0x0166: {
      const positions = []
      for (let at = 4; at + 28 <= bytes.length; at += 28) positions.push({ id: data.getInt32(at, true), name: text(bytes, at + 4, at + 28) })
      return { type: "guildPositions", positions }
    }
    // ZC_POSITION_INFO: { <position>.L <rights>.L <ranking>.L <tax>.L }*; rights: 0x01 may invite, 0x10 may expel.
    case 0x0160: {
      const positions = []
      for (let at = 4; at + 16 <= bytes.length; at += 16) {
        positions.push({ id: data.getInt32(at, true), mode: data.getInt32(at + 4, true), ranking: data.getInt32(at + 8, true), tax: data.getInt32(at + 12, true) })
      }
      return { type: "guildPositions", positions }
    }
    // ZC_ACK_CHANGE_GUILD_POSITIONINFO: the same with the name, sent to the whole guild after a change.
    case 0x0174: {
      const positions = []
      for (let at = 4; at + 40 <= bytes.length; at += 40) {
        positions.push({
          id: data.getInt32(at, true), mode: data.getInt32(at + 4, true), ranking: data.getInt32(at + 8, true),
          tax: data.getInt32(at + 12, true), name: text(bytes, at + 16, at + 40),
        })
      }
      return { type: "guildPositions", positions }
    }
    // ZC_ACK_REQ_CHANGE_MEMBERS: { <account>.L <char>.L <position>.L }*
    case 0x0156: {
      const members = []
      for (let at = 4; at + 12 <= bytes.length; at += 12) {
        members.push({ accountId: data.getUint32(at, true), charId: data.getUint32(at + 4, true), position: data.getInt32(at + 8, true) })
      }
      return { type: "guildMemberPositions", members }
    }
    // ZC_UPDATE_CHARSTAT (0x016d, sent several to a frame at sign-in) and ZC_UPDATE_CHARSTAT2 (0x01f2): 1 online.
    case 0x016d:
    case 0x01f2:
      return { type: "guildMemberOnline", accountId: data.getUint32(2, true), charId: data.getUint32(6, true), online: data.getUint32(10, true) === 1 }
    // ZC_GUILD_NOTICE: <subject>.60B <notice>.120B
    case 0x016f:
      return { type: "guildNotice", subject: text(bytes, 2, 62), notice: text(bytes, 62, 182) }
    // ZC_REQ_JOIN_GUILD: an invitation.
    case 0x016a:
      return { type: "guildInvite", guildId: data.getUint32(2, true), name: text(bytes, 6, 30) }
    // ZC_ACK_REQ_JOIN_GUILD: 0 already in a guild, 1 turned down, 2 joined, 3 the guild is full.
    case 0x0169:
      return { type: "guildInviteResult", result: bytes[2] }
    // ZC_ACK_LEAVE_GUILD2 (0x0a83): <char>.L <reason>.40B
    case 0x0a83:
      return { type: "guildLeave", charId: data.getUint32(2, true), reason: text(bytes, 6, 46), expelled: false }
    // ZC_ACK_BAN_GUILD3 (0x0a82): <reason>.40B <char>.L
    case 0x0a82:
      return { type: "guildLeave", charId: data.getUint32(42, true), reason: text(bytes, 2, 42), expelled: true }
    // ZC_GUILD_CHAT: "<name> : <message>"
    case 0x017f:
      return { type: "guildChat", text: text(bytes, 4) }
    // ZC_ACK_DISORGANIZE_GUILD_RESULT: 0 disbanded, 1 the name typed was not the guild's, 2 members are left.
    case 0x015e:
      return { type: "guildBroken", result: data.getInt32(2, true) }
    // ZC_MYGUILD_BASIC_INFO: { <relation>.L <guild>.L <name>.24B }*; relation 0 ally, 1 antagonist.
    case 0x014c: {
      const relations = []
      for (let at = 4; at + 32 <= bytes.length; at += 32) {
        relations.push({ relation: data.getInt32(at, true), guildId: data.getUint32(at + 4, true), name: text(bytes, at + 8, at + 32) })
      }
      return { type: "guildRelations", relations }
    }
    case 0x0171:
      return { type: "guildAllyRequest", accountId: data.getUint32(2, true), name: text(bytes, 6, 30) }
    // ZC_ACK_REQ_ALLY_GUILD: 0 already allied, 1 turned down, 2 allied, 3 they have too many, 4 you have too many.
    case 0x0173:
      return { type: "guildAllyResult", result: bytes[2] }
    case 0x0184:
      return { type: "guildRelationRemoved", guildId: data.getUint32(2, true), relation: data.getUint32(6, true) }
    // ZC_ACK_REQ_HOSTILE_GUILD: 0 set, 1 too many, 2 already set.
    case 0x0181:
      return { type: "guildOppositionResult", result: bytes[2] }
    // ZC_CHANGE_GUILD (0x0b47): a character nearby joined or left a guild, or its emblem changed.
    case 0x0b47:
      return { type: "guildChange", guildId: data.getUint32(2, true), emblem: data.getUint32(6, true), id: data.getUint32(10, true) }
    // ZC_GUILD_EMBLEM_IMG: <guild>.L <emblem version>.L <zlib-packed bitmap>
    case 0x0152:
      return { type: "guildEmblem", guildId: data.getUint32(4, true), emblem: data.getUint32(8, true), data: bytes.slice(12) }
    // ZC_GUILD_POSITION: the position a character holds, shown under its name.
    case 0x0afd:
      return { type: "guildTitle", id: data.getUint32(4, true), position: text(bytes, 8) }
    // ZC_NOTIFY_POSITION_TO_GUILDM: where a guild member on the same map stands; -1 when it left.
    case 0x01eb:
      return { type: "guildMemberPlace", accountId: data.getUint32(2, true), x: data.getInt16(6, true), y: data.getInt16(8, true) }
    // ZC_GUILD_SKILLINFO: <points>.W { <skill>.W <kind>.L <level>.W <sp>.W <range>.W <name>.24B <upgradable>.B }*
    case 0x0162: {
      const skills = []
      for (let at = 6; at + 37 <= bytes.length; at += 37) {
        skills.push({ id: data.getUint16(at, true), level: data.getUint16(at + 6, true), upgradable: bytes[at + 36] === 1 })
      }
      return { type: "guildSkills", points: data.getInt16(4, true), skills }
    }
    // ZC_BAN_LIST (0x0b7c): { <char>.L <reason>.40B <name>.24B }*
    case 0x0b7c: {
      const bans = []
      for (let at = 4; at + 68 <= bytes.length; at += 68) bans.push({ charId: data.getUint32(at, true), reason: text(bytes, at + 4, at + 44), name: text(bytes, at + 44, at + 68) })
      return { type: "guildBans", bans }
    }
    default:
      return undefined
  }
}

// The friends list (clif_friendslist_* in rAthena's clif.cpp).
function decodeFriendPacket(id, bytes, data) {
  switch (id) {
    // ZC_FRIENDS_LIST: { <account>.L <char>.L <name>.24B }* (the name is back from 2020-09-02).
    case 0x0201: {
      const friends = []
      for (let at = 4; at + 32 <= bytes.length; at += 32) friends.push({ accountId: data.getUint32(at, true), charId: data.getUint32(at + 4, true), name: text(bytes, at + 8, at + 32) })
      return { type: "friends", friends }
    }
    // ZC_FRIENDS_STATE: <account>.L <char>.L <offline>.B <name>.24B
    case 0x0206:
      return { type: "friendOnline", accountId: data.getUint32(2, true), charId: data.getUint32(6, true), online: bytes[10] === 0, name: text(bytes, 11, 35) }
    // ZC_REQ_ADD_FRIENDS: someone asks to be friends.
    case 0x0207:
      return { type: "friendRequest", accountId: data.getUint32(2, true), charId: data.getUint32(6, true), name: text(bytes, 10, 34) }
    // ZC_ADD_FRIENDS_LIST: 0 friends now, 1 turned down, 2 your list is full, 3 their list is full.
    case 0x0209:
      return { type: "friendAdded", result: data.getUint16(2, true), accountId: data.getUint32(4, true), charId: data.getUint32(8, true), name: text(bytes, 12, 36) }
    // ZC_DELETE_FRIENDS: a friend took this character off their list (and so off this one).
    case 0x020a:
      return { type: "friendRemoved", accountId: data.getUint32(2, true), charId: data.getUint32(6, true) }
    // ZC_USER_COUNT: the answer to /who.
    case 0x00c2:
      return { type: "userCount", count: data.getInt32(2, true) }
    // ZC_SETTING_WHISPER_PC (/ex, /in) and ZC_SETTING_WHISPER_STATE (/exall, /inall): <kind>.B <result>.B, kind 0
    // blocks and 1 allows; result 0 done, 1 failed, 2 the block list is full.
    case 0x00d1:
    case 0x00d2:
      return { type: "whisperBlock", all: id === 0x00d2, allow: bytes[2] === 1, result: bytes[3] }
    // ZC_WHISPER_LIST: the names whose whispers are blocked.
    case 0x00d4: {
      const names = []
      for (let at = 4; at + 24 <= bytes.length; at += 24) names.push(text(bytes, at, at + 24))
      return { type: "whisperBlockList", names }
    }
    default:
      return undefined
  }
}

// Chat rooms (clif_createchat, clif_dispchat and their neighbours in rAthena's clif.cpp).
// A room's kind: 0 private (a password), 1 public, 2 an NPC's waiting room, 3 one that cannot be clicked.
function decodeRoomPacket(id, bytes, data) {
  switch (id) {
    // ZC_ACK_CREATE_CHATROOM: 0 made (the window opens), 1 too many rooms, 2 the same room is there already.
    case 0x00d6:
      return { type: "chatRoomCreated", result: bytes[2] }
    // ZC_ROOM_NEWENTRY (a room's sign over its owner, for those nearby) and ZC_CHANGE_CHATROOM (the same, for those in
    // it, after the owner changed it): <owner>.L <chat id>.L <limit>.W <users>.W <kind>.B <title>.?B (not zero-ended).
    case 0x00d7:
    case 0x00df:
      return {
        type: "chatRoom", owner: data.getUint32(4, true), id: data.getUint32(8, true), limit: data.getUint16(12, true),
        users: data.getUint16(14, true), kind: bytes[16], title: text(bytes, 17),
      }
    // ZC_DESTROY_ROOM
    case 0x00d8:
      return { type: "chatRoomGone", id: data.getUint32(2, true) }
    // ZC_REFUSE_ENTER_ROOM: 0 full, 1 wrong password, 2 kicked before, 4 too little Zeny, 5 level too low, 6 too high,
    // 7 not for this job.
    case 0x00da:
      return { type: "chatRoomRefused", result: bytes[2] }
    // ZC_ENTER_ROOM: <chat id>.L { <role>.L <name>.24B }*, role 0 the owner.
    case 0x00db: {
      const members = []
      for (let at = 8; at + 28 <= bytes.length; at += 28) members.push({ name: text(bytes, at + 4, at + 28), owner: data.getUint32(at, true) === 0 })
      return { type: "chatRoomEntered", id: data.getUint32(4, true), members }
    }
    // ZC_MEMBER_NEWENTRY: <users>.W <name>.24B
    case 0x00dc:
      return { type: "chatRoomJoined", users: data.getUint16(2, true), name: text(bytes, 4, 28) }
    // ZC_MEMBER_EXIT: <users>.W <name>.24B <kicked>.B
    case 0x00dd:
      return { type: "chatRoomLeft", users: data.getUint16(2, true), name: text(bytes, 4, 28), kicked: bytes[28] === 1 }
    // ZC_ROLE_CHANGE: <role>.L <name>.24B, role 0 the new owner.
    case 0x00e1:
      return { type: "chatRoomRole", owner: data.getUint32(2, true) === 0, name: text(bytes, 6, 30) }
    default:
      return undefined
  }
}

// The four cards of an item, from `at`.
const cardsAt = (data, at) => [0, 1, 2, 3].map(slot => data.getUint32(at + slot * 4, true))

// The cart and vending (clif_cart_additem, clif_vendinglist and their neighbours in rAthena's clif.cpp, with the
// 20220406 layouts of packets_struct.hpp). Cart indexes are the server's plus 2, as the bag's are.
function decodeVendingPacket(id, bytes, data) {
  switch (id) {
    // ZC_NOTIFY_CARTITEM_COUNTINFO: the character has a cart: <items>.W <most items>.W <weight>.L <most weight>.L
    case 0x0121:
      return { type: "cartInfo", count: data.getInt16(2, true), max: data.getInt16(4, true), weight: data.getInt32(6, true), maxWeight: data.getInt32(10, true) }
    // ZC_ADD_ITEM_TO_CART: <index>.W <amount>.L <item>.L <kind>.B <identified>.B <damaged>.B <cards>.16B <options>.25B <refine>.B
    case 0x0b45:
      return {
        type: "cartAdded",
        item: {
          index: data.getUint16(2, true), count: data.getInt32(4, true), id: data.getUint32(8, true), kind: bytes[12],
          identified: bytes[13] === 1, damaged: bytes[14] === 1, cards: cardsAt(data, 15), refine: bytes[56], equipped: 0, location: 0,
        },
      }
    // ZC_DELETE_ITEM_FROM_CART: <index>.W <amount>.L
    case 0x0125:
      return { type: "cartRemoved", index: data.getUint16(2, true), amount: data.getInt32(4, true) }
    // ZC_ACK_ADDITEM_TO_CART: 0 too heavy, 1 the cart is full.
    case 0x012c:
      return { type: "cartRefused", result: bytes[2] }
    // ZC_CARTOFF: the cart was taken off.
    case 0x012b:
      return { type: "cartOff" }
    // ZC_OPENSTORE: the Vending skill worked; the shop may hold this many kinds of item.
    case 0x012d:
      return { type: "vendingSetup", slots: data.getUint16(2, true) }
    // ZC_PC_PURCHASE_MYITEMLIST (0x0b40): the shop that just opened: { <price>.L <cart index>.W <amount>.W <kind>.B
    // <item>.L <identified>.B <damaged>.B <cards>.16B <options>.25B <refine>.B <grade>.B }*
    case 0x0b40: {
      const items = []
      for (let at = 8; at + 58 <= bytes.length; at += 58) {
        items.push({
          price: data.getUint32(at, true), index: data.getUint16(at + 4, true), count: data.getUint16(at + 6, true), kind: bytes[at + 8],
          id: data.getUint32(at + 9, true), identified: bytes[at + 13] === 1, damaged: bytes[at + 14] === 1, cards: cardsAt(data, at + 15), refine: bytes[at + 56],
        })
      }
      return { type: "vendingOpened", items }
    }
    // ZC_ACK_OPENSTORE2: 0 the shop is open, anything else it is not.
    case 0x0a28:
      return { type: "vendingResult", result: bytes[2] }
    // ZC_DELETEITEM_FROM_MCSTORE2: something sold: <cart index>.W <amount>.W <buyer's char>.L <time>.L <zeny>.L
    case 0x09e5:
      return { type: "vendingSold", index: data.getUint16(2, true), amount: data.getUint16(4, true), zeny: data.getInt32(14, true) }
    // ZC_STORE_ENTRY: a shop's sign over its owner, <account>.L <name>.80B; ZC_DISAPPEAR_ENTRY takes it down.
    case 0x0131:
      return { type: "vendingSign", owner: data.getUint32(2, true), title: text(bytes, 6, 86) }
    case 0x0132:
      return { type: "vendingSignGone", owner: data.getUint32(2, true) }
    // ZC_PC_PURCHASE_ITEMLIST_FROMMC (0x0b3d): another's shop: <owner>.L <shop number>.L { <price>.L <amount>.W
    // <cart index>.W <kind>.B <item>.L <identified>.B <damaged>.B <cards>.16B <options>.25B <location>.L <look>.W
    // <refine>.B <grade>.B }*
    case 0x0b3d: {
      const items = []
      for (let at = 12; at + 64 <= bytes.length; at += 64) {
        items.push({
          price: data.getUint32(at, true), count: data.getUint16(at + 4, true), index: data.getUint16(at + 6, true), kind: bytes[at + 8],
          id: data.getUint32(at + 9, true), identified: bytes[at + 13] === 1, damaged: bytes[at + 14] === 1, cards: cardsAt(data, at + 15),
          location: data.getUint32(at + 56, true), refine: bytes[at + 62],
        })
      }
      return { type: "vendingList", owner: data.getUint32(4, true), shopId: data.getUint32(8, true), items }
    }
    // ZC_PC_PURCHASE_RESULT_FROMMC: a purchase that failed: 1 too little Zeny, 2 too heavy, 4 sold out, 5 trading,
    // 6 the shop changed, 7 nothing on sale.
    case 0x0135:
      return { type: "vendingBuyFailed", index: data.getUint16(2, true), amount: data.getUint16(4, true), result: bytes[6] }
    default:
      return undefined
  }
}

// Mail (RODEX), as rAthena sends it to clients from 2017-04-19 on (clif_Mail_* in clif.cpp). A mail's number is 64
// bits wide; the server's are small, so a plain number holds them. `inbox` is 0 for the character's own mail, 1 for
// mail to the account and 2 for mail sent back.
const mailKinds = { zeny: 0x2, items: 0x4, npc: 0x8 }
function decodeMailPacket(id, bytes, data) {
  switch (id) {
    // ZC_NOTIFY_UNREADMAIL: 1 there is mail not read yet.
    case 0x09e7:
      return { type: "mailUnread", unread: bytes[2] === 1 }
    // ZC_ACK_MAIL_LIST3: <length>.W <unknown>.B { <inbox>.B <mail>.Q <read>.B <kind>.B <sender>.24B <seconds left>.L
    // <title length>.W <title>.?B }*
    case 0x0ac2: {
      const mails = []
      for (let at = 5; at + 41 <= bytes.length;) {
        const titleLength = data.getUint16(at + 39, true)
        const kind = bytes[at + 10]
        mails.push({
          inbox: bytes[at], id: Number(data.getBigUint64(at + 1, true)), read: bytes[at + 9] === 1,
          zeny: Boolean(kind & mailKinds.zeny), items: Boolean(kind & mailKinds.items), npc: Boolean(kind & mailKinds.npc),
          from: text(bytes, at + 11, at + 35), expires: data.getUint32(at + 35, true), title: text(bytes, at + 41, at + 41 + titleLength),
        })
        at += 41 + titleLength
      }
      return { type: "mailList", mails }
    }
    // ZC_ACK_READ_RODEX (0x0b63): <length>.W <inbox>.B <mail>.Q <text length>.W <zeny>.Q <items>.B <text>.?B, then
    // { <amount>.W <item>.L <identified>.B <damaged>.B <cards>.16B <location>.L <kind>.B <look>.W <bound>.W
    // <options>.25B <refine>.B <grade>.B }*
    case 0x0b63: {
      const textLength = data.getUint16(13, true)
      const items = []
      for (let at = 24 + textLength, count = 0; count < bytes[23] && at + 60 <= bytes.length; at += 60, count++) {
        items.push({
          count: data.getUint16(at, true), id: data.getUint32(at + 2, true), identified: bytes[at + 6] === 1, damaged: bytes[at + 7] === 1,
          cards: [0, 1, 2, 3].map(slot => data.getUint32(at + 8 + slot * 4, true)), location: data.getUint32(at + 24, true), kind: bytes[at + 28], refine: bytes[at + 58],
        })
      }
      return { type: "mailRead", inbox: bytes[4], id: Number(data.getBigUint64(5, true)), zeny: Number(data.getBigUint64(15, true)), text: text(bytes, 24, 24 + textLength), items }
    }
    // ZC_ACK_WRITE_MAIL: 0 sent, 1 failed, 2 too many mails today, 3 an item could not go, 4 no such character, 5 they
    // take no whispers or mail from this one.
    case 0x09ed:
      return { type: "mailSent", result: bytes[2] }
    // ZC_ACK_OPEN_WRITE_MAIL: <receiver>.24B <ok>.B
    case 0x0a12:
      return { type: "mailWriting", receiver: text(bytes, 2, 26), ok: bytes[26] === 1 }
    // ZC_CHECK_RECEIVE_CHARACTER_NAME2: <char>.L <job>.W <level>.W <name>.24B; char 0 when there is nobody of that name.
    case 0x0a51:
      return { type: "mailReceiver", charId: data.getUint32(2, true), job: data.getInt16(6, true), level: data.getInt16(8, true), name: text(bytes, 10, 34) }
    // ZC_ACK_ADD_ITEM_RODEX (0x0b3f): <result>.B <bag index>.W <amount>.W <item>.L <kind>.B <identified>.B <damaged>.B
    // <cards>.16B <options>.25B <weight>.W <favourite>.B <location>.L <refine>.B <grade>.B; result 0 attached, 1 too
    // heavy, 2 failed, 3 no room, 4 cannot be traded.
    case 0x0b3f:
      return {
        type: "mailAttached", result: bytes[2], weight: data.getInt16(55, true),
        item: {
          index: data.getUint16(3, true), count: data.getUint16(5, true), id: data.getUint32(7, true), kind: bytes[11], identified: bytes[12] === 1,
          damaged: bytes[13] === 1, cards: [0, 1, 2, 3].map(slot => data.getUint32(14 + slot * 4, true)), location: data.getUint32(58, true), refine: bytes[62],
        },
      }
    // ZC_ACK_REMOVE_ITEM_MAIL: <ok>.B <bag index>.W <amount>.W <weight>.W
    case 0x0a07:
      return { type: "mailDetached", ok: bytes[2] === 1, index: data.getUint16(3, true), count: data.getUint16(5, true), weight: data.getInt16(7, true) }
    // ZC_ACK_ZENY_FROM_MAIL and ZC_ACK_ITEM_FROM_MAIL: <mail>.Q <inbox>.B <result>.B, 0 taken.
    case 0x09f2:
    case 0x09f4:
      return { type: "mailTaken", what: id === 0x09f2 ? "zeny" : "items", id: Number(data.getBigUint64(2, true)), inbox: bytes[10], result: bytes[11] }
    // ZC_ACK_DELETE_MAIL: <inbox>.B <mail>.Q
    case 0x09f6:
      return { type: "mailDeleted", inbox: bytes[2], id: Number(data.getBigUint64(3, true)) }
    // ZC_OPEN_RODEX_THROUGH_NPC_ONLY
    case 0x0a32:
      return { type: "mailNpcOnly" }
    default:
      return undefined
  }
}

// The party booking board (clif_PartyBooking* in rAthena's clif.cpp). An advertisement: <number>.L <poster>.24B
// <posted at>.L <level>.W <map>.W { <job>.W }*6, a job of -1 being an empty place.
function bookingAd(data, bytes, at) {
  const jobs = []
  for (let slot = 0; slot < 6; slot++) {
    const job = data.getInt16(at + 36 + slot * 2, true)
    if (job >= 0) jobs.push(job)
  }
  return { index: data.getUint32(at, true), name: text(bytes, at + 4, at + 28), posted: data.getUint32(at + 28, true), level: data.getInt16(at + 32, true), map: data.getInt16(at + 34, true), jobs }
}
function decodeBookingPacket(id, bytes, data) {
  switch (id) {
    // ZC_PARTY_BOOKING_ACK_REGISTER: 0 posted, 1 failed, 2 this character has posted already.
    case 0x0803:
      return { type: "bookingPosted", result: data.getInt16(2, true) }
    // ZC_PARTY_BOOKING_ACK_SEARCH: <length>.W <more>.B { advertisement }*. rAthena steps through the entries by the size
    // of its own struct, which is 56 bytes on a 64-bit server (its numbers are C longs) and 48 on a 32-bit one; only
    // the first 48 of each are written.
    case 0x0805: {
      const room = bytes.length - 5
      const stride = room % 56 === 0 ? 56 : 48
      const ads = []
      for (let at = 5; at + 48 <= bytes.length; at += stride) ads.push(bookingAd(data, bytes, at))
      return { type: "bookingList", more: bytes[4] === 1, ads }
    }
    // ZC_PARTY_BOOKING_ACK_DELETE: 0 and 1 taken down, 2 failed, 3 nothing was posted.
    case 0x0807:
      return { type: "bookingTakenDown", result: data.getInt16(2, true) }
    // ZC_PARTY_BOOKING_NOTIFY_INSERT, sent to everyone: a new advertisement.
    case 0x0809:
      return { type: "bookingAdded", ad: bookingAd(data, bytes, 2) }
    // ZC_PARTY_BOOKING_NOTIFY_UPDATE: <number>.L { <job>.W }*6
    case 0x080a: {
      const jobs = []
      for (let slot = 0; slot < 6; slot++) {
        const job = data.getInt16(6 + slot * 2, true)
        if (job >= 0) jobs.push(job)
      }
      return { type: "bookingChanged", index: data.getUint32(2, true), jobs }
    }
    // ZC_PARTY_BOOKING_NOTIFY_DELETE: <number>.L
    case 0x080b:
      return { type: "bookingRemoved", index: data.getUint32(2, true) }
    default:
      return undefined
  }
}

// Buying Stores, Universal Catalog Search, Cash/Market Shops, and Auction House (PACKETVER 20220406).
function decodeCommercePacket(id, bytes, data) {
  switch (id) {
    // ---- Buying Stores ----
    case 0x0810:
      return { type: "buyingSetup", slots: bytes[2] }
    case 0x0812:
      return { type: "buyingOpenFailed", result: data.getUint16(2, true), weight: data.getUint32(4, true) }
    case 0x0813: {
      const items = []
      for (let at = 12; at + 11 <= bytes.length; at += 11) {
        items.push({ price: data.getUint32(at, true), count: data.getUint16(at + 4, true), kind: bytes[at + 6], id: data.getUint32(at + 7, true) })
      }
      return { type: "buyingOpened", owner: data.getUint32(4, true), zenyLimit: data.getUint32(8, true), items }
    }
    case 0x0814:
      return { type: "buyingSign", owner: data.getUint32(2, true), title: text(bytes, 6, 86) }
    case 0x0816:
      return { type: "buyingSignGone", owner: data.getUint32(2, true) }
    case 0x0818: {
      const items = []
      for (let at = 16; at + 11 <= bytes.length; at += 11) {
        items.push({ price: data.getUint32(at, true), count: data.getUint16(at + 4, true), kind: bytes[at + 6], id: data.getUint32(at + 7, true) })
      }
      return { type: "buyingList", owner: data.getUint32(4, true), storeId: data.getUint32(8, true), zenyLimit: data.getUint32(12, true), items }
    }
    case 0x081a:
      return { type: "buyingClosedReason", result: data.getInt16(2, true) }
    case 0x081c:
      return { type: "buyingSoldItem", index: data.getUint16(2, true), amount: data.getUint16(4, true), zeny: data.getUint32(6, true) }
    case 0x0824:
      return { type: "buyingSellFailed", result: data.getUint16(2, true), id: data.getUint16(4, true) }
    case 0x09e6:
      return {
        type: "buyingUpdate", id: data.getUint32(2, true), amount: data.getUint16(6, true),
        zeny: data.getUint32(8, true), zenyLimit: data.getUint32(12, true), charId: data.getUint32(16, true),
      }
    // ---- Universal Catalog / Search Store ----
    case 0x083a:
      return { type: "searchStoreOpen", kind: data.getUint16(2, true), uses: bytes[4] }
    case 0x0837:
      return { type: "searchStoreFailed", reason: bytes[2] }
    case 0x083d:
      return { type: "searchStorePin", x: data.getInt16(2, true), y: data.getInt16(4, true) }
    case 0x0b64: {
      // ZC_SEARCH_STORE_INFO_ACK (20200916+): 142 bytes per entry.
      const items = []
      for (let at = 7; at + 142 <= bytes.length; at += 142) {
        items.push({
          storeId: data.getUint32(at, true),
          owner: data.getUint32(at + 4, true),
          title: text(bytes, at + 8, at + 88),
          id: data.getUint32(at + 88, true),
          kind: bytes[at + 92],
          price: data.getUint32(at + 93, true),
          amount: data.getUint16(at + 97, true),
          cards: cardsAt(data, at + 99),
          refine: bytes[at + 140],
        })
      }
      return { type: "searchStoreResults", firstPage: bytes[4] !== 0, nextPage: bytes[5] !== 0, uses: bytes[6], items }
    }
    // ---- Cash Shops & NPC Market Shops ----
    case 0x0287: {
      const items = []
      for (let at = 12; at + 13 <= bytes.length; at += 13) {
        items.push({ price: data.getUint32(at, true), discount: data.getUint32(at + 4, true), kind: bytes[at + 8], id: data.getUint32(at + 9, true) })
      }
      return { type: "cashShopList", cashPoints: data.getUint32(4, true), kafraPoints: data.getUint32(8, true), items }
    }
    case 0x0289:
      return { type: "cashShopResult", cashPoints: data.getUint32(2, true), kafraPoints: data.getUint32(6, true), error: data.getUint16(10, true) }
    case 0x0845:
      return { type: "mainCashShopPoints", cashPoints: data.getUint32(2, true), kafraPoints: data.getUint32(6, true) }
    case 0x08c0: {
      const items = []
      for (let at = 10; at + 8 <= bytes.length; at += 8) {
        items.push({ id: data.getUint32(at, true), price: data.getInt32(at + 4, true) })
      }
      return { type: "mainCashShopTab", tab: data.getUint32(4, true), items }
    }
    case 0x0849:
      return { type: "mainCashShopResult", id: data.getUint32(2, true), result: data.getUint16(6, true), price: data.getUint32(8, true) }
    case 0x0b7a: {
      const items = []
      for (let at = 4; at + 19 <= bytes.length; at += 19) {
        items.push({
          id: data.getUint32(at, true), kind: bytes[at + 4], price: data.getUint32(at + 5, true),
          qty: data.getUint32(at + 9, true), weight: data.getUint16(at + 13, true), location: data.getUint32(at + 15, true),
        })
      }
      return { type: "marketShopList", items }
    }
    case 0x0b4e: {
      const items = []
      for (let at = 6; at + 10 <= bytes.length; at += 10) {
        items.push({ id: data.getUint32(at, true), qty: data.getUint16(at + 4, true), price: data.getUint32(at + 6, true) })
      }
      return { type: "marketShopResult", result: data.getUint16(4, true), items }
    }
    // ---- Auction House ----
    case 0x025f:
      return { type: "auctionOpen", flag: data.getUint32(2, true) }
    case 0x0250:
      return { type: "auctionResult", result: bytes[2] }
    case 0x025d:
      return { type: "auctionEnded", result: data.getUint16(2, true) }
    case 0x0256:
      return { type: "auctionItemAdded", index: data.getUint16(2, true), failed: bytes[4] !== 0 }
    case 0x0252: {
      const items = []
      for (let at = 12; at + 83 <= bytes.length; at += 83) {
        items.push({
          auctionId: data.getUint32(at, true),
          seller: text(bytes, at + 4, at + 28),
          id: data.getUint16(at + 28, true),
          itemType: data.getUint32(at + 30, true),
          count: data.getUint16(at + 34, true),
          identified: bytes[at + 36] !== 0,
          damaged: bytes[at + 37] !== 0,
          refine: bytes[at + 38],
          cards: [0, 1, 2, 3].map(s => data.getUint16(at + 39 + s * 2, true)),
          price: data.getUint32(at + 47, true),
          buyNow: data.getUint32(at + 51, true),
          buyer: text(bytes, at + 55, at + 79),
          expires: data.getUint32(at + 79, true),
        })
      }
      return { type: "auctionResults", pages: data.getUint32(4, true), count: data.getUint32(8, true), items }
    }
    default:
      return undefined
  }
}

// e_bg_queue_apply_ack in rAthena's battleground.hpp.
const battlegroundResults = [
  "none", "accepted", "finished", "invalidName", "invalidApplication", "partySize", "level", "duplicate", "reconnect",
  "leaderOnly", "job", "noTeamSpace", "admissionOpen", "memberUnavailable",
]

function skill(data, bytes, start) {
  return {
    id: data.getUint16(start, true), kind: data.getUint32(start + 2, true), level: data.getUint16(start + 6, true),
    sp: data.getUint16(start + 8, true), range: data.getInt16(start + 10, true), name: text(bytes, start + 12, start + 36),
    upgradable: bytes[start + 36] === 1,
  }
}
