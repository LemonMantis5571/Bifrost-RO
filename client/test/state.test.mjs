import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { decodeMapPacket } from "../map-events.mjs"
import { isMvpMob, monsterHealth } from "../mvp.mjs"
import { PacketStream, lengths } from "../protocol.mjs"
import { GameState } from "../state.mjs"
import { ui } from "../strings.mjs"

function replay() {
  const state = new GameState()
  const capture = new Uint8Array(readFileSync(new URL("./fixtures/map-login.bin", import.meta.url)))
  for (const frame of new PacketStream(lengths.map).push(capture)) {
    const event = decodeMapPacket(frame.id, frame.bytes)
    if (event) state.apply(event)
  }
  return state
}

test("replaying a real session start fills in stats, inventory, skills and nearby NPCs", () => {
  const state = replay()
  assert.equal(state.self.statusPoints, 48)
  assert.equal(state.self.stats.str, 1)
  assert.ok(state.self.maxHp > 0 && state.self.maxSp > 0)
  assert.equal(state.inventoryReady, true)
  assert.deepEqual([...state.items.values()].map(item => item.id).sort(), [1201, 2301, 23484])
  assert.deepEqual(state.equipment.map(item => item.id).sort(), [1201, 2301])
  assert.deepEqual([...state.skills.keys()], [1])
  assert.equal(state.entities.size, 7)
  assert.equal(state.chat.at(-1).text.startsWith("Welcome to rAthena"), true)
})

test("items are added, stacked and removed as the server reports it", () => {
  const state = replay()
  state.apply({ type: "itemAdded", item: { index: 9, id: 501, count: 3, kind: 0, equipped: 0, location: 0 } })
  state.apply({ type: "itemAdded", item: { index: 9, id: 501, count: 2, kind: 0, equipped: 0, location: 0 } })
  assert.equal(state.items.get(9).count, 5)
  state.apply({ type: "itemRemoved", index: 9, count: 2 })
  assert.equal(state.items.get(9).count, 3)
  state.apply({ type: "itemRemoved", index: 9, count: 3 })
  assert.equal(state.items.has(9), false)
})

test("an NPC conversation walks through text, a pause, a menu and a close", () => {
  const state = new GameState()
  state.apply({ type: "npcSay", id: 7, text: "Hello" })
  state.apply({ type: "npcSay", id: 7, text: "traveller" })
  state.apply({ type: "npcNext", id: 7 })
  assert.deepEqual([state.npc.lines, state.npc.waiting], [["Hello", "traveller"], true])
  state.apply({ type: "npcSay", id: 7, text: "Choose" })
  assert.deepEqual(state.npc.lines, ["Choose"])
  state.apply({ type: "npcMenu", id: 7, options: ["Yes", "No"] })
  assert.deepEqual(state.npc.menu, ["Yes", "No"])
  state.apply({ type: "npcClose", id: 7 })
  assert.equal(state.npc.closed, true)
})

test("NPC names lose their unique suffix when displayed", () => {
  assert.equal(GameState.displayName("Guide#01prontera"), "Guide")
  assert.equal(GameState.displayName("Kafra Employee"), "Kafra Employee")
})

test("an item someone else uses nearby leaves the player's own bag alone", () => {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "itemAdded", item: { index: 4, id: 501, count: 5 } })
  // The server tells everyone in sight that an item was used, with the user's account id.
  const used = { type: "itemUsed", index: 4, id: 501, remaining: 0, ok: true }
  state.apply({ ...used, user: 2000002 })
  assert.equal(state.items.get(4).count, 5)
  state.apply({ ...used, user: 2000001, remaining: 4 })
  assert.equal(state.items.get(4).count, 4)
  state.apply({ ...used, user: 2000001 })
  assert.equal(state.items.has(4), false)
})

