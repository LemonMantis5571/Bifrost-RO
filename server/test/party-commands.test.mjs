// The commands players give bots: the companion window's order buttons and the words typed in party chat or a
// whisper (bots/social.mjs). Pinned so that a change to how one is read cannot quietly change another: when the buff
// command came to read the words of a request, the window's Buff button, which sent none, stopped working.
import assert from "node:assert/strict"
import test from "node:test"
import { readBuffRequest } from "../bots/buffs.mjs"
import { companionCommand, companionOrders, parseCommand } from "../bots/social.mjs"

const names = ["Galen", "Vaelane"]

test("every order the companion window can send means what typing its word in party chat means", () => {
  for (const order of companionOrders) {
    assert.deepEqual(companionCommand(order, "Galen"), { action: order, targetBot: "Galen", raw: order }, order)
  }
  // The Buff button asks for the common buffs on the whole party, as "buff" typed in chat does.
  assert.deepEqual(readBuffRequest(companionCommand("buff", "Galen").raw, names), { buffs: [], common: true, everyone: true })
  // The window's own buttons (client/ui/world.mjs) are all among them.
  for (const button of ["follow", "stay", "buff", "heal", "res", "portal"]) assert.ok(companionOrders.includes(button), button)
  // Anything else is no order: the world service turns it down before a bot sees it.
  for (const order of ["dance", "sit", "", undefined]) assert.equal(companionCommand(order, "Galen"), undefined, String(order))
})

test("the words players type keep giving the commands they always gave", () => {
  const typed = {
    follow: ["follow", "come", "regroup", "with me", "on me"],
    stay: ["stay", "hold", "wait", "stop", "brb"],
    sit: ["sit"],
    stand: ["stand", "get up"],
    portal: ["go", "portal", "next", "warp"],
    tower: ["et", "endless", "tower"],
    buff: ["buff", "buffs", "bless", "agi", "kyrie", "magni", "assumptio", "buffs please"],
    heal: ["heal", "heals", "hp", "sanc"],
    res: ["res", "rez", "revive"],
    sp: ["sp", "mana"],
    aggressive: ["attack", "push", "aggressive"],
    defensive: ["defensive", "passive", "safe"],
    reset: ["reset", "town"],
    leave: ["leave", "bye"],
    status: ["status", "report"],
    help: ["help", "commands"],
  }
  for (const [action, lines] of Object.entries(typed)) {
    for (const line of lines) {
      // As party chat delivers it ("Name : text"), and addressed to one bot.
      assert.equal(parseCommand(`Sohvi : ${line}`, names)?.action, action, line)
      assert.deepEqual([parseCommand(`Galen ${line}`, names)?.action, parseCommand(`Galen ${line}`, names)?.targetBot], [action, "Galen"], `Galen ${line}`)
    }
  }
  // Ordinary talk is left to conversation.
  for (const line of ["hi", "nice drop", "agi stat?", "thanks for the buffs"]) assert.equal(parseCommand(`Sohvi : ${line}`, names), undefined, line)
})
