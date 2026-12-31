// The item tooltip shows each fact once: from the game's own description when it has the line, otherwise
// from the item's data.
import assert from "node:assert/strict"
import { test } from "node:test"

// A very small stand-in for the DOM, enough for the el() helper and the tooltip.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.textContent = ""; this.className = "" }
  setAttribute() {}
  addEventListener() {}
  append(...nodes) { this.children.push(...nodes) }
  get text() { return [this.textContent, ...this.children.map(child => child.text)].join(" ").trim() }
}
globalThis.document = { createElement: tag => new Node(tag), addEventListener() {}, body: new Node("body") }

const { equippedRefineTotals, formatRefineBonus, itemDisplayName, itemTooltip, refineBonus } = await import("../ui/inventory.mjs")
const { decodeMapPacket } = await import("../map-events.mjs")
const { cardCompound, cardTargets, identifyItem, rememberWarp, selectWarp } = await import("../protocol.mjs")
const { GameState } = await import("../state.mjs")
const lines = tooltip => tooltip.children.map(child => child.text.replace(/ +/g, " "))

test("a described item does not repeat its weight, type or attack", () => {
  const knife = { name: "Knife", type: "Weapon", weight: 40, atk: 17, def: 0, slots: 3, requiredLevel: 0, description: ["A simple knife.", "", "Type: Dagger", "Attack: 17", "Weight: 40", "Weapon Level: 1"] }
  const shown = lines(itemTooltip(knife, { identified: true }))
  assert.equal(shown[0], "Knife [3]")
  assert.equal(shown.filter(line => /^Weight/.test(line)).length, 1)
  assert.equal(shown.filter(line => /^Type/.test(line)).length, 1)
  assert.equal(shown.filter(line => /^Attack/.test(line)).length, 1)
  assert.ok(shown.some(line => line === "Slots 3"), "Slots is not in the text, so the data supplies it")
})

test("an item without its own lines shows the facts from its data", () => {
  const potion = { name: "Red Potion", type: "Healing Item", weight: 7, atk: 0, def: 0, slots: 0, requiredLevel: 0, description: ["Restores 45-65 HP."] }
  const shown = lines(itemTooltip(potion, { identified: true }))
  assert.deepEqual(shown, ["Red Potion", "Type Healing Item", "Weight 7", "Restores 45-65 HP."])
})

test("the spaced form 'Weight : 3' counts as stated, and an unidentified item hides its name and identified stats", () => {
  const cake = { name: "Cake", type: "Etc", weight: 3, atk: 50, description: ["A delicious cake.", "Weight : 3"] }
  assert.equal(lines(itemTooltip(cake, { identified: true })).join("|"), "Cake|Type Etc|Attack 50|A delicious cake.|Weight : 3")
  assert.equal(lines(itemTooltip(cake, { identified: false })).join("|"), "Unidentified item|Type Etc|Weight 3")
})

test("compounded cards are listed in the tooltip", () => {
  const blade = { name: "Blade", type: "Weapon", weight: 70, atk: 53, slots: 4, description: [] }
  const locale = { item: id => ({ name: id === 4035 ? "Hydra Card" : `Card #${id}` }) }
  const shown = lines(itemTooltip(blade, { identified: true, refine: 7, cards: [4035, 0, 0, 0] }, locale))
  assert.equal(shown[0], "+7 Blade [4]")
  assert.ok(shown.includes("Cards Hydra Card"))
})

test("tooltip lines receive semantic classes for bonuses, penalties, metadata, and requirements", () => {
  const ears = {
    name: "Hyuke's Black Cat Ears", category: "armor", type: "Armor", weight: 20, def: 4, requiredLevel: 45,
    description: ["Wickebine's black cat ears.", "FLEE +10", "Increases Critical Damage by 10%.", "DEF -2", "Type: Headgear", "Requirement:", "Base Level 45"],
  }
  const tip = itemTooltip(ears, { identified: true })
  const byClass = cls => tip.children.filter(c => (c.className ?? "").split(" ").includes(cls)).map(c => c.text.replace(/ +/g, " "))
  assert.deepEqual(byClass("tip-lore"), ["Wickebine's black cat ears."])
  assert.deepEqual(byClass("tip-bonus"), ["FLEE +10", "Increases Critical Damage by 10%."])
  assert.deepEqual(byClass("tip-penalty"), ["DEF -2"])
  assert.deepEqual(byClass("tip-meta"), ["Type: Headgear"])
  assert.deepEqual(byClass("tip-head"), ["Requirement:"])
  assert.deepEqual(byClass("tip-req"), ["Base Level 45"])
})

