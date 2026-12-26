// Guilds, friends and the original client's chat commands: packet layouts checked against rAthena's clif.cpp and
// packet structs at the pinned commit (PACKETVER 20220406, a main client), the game state they feed, and emblems.
import assert from "node:assert/strict"
import { test } from "node:test"
import { deflateSync } from "node:zlib"
import { parseSlash } from "../chat-commands.mjs"
import { createEmblems, decodeEmblem, deflateZlib, encodeEmblemBitmap } from "../guild-emblems.mjs"
import { decodeMapPacket } from "../map-events.mjs"
import {
  friendAdd, friendRemove, friendReply, guildChat, guildCreate, guildExpel, guildInvite, guildLeave, guildMemberPositions, guildNotice,
  guildPage, guildPositions, guildReply, lengths, userCount, whisperBlock, whisperBlockAll,
} from "../protocol.mjs"
import { GameState } from "../state.mjs"

const encoder = new TextEncoder()

function packet(id, size, fill) {
  const bytes = new Uint8Array(size)
  const data = new DataView(bytes.buffer)
  data.setUint16(0, id, true)
  if (lengths.map.get(id) === -1) data.setUint16(2, size, true)
  fill?.(data, bytes)
  return decodeMapPacket(id, bytes)
}
const name = (bytes, offset, text) => bytes.set(encoder.encode(text), offset)

// ZC_MEMBERMGR_INFO entries: 58 bytes from 2020-09-02 on.
function member(data, bytes, at, { accountId, charId, job, level, online, position, text }) {
  data.setUint32(at, accountId, true)
  data.setUint32(at + 4, charId, true)
  data.setInt16(at + 14, job, true)
  data.setInt16(at + 16, level, true)
  data.setInt32(at + 22, online ? 1 : 0, true)
  data.setInt32(at + 26, position, true)
  data.setUint32(at + 30, 1_700_000_000, true)
  name(bytes, at + 34, text)
}

function guildState() {
  const state = new GameState()
  state.accountId = 2000001
  state.characterId = 150001
  state.self.name = "Heimdall"
  state.apply(packet(0x02f7, 47, (data, bytes) => {
    data.setUint32(2, 7, true); data.setInt32(6, 2, true); data.setUint32(10, 0x11, true); bytes[14] = 1; name(bytes, 19, "Bifrost Guard"); data.setUint32(43, 150001, true)
  }))
  state.apply(packet(0x0b7d, 4 + 58 * 2, (data, bytes) => {
    member(data, bytes, 4, { accountId: 2000001, charId: 150001, job: 9, level: 99, online: true, position: 0, text: "Heimdall" })
    member(data, bytes, 62, { accountId: 2000002, charId: 150002, job: 4008, level: 80, online: false, position: 19, text: "Freya" })
  }))
  state.apply(packet(0x0166, 4 + 28 * 2, (data, bytes) => {
    data.setInt32(4, 0, true); name(bytes, 8, "Guild Master")
    data.setInt32(32, 19, true); name(bytes, 36, "Position 20")
  }))
  return state
}

test("belonging to a guild, its information and its members are decoded", () => {
  assert.equal(lengths.map.get(0x02f7), 47)
  assert.deepEqual(packet(0x02f7, 47, (data, bytes) => {
    data.setUint32(2, 7, true); data.setInt32(6, 2, true); data.setUint32(10, 0x11, true); bytes[14] = 1; name(bytes, 19, "Bifrost Guard"); data.setUint32(43, 150001, true)
  }), { type: "guildBelong", guildId: 7, emblem: 2, mode: 0x11, master: true, name: "Bifrost Guard", masterCharId: 150001 })
  const info = packet(0x0b7b, 118, (data, bytes) => {
    data.setUint32(2, 7, true); data.setInt32(6, 3, true); data.setInt32(10, 1, true); data.setInt32(14, 16, true); data.setInt32(18, 90, true)
    data.setInt32(22, 500, true); data.setInt32(26, 20000, true); data.setInt32(42, 2, true); name(bytes, 46, "Bifrost Guard"); name(bytes, 70, "None Taken")
    data.setUint32(90, 150001, true); name(bytes, 94, "Heimdall")
  })
  assert.deepEqual(
    [info.guildId, info.level, info.online, info.max, info.averageLevel, info.exp, info.nextExp, info.emblem, info.name, info.territory, info.masterName],
    [7, 3, 1, 16, 90, 500, 20000, 2, "Bifrost Guard", "None Taken", "Heimdall"])
  const state = guildState()
  assert.equal(state.guild.name, "Bifrost Guard")
  assert.equal(state.guild.master, true)
  assert.deepEqual([...state.guild.members.values()].map(entry => [entry.name, entry.online, entry.position, entry.job]), [["Heimdall", true, 0, 9], ["Freya", false, 19, 4008]])
  assert.equal(state.guildPositionOf(state.guild.members.get(150002)), "Position 20")
})

