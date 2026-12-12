// Synthetic bot sessions exercise Bifrost's guild decisions without changing a player's guild or WoE clock.
import assert from "node:assert/strict"
import { test } from "node:test"
import { campaign, createGuilds, guildFounders, parseWar } from "../bots/guilds.mjs"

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
