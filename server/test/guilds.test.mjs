// Synthetic bot sessions exercise Bifrost's guild decisions without changing a player's guild or WoE clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { inflateSync } from "node:zlib"
import { botGuildIds, campaign, createGuilds, guildFounders, parseWar } from "../bots/guilds.mjs"
import { botEmblem, packedBotEmblem } from "../bots/emblems.mjs"

function member(accountId, extras = {}) {
  const calls = []
  return {
    plan: { username: "bot" + accountId, name: "Bot" + accountId }, accountId, calls,
    map: "prontera", enteredMapAt: 0, job: { archetype: "tank" }, guildId: 0,
    worldNews: [], guildAllies: new Set(), inventory: new Map(),
    campaignOrder(order) { this.guildOrder = order },
    session: new Proxy({ idle: false }, { get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]) }),
    ...extras,
  }
}

function chief(seat) {
  return member(seat + 1, {
    guildSeat: seat, guildId: 10 + seat, guildMaster: true, guildSize: 1, approved: true,
    guildName: ["Amber Owls", "Frost Hounds", "Sunlit Vale"][seat],
    guildRefresh: Infinity, guildRivals: new Set(),
  })
}

const controller = bots => createGuilds(bots, new Map(bots.filter(b => b.guildSeat !== undefined).map(b => [b.plan.username, b.guildSeat])))

test("small worlds stay free for player guilds and established founders retain their seats", () => {
  const roster = Array.from({ length: 24 }, (_, i) => member(i).plan)
  assert.equal(guildFounders(roster.slice(0, 23), {}, assert.fail).size, 0)
  const results = [
    [["10", "20", "bot0", "0", "NULL"], ["11", "21", "bot1", "9", "NULL"], ["12", "22", "bot2", "6", "2"], ["13", "23", "bot3", "0", "NULL"]],
    [["1"], ["2"]],
    [["23", "0"], ["22", "2"]],
  ]
  const queries = []
  const slots = guildFounders(roster, { bot0: { pending: {} } }, sql => { queries.push(sql); return results.shift() })
  assert.deepEqual([...slots], [["bot2", 2], ["bot3", 0]])
  assert.match(queries[2], /VALUES \(0,13,23\);/)
})

test("guild creation and approval wait for inventory, membership and real guild skill replies", () => {
  const bot = member(1, { guildSeat: 0 })
  const guilds = controller([bot])
  guilds.tick(10000)
  assert.ok(bot.calls.some(call => call[2] === "charter"))
  bot.inventory.set(5, { id: 714, count: 1, index: 5 })
  guilds.tick(23000)
  assert.deepEqual(bot.calls.at(-1), ["guildCreate", "Amber Owls"])
  assert.equal(bot.guildId, 0)
  Object.assign(bot, { guildId: 10, guildMaster: true, guildName: "Amber Owls", guildRefresh: Infinity })
  guilds.onEvent(bot, { type: "guildSkills", points: 1, skills: [{ id: 10000, level: 0 }] })
  guilds.tick(25000)
  assert.deepEqual(bot.calls.at(-1), ["addSkillPoint", 10000])
  assert.equal(bot.approved, false)
  guilds.onEvent(bot, { type: "guildSkills", points: 0, skills: [{ id: 10000, level: 1 }] })
  assert.ok(bot.approved)
})

test("diplomacy only accepts allied bot masters and never speaks for a player guild", () => {
  const a = chief(0), b = chief(1), c = chief(2)
  const guilds = controller([a, b, c])
  guilds.tick(10000)
  assert.ok(a.calls.some(([action, target]) => action === "guildOppose" && target === b.accountId))
  for (const other of [a, b, member(99)]) guilds.onEvent(c, { type: "guildAllyRequest", accountId: other.accountId, name: other.guildName })
  assert.deepEqual(c.calls.filter(call => call[0] === "guildAllyReply"), [["guildAllyReply", a.accountId, true]])
  a.guildName = "Player Guild"
  guilds.onEvent(a, { type: "guildAllyRequest", accountId: c.accountId, name: c.guildName })
  assert.equal(a.calls.some(([action]) => action === "guildAllyReply"), false)
})

test("leaders recruit complementary independent bots and leave seats for players", () => {
  const leader = chief(0)
  const support = member(7, { job: { archetype: "support" } })
  const bots = [leader, member(2, { companion: { owner: {} } }), member(3, { companion: { pending: {} } }),
    member(4, { party: {} }), member(5, { guildId: 42 }), member(6), support, member(8)]
  const guilds = controller(bots)
  guilds.tick(10000)
  assert.deepEqual(leader.calls.at(-1), ["guildInvite", support.plan.name])
  leader.guildSize = 4
  leader.guildRefresh = Infinity
  guilds.tick(22000)
  assert.equal(leader.calls.filter(call => call[0] === "guildInvite").length, 1)
})