test("tooltips render card illustrations, item collection art, and visual slot pips when assets are provided", () => {
  const fakeAssets = { image: () => Promise.resolve(null) }
  const card = {
    name: "Poring Card", category: "card", type: "Card", weight: 1, slots: 0,
    illustration: `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/cardbmp/poring.bmp`,
    description: ["LUK + 2", "Perfect Dodge + 1"],
  }
  const cardTip = itemTooltip(card, { identified: true }, undefined, fakeAssets)
  assert.equal(cardTip.className, "tip-card-wrap")
  assert.equal(cardTip.children[0].className, "tip-card-art")

  const helm = {
    name: "Valkyrie Helm", category: "armor", type: "Armor", weight: 100, def: 5, slots: 1,
    collection: `data/texture/${String.fromCodePoint(0xc720, 0xc800, 0xc778, 0xd130, 0xd398, 0xc774, 0xc2a4)}/collection/valk.bmp`,
    description: ["MDEF + 5"],
  }
  const helmTip = itemTooltip(helm, { identified: true, refine: 4, cards: [0, 0, 0, 0] }, undefined, fakeAssets)
  assert.equal(helmTip.className, "tip-item-wrap")
  assert.equal(itemDisplayName(helm, { identified: true, refine: 4 }), "+4 Valkyrie Helm [1]")
  assert.ok(helmTip.children.some(c => c?.className === "tip-slot-row"))
})

test("card compounding protocol packets and state update inventory and gear cards", () => {
  const req = cardTargets(12)
  assert.deepEqual([...req], [0x7a, 0x01, 12, 0])
  const comp = cardCompound(12, 5)
  assert.deepEqual([...comp], [0x7c, 0x01, 12, 0, 5, 0])

  // ZC_ITEMCOMPOSITION_LIST (0x017b) with two eligible equipment indices (5 and 9).
  const listBytes = new Uint8Array([0x7b, 0x01, 8, 0, 5, 0, 9, 0])
  assert.deepEqual(decodeMapPacket(0x017b, listBytes), { type: "cardTargets", indices: [5, 9] })

  // ZC_ACK_ITEMCOMPOSITION (0x017d) success (result 0).
  const ackBytes = new Uint8Array([0x7d, 0x01, 5, 0, 12, 0, 0])
  assert.deepEqual(decodeMapPacket(0x017d, ackBytes), { type: "cardCompounded", equipIndex: 5, cardIndex: 12, ok: true })

  const state = new GameState()
  state.items.set(5, { index: 5, id: 2202, kind: 4, count: 1, equipped: 0, cards: [0, 0, 0, 0] })
  state.items.set(12, { index: 12, id: 4001, kind: 6, count: 2, equipped: 0, cards: [0, 0, 0, 0] })
  state.startCardCompound(12)
  state.apply({ type: "cardTargets", indices: [5] })
  assert.deepEqual(state.cardCompound, { cardIndex: 12, targets: [5] })
  state.apply({ type: "cardCompounded", equipIndex: 5, cardIndex: 12, ok: true })
  assert.equal(state.cardCompound, undefined)
  assert.deepEqual(state.items.get(5).cards, [4001, 0, 0, 0])
  assert.equal(state.items.get(12).count, 1)
})