test("members going online, positions, leaving and expulsion change the guild and are told", () => {
  const state = guildState()
  const told = []
  state.on("guild", detail => detail && told.push(detail))
  state.apply(packet(0x01f2, 20, data => { data.setUint32(2, 2000002, true); data.setUint32(6, 150002, true); data.setUint32(10, 1, true) }))
  assert.equal(state.guild.members.get(150002).online, true)
  state.apply(packet(0x0174, 4 + 40, (data, bytes) => { data.setInt32(4, 19, true); data.setInt32(8, 0x01, true); data.setInt32(12, 19, true); data.setInt32(16, 5, true); name(bytes, 20, "Knight") }))
  assert.deepEqual(state.guild.positions.get(19), { id: 19, name: "Knight", mode: 1, ranking: 19, tax: 5 })
  state.apply(packet(0x0156, 4 + 12, data => { data.setUint32(4, 2000002, true); data.setUint32(8, 150002, true); data.setInt32(12, 0, true) }))
  assert.equal(state.guild.members.get(150002).position, 0)
  // ZC_ACK_BAN_GUILD3: the reason comes before the char id.
  const expelled = packet(0x0a82, 46, (data, bytes) => { name(bytes, 2, "Too quiet"); data.setUint32(42, 150002, true) })
  assert.deepEqual(expelled, { type: "guildLeave", charId: 150002, reason: "Too quiet", expelled: true })
  state.apply(expelled)
  assert.equal(state.guild.members.has(150002), false)
  assert.deepEqual(told.map(entry => entry.type), ["online", "expelled"])
  assert.equal(told[1].name, "Freya")
  // ZC_ACK_LEAVE_GUILD2: the character itself leaves, and the guild is gone.
  state.apply(packet(0x0a83, 46, (data, bytes) => { data.setUint32(2, 150001, true); name(bytes, 6, "Bye") }))
  assert.equal(state.guild, undefined)
  assert.deepEqual(told.at(-1), { type: "left", self: true, name: "Heimdall", reason: "Bye" })
})

test("guild chat, the notice, invitations, relations and the emblem are decoded", () => {
  assert.deepEqual(packet(0x017f, 4 + 18, (data, bytes) => name(bytes, 4, "Freya : hello all")), { type: "guildChat", text: "Freya : hello all" })
  assert.deepEqual(packet(0x016f, 182, (data, bytes) => { name(bytes, 2, "War tonight"); name(bytes, 62, "Meet at Prontera") }), { type: "guildNotice", subject: "War tonight", notice: "Meet at Prontera" })
  assert.deepEqual(packet(0x016a, 30, (data, bytes) => { data.setUint32(2, 7, true); name(bytes, 6, "Bifrost Guard") }), { type: "guildInvite", guildId: 7, name: "Bifrost Guard" })
  assert.deepEqual(packet(0x0169, 3, (data, bytes) => { bytes[2] = 2 }), { type: "guildInviteResult", result: 2 })
  assert.deepEqual(packet(0x0167, 3, (data, bytes) => { bytes[2] = 3 }), { type: "guildCreated", result: 3 })
  assert.deepEqual(packet(0x014c, 4 + 32, (data, bytes) => { data.setInt32(4, 1, true); data.setUint32(8, 9, true); name(bytes, 12, "Rivals") }),
    { type: "guildRelations", relations: [{ relation: 1, guildId: 9, name: "Rivals" }] })
  assert.deepEqual(packet(0x0b47, 14, data => { data.setUint32(2, 7, true); data.setUint32(6, 3, true); data.setUint32(10, 2000002, true) }),
    { type: "guildChange", guildId: 7, emblem: 3, id: 2000002 })
  const emblem = packet(0x0152, 12 + 3, (data, bytes) => { data.setUint32(4, 7, true); data.setUint32(8, 3, true); bytes.set([1, 2, 3], 12) })
  assert.deepEqual([emblem.guildId, emblem.emblem, [...emblem.data]], [7, 3, [1, 2, 3]])
  assert.deepEqual(packet(0x01eb, 10, data => { data.setUint32(2, 2000002, true); data.setInt16(6, 150, true); data.setInt16(8, -1, true) }),
    { type: "guildMemberPlace", accountId: 2000002, x: 150, y: -1 })
  const state = new GameState()
  state.apply({ type: "guildChat", text: "Freya : hello all" })
  assert.deepEqual(state.chat.map(entry => [entry.channel, entry.text]), [["guild", "Freya : hello all"]])
})

