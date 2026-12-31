// A companion's owner and its bag (server/bots/companion.mjs): the orders of the Field Journal, the hand-over of an
// item through the game's own trade, and who may start one. party-commands.test.mjs has the words of the orders.
import assert from "node:assert/strict"
import { test } from "node:test"
import { applyWorldCommand, buildWorldView, handleWorldTradeEvent } from "../bots/companion.mjs"
import { createLife } from "../world/life.mjs"

const now = 1_700_000_000_000
const owner = { accountId: 2000001, characterId: 150001 }
const leader = { accountId: owner.accountId, name: "Freya" }

// Mira, a companion of Freya's party, with a stack of potions, an armour in the bag and a staff in hand.
function companion(over = {}) {
  const sent = []
  const session = new Proxy({ idle: false }, { get: (own, name) => (name in own ? own[name] : (...args) => { sent.push([name, ...args]) }) })
  const bot = {
    session, plan: { username: "botmira", name: "Mira", level: 80, role: "helper" }, job: { id: 8, name: "Priest", archetype: "support" },
    companion: { owner }, party: {}, map: "prontera", position: { x: 150, y: 150 }, learnedSkills: new Map(), life: createLife("Mira"),
    units: new Map([[owner.accountId, { position: { x: 151, y: 151 } }]]),
    inventory: new Map([
      [3, { index: 3, id: 501, count: 10 }], [4, { index: 4, id: 2321, count: 1, location: 16 }], [5, { index: 5, id: 1601, count: 1, location: 2, equipped: 2 }],
    ]),
    ...over,
  }
  const orders = []
  const command = (action, extra = {}, by = leader) => applyWorldCommand(bot, { action, actor: owner, ...extra }, by, (order, from) => orders.push([order.action, from]))
  const event = (type, extra = {}, at = now) => handleWorldTradeEvent(bot, { type, ...extra }, at, leader)
  return { bot, sent, orders, command, event }
}

test("only its owner, leading its party, can open a trade with a companion", () => {
  const asks = (charId, by = leader, bot = companion()) => {
    handleWorldTradeEvent(bot.bot, { type: "tradeRequest", charId, name: "Freya" }, now, by)
    return bot.sent
  }
  assert.deepEqual(asks(owner.characterId), [["tradeReply", true]])
  assert.deepEqual(asks(150777), [["tradeReply", false]], "somebody else, or another character of the owner's")
  assert.deepEqual(asks(owner.characterId, { accountId: 2000009, name: "Loki" }), [["tradeReply", false]], "the owner follows somebody else's party")
  assert.deepEqual(asks(owner.characterId, leader, companion({ companion: undefined })), [["tradeReply", false]], "a bot that is nobody's companion")
})

test("an item is handed back through an ordinary trade, and the bot remembers who it traded with", t => {
  t.mock.timers.enable({ apis: ["Date"], now })
  const { bot, sent, command, event } = companion()
  command("returnItem", { index: 3, count: 4 })
  assert.deepEqual(sent, [["tradeRequest", owner.accountId]], "the player is asked first")
  event("tradeReply", { result: 3 })
  event("tradeItemAck", { index: 3, result: 0 })
  event("tradeLocked", { self: true })
  assert.deepEqual(sent.slice(1), [["tradeAdd", 3, 4], ["tradeLock"]], "its own lock is no reason to close the deal")
  event("tradeLocked", { self: false })
  assert.deepEqual(sent.at(-1), ["tradeCommit"])
  event("tradeDone", { ok: true })
  assert.equal(bot.worldTrade, undefined, "it goes back to its day")
  assert.deepEqual(bot.life.memories.map(({ kind, who }) => [kind, who]), [["trade", "Freya"]])
})

test("a trade that is declined, refused an item, cancelled or left lying is never closed by the bot", t => {
  t.mock.timers.enable({ apis: ["Date"], now })
  const accepted = ["tradeReply", { result: 3 }]
  for (const [why, events, at = now] of [
    ["declined", [["tradeReply", { result: 4 }]]],
    ["the server refused the item", [accepted, ["tradeItemAck", { index: 3, result: 1 }]]],
    ["cancelled", [accepted, ["tradeCancelled"]]],
    ["left for half a minute", [accepted], now + 30_000],
  ]) {
    const { sent, command, event } = companion()
    command("returnItem", { index: 3, count: 1 })
    for (const [type, extra] of events) event(type, extra)
    event("tradeLocked", { self: false }, at)
    assert.ok(!sent.some(([what]) => what === "tradeCommit"), why)
  }
})

test("a command the companion cannot carry out is refused with the reason, and nothing is sent", () => {
  const { sent, command } = companion()
  for (const [reason, action, extra, by] of [
    [/must be in your party, with you leading/, "order", { order: "follow" }, { accountId: 2000009, name: "Loki" }],
    [/must be in your party, with you leading/, "trade", {}, null],
    [/Unknown order/, "order", { order: "dance" }],
    [/no longer in this bag/, "equip", { index: 99 }],
    [/not equipment/, "equip", { index: 3 }],
    [/no longer carries that amount/, "returnItem", { index: 3, count: 11 }],
    [/Unequip that item/, "returnItem", { index: 5, count: 1 }],
  ]) assert.throws(() => command(action, extra, by), reason, action)
  const far = companion({ units: new Map([[owner.accountId, { position: { x: 153, y: 150 } }]]) })
  assert.throws(() => far.command("trade"), /within two cells/)
  const fighter = companion({ plan: { username: "botbg", name: "Thor", role: "battleground" } })
  assert.throws(() => fighter.command("recruit"), /not recruitable/)
  assert.deepEqual([sent, far.sent, fighter.sent], [[], [], []])
})

test("a companion sent off duty leaves the party once, however often it is told, and its bag is only shown while it is hired", t => {
  t.mock.timers.enable({ apis: ["Date"], now })
  const { bot, sent, orders, command } = companion({ partyOrder: "stay" })
  command("order", { order: "stay" })
  assert.deepEqual(orders, [["stay", "Freya"]])
  assert.equal(buildWorldView(bot, leader).inventory.length, 3)
  command("bench")
  command("release")
  assert.deepEqual(sent, [["partyLeave"]], "the server has not answered the first yet")
  assert.equal(bot.partyOrder, "follow")
  bot.companion = undefined
  assert.equal(buildWorldView(bot, undefined).inventory, undefined)
})