test("ammunition stacks properly, equips via 0x013c, and decrements without wiping the stack", () => {
  const state = new GameState()
  state.apply({ type: "itemAdded", item: { index: 5, id: 1750, count: 100, kind: 10, equipped: 0, location: 0x8000 } })
  state.apply({ type: "itemAdded", item: { index: 5, id: 1750, count: 50, kind: 10, equipped: 0, location: 0x8000 } })
  assert.equal(state.items.get(5).count, 150)
  state.apply({ type: "ammoEquipped", index: 5 })
  assert.equal(state.items.get(5).equipped, 0x8000)
  // Firing one arrow decrements the stack instead of deleting all 150 arrows.
  state.apply({ type: "itemRemoved", index: 5, count: 1 })
  assert.equal(state.items.get(5).count, 149)
  // Equipping another arrow type clears the old one.
  state.apply({ type: "itemAdded", item: { index: 6, id: 1751, count: 20, kind: 10, equipped: 0, location: 0x8000 } })
  state.apply({ type: "ammoEquipped", index: 6 })
  assert.equal(state.items.get(5).equipped, 0)
  assert.equal(state.items.get(6).equipped, 0x8000)
})

test("npcClose clears lingering menu and waiting flags so dialogs never stick", () => {
  const state = new GameState()
  state.apply({ type: "npcSay", id: 9, text: "Pick one" })
  state.apply({ type: "npcMenu", id: 9, options: ["Stay", "Leave"] })
  state.apply({ type: "npcClose", id: 9 })
  assert.equal(state.npc.closed, true)
  assert.equal(state.npc.waiting, false)
  assert.equal(state.npc.menu, undefined)
  assert.equal(state.npc.input, undefined)
})

test("npcSay after npcInput starts a fresh page and advances the Next page counter", () => {
  const state = new GameState()
  state.apply({ type: "npcSay", id: 12, text: "[Item Search]" })
  state.apply({ type: "npcSay", id: 12, text: "Enter a name" })
  state.apply({ type: "npcNext", id: 12 })
  const firstPage = state.npc.page
  state.apply({ type: "npcInput", id: 12, kind: "text" })
  // Simulate client clearing npc.input right when submitting the text box.
  state.npc.input = undefined
  state.apply({ type: "npcSay", id: 12, text: "[Item Search]" })
  state.apply({ type: "npcSay", id: 12, text: "Found 8 items." })
  state.apply({ type: "npcNext", id: 12 })
  assert.deepEqual(state.npc.lines, ["[Item Search]", "Found 8 items."])
  assert.equal(state.npc.waiting, true)
  assert.ok(state.npc.page > firstPage)
})

test("cutins and spirit sphere counts update state and clear cleanly", () => {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "cutin", name: "kafra_04", position: 2 })
  assert.deepEqual(state.cutin, { name: "kafra_04", position: 2 })
  state.apply({ type: "cutin", name: "", position: 255 })
  assert.equal(state.cutin, undefined)
  state.apply({ type: "cutin", name: "kafra_01", position: 0 })
  state.apply({ type: "changeMap", map: "prontera.gat" })
  assert.equal(state.cutin, undefined)

  state.apply({ type: "spirits", id: 2000001, count: 5, kind: "spirit" })
  assert.equal(state.self.spirits, 5)
  state.apply({ type: "spirits", id: 2000002, count: 3, kind: "spirit" })
  assert.equal(state.self.spirits, 5)
})

test("MVP overhead bars stay identifiable from first sight to low HP and disappear on death", () => {
  const boss = { job:1492 }
  assert.deepEqual(monsterHealth(boss, false), { boss:true, shown:true, share:1 })
  assert.deepEqual(monsterHealth({ ...boss, hp:1, maxHp:100 }, false), { boss:true, shown:true, share:0.01 })
  assert.equal(monsterHealth({ ...boss, dead:true }, true).shown, false)
  const mob = { job:1002, maxHp:50, hp:50 }
  assert.equal(monsterHealth(mob, false).shown, false)
  assert.deepEqual(monsterHealth(mob, true), { boss:false, shown:true, share:1 })
  assert.deepEqual(monsterHealth({ ...mob, hp:10 }, false), { boss:false, shown:true, share:0.2 })
  assert.equal(monsterHealth({ job:9999, fullHp:120000 }, false).boss, true)
  // A barricade, a Guardian Stone and an Emperium of a well defended castle are no bosses, whatever their hit points.
  for (const job of [1905, 1907, 1288]) assert.equal(monsterHealth({ job, fullHp:120000 }, false).boss, false)
})