test("a player's guild and emblem version come with the player, and its position with the name", () => {
  // ZC_SET_UNIT_IDLE (0x09ff): GUID at 49, GEmblemVer at 53.
  const idle = packet(0x09ff, 108, (data, bytes) => { bytes[4] = 0; data.setUint32(5, 2000002, true); data.setUint32(49, 7, true); data.setInt16(53, 3, true) })
  assert.deepEqual([idle.guildId, idle.emblem], [7, 3])
  const named = packet(0x0a30, 106, (data, bytes) => { data.setUint32(2, 2000002, true); name(bytes, 6, "Freya"); name(bytes, 54, "Bifrost Guard"); name(bytes, 78, "Knight") })
  assert.deepEqual([named.guild, named.position], ["Bifrost Guard", "Knight"])
})

test("guild requests use the 20220406 ids and layouts", () => {
  const create = guildCreate(150001, "Bifrost Guard")
  assert.deepEqual([create.length, create[0], create[1], new DataView(create.buffer).getUint32(2, true)], [30, 0x65, 0x01, 150001])
  assert.equal(new TextDecoder().decode(create.subarray(6, 19)), "Bifrost Guard")
  assert.deepEqual([...guildPage(1)], [0x4f, 0x01, 1, 0, 0, 0])
  assert.deepEqual([guildInvite("Freya").length, ...guildInvite("Freya").subarray(0, 4)], [26, 0x16, 0x09, 0x46, 0x72])
  assert.deepEqual([...guildReply(7, true)], [0x6b, 0x01, 7, 0, 0, 0, 1, 0, 0, 0])
  const leave = guildLeave(7, 2000001, 150001, "Bye")
  assert.deepEqual([leave.length, leave[0], leave[1], new DataView(leave.buffer).getUint32(10, true), leave[14]], [54, 0x59, 0x01, 150001, 0x42])
  assert.deepEqual([guildExpel(7, 2000002, 150002, "").length, guildExpel(7, 2000002, 150002, "")[0]], [54, 0x5b])
  const notice = guildNotice(7, "War", "Tonight")
  assert.deepEqual([notice.length, notice[6], notice[66]], [186, 0x57, 0x54])
  const positions = guildPositions([{ id: 19, mode: 0x11, name: "Knight" }])
  const view = new DataView(positions.buffer)
  assert.deepEqual([positions.length, view.getUint16(2, true), view.getInt32(4, true), view.getInt32(8, true), view.getInt32(12, true), positions[20]], [44, 44, 19, 0x11, 19, 0x4b])
  const moved = guildMemberPositions([{ accountId: 2000002, charId: 150002, position: 3 }])
  assert.deepEqual([moved.length, new DataView(moved.buffer).getInt32(12, true)], [16, 3])
  const chat = guildChat("Heimdall", "hi")
  assert.deepEqual([chat[0], chat[1], new DataView(chat.buffer).getUint16(2, true), new TextDecoder().decode(chat.subarray(4, chat.length - 1))], [0x7e, 0x01, chat.length, "Heimdall : hi"])
})

