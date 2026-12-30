// Bifrost's progression rules run on synthetic inventory snapshots and server replies.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { test } from "node:test"
import { batchCharacterStatements, batchLoadoutStatements, buildInventory, cards, gearScore, wear } from "../bots/builds.mjs"
import { talkNpc } from "../bots/dialogue.mjs"
import { shoppingList } from "../bots/errands.mjs"
import {
  applyEquipment, chooseGearHunt, elunium, equipmentPlan, equipmentResult, independent, magnifier, refineArmor,
} from "../bots/progression.mjs"

const knight = { job: "Knight", level: 99, role: "hunter" }
const items = new Map([[2376, { slots: 1, requiredLevel: 80 }], [2607, { slots: 1 }], [2621, { slots: 1, requiredLevel: 90 }]])
const bag = (...entries) => new Map(entries.map((item, n) => [n + 2, { index: n + 2, count: 1, identified: true, equipped: 0, ...item }]))
const armor = { id: 2376, equipped: wear.armor, refine: 3, cards: [0, 0, 0, 0] }

test("only starter kits have unfinished body armor and relocation preserves earned progress", () => {
  const sql = batchLoadoutStatements([{ bot: knight, charId: 10, starter: true }, { bot: knight, charId: 11 }])
  assert.match(sql, /\(10, 2376, 1, 16, 1, 3, 0, 0, 0, 0\)/)
  assert.match(sql, /\(11, 2376, 1, 16, 1, 9, 4105, 0, 0, 0\)/)
  const move = batchCharacterStatements([], [{ bot: knight, charId: 10, spawn: { map: "payon", x: 7, y: 9 }, moveOnly: true }])
  assert.equal(move, "UPDATE `char` SET last_map='payon', last_x=7, last_y=9 WHERE char_id=10;")
})

test("MVP estimates use actual worn equipment, excluding the bag, costumes and ammunition", () => {
  const inventory = bag(armor, { id: 1, refine: 10 }, { id: 2, equipped: wear.costumeTop }, { id: 3, equipped: wear.arrow })
  assert.equal(gearScore(knight, inventory), 1.3 / 17)
  const full = bag(...buildInventory(knight).map(([id, count, equipped, refine, ...cards]) => ({ id, count, equipped, refine, cards })))
  assert.equal(gearScore(knight, full), gearScore(knight))
})

test("a class build reserves usable drops, respects filled slots and honors the safe limit", () => {
  const bag1 = bag(armor, { id: cards.marc }, { id: elunium })
  const plan = equipmentPlan(knight, bag1, items)
  assert.equal(plan.action.type, "compound")
  assert.equal(plan.refine.index, 2)
  assert.ok(plan.keep.has(cards.marc) && plan.keep.has(elunium))
  const full = equipmentPlan(knight, bag({ ...armor, refine: 4, cards: [4003] }, { id: cards.marc }, { id: elunium }), items)
  assert.equal(full.action, undefined)
  assert.equal(full.refine, undefined)
  assert.ok(!full.goals.includes(cards.marc) && !full.goals.includes(elunium))
  for (const flags of [{ favorite: true }, { damaged: true }]) {
    assert.equal(equipmentPlan(knight, bag({ ...armor, ...flags }, { id: cards.marc }), items).action, undefined)
  }
})

test("a low-level Knight can improve an empty Clip and will not discard it once carded", () => {
  const clip = { id: 2607, equipped: wear.accRight }
  const inventory = bag(clip, { id: cards.mantis })
  const plan = equipmentPlan({ ...knight, level: 65 }, inventory, items)
  assert.equal(plan.action.card.id, cards.mantis)
  inventory.get(2).cards = [cards.mantis]
  assert.equal(equipmentPlan(knight, inventory, items).action, undefined)
  inventory.set(4, { index: 4, id: 2621, count: 1, equipped: 0, identified: true })
  const upgrade = equipmentPlan(knight, inventory, items).action
  assert.equal(upgrade.type, "compound")
  assert.equal(upgrade.piece.index, 4)
  assert.equal(upgrade.mask, 0)
  equipmentResult(inventory, { type: "cardCompounded", ok: true, cardIndex: 3, equipIndex: 4 })
  assert.equal(equipmentPlan(knight, inventory, items).action.type, "equip")
  assert.equal(inventory.get(2).equipped, wear.accRight)
})