test("signing in again tells the companions' windows that the last character's are gone", () => {
  const state = new GameState()
  state.reset(1)
  state.apply({ type: "mercInfo", gid: 9, name: "Mina" })
  const told = []
  for (const topic of ["homunculus", "pet", "mercenary"]) state.on(topic, () => told.push([topic, state[topic]]))
  state.reset(2)
  assert.deepEqual(told, [["homunculus", undefined], ["pet", undefined], ["mercenary", undefined]])
})

test("death recap tracks killer, incoming hits, and damage dealt to MVPs and resets on revive", () => {
  assert.equal(isMvpMob(1492), true, "Samurai Specter is a Pre-RE MVP")
  assert.equal(isMvpMob(1039), true, "Baphomet is a Pre-RE MVP")
  assert.equal(isMvpMob(1002, 50), false, "Poring is not an MVP")

  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "entity", id: 9001, kind: 5, job: 1492, name: "Samurai Specter", maxHp: 218652, hp: 218652 })
  state.apply({ type: "entity", id: 9002, kind: 5, job: 1401, name: "Shinobi", maxHp: 9420, hp: 9420 })

  // Player hits Shinobi and Samurai Specter (including Guillotine Fist).
  state.apply({ type: "attack", source: 2000001, target: 9002, skill: 0, damage: 1500, hits: 1 })
  state.apply({ type: "attack", source: 2000001, target: 9001, skill: 271, damage: 197021, hits: 1 })
  assert.equal(state.dealtTo(9001), 197021)

  // Enemies hit player; Samurai Specter lands the killing blow.
  state.apply({ type: "attack", source: 9002, target: 2000001, skill: 0, damage: 2100, hits: 1 })
  state.apply({ type: "attack", source: 9001, target: 2000001, skill: 185, damage: 6400, hits: 1 })
  state.apply({ type: "vanish", id: 2000001, reason: 1 })

  const recap = state.deathRecap
  assert.ok(recap)
  assert.equal(recap.killer.sourceName, "Samurai Specter")
  assert.equal(recap.killer.mvp, true)
  assert.equal(recap.killer.skill, 185)
  assert.equal(recap.killer.damage, 6400)
  assert.equal(recap.totalTaken, 8500)
  assert.equal(recap.hitsTaken, 2)
  assert.equal(recap.totalDealt, 198521)
  assert.equal(recap.biggestHit.damage, 197021)
  // MVP is sorted first in targets list.
  assert.equal(recap.targets[0].name, "Samurai Specter")
  assert.equal(recap.targets[0].mvp, true)
  assert.equal(recap.targets[0].damage, 197021)

  // Reviving resets live combat counters for the next fight.
  state.apply({ type: "revive", id: 2000001 })
  assert.equal(state.dealtTo(9001), 0)
  assert.equal(state.combat.totalTaken, 0)
})