test("friends are listed, go online and offline, and are added and removed", () => {
  const list = packet(0x0201, 4 + 32, (data, bytes) => { data.setUint32(4, 2000002, true); data.setUint32(8, 150002, true); name(bytes, 12, "Freya") })
  assert.deepEqual(list, { type: "friends", friends: [{ accountId: 2000002, charId: 150002, name: "Freya" }] })
  const state = new GameState()
  state.apply(list)
  assert.equal(state.friends.get(150002).online, false)
  state.apply(packet(0x0206, 35, (data, bytes) => { data.setUint32(2, 2000002, true); data.setUint32(6, 150002, true); bytes[10] = 0; name(bytes, 11, "Freya") }))
  assert.equal(state.friends.get(150002).online, true)
  assert.deepEqual(packet(0x0207, 34, (data, bytes) => { data.setUint32(2, 2000003, true); data.setUint32(6, 150003, true); name(bytes, 10, "Odin") }),
    { type: "friendRequest", accountId: 2000003, charId: 150003, name: "Odin" })
  state.apply(packet(0x0209, 36, (data, bytes) => { data.setUint16(2, 0, true); data.setUint32(4, 2000003, true); data.setUint32(8, 150003, true); name(bytes, 12, "Odin") }))
  assert.deepEqual([...state.friends.keys()], [150002, 150003])
  state.apply(packet(0x020a, 10, data => { data.setUint32(2, 2000002, true); data.setUint32(6, 150002, true) }))
  assert.deepEqual([...state.friends.keys()], [150003])
  assert.deepEqual([friendAdd("Odin").length, friendAdd("Odin")[0], friendAdd("Odin")[1]], [26, 0x02, 0x02])
  assert.deepEqual([...friendReply(2000003, 150003, true)].slice(0, 2).concat(friendReply(2000003, 150003, true).length), [0x08, 0x02, 14])
  assert.deepEqual([friendRemove(2000003, 150003).length, friendRemove(2000003, 150003)[0]], [10, 0x03])
})

test("/who and whisper blocking use the original client's packets", () => {
  assert.deepEqual([...userCount()], [0xc1, 0x00])
  assert.deepEqual(packet(0x00c2, 6, data => data.setInt32(2, 512, true)), { type: "userCount", count: 512 })
  const block = whisperBlock("Spammer", false)
  assert.deepEqual([block.length, block[0], block[26]], [27, 0xcf, 0])
  assert.deepEqual([...whisperBlockAll(true)], [0xd0, 0x00, 1])
  assert.deepEqual(packet(0x00d1, 4, (data, bytes) => { bytes[2] = 0; bytes[3] = 2 }), { type: "whisperBlock", all: false, allow: false, result: 2 })
  assert.deepEqual(packet(0x00d2, 4, (data, bytes) => { bytes[2] = 1; bytes[3] = 0 }), { type: "whisperBlock", all: true, allow: true, result: 0 })
  assert.deepEqual(packet(0x00d4, 4 + 24, (data, bytes) => name(bytes, 4, "Spammer")), { type: "whisperBlockList", names: ["Spammer"] })
})

test("slash commands give the command and a name, quoted or not", () => {
  assert.deepEqual(parseSlash("/guild Bifrost Guard"), { command: "guild", argument: "Bifrost Guard" })
  assert.deepEqual(parseSlash('/invite "Two Words"'), { command: "invite", argument: "Two Words" })
  assert.deepEqual(parseSlash("/WHO"), { command: "who", argument: "" })
  assert.equal(parseSlash("hello"), undefined)
})

// A 24 by 24 emblem with a red top-left pixel and the rest magenta, packed as rAthena stores it.
function emblemBytes() {
  const row = 24 * 3
  const bitmap = new Uint8Array(54 + row * 24)
  const data = new DataView(bitmap.buffer)
  bitmap.set([0x42, 0x4d])
  data.setUint32(2, bitmap.length, true)
  data.setUint32(10, 54, true)
  data.setUint32(14, 40, true)
  data.setInt32(18, 24, true)
  data.setInt32(22, 24, true)
  data.setUint16(26, 1, true)
  data.setUint16(28, 24, true)
  for (let i = 54; i < bitmap.length; i += 3) bitmap.set([0xff, 0x00, 0xff], i)
  // Bottom-up rows: the top row is the last one in the file. BGR order.
  bitmap.set([0x00, 0x00, 0xff], 54 + 23 * row)
  return new Uint8Array(deflateSync(bitmap))
}