test("0x0b09 normal inventory list never treats where a card or an arrow could go as being worn", () => {
  // Build a 0x0b09 packet with 2 normal items (34 bytes each):
  // 1) Incubus Card (id 4279, kind 6) with WearState = 0x0301 (Upper/Mid/Lower headgear compound mask)
  // 2) Arrow (id 1750, kind 10) with WearState = 0x8000 (the ammunition's place, also while it is in the bag)
  const buf = new Uint8Array(5 + 34 * 2)
  const view = new DataView(buf.buffer)
  view.setUint16(0, 0x0b09, true)
  view.setUint16(2, buf.length, true)
  buf[4] = 0 // bag inventory
  // Card at offset 5
  view.setUint16(5, 3, true) // index
  view.setUint32(7, 4279, true) // Incubus Card
  buf[11] = 6 // IT_CARD
  view.setInt16(12, 1, true) // count
  view.setUint32(14, 0x0301, true) // compoundable headgear mask in WearState
  buf[38] = 1 // identified
  // Arrow at offset 39
  view.setUint16(39, 4, true) // index
  view.setUint32(41, 1750, true) // Arrow
  buf[45] = 10 // IT_AMMO
  view.setInt16(46, 500, true) // count
  view.setUint32(48, 0x8000, true) // the place for ammunition
  buf[72] = 1 // identified

  const decoded = decodeMapPacket(0x0b09, buf)
  assert.equal(decoded.items.length, 2)
  assert.equal(decoded.items[0].equipped, 0, "cards must never appear as equipped gear")
  assert.equal(decoded.items[0].location, 0x0301, "cards preserve their compound location mask")
  assert.equal(decoded.items[1].equipped, 0, "arrows nobody put on stay in the bag, where they can be put on")
  assert.equal(decoded.items[1].location, 0x8000)
  // The server names the arrows that are worn after the list.
  const state = new GameState()
  state.apply(decoded)
  state.apply(decodeMapPacket(0x013c, Uint8Array.of(0x3c, 0x01, 4, 0)))
  assert.equal(state.items.get(4).equipped, 0x8000)
})

test("identify, teleport/warp list, /memo, skill cooldown, and broken-gear packets work end to end", () => {
  // Identify request (0x0178), list (0x0177), and ack (0x0179).
  assert.deepEqual([...identifyItem(7)], [0x78, 0x01, 7, 0])
  assert.deepEqual(decodeMapPacket(0x0177, new Uint8Array([0x77, 0x01, 8, 0, 7, 0, 9, 0])), { type: "identifyList", indices: [7, 9] })
  assert.deepEqual(decodeMapPacket(0x0179, new Uint8Array([0x79, 0x01, 7, 0, 0])), { type: "itemIdentified", index: 7, ok: true })

  // Warp list (0x0abe), destination select (0x011b), and /memo (0x011d / 0x011e).
  const warpPkt = new Uint8Array(6 + 32)
  const wv = new DataView(warpPkt.buffer)
  wv.setUint16(0, 0x0abe, true)
  wv.setUint16(2, warpPkt.length, true)
  wv.setUint16(4, 26, true) // Teleport
  warpPkt.set(new TextEncoder().encode("Random"), 6)
  warpPkt.set(new TextEncoder().encode("prontera.gat"), 22)
  assert.deepEqual(decodeMapPacket(0x0abe, warpPkt), { type: "warpList", skill: 26, maps: ["Random", "prontera.gat"] })
  const sel = selectWarp(26, "Random")
  assert.equal(sel.length, 20)
  assert.equal(new DataView(sel.buffer).getUint16(0, true), 0x011b)
  assert.deepEqual([...rememberWarp()], [0x1d, 0x01])
  assert.deepEqual(decodeMapPacket(0x011e, new Uint8Array([0x1e, 0x01, 0])), { type: "memoResult", result: 0 })

  // Skill cooldown (0x043d) & GameState updates.
  const cdBuf = new Uint8Array(8)
  const cdv = new DataView(cdBuf.buffer)
  cdv.setUint16(0, 0x043d, true)
  cdv.setUint16(2, 271, true)
  cdv.setUint32(4, 5000, true)
  assert.deepEqual(decodeMapPacket(0x043d, cdBuf), { type: "skillCooldown", skill: 271, duration: 5000 })

  const state = new GameState()
  state.accountId = 100
  state.items.set(7, { index: 7, id: 1201, kind: 5, count: 1, identified: false, damaged: true })
  state.apply({ type: "identifyList", indices: [7] })
  assert.deepEqual(state.identifyList, [7])
  state.apply({ type: "itemIdentified", index: 7, ok: true })
  assert.equal(state.items.get(7).identified, true)
  state.apply({ type: "skillCooldown", skill: 271, duration: 5000 })
  assert.ok(state.cooldowns.get(271).until > Date.now())
  state.apply({ type: "look", id: 100, part: 6, value: 4 })
  assert.equal(state.self.hairColor, 4)

  // Broken gear displays a warning line in tooltip.
  const brokenTip = lines(itemTooltip({ name: "Knife", type: "Weapon", weight: 40, atk: 17, slots: 3, description: [] }, { identified: true, damaged: true }))
  assert.ok(brokenTip.some(line => /Broken/i.test(line)))

  // ZC_HIGHJUMP (0x01ff) and ZC_FASTMOVE (0x08d2, Body Relocation / Snap) decode cleanly.
  const fm = new Uint8Array(10)
  const fmv = new DataView(fm.buffer)
  fmv.setUint16(0, 0x08d2, true)
  fmv.setUint32(2, 2000001, true)
  fmv.setInt16(6, 155, true)
  fmv.setInt16(8, 190, true)
  assert.deepEqual(decodeMapPacket(0x08d2, fm), { type: "fastMove", id: 2000001, position: { x: 155, y: 190 } })
  fmv.setUint16(0, 0x01ff, true)
  assert.deepEqual(decodeMapPacket(0x01ff, fm), { type: "jump", id: 2000001, position: { x: 155, y: 190 } })
})