test("ZC_BOSS_INFO (0x0293) Convex Mirror packet decodes boss coordinates, tracks movement/teleports, and clears when dead or expired", () => {
  const pkt = new Uint8Array(70)
  const v = new DataView(pkt.buffer)
  v.setUint16(0, 0x0293, true)
  pkt[2] = 2 // BOSS_INFO_ALIVE_WITHMSG (initial announce when Convex Mirror is used)
  v.setUint32(3, 142, true)
  v.setUint32(7, 88, true)
  pkt.set(new TextEncoder().encode("Samurai Specter"), 19)
  assert.equal(lengths.map.get(0x0293), 70)
  const decoded = decodeMapPacket(0x0293, pkt)
  assert.deepEqual(decoded, {
    type: "bossInfo", infoType: 2, x: 142, y: 88, minHour: 0, minMinute: 0, maxHour: 0, maxMinute: 0, name: "Samurai Specter",
  })

  const state = new GameState()
  state.accountId = 2000001
  state.apply({ type: "map", map: "ama_dun03.gat" })
  let bossEvents = 0
  state.on("boss", () => bossEvents++)

  state.apply(decoded)
  assert.equal(state.bossMark.name, "Samurai Specter")
  assert.equal(state.bossMark.x, 142)
  assert.equal(state.bossMark.y, 88)
  assert.ok(state.chat.some(c => /Samurai Specter.*\(142, 88\)/.test(c.text)))

  // Periodic BOSS_INFO_ALIVE (1) updates bossMark when the boss walks or teleports.
  state.apply({ type: "bossInfo", infoType: 1, x: 148, y: 92, minHour: 0, minMinute: 0, maxHour: 0, maxMinute: 0, name: "Samurai Specter" })
  assert.deepEqual([state.bossMark.x, state.bossMark.y], [148, 92])
  state.apply({ type: "bossInfo", infoType: 1, x: 250, y: 210, minHour: 0, minMinute: 0, maxHour: 0, maxMinute: 0, name: "Samurai Specter" })
  assert.deepEqual([state.bossMark.x, state.bossMark.y], [250, 210])
  assert.ok(state.chat.some(c => /relocated to \(250, 210\)/.test(c.text)))

  // Same-map Fly Wing / Teleport preserves bossMark; warping to another map clears it.
  state.apply({ type: "changeMap", map: "ama_dun03.gat" })
  assert.deepEqual([state.bossMark.x, state.bossMark.y], [250, 210])

  // Ending EFST_CASH_BOSS_ALARM (253) clears bossMark so it never freezes stale.
  state.apply({ type: "statusEffect", id: 2000001, status: 253, on: true, total: 600000, remaining: 600000 })
  state.apply({ type: "statusEffect", id: 2000001, status: 253, on: false })
  assert.equal(state.bossMark, undefined)

  // BOSS_INFO_DEAD (3) clears the live marker and logs the respawn countdown.
  state.apply({ type: "bossInfo", infoType: 1, x: 100, y: 100, minHour: 0, minMinute: 0, maxHour: 0, maxMinute: 0, name: "Samurai Specter" })
  state.apply({ type: "bossInfo", infoType: 3, x: 0, y: 0, minHour: 1, minMinute: 31, maxHour: 0, maxMinute: 0, name: "Samurai Specter" })
  assert.equal(state.bossMark, undefined)
  assert.ok(state.chat.some(c => /Respawns in 1h 31m\./.test(c.text)))
  assert.ok(bossEvents >= 6)
})