test("a newly wearable drop goes through identification before equipping", () => {
  const inventory = bag({ id: 2621, identified: false })
  assert.equal(equipmentPlan(knight, inventory, items).needsLens, true)
  const goods = [{ id: magnifier, price: 40 }]
  assert.deepEqual(shoppingList(goods, inventory, { zeny: 40, needsLens: true }), [{ id: magnifier, amount: 1 }])
  assert.deepEqual(shoppingList(goods, inventory, { zeny: 39, needsLens: true }), [])
  inventory.set(3, { id: magnifier, index: 3, count: 1 })
  assert.equal(equipmentPlan(knight, inventory, items).action.type, "identify")
  equipmentResult(inventory, { type: "itemIdentified", ok: true, index: 2 })
  assert.equal(equipmentPlan(knight, inventory, items).action.mask, wear.accRight)
})

test("a hunt excludes unreachable and over-level mobs and weighs spawn density against travel", () => {
  const sources = new Map([[elunium, [
    { map: "shut", mob: 1, level: 1, yield: 300 },
    { map: "hard", mob: 2, level: 86, yield: 200 },
    { map: "local", mob: 3, level: 75, yield: 90 },
    { map: "far", mob: 4, level: 70, yield: 120 },
  ]]])
  const cost = map => ({ local: 0, hard: 1, far: 4 })[map]
  assert.equal(chooseGearHunt([elunium], sources, 85, cost).mob, 3)
  assert.equal(chooseGearHunt([elunium], sources, 60, cost), undefined)
})

test("companions, pending recruits, party members and occupied bots cannot change gear", () => {
  for (const state of [{ companion: { owner: {}, benched: true } }, { companion: { pending: {} } }, { party: {} },
    { guildOrder: {} }, { marketOpen: true }, { dead: true }]) assert.equal(independent(state), false)
})

test("card rejection restores the same slot and a confirmed success consumes just one card", async () => {
  for (const accept of [false, true]) {
    const inventory = bag(armor, { id: cards.marc, count: 2 })
    const action = equipmentPlan(knight, inventory, items).action
    let receive
    const bot = {
      inventory,
      until: match => new Promise(resolve => { receive = event => { assert.ok(match(event)); resolve(event) } }),
      session: {
        unequip(index) {
          inventory.get(index).equipped = 0
          receive({ type: "unequipResult", index, ok: true })
        },
        cardTargets() { receive({ type: "cardTargets", indices: accept ? [2] : [] }) },
        cardCompound(cardIndex, equipIndex) {
          assert.ok(accept)
          const result = { type: "cardCompounded", equipIndex, cardIndex, ok: true }
          equipmentResult(inventory, result)
          receive(result)
        },
        equip(index, mask) {
          inventory.get(index).equipped = mask
          receive({ type: "equipResult", index, ok: true })
        },
      },
    }
    assert.equal(await applyEquipment(bot, action, () => true), accept)
    assert.equal(inventory.get(2).equipped, wear.armor)
    assert.equal(inventory.get(2).cards[0], accept ? cards.marc : 0)
    assert.equal(inventory.get(3).count, accept ? 1 : 2)
  }
})