test("Pre-Renewal refine bonus calculates exact weapon ATK, over-upgrade bonus, and armor DEF", () => {
  // Weapon Lv.1..4 at safe limit and +10 (matching db/pre-re/refine.yml)
  const lv1 = { name: "Knife", category: "weapon", type: "Weapon", weaponLevel: 1, atk: 17, description: [] }
  assert.deepEqual(refineBonus(lv1, { refine: 7 }), { kind: "weapon", refine: 7, weaponLevel: 1, atk: 14, overMax: 0 })
  assert.equal(formatRefineBonus(refineBonus(lv1, { refine: 7 })), "+14 ATK")
  assert.deepEqual(refineBonus(lv1, { refine: 10 }), { kind: "weapon", refine: 10, weaponLevel: 1, atk: 20, overMax: 9 })
  assert.equal(formatRefineBonus(refineBonus(lv1, { refine: 10 })), "+20 ATK (+0~9 over)")

  const lv2 = { name: "Jur", category: "weapon", type: "Weapon", weaponLevel: 2, atk: 125, description: [] }
  assert.deepEqual(refineBonus(lv2, { refine: 10 }), { kind: "weapon", refine: 10, weaponLevel: 2, atk: 30, overMax: 20 })

  const lv3 = { name: "Damascus", category: "weapon", type: "Weapon", weaponLevel: 3, atk: 118, description: [] }
  assert.deepEqual(refineBonus(lv3, { refine: 10 }), { kind: "weapon", refine: 10, weaponLevel: 3, atk: 50, overMax: 40 })

  const lv4 = { name: "Kaiser Knuckle", category: "weapon", type: "Weapon", weaponLevel: 4, atk: 110, description: ["Attack: 110", "Weapon Level: 4"] }
  assert.deepEqual(refineBonus(lv4, { refine: 4 }), { kind: "weapon", refine: 4, weaponLevel: 4, atk: 28, overMax: 0 })
  assert.deepEqual(refineBonus(lv4, { refine: 10 }), { kind: "weapon", refine: 10, weaponLevel: 4, atk: 70, overMax: 78 })
  assert.equal(formatRefineBonus(refineBonus(lv4, { refine: 10 })), "+70 ATK (+0~78 over)")

  // Tooltip always displays the Refine Bonus row even when base Attack is already in the description.
  const tipLines = lines(itemTooltip(lv4, { identified: true, refine: 10 }))
  assert.ok(tipLines.includes("Refine Bonus +70 ATK (+0~78 over)"))

  // Armor gives +0.7 DEF per refine.
  const armor = { name: "Valkyrie Armor", category: "armor", type: "Armor", def: 6, description: [] }
  assert.equal(formatRefineBonus(refineBonus(armor, { refine: 7 })), "+4.9 DEF")
  assert.equal(formatRefineBonus(refineBonus(armor, { refine: 10 })), "+7 DEF")

  // Equipped totals aggregate across weapons and armors.
  const fakeLocale = { item: id => (id === 1 ? lv4 : armor) }
  const totals = equippedRefineTotals([
    { id: 1, refine: 10, equipped: 0x002 },
    { id: 2, refine: 7, equipped: 0x010 },
    { id: 3, refine: 10, equipped: 0x100 },
  ], fakeLocale)
  assert.equal(totals.atk, 70)
  assert.equal(totals.overMax, 78)
  assert.equal(totals.def, 11.9)
  assert.equal(totals.weapons.length, 1)
  assert.equal(totals.armors.length, 2)
})