test("ZC_MVP (0x010c), ZC_MVP_GETTING_ITEM (0x010a), and ZC_MVP_GETTING_SPECIAL_EXP (0x010b) decode and update state", async () => {
  const { skillLook, specialEffects } = await import("../skill-effects.mjs")
  const make6 = (id, val) => {
    const b = new Uint8Array(6)
    const v = new DataView(b.buffer)
    v.setUint16(0, id, true)
    v.setUint32(2, val, true)
    return b
  }
  assert.equal(lengths.map.get(0x010a), 6)
  assert.equal(lengths.map.get(0x010b), 6)
  assert.equal(lengths.map.get(0x010c), 6)
  assert.deepEqual(decodeMapPacket(0x010c, make6(0x010c, 2000001)), { type: "mvp", id: 2000001 })
  assert.deepEqual(decodeMapPacket(0x010a, make6(0x010a, 607)), { type: "mvpItem", itemId: 607 })
  assert.deepEqual(decodeMapPacket(0x010b, make6(0x010b, 125000)), { type: "mvpExp", exp: 125000 })

  const state = new GameState()
  state.accountId = 2000001
  state.self.name = "Turquita"
  state.bossMark = { name: "Samurai Specter", x: 100, y: 100, updatedAt: Date.now() }
  state.apply({ type: "mvp", id: 2000001 })
  state.apply({ type: "mvpItem", itemId: 607 })
  state.apply({ type: "mvpExp", exp: 125000 })
  assert.equal(state.bossMark, undefined)
  assert.ok(state.chat.some(c => /MVP! Turquita claimed the MVP!/.test(c.text)))
  assert.ok(state.chat.some(c => /MVP Bonus EXP: \+125,000/.test(c.text)))
  // The reward's line needs the item's name, which the page loads first (client/main.mjs); the state has none to give.
  assert.ok(!state.chat.some(c => /#607|Reward item/.test(c.text)))
  assert.equal(ui.notices.mvpItem("Yggdrasil Berry"), "Congratulations! You are the MVP! Reward item: Yggdrasil Berry")

  // Key MVP powers and EF_MVP special effect must have visual & audio definitions.
  assert.equal(specialEffects[68].effect, "mvp")
  assert.equal(specialEffects[68].sound, "effect/st_mvp")
  for (const skillId of [653, 654, 655, 656, 658, 659, 661, 662, 664, 670, 677, 339, 349, 350, 91]) {
    const fx = skillLook(skillId)
    assert.ok(fx && (fx.self || fx.selfBuiltin || fx.ground || fx.groundBuiltin || fx.hit || fx.target), `MVP skill ${skillId} must have visual effect`)
  }
})

test("Official kRO progressbar (0x02f0/0x02f2/0x02f1) and instance packets (0x02cb-0x02ce) decode and update state", async () => {
  const { progressDone } = await import("../protocol.mjs")
  const prog = new Uint8Array(10)
  const pv = new DataView(prog.buffer)
  pv.setUint16(0, 0x02f0, true)
  pv.setUint32(2, 0x33aa55, true)
  pv.setUint32(6, 3000, true)
  assert.equal(lengths.map.get(0x02f0), 10)
  assert.equal(lengths.map.get(0x02f2), 2)
  assert.deepEqual(decodeMapPacket(0x02f0, prog), { type: "progressStart", color: 0x33aa55, duration: 3000 })
  assert.deepEqual(decodeMapPacket(0x02f2, new Uint8Array([0xf2, 0x02])), { type: "progressCancel" })
  const donePkt = progressDone()
  assert.equal(donePkt.length, 2)
  assert.equal(new DataView(donePkt.buffer).getUint16(0, true), 0x02f1)

  const inst = new Uint8Array(71)
  const iv = new DataView(inst.buffer)
  iv.setUint16(0, 0x02cd, true)
  inst.set(new TextEncoder().encode("Endless Tower"), 2)
  iv.setUint32(63, Math.floor(Date.now() / 1000) + 3600, true)
  iv.setUint32(67, Math.floor(Date.now() / 1000) + 300, true)
  assert.equal(lengths.map.get(0x02cd), 71)
  const decodedInst = decodeMapPacket(0x02cd, inst)
  assert.equal(decodedInst.type, "instanceInfo")
  assert.equal(decodedInst.name, "Endless Tower")

  const state = new GameState()
  state.apply(decodeMapPacket(0x02f0, prog))
  assert.equal(state.progress.duration, 3000)
  assert.equal(state.progress.color, "#33aa55")
  state.apply({ type: "progressCancel" })
  assert.equal(state.progress, undefined)

  state.apply(decodedInst)
  assert.equal(state.instance.name, "Endless Tower")
  assert.ok(state.chat.some(c => /Endless Tower is open/.test(c.text)))
  state.apply({ type: "instanceNotify", kind: 1, limit: 0 })
  assert.equal(state.instance, undefined)
})

test("party vitals lines update party HP/SP silently and name events keep party and guild", async () => {
  const { parsePartyVitals } = await import("../party-vitals.mjs")
  assert.equal(parsePartyVitals("Welcome to Rune-Midgarts."), undefined)
  assert.deepEqual(parsePartyVitals("bifrost:party"), [])
  assert.deepEqual(parsePartyVitals("bifrost:party 2000012:12172/12172:3100/3516 2000013:18000/22646:420/739"), [
    { accountId: 2000012, hp: 12172, maxHp: 12172, sp: 3100, maxSp: 3516 },
    { accountId: 2000013, hp: 18000, maxHp: 22646, sp: 420, maxSp: 739 },
  ])

  const state = new GameState()
  state.reset(2000000)
  state.apply({
    type: "party",
    name: "XD",
    members: [
      { accountId: 2000000, charId: 150000, name: "Turquita", map: "prontera", leader: true, online: true, job: 4016, level: 99 },
      { accountId: 2000012, charId: 150012, name: "Galen", map: "prontera", leader: false, online: true, job: 4009, level: 99 },
    ],
  })
  let partyEvents = 0
  state.on("party", () => { partyEvents++ })
  state.apply({ type: "message", channel: "system", text: "bifrost:party 2000012:11000/12172:2900/3516" })
  assert.equal(state.chat.length, 0, "hidden party vitals lines must never reach chat")
  assert.equal(partyEvents, 1)
  const galen = state.party.members.get(2000012)
  assert.equal(galen.hp, 11000)
  assert.equal(galen.maxHp, 12172)
  assert.equal(galen.sp, 2900)
  assert.equal(galen.maxSp, 3516)
  // Unchanged vitals do not emit redundant party re-renders.
  state.apply({ type: "message", channel: "system", text: "bifrost:party 2000012:11000/12172:2900/3516" })
  assert.equal(partyEvents, 1)

  // Player details (0x0a30) retain party and guild names on entities.
  state.apply({ type: "entity", id: 2000099, kind: 0, name: "Aldric", from: { x: 10, y: 10 }, to: { x: 10, y: 10 } })
  state.apply({ type: "name", id: 2000099, name: "Aldric", party: "OtherSquad", guild: "Knights" })
  assert.equal(state.entities.get(2000099).party, "OtherSquad")
  assert.equal(state.entities.get(2000099).guild, "Knights")
})

test("a new menu from the same NPC reopens after a previous close", () => {
  const state = new GameState()
  state.apply({ type: "npcSay", id: 7, text: "Goodbye" })
  state.apply({ type: "npcClose", id: 7 })
  state.apply({ type: "npcMenu", id: 7, options: ["Towns", "Dungeons"] })
  assert.equal(state.npc.closed, false)
  assert.deepEqual(state.npc.menu, ["Towns", "Dungeons"])
})

test("a teammate's states are forgotten when they leave view, and read again when they come back", () => {
  const state = new GameState()
  state.reset(2000001)
  state.apply({ type: "map", map: "prt_fild08", position: { x: 1, y: 1 } })
  const mate = 2000005
  state.apply({ type: "stateChange", id: mate, opt1: 2, opt2: 0 })
  state.apply({ type: "statusEffect", id: mate, status: 10, on: true, total: 9999, remaining: 9999 })
  assert.equal(state.entityStates.get(mate).opt1, 2)
  state.apply({ type: "vanish", id: mate, reason: 0 })
  assert.equal(state.entityStates.has(mate), false)

  // Thawed while away; then seen again while cursed.
  state.apply({ type: "entity", id: mate, kind: 0, opt1: 0, opt2: 0 })
  assert.equal(state.entityStates.has(mate), false)
  state.apply({ type: "vanish", id: mate, reason: 0 })
  state.apply({ type: "devotion", id: 2000009, targets: [mate] })
  state.apply({ type: "vanish", id: mate, reason: 0 })
  state.apply({ type: "entity", id: mate, kind: 0, opt1: 0, opt2: 2 })
  assert.deepEqual(state.entityStates.get(mate), { devoted: true, opt1: 0, opt2: 2 })

  state.apply({ type: "stateChange", id: 2000001, opt1: 0, opt2: 1 })
  state.apply({ type: "changeMap", map: "geffen", position: { x: 1, y: 1 } })
  assert.deepEqual([...state.entityStates.keys()], [2000001], "only the character's own state goes along")
})

test("one window that fails does not keep the others from a change", t => {
  const said = t.mock.method(console, "error", () => {})
  const state = new GameState()
  state.reset(1)
  let heard = 0
  state.on("self", () => { throw new Error("broken window") })
  state.on("self", () => { heard++ })
  assert.equal(state.apply({ type: "stats", statusPoints: 7 }), true)
  assert.equal(heard, 1)
  assert.equal(said.mock.callCount(), 1)
})

test("the count of the day's mails and the pause after a skill are not shown as statuses", () => {
  const state = new GameState()
  state.reset(1)
  for (const status of [46, 824, 10]) state.apply({ type: "statusEffect", id: 1, status, on: true, total: 9999, remaining: 9999 })
  assert.deepEqual([...state.statuses.keys()], [10])
})