test("campaigns prefer friendly defense, rival holdings, then empty castles", () => {
  const plan = owners => campaign(owners, 10, new Set([12]), new Set([11]))
  assert.deepEqual(parseWar("bifrost:war 1 0 11 12 10 0").owners, [0, 11, 12, 10, 0])
  assert.equal(parseWar("bifrost:war 1 0"), undefined)
  assert.equal(plan([0, 11, 12, 10, 0]).map, "prtg_cas04")
  assert.equal(plan([0, 11, 12, 0, 0]).action, "defend")
  assert.equal(plan([0, 11, 0, 0, 0]).map, "prtg_cas02")
  assert.equal(plan([99, 0, 0, 0, 0]).map, "prtg_cas02")
})

test("confirmed active wars muster free members, respect player orders and expire without a fresh report", () => {
  const leader = chief(0), free = member(2, { guildId: 10 }), player = member(3, { guildId: 10, guildOrder: { action: "rally" } })
  const claimed = member(4, { guildId: 10, companion: { owner: {} } })
  const guilds = controller([leader, free, player, claimed])
  const now = Date.now()
  guilds.tick(now)
  assert.equal(free.guildOrder, undefined)
  const text = "bifrost:war 1 0 0 0 0 0"
  guilds.onEvent(leader, { type: "message", channel: "guild", text }, now)
  guilds.tick(now + 500)
  assert.equal(free.guildOrder, undefined)
  leader.guildAllies.add(16)
  assert.ok(guilds.alliesFor(free.guildId).has(16))
  guilds.onEvent(leader, { type: "message", channel: "system", text }, now)
  guilds.tick(now + 1000)
  assert.equal(free.guildOrder.action, "siege")
  assert.equal(player.guildOrder.action, "rally")
  assert.equal(claimed.guildOrder, undefined)
  guilds.tick(now + 32000)
  assert.equal(free.guildOrder, undefined)
  free.map = "prtg_cas01"
  guilds.onEvent(leader, { type: "message", channel: "system", text: "bifrost:war 1 10 0 0 0 0" }, now + 33000)
  guilds.tick(now + 34000)
  assert.equal(free.guildOrder.action, "defend")
  guilds.tick(now + 45000)
  guilds.onEvent(leader, { type: "message", channel: "system", text: "bifrost:war 0" }, now + 45000)
  guilds.tick(now + 46000)
  assert.equal(free.guildOrder.action, "retreat")
  assert.equal(player.guildOrder.action, "rally")
})

test("a bot with no way to the war is left to its own life until it is on another map", () => {
  const leader = chief(0), far = member(2, { guildId: 10, map: "niflheim", stranded: "niflheim" })
  const guilds = controller([leader, far])
  const now = Date.now()
  guilds.tick(now)
  guilds.onEvent(leader, { type: "message", channel: "system", text: "bifrost:war 1 0 0 0 0 0" }, now)
  guilds.tick(now + 1000)
  assert.equal(leader.guildOrder.action, "siege")
  assert.equal(far.guildOrder, undefined)
  far.map = "prontera"
  guilds.tick(now + 2000)
  assert.equal(far.guildOrder.action, "siege")
})

test("a bot guild without an emblem gets its own once, and an emblem already set is left alone", () => {
  const leader = chief(0)
  Object.assign(leader, { guildEmblem: 0, guildRefresh: 0, guildRivals: undefined })
  const guilds = controller([leader])
  guilds.tick(10000)
  const uploads = () => leader.calls.filter(([action]) => action === "guildEmblemUpload")
  assert.equal(uploads().length, 1)
  assert.deepEqual(uploads()[0][1], packedBotEmblem(0))
  guilds.tick(20000)
  assert.equal(uploads().length, 1, "no second upload while the first is answered")
  leader.guildEmblem = 1
  guilds.tick(90000)
  assert.equal(uploads().length, 1, "a guild with an emblem keeps it")
})

test("each bot guild's emblem is a 24 by 24 bitmap rAthena accepts, and each looks different", () => {
  const pictures = []
  for (let seat = 0; seat < 4; seat++) {
    const bitmap = inflateSync(packedBotEmblem(seat))
    assert.equal(bitmap.readUInt16LE(0), 0x4d42)
    assert.equal(bitmap.readUInt32LE(2), bitmap.length)
    assert.deepEqual([bitmap.readInt32LE(18), bitmap.readInt32LE(22), bitmap.readUInt16LE(28)], [24, 24, 24])
    // rAthena refuses an emblem more than emblem_transparency_limit (80) percent see-through (clif_validate_emblem).
    const { rgba } = botEmblem(seat)
    let clear = 0
    for (let i = 3; i < rgba.length; i += 4) if (!rgba[i]) clear++
    assert.ok(clear / 576 < 0.8)
    pictures.push(Buffer.from(rgba).toString("base64"))
  }
  assert.equal(new Set(pictures).size, 4)
})

test("only guilds led by a bot founder count as bot guilds", () => {
  const owls = chief(0), hounds = chief(1)
  hounds.guildName = "Player Guild"
  const invited = member(5, { guildId: 99, guildMaster: true, guildName: "Amber Owls" })
  assert.deepEqual([...botGuildIds([owls, hounds, invited])], [10])
})