test("an emblem is unpacked, magenta becomes see-through, and each guild is asked for once", async () => {
  const image = await decodeEmblem(emblemBytes())
  assert.deepEqual([image.width, image.height], [24, 24])
  assert.deepEqual([...image.rgba.subarray(0, 4)], [255, 0, 0, 255])
  assert.equal(image.rgba[7], 0)
  const asked = []
  const emblems = createEmblems({ request: id => asked.push(id), toUrl: () => "data:emblem" })
  assert.equal(emblems.get(7, 3), undefined)
  assert.equal(emblems.get(7, 3), undefined)
  assert.equal(emblems.get(0, 0), undefined)
  assert.deepEqual(asked, [7])
  const shown = []
  emblems.onChange(id => shown.push(id))
  await emblems.receive({ guildId: 7, emblem: 3, data: emblemBytes() })
  assert.equal(emblems.get(7, 3), "data:emblem")
  assert.deepEqual(shown, [7])
  // A newer version is asked for again, and the old picture is shown meanwhile.
  assert.equal(emblems.get(7, 4), "data:emblem")
  assert.deepEqual(asked, [7, 7])
})

test("a picture the master picks becomes the 24-bit bitmap rAthena accepts, see-through parts magenta", async () => {
  const rgba = new Uint8Array(24 * 24 * 4)
  rgba.set([10, 20, 30, 255], 0)
  rgba.set([40, 50, 60, 100], 4)
  const bitmap = encodeEmblemBitmap({ width: 24, height: 24, rgba })
  // clif_validate_emblem: the size in the header is the file's, 1782 bytes for a 24-bit emblem.
  assert.equal(bitmap.length, 1782)
  assert.equal(new DataView(bitmap.buffer).getUint32(2, true), 1782)
  // Bottom-up, blue-green-red: the top-left pixel is the first of the last row.
  assert.deepEqual([...bitmap.subarray(54 + 23 * 72, 54 + 23 * 72 + 6)], [30, 20, 10, 0xff, 0x00, 0xff])
  const back = await decodeEmblem(await deflateZlib(bitmap))
  assert.deepEqual([...back.rgba.subarray(0, 8)], [10, 20, 30, 255, 0, 0, 0, 0])
})

test("the guild's expel history comes as ZC_BAN_LIST: a character, a reason and a name each", () => {
  const entry = (charId, reason, name) => [
    charId & 0xff, (charId >> 8) & 0xff, (charId >> 16) & 0xff, charId >>> 24,
    ...Array.from(reason, c => c.charCodeAt(0)), ...new Array(40 - reason.length).fill(0),
    ...Array.from(name, c => c.charCodeAt(0)), ...new Array(24 - name.length).fill(0),
  ]
  const body = [...entry(150399, "Testing the expel list", "Sigrun"), ...entry(7, "", "Old")]
  const bytes = Uint8Array.from([0x7c, 0x0b, (body.length + 4) & 0xff, (body.length + 4) >> 8, ...body])
  const event = decodeMapPacket(0x0b7c, bytes)
  assert.deepEqual(event, { type: "guildBans", bans: [{ charId: 150399, reason: "Testing the expel list", name: "Sigrun" }, { charId: 7, reason: "", name: "Old" }] })
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "guildBelong", guildId: 3, emblem: 0, mode: 0x111, master: true, name: "Halvard Hall", masterCharId: 2 })
  state.apply(event)
  assert.equal(state.guild.bans.length, 2)
})

// ZC_MAPPROPERTY_R2 as the pinned rAthena sent it in prtg_cas01, during a War of Emperium and in peace.
const castleAtWar = Uint8Array.of(0x9b, 0x09, 0x03, 0x00, 0x1e, 0x07, 0x00, 0x00)
const castleInPeace = Uint8Array.of(0x9b, 0x09, 0x00, 0x00, 0x0e, 0x07, 0x00, 0x00)