test("the refiner is told the body armor and one Yes, only for armor below +4, and never a second Yes", async () => {
  for (const [refine, allowed, risky, expected] of [
    [3, true, false, ["Body-[Full Plate Armor]", "Yes"]],
    [4, true, false, []],
    [3, false, false, []],
    // A host's own chances: the refiner warns that the armor may break and asks again.
    [3, true, true, ["Body-[Full Plate Armor]", "Yes"]],
  ]) {
    const chosen = []
    // rAthena's refinemain: a menu with blank rows for the empty slots, the offer, then the warning when it can break.
    const menus = [["Head-[Helm]", "Body-[Full Plate Armor]", "", ""], ["Yes", "No"], ...(risky ? [["Yes", "No"]] : [])]
    const queue = menus.flatMap((options, at) => [{ type: "npcSay", id: 7, text: `page ${at}` }, { type: "npcNext", id: 7 }, { type: "npcMenu", id: 7, options }])
    queue.push({ type: "npcClose", id: 7 })
    const bot = { random: () => 0, session: {} }
    const next = () => { const event = queue.shift(); bot.npcQueue.push(event); if (bot.npcWake) bot.npcWake(); if (event?.type === "npcSay") next() }
    bot.session = {
      talkToNpc: next, npcContinue: next,
      npcSelect(id, choice) {
        if (choice === 255) { chosen.push("cancel"); return }
        chosen.push(menus.shift().filter(Boolean)[choice - 1])
        next()
      },
      npcCancel() {},
    }
    await refineArmor(matchers => talkNpc(bot, () => false, 7, matchers), { ...armor, index: 2, refine }, () => allowed)
    assert.deepEqual(chosen, risky ? [...expected, "cancel"] : expected)
  }
})

test("a milestone pack is given only when the bag can take all of it, and holds what its message says", async () => {
  const script = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "npc", "bifrost_progression.txt"), "utf8")
  const claim = script.slice(script.indexOf("	switch (.@pick) {"), script.indexOf("	bifrost_milestones |= .@bit;") + 2000)
  const refused = claim.indexOf("if (!checkweight2(.@item, .@count))")
  assert.ok(refused > 0 && refused < claim.indexOf("bifrost_milestones |= .@bit;"), "the weight is looked at before the claim is noted")
  assert.ok(claim.indexOf("bifrost_milestones |= .@bit;") < claim.indexOf("getitem .@item[.@i], .@count[.@i];"))
  const packs = [...claim.matchAll(/case (\d):.*\n\t\t\tsetarray \.@item, ([\d, ]+);\n\t\t\tsetarray \.@count, ([\d, ]+);/g)]
    .map(([, pick, items, counts]) => [Number(pick), items.split(", ").map(Number), counts.split(", ").map(Number)])
  assert.deepEqual(packs.map(([pick]) => pick), [1, 2, 3, 4, 5, 6, 7])
  for (const [pick, items, counts] of packs) assert.equal(items.length, counts.length, `pack ${pick}`)
  assert.deepEqual(packs[0], [1, [501, 601, 602], [50, 30, 10]])
})

test("the refiners talk instead of opening a window the client does not have", async () => {
  const start = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "start.sh"), "utf8")
  assert.match(start, /cat > conf\/import\/battle_conf\.txt <<'EOF'\n(?:.+\n)*?feature\.refineui: off\n/)
})

test("nothing the Kafra Boutique sells brings back the Zeny its points cost", async () => {
  const script = await readFile(path.join(import.meta.dirname, "..", "..", "rathena", "npc", "bifrost_cashshop.txt"), "utf8")
  const list = name => [...script.matchAll(new RegExp(`setarray \\.@${name}\\[0\\],([^;]+);`, "g"))].flatMap(([, values]) => values.split(",").map(Number))
  const [ids, prices, amounts] = ["ids", "prices", "qty"].map(list)
  assert.ok(ids.length > 30 && ids.length === prices.length && ids.length === amounts.length)
  // 100,000 Zeny buys 10 points. The +10 stat foods are the only goods worth much to a shop: half of their Buy
  // of 100,000 (db/pre-re/item_db_usable.yml), and 24% more with Overcharge 10.
  assert.ok(script.includes("100,000z -> 10 KP"))
  const foods = [12075, 12080, 12085, 12090, 12095, 12100]
  for (const id of foods) {
    const at = ids.indexOf(id)
    assert.ok(at >= 0 && prices[at] * 10000 > amounts[at] * 50000 * 1.24, `${id} sells for more than it costs`)
  }
})