test("in a War of Emperium everyone but the guild, its allies and the party is an enemy, as in rAthena", () => {
  const state = guildState()
  state.guild.relations = [{ relation: 0, guildId: 8, name: "Allies" }, { relation: 1, guildId: 9, name: "Rivals" }]
  state.party = { name: "Mixed", members: new Map([[15, {}]]) }
  const arrive = () => {
    state.apply({ type: "map", map: "prtg_cas01.gat", position: { x: 1, y: 1 }, accountId: 2000001 })
    for (const [id, guildId] of [[2000001, 7], [10, 7], [11, 8], [12, 9], [13, 0], [15, 9]]) state.apply({ type: "entity", id, kind: 0, guildId, name: String(id) })
    state.apply({ type: "entity", id: 20, kind: 5, job: 1288, guildId: 7, name: "Emperium" })
    state.apply({ type: "entity", id: 21, kind: 5, job: 1286, guildId: 9, name: "Knight Guardian" })
    state.apply({ type: "entity", id: 22, kind: 6, job: 722, guildId: 9, name: "Kriemhild#2" })
    state.apply({ type: "entity", id: 23, kind: 5, job: 1905, guildId: 7, name: " " })
    state.apply({ type: "entity", id: 24, kind: 5, job: 1907, guildId: 9, name: "1st Guardian Stone" })
  }
  const enemies = () => [2000001, 10, 11, 12, 13, 15, 20, 21, 22].filter(id => state.isEnemy(id))
  arrive()
  assert.deepEqual(decodeMapPacket(0x099b, castleInPeace), { type: "mapProperty", property: 0, flags: 0x070e })
  state.apply(decodeMapPacket(0x099b, castleInPeace))
  assert.deepEqual(enemies(), [])

  // The war starts while the character stands in the castle.
  state.apply(decodeMapPacket(0x099b, castleAtWar))
  assert.deepEqual(enemies(), [12, 13])
  assert.deepEqual([10, 11, 12, 13, 15].filter(id => state.isTeammate(id)), [10, 11, 15])
  // The own castle's Emperium cannot be hurt; the rivals' guardian can.
  assert.equal(state.isOwnDefender(20), true)
  assert.equal(state.isOwnDefender(21), false)
  assert.equal(state.isOwnDefender(23), true)
  assert.equal(state.isOwnDefender(24), false)

  // Every arrival is told again; until then nobody is an enemy.
  arrive()
  assert.deepEqual(enemies(), [])
  // Without a guild, everyone outside the party is.
  state.apply(decodeMapPacket(0x099b, castleAtWar))
  state.guild = undefined
  assert.deepEqual(enemies(), [10, 11, 12, 13])
})

test("in a PvP room only the party is safe, and the own guild is not, as in rAthena", () => {
  const state = guildState()
  state.guild.relations = [{ relation: 0, guildId: 8, name: "Allies" }]
  state.party = { name: "Mixed", members: new Map([[15, {}]]) }
  state.apply({ type: "map", map: "pvp_y_1-1.gat", position: { x: 1, y: 1 }, accountId: 2000001 })
  for (const [id, guildId] of [[2000001, 7], [10, 7], [11, 8], [12, 9], [15, 9]]) state.apply({ type: "entity", id, kind: 0, guildId, name: String(id) })
  // ZC_MAPPROPERTY_R2 as the pinned rAthena sent it in pvp_y_1-1.
  state.apply(decodeMapPacket(0x099b, Uint8Array.of(0x9b, 0x09, 0x01, 0x00, 0x31, 0x07, 0x00, 0x00)))
  assert.deepEqual([2000001, 10, 11, 12, 15].filter(id => state.isEnemy(id)), [10, 11, 12])
  assert.deepEqual([10, 11, 12, 15].filter(id => state.isTeammate(id)), [15])
  // A guild dungeon has the same property without that flag (gvg_dungeon, not pvp), and there the guild is safe.
  state.apply({ type: "mapProperty", property: 1, flags: 0x0700 })
  assert.deepEqual([10, 11, 12, 15].filter(id => state.isEnemy(id)), [12])
})
