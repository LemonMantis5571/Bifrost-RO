import assert from "node:assert/strict"
import { test } from "node:test"
import {
  ChatPacer, accountStatements, batchAccountStatements, batchCharacterStatements, batchLoadoutStatements, botNames,
  buffs, buildVersion, canReach, consumables, decideAction, decideSurvival, efst, facingDirection, findDenseCluster,
  findNamedNpc, findReachablePortal, huntZones, isInstanceMap, isTowerMap, jobOf, jobs, kiteCell, lines, nearest,
  normalizeMapName, parseCommand, planRoster, seeded, setupStatements, skills, socialReply, stepToward, towerGateFor,
  townZones, wanderTarget,
} from "../bots.mjs"

test("a roster is the same every time, with valid account names and a role for each bot", () => {
  const first = planRoster(12)
  const second = planRoster(12)
  assert.deepEqual(first.map(({ password, ...bot }) => bot), second.map(({ password, ...bot }) => bot))
  assert.deepEqual(first.map(bot => bot.name), botNames.slice(0, 12))
  for (const bot of first) {
    assert.match(bot.username, /^[a-z0-9]{4,23}$/)
    assert.match(bot.password, /^[a-f0-9]{20}$/)
    assert.ok(jobOf(bot.job), `${bot.job} is a known job`)
    assert.ok(["wanderer", "buffer", "sitter", "hunter"].includes(bot.role))
    assert.ok(lines[bot.role].length > 0, `${bot.role} has things to say`)
    assert.equal(bot.version, buildVersion)
    assert.ok(bot.clothesColor >= 0 && bot.clothesColor <= 3)
  }
  assert.ok(first.some(bot => bot.role === "buffer") && first.some(bot => bot.role === "hunter"))
  // Priests buff; a Dancer is always female and a Bard always male.
  for (const bot of first) if (jobOf(bot.job).buffer) assert.equal(bot.role, "buffer")
  for (const bot of planRoster(24)) {
    if (bot.job === "Dancer") assert.equal(bot.sex, "F")
    if (bot.job === "Bard") assert.equal(bot.sex, "M")
  }
  // All 21 Pre-Renewal jobs (including Paladin, Professor, Champion) are represented.
  assert.equal(jobs.length, 21)
  assert.ok(jobOf("Paladin") && jobOf("Professor") && jobOf("Champion"))
})

test("saved bots keep their accounts and characters, and more are added after them", () => {
  const saved = planRoster(3).map(bot => ({ ...bot, ready: true, name: `${bot.name}2` }))
  const roster = planRoster(5, saved)
  assert.deepEqual(roster.slice(0, 3), saved)
  assert.deepEqual(roster.slice(3).map(bot => bot.name), botNames.slice(3, 5))
  assert.equal(roster[3].ready, false)
  // More bots than names: the names come round again with a number.
  assert.equal(planRoster(botNames.length + 1).at(-1).name, `${botNames[0]}2`)
})

test("a bot only walks to cells that can be stood on, near where it is", () => {
  // A 10 by 10 map where only the cells with x = 7 can be stood on.
  const grid = { width: 10, height: 10, cells: Uint8Array.from({ length: 100 }, (_, index) => (index % 10 === 7 ? 1 : 0)) }
  const random = seeded(3)
  for (let round = 0; round < 50; round++) {
    const cell = wanderTarget(grid, { x: 5, y: 5 }, 3, random, 200)
    assert.ok(cell, "a cell was found")
    assert.equal(cell.x, 7)
    assert.ok(Math.abs(cell.y - 5) <= 3)
  }
  assert.equal(wanderTarget({ width: 4, height: 4, cells: new Uint8Array(16) }, { x: 1, y: 1 }, 2), undefined)
  // Cells turned down (near a portal, say) are never chosen.
  const open = { width: 10, height: 10, cells: new Uint8Array(100).fill(1) }
  for (let round = 0; round < 50; round++) {
    const cell = wanderTarget(open, { x: 5, y: 5 }, 4, random, 200, ({ x }) => x < 5)
    assert.ok(cell.x >= 5)
  }
})

test("a hunter picks the closest monster in range", () => {
  const units = [
    { id: 1, kind: 5, position: { x: 10, y: 10 } },
    { id: 2, kind: 0, position: { x: 1, y: 1 } },
    { id: 3, kind: 5, position: { x: 3, y: 4 } },
    { id: 4, kind: 5, position: { x: 2, y: 2 }, dead: true },
  ]
  const monster = unit => unit.kind === 5 && !unit.dead
  assert.equal(nearest(units, { x: 0, y: 0 }, monster, 15)?.id, 3)
  assert.equal(nearest(units, { x: 0, y: 0 }, monster, 4), undefined)
})

test("bots take turns to talk, and each waits a while before speaking again", () => {
  const pacer = new ChatPacer({ gap: 1000, own: 5000 })
  assert.equal(pacer.take("Aldric", 0), true)
  assert.equal(pacer.take("Brynn", 500), false, "too soon after Aldric")
  assert.equal(pacer.take("Brynn", 1200), true)
  assert.equal(pacer.take("Aldric", 2500), false, "Aldric spoke less than five seconds ago")
  assert.equal(pacer.take("Aldric", 5100), true)
})

test("the setup gives every bot +7 gear, Basic Skill Lv.9, class skills, and weight-safe supplies", () => {
  const [knight, priest] = planRoster(2)
  const sql = setupStatements(knight, 150300, { map: "prontera", x: 156, y: 185 })
  assert.match(sql, /class=7, base_level=99, job_level=50/)
  assert.match(sql, /last_map='prontera', last_x=156, last_y=185/)
  assert.match(sql, /WHERE char_id=150300;/)
  // Claymore in both hands (34) refined +7, plus armor, pots, Tokens of Siegfried, Basic Skill 9, Bowling Bash.
  assert.match(sql, /[(]150300, 1163, 1, 34, 1, 7[)]/)
  assert.match(sql, /[(]150300, 2317, 1, 16, 1, 7[)]/)
  assert.match(sql, /[(]150300, 547, 35, 0, 1, 0[)]/)
  assert.match(sql, /[(]150300, 7621, 5, 0, 1, 0[)]/)
  assert.match(sql, /[(]150300, 1, 9, 0[)]/)
  assert.match(sql, /[(]150300, 62, 10, 0[)]/)

  // preserveMap mode keeps existing character location when upgrading an existing bot.
  const upgraded = setupStatements(knight, 150300, { map: "prontera", x: 156, y: 185 }, { preserveMap: true })
  assert.doesNotMatch(upgraded, /last_map=/)

  // Priest gets buffs, Resurrection, Status Recovery, Blue Gemstones, and Valkyrja's Shield.
  const healer = setupStatements(priest, 150301, { map: "prontera", x: 150, y: 180 })
  for (const id of Object.values(buffs)) assert.match(healer, new RegExp(`[(]150301, ${id}, 10, 0[)]`))
  assert.match(healer, /[(]150301, 54, 4, 0[)]/, "Priest gets Resurrection Lv.4")
  assert.match(healer, /[(]150301, 717, 40, 0, 1, 0[)]/, "Priest carries Blue Gemstones")

  // Hunter gets neutral + elemental arrows.
  const hunter = setupStatements({ ...knight, job: "Hunter", headTop: 0, headMid: 0, headLow: 0 }, 9, { map: "prt_fild08", x: 1, y: 2 })
  assert.match(hunter, /[(]9, 1750, 2000, 32768, 1, 0[)]/, "a Hunter gets equipped arrows")
  assert.match(hunter, /[(]9, 1751, 300, 0, 1, 0[)]/, "a Hunter carries Silver Arrows for MVPs")
})

test("an account is added once and repaired when it is already there", () => {
  // A made-up value, built at run time so secret scanners do not take the fixture for a credential.
  const pass = ["fixture", "only"].join("-")
  const sql = accountStatements({ username: "botaldric", password: pass, sex: "F" })
  assert.ok(sql.includes(`UPDATE login SET user_pass='${pass}', sex='F' WHERE userid='botaldric';`))
  assert.match(sql, /WHERE NOT EXISTS [(]SELECT 1 FROM login WHERE userid='botaldric'[)];/)
  // Quotes in a value cannot end the string early.
  assert.match(accountStatements({ username: "o'neil", password: "x", sex: "M" }), /'o''neil'/)
})

test("navigation normalizes instance maps, faces all 8 directions, and finds same-room ET portals", () => {
  assert.equal(normalizeMapName("0011@tower.gat"), "1@tower")
  assert.equal(normalizeMapName("5@tower.gat"), "5@tower")
  assert.equal(isTowerMap("0023@tower.gat"), true)
  assert.equal(isTowerMap("prontera"), false)
  assert.equal(isInstanceMap("0011@tower"), true)

  // Protocol directions: N=0, NW=1, W=2, SW=3, S=4, SE=5, E=6, NE=7.
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 5, y: 8 }), 0)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 2, y: 8 }), 1)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 2, y: 5 }), 2)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 2, y: 2 }), 3)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 5, y: 2 }), 4)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 8, y: 2 }), 5)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 8, y: 5 }), 6)
  assert.equal(facingDirection({ x: 5, y: 5 }, { x: 8, y: 8 }), 7)

  // Two separated ET rooms on a 20x10 grid divided by a vertical wall at x=10.
  const cells = new Uint8Array(200).fill(1)
  for (let y = 0; y < 10; y++) cells[y * 20 + 10] = 0
  const grid = { width: 20, height: 10, cells }
  assert.equal(canReach(grid, { x: 2, y: 5 }, { x: 8, y: 5 }), true)
  assert.equal(canReach(grid, { x: 2, y: 5 }, { x: 12, y: 5 }), false)

  // Closer portal behind the wall (x=11) is ignored; the reachable portal in our room (x=8) is chosen.
  const units = [
    { id: 100, kind: 6, job: 45, position: { x: 11, y: 5 } },
    { id: 101, kind: 6, job: 45, position: { x: 8, y: 5 } },
  ]
  assert.equal(findReachablePortal(grid, { x: 7, y: 5 }, units)?.id, 101)
  assert.deepEqual(stepToward(grid, { x: 2, y: 5 }, { x: 8, y: 5 }), { x: 8, y: 5 })
})

test("AoE cluster selection weights dense groups and MVPs, and kiting backs away safely", () => {
  const mobs = [
    { id: 1, kind: 5, job: 1002, maxHp: 50, position: { x: 15, y: 10 } },
    { id: 2, kind: 5, job: 1002, maxHp: 50, position: { x: 16, y: 11 } },
    { id: 3, kind: 5, job: 1002, maxHp: 50, position: { x: 15, y: 11 } },
    { id: 4, kind: 5, job: 1039, maxHp: 668000, position: { x: 12, y: 16 } }, // Baphomet MVP
  ]
  const cluster = findDenseCluster(mobs, { x: 10, y: 10 }, 9, 3)
  assert.ok(cluster)
  // MVP weight (3.5) beats 3 Porings (3.0).
  assert.equal(cluster.target.id, 4)

  const open = { width: 30, height: 30, cells: new Uint8Array(900).fill(1) }
  const safe = kiteCell(open, { x: 15, y: 15 }, [{ position: { x: 15, y: 17 } }], { anchor: { x: 15, y: 12 }, desired: 7 })
  assert.ok(safe && safe.y < 15, "kites south away from the threat to the north")
})

test("party and whisper command parsing handles squad-wide and bot-targeted commands", () => {
  const roster = ["Aldric", "Galen", "Hestia"]
  assert.deepEqual(parseCommand("Player : follow me", roster), { action: "follow", targetBot: undefined, raw: "follow me" })
  assert.deepEqual(parseCommand("Player : Galen buff", roster), { action: "buff", targetBot: "Galen", raw: "buff" })
  assert.deepEqual(parseCommand("Player : @Hestia stay here", roster), { action: "stay", targetBot: "Hestia", raw: "stay here" })
  assert.equal(parseCommand("Player : let's go", roster), undefined)
  assert.equal(parseCommand("Player : go", roster)?.action, "portal")
  assert.equal(parseCommand("Player : et", roster)?.action, "tower")
  assert.equal(parseCommand("Player : res please", roster)?.action, "res")
  assert.equal(parseCommand("Player : all in!", roster)?.action, "aggressive")
  assert.match(socialReply("Player : hey anyone for et?", "Galen", "High Priest"), /party invite/i)
})

function makeCtx(jobName, overrides = {}) {
  const job = jobOf(jobName)
  const learnedSkills = new Map([[skills.basic, 9], ...job.skills])
  const inventory = new Map([
    [1, { index: 1, id: consumables.whitePot, count: 35, equipped: 0 }],
    [2, { index: 2, id: consumables.bluePot, count: 10, equipped: 0 }],
    [3, { index: 3, id: consumables.greenPot, count: 8, equipped: 0 }],
    [4, { index: 4, id: consumables.yggBerry, count: 4, equipped: 0 }],
    [5, { index: 5, id: consumables.blueGem, count: 40, equipped: 0 }],
    [6, { index: 6, id: consumables.token, count: 5, equipped: 0 }],
    [7, { index: 7, id: consumables.silverArrow, count: 300, equipped: 0 }],
  ])
  const open = { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) }
  return {
    now: 100000,
    map: "1@tower",
    grid: open,
    job,
    anchor: { x: 20, y: 20 },
    stance: "balanced",
    self: {
      accountId: 100, name: "Bot", jobId: job.id, position: { x: 20, y: 20 },
      hp: 10000, maxHp: 10000, sp: 2000, maxSp: 2000, spirits: 5, dead: false, opt1: 0, opt2: 0,
    },
    party: {
      name: "ET Squad",
      members: new Map([
        [100, { accountId: 100, name: "Bot", job: job.id, online: true, leader: false, hp: 10000, maxHp: 10000, x: 20, y: 20 }],
        [200, { accountId: 200, name: "Hero", job: 4008, online: true, leader: true, hp: 15000, maxHp: 15000, x: 21, y: 20 }],
      ]),
    },
    units: new Map(),
    inventory,
    learnedSkills,
    statuses: new Map(),
    cooldowns: new Map(),
    aggroTargets: new Map(),
    ...overrides,
  }
}

test("High Priest prioritizes Resurrection > Urgent Heal > Status Recovery > Buffs > Lex Aeterna", () => {
  // 1. Dead party leader -> Resurrection Lv.4.
  const ctx1 = makeCtx("High Priest")
  ctx1.party.members.get(200).hp = 0
  ctx1.units.set(200, { id: 200, kind: 0, job: 4008, name: "Hero", position: { x: 23, y: 20 }, hp: 0, maxHp: 15000, dead: true })
  const res = decideAction(ctx1)
  assert.equal(res.type, "useSkill")
  assert.equal(res.skill, skills.resurrection)
  assert.equal(res.targetId, 200)

  // 2. Low-HP leader -> Urgent Heal.
  const ctx2 = makeCtx("High Priest")
  ctx2.party.members.get(200).hp = 4000
  const heal = decideAction(ctx2)
  assert.equal(heal.type, "useSkill")
  assert.equal(heal.skill, skills.heal)
  assert.equal(heal.targetId, 200)

  // 3. Frozen leader -> Status Recovery.
  const ctx3 = makeCtx("High Priest")
  ctx3.units.set(200, { id: 200, kind: 0, job: 4008, name: "Hero", position: { x: 22, y: 20 }, hp: 15000, maxHp: 15000, opt1: 2 })
  const rec = decideAction(ctx3)
  assert.equal(rec.type, "useSkill")
  assert.equal(rec.skill, skills.statusRecovery)

  // 4. All buffs active + MVP present -> Lex Aeterna on MVP.
  const ctx4 = makeCtx("High Priest", { lastMagniAt: 95000, lastSafetyWallAt: 95000 })
  for (const id of [100, 200]) {
    ctx4.statuses.set(id, new Map([[efst.blessing, Infinity], [efst.incAgi, Infinity], [efst.assumptio, Infinity], [efst.magnificat, Infinity]]))
  }
  ctx4.units.set(900, { id: 900, kind: 5, job: 1039, maxHp: 668000, position: { x: 25, y: 20 }, dead: false })
  const lex = decideAction(ctx4)
  assert.equal(lex.type, "useSkill")
  assert.equal(lex.skill, skills.lexAeterna)
  assert.equal(lex.targetId, 900)
})

test("survival uses Yggdrasil Berry when critical, Green Pot on silence, and stays dead for ET Resurrection", () => {
  const crit = makeCtx("Lord Knight")
  crit.self.hp = 2000
  assert.equal(decideAction(crit).itemId, consumables.yggBerry)

  const silenced = makeCtx("High Wizard")
  silenced.self.opt2 = 0x04
  assert.equal(decideAction(silenced).itemId, consumables.greenPot)

  // Dead inside Endless Tower with a living High Priest -> wait for Resurrection!
  const deadWithPriest = makeCtx("Sniper", { deadSince: 50000 })
  deadWithPriest.self.dead = true
  deadWithPriest.party.members.set(300, { accountId: 300, name: "Galen", job: 4009, online: true, hp: 9000, maxHp: 9000, x: 20, y: 20 })
  assert.equal(decideAction(deadWithPriest).type, "waitDead")

  // Dead inside Endless Tower with NO living Priest after >16s -> Token of Siegfried autoRevive!
  const deadSolo = makeCtx("Sniper", { deadSince: 70000 })
  deadSolo.self.dead = true
  assert.equal(decideAction(deadSolo).type, "autoRevive")

  // Dead outside instance -> normal respawn after 4s.
  const deadField = makeCtx("Sniper", { map: "prt_fild08", deadSince: 90000, party: undefined })
  deadField.self.dead = true
  assert.equal(decideAction(deadField).type, "respawn")
})

test("Tank peels aggro, Wizard drops Storm Gust, Sniper equips Silver Arrows, Professor Spell Breaks, Champion Asuras MVPs", () => {
  // Tank (Lord Knight) peels a mob hitting the Priest with Provoke.
  const tank = makeCtx("Lord Knight")
  tank.statuses.set(100, new Map([[efst.endure, Infinity], [efst.twoHandQuicken, Infinity], [efst.auraBlade, Infinity], [efst.lkConcentration, Infinity]]))
  tank.party.members.set(300, { accountId: 300, name: "Galen", job: 4009, online: true, hp: 9000, maxHp: 9000, x: 18, y: 20 })
  tank.units.set(501, { id: 501, kind: 5, job: 1140, maxHp: 12000, position: { x: 25, y: 20 }, dead: false })
  tank.aggroTargets.set(501, 300)
  const provoke = decideAction(tank)
  assert.equal(provoke.type, "useSkill")
  assert.equal(provoke.skill, skills.provoke)
  assert.equal(provoke.targetId, 501)

  // High Wizard drops Storm Gust on a cluster once Energy Coat & Amplify Magic Power are up.
  const wiz = makeCtx("High Wizard")
  wiz.statuses.set(100, new Map([[efst.energyCoat, Infinity], [efst.magicPower, Infinity]]))
  wiz.units.set(601, { id: 601, kind: 5, job: 1140, maxHp: 8000, position: { x: 26, y: 20 }, dead: false })
  wiz.units.set(602, { id: 602, kind: 5, job: 1140, maxHp: 8000, position: { x: 27, y: 20 }, dead: false })
  const aoe = decideAction(wiz)
  assert.equal(aoe.type, "useSkillAt")
  assert.equal(aoe.skill, skills.stormGust)

  // Sniper equips Silver Arrows when facing an MVP.
  const sniper = makeCtx("Sniper")
  sniper.statuses.set(100, new Map([[efst.concentration, Infinity], [efst.trueSight, Infinity], [efst.windWalk, Infinity]]))
  sniper.units.set(701, { id: 701, kind: 5, job: 1039, maxHp: 668000, position: { x: 27, y: 20 }, dead: false })
  const eq = decideAction(sniper)
  assert.equal(eq.type, "equip")
  assert.equal(eq.index, 7)

  // Professor fires Spell Breaker immediately when an MVP is casting!
  const prof = makeCtx("Professor")
  prof.units.set(801, { id: 801, kind: 5, job: 1039, maxHp: 668000, position: { x: 26, y: 20 }, dead: false, castingUntil: 102000 })
  const sb = decideAction(prof)
  assert.equal(sb.type, "useSkill")
  assert.equal(sb.skill, skills.spellBreaker)
  assert.equal(sb.targetId, 801)

  // Champion unleashes Asura Strike on an MVP when Fury + 5 spheres + SP are ready!
  const champ = makeCtx("Champion")
  champ.statuses.set(100, new Map([[efst.explosionSpirits, Infinity]]))
  champ.units.set(901, { id: 901, kind: 5, job: 1039, maxHp: 668000, position: { x: 21, y: 20 }, dead: false })
  const asura = decideAction(champ)
  assert.equal(asura.type, "useSkill")
  assert.equal(asura.skill, skills.asuraStrike)
  assert.equal(asura.targetId, 901)
})

test("500-bot world roster produces unique names, spans all 80 maps, and builds valid batch SQL", () => {
  const roster = planRoster(500)
  assert.equal(roster.length, 500)
  const uniqueNames = new Set(roster.map(b => b.name.toLowerCase()))
  assert.equal(uniqueNames.size, 500, "all 500 bots have unique player names")
  for (const bot of roster) {
    assert.match(bot.username, /^[a-z0-9]{4,23}$/)
    assert.ok(bot.home && bot.home.map.length <= 11, `${bot.home?.map} fits in char.last_map VARCHAR(11)`)
  }
  const byMap = new Map()
  for (const bot of roster) byMap.set(bot.home.map, (byMap.get(bot.home.map) ?? 0) + 1)
  const allMaps = new Set([...townZones.map(z => z.map), ...huntZones.map(z => z.map)])
  assert.ok(allMaps.size >= 80)
  assert.equal(byMap.size, allMaps.size, "every Pre-Renewal town, field, and dungeon in the world list is populated at 500 bots")
  assert.ok(byMap.get("prontera") >= 15 && byMap.get("prontera") <= 45, `Prontera hub stays bustling but uncapped: ${byMap.get("prontera")}`)

  const accSql = batchAccountStatements(roster.slice(0, 3))
  assert.match(accSql, /INSERT INTO login/)
  const charSql = batchCharacterStatements(
    [{ bot: roster[0], accountId: 2000001, spawn: { map: "prontera", x: 156, y: 185 } }],
    [{ bot: roster[1], charId: 150002 }],
  )
  assert.match(charSql, /INSERT INTO `char`/)
  assert.match(charSql, /UPDATE `char` SET/)
  const loadoutSql = batchLoadoutStatements([{ bot: roster[0], charId: 150001 }, { bot: roster[1], charId: 150002 }])
  assert.match(loadoutSql, /DELETE FROM inventory WHERE char_id IN \(150001, 150002\);/)
  assert.match(loadoutSql, /INSERT INTO skill/)
})

test("findNamedNpc avoids sprite collisions (MVP Cards vs Warper, Purification Stone vs Tower Stone, 100F Crystal)", () => {
  // Prontera: MVP Cards (152,188) and Warper#prt (159,192) share sprite 811.
  const pronteraNpcs = [
    { id: 1, kind: 6, job: 811, name: "MVP Cards", position: { x: 152, y: 188 } },
    { id: 2, kind: 6, job: 811, name: "Warper#prt", position: { x: 159, y: 192 } },
  ]
  const warper = findNamedNpc(pronteraNpcs, { sprites: [811, 721], namePattern: /warper/i, near: { x: 159, y: 192 }, maxDist: 4 })
  assert.equal(warper?.id, 2)

  // If only MVP Cards is visible, never mistake it for the Warper.
  assert.equal(findNamedNpc([pronteraNpcs[0]], { sprites: [811, 721], namePattern: /warper/i, near: { x: 159, y: 192 }, maxDist: 4 }), undefined)

  // Before an NPC's name arrives, allow matching only within maxDist of the landmark coordinate.
  const unnamed = [
    { id: 10, kind: 6, job: 811, name: "", position: { x: 152, y: 188 } },
    { id: 11, kind: 6, job: 811, name: "", position: { x: 159, y: 192 } },
  ]
  assert.equal(findNamedNpc(unnamed, { sprites: [811], namePattern: /warper/i, near: { x: 159, y: 192 }, maxDist: 4 })?.id, 11)

  // e_tower: Purification Stone#et1 (69,117) and Tower Protection Stone (81,105) share sprite 406.
  const towerLobbyNpcs = [
    { id: 20, kind: 6, job: 406, name: "Purification Stone#et1", position: { x: 69, y: 117 } },
    { id: 21, kind: 6, job: 406, name: "Tower Protection Stone", position: { x: 81, y: 105 } },
  ]
  assert.equal(
    findNamedNpc(towerLobbyNpcs, { sprites: [406], namePattern: /tower protection stone/i, near: { x: 81, y: 105 }, maxDist: 4 })?.id,
    21,
  )

  // 5@tower: #102Effect1 and Lucid Crystal#102 share sprite 844 at (106,109).
  const floor100Npcs = [
    { id: 30, kind: 6, job: 844, name: "#102Effect1", position: { x: 106, y: 109 } },
    { id: 31, kind: 6, job: 844, name: "Lucid Crystal#102", position: { x: 106, y: 109 } },
  ]
  assert.equal(
    findNamedNpc(floor100Npcs, { sprites: [844], namePattern: /lucid crystal/i, near: { x: 106, y: 109 }, maxDist: 4 })?.id,
    31,
  )
})

test("towerGateFor locates Endless Tower exit gates even beyond client view range", () => {
  assert.deepEqual(towerGateFor("1@tower", undefined, { x: 50, y: 355 }), { x: 12, y: 393 })
  assert.deepEqual(towerGateFor("0011@tower.gat", undefined, { x: 136, y: 354 }), { x: 96, y: 393 })
  assert.deepEqual(towerGateFor("1@tower", undefined, { x: 395, y: 12 }), { x: 355, y: 51 })
  assert.deepEqual(towerGateFor("4@tower", undefined, { x: 310, y: 12 }), { x: 271, y: 51 })
  assert.deepEqual(towerGateFor("5@tower", undefined, { x: 101, y: 72 }), { x: 106, y: 109 })
  assert.deepEqual(towerGateFor("6@tower", undefined, { x: 32, y: 12 }), { x: 32, y: 100 })
  assert.equal(towerGateFor("prontera", undefined, { x: 155, y: 185 }), undefined)
})

test("decideSurvival ignores Priests on other maps when dead and traveling", () => {
  const ctx = {
    now: 100000,
    map: "abbey01",
    job: jobOf("Alchemist"),
    self: { accountId: 100, name: "Eldyn", jobId: 18, position: { x: 110, y: 190 }, hp: 0, maxHp: 6000, sp: 400, maxSp: 800, dead: true },
    deadSince: 97000,
    traveling: true,
    inventory: new Map(),
    units: new Map(),
    party: {
      name: "ET",
      members: new Map([
        [100, { accountId: 100, name: "Eldyn", map: "abbey01", online: true, job: 18 }],
        [101, { accountId: 101, name: "Galen", map: "1@tower", online: true, job: 4009, hp: 5000, maxHp: 5000 }],
      ]),
    },
  }
  assert.deepEqual(decideSurvival(ctx), { type: "respawn" })

  // A Priest in Prontera must not try to buff a leader who already warped to e_tower.
  const priestCtx = {
    now: 100000,
    map: "prontera",
    job: jobOf("High Priest"),
    stance: "balanced",
    anchor: { x: 155, y: 185 },
    self: { accountId: 101, name: "Galen", jobId: 4009, position: { x: 155, y: 185 }, hp: 5000, maxHp: 5000, sp: 1500, maxSp: 1500, dead: false },
    inventory: new Map(),
    learnedSkills: new Map([[skills.blessing, 10], [skills.agility, 10]]),
    statuses: new Map([[101, new Map([[efst.blessing, Infinity], [efst.incAgi, Infinity], [efst.assumptio, Infinity], [efst.angelus, Infinity], [efst.magnificat, Infinity]])]]),
    cooldowns: new Map(),
    aggroTargets: new Map(),
    lastMagniAt: 99000,
    units: new Map(),
    party: {
      name: "ET",
      members: new Map([
        [101, { accountId: 101, name: "Galen", map: "prontera", online: true, job: 4009 }],
        [200, { accountId: 200, name: "Hero", map: "e_tower", online: true, leader: true, job: 4016, x: 155, y: 185, hp: 1000, maxHp: 8000 }],
      ]),
    },
  }
  assert.equal(decideAction(priestCtx), undefined)
})

test("every skill a bot job lists survives sign-in, because its prerequisites come with it", async t => {
  // rAthena's pc_calc_skilltree keeps a saved skill only when the job's tree has it and what it needs is learned.
  const { existsSync, readFileSync } = await import("node:fs")
  const treeFile = new URL("../../.bifrost/rathena/db/pre-re/skill_tree.yml", import.meta.url)
  const skillFile = new URL("../../.bifrost/rathena/db/pre-re/skill_db.yml", import.meta.url)
  if (!existsSync(treeFile) || !existsSync(skillFile)) return t.skip("no rAthena database in .bifrost")
  const { parse } = await import("yaml")
  const { buildSkills } = await import("../bots/builds.mjs")
  const idOf = new Map(parse(readFileSync(skillFile, "utf8")).Body.map(skill => [skill.Name, skill.Id]))
  const trees = new Map(parse(readFileSync(treeFile, "utf8")).Body.map(entry => [entry.Job, entry]))
  const treeOf = name => {
    const out = new Map()
    const own = trees.get(name)
    for (const [parent, on] of Object.entries(own.Inherit ?? {})) {
      if (on) for (const entry of trees.get(parent).Tree ?? []) if (!entry.Exclude) out.set(idOf.get(entry.Name), entry)
    }
    for (const entry of own.Tree ?? []) {
      if (entry.MaxLevel === 0) out.delete(idOf.get(entry.Name))
      else out.set(idOf.get(entry.Name), entry)
    }
    return out
  }
  for (const job of jobs) {
    const tree = treeOf(job.name.replaceAll(" ", "_"))
    const saved = new Map(buildSkills(job))
    const known = new Map([[skills.basic, saved.get(skills.basic)]])
    for (let changed = true; changed;) {
      changed = false
      for (const [id, entry] of tree) {
        if (known.has(id) || !saved.has(id)) continue
        const ready = (entry.Requires ?? []).every(need => (known.get(idOf.get(need.Name)) ?? 0) >= need.Level)
        if (ready && (entry.JobLevel ?? 0) <= job.jobLevel) {
          known.set(id, saved.get(id))
          changed = true
        }
      }
    }
    for (const [id, level] of job.skills) {
      assert.ok(known.has(id), `${job.name} keeps skill ${id}`)
      assert.ok(level <= tree.get(id).MaxLevel, `${job.name} skill ${id} level ${level} is within its maximum`)
    }
  }
})

test("bots travel by portals, Kafras and ships, and plan around a door that stays shut", async () => {
  const { buildTravelGraph, edgeKey, planWorldRoute } = await import("../bots/travel.mjs")
  const graph = buildTravelGraph({
    prontera: [[156, 22, "prt_fild08"]],
    prt_fild08: [[170, 375, "prontera"], [20, 200, "prt_fild05"]],
    prt_fild05: [[380, 200, "prt_fild08"], [200, 20, "prt_dun00"]],
  })
  // No Warper anywhere: Endless Tower is Kafra to Alberta, then Captain Janssen.
  const tower = planWorldRoute(graph, "prontera", "e_tower")
  assert.deepEqual(tower.steps.map(step => step.id), ["kafra:prontera:alberta", "janssen"])
  const walk = planWorldRoute(graph, "prontera", "prt_dun00")
  assert.deepEqual(walk.steps.map(step => step.to), ["prt_fild08", "prt_fild05", "prt_dun00"])
  // The dungeon door does not open for this character: no route, rather than a Warper it does not have.
  const shut = new Set([edgeKey(walk.steps[2])])
  assert.equal(planWorldRoute(graph, "prontera", "prt_dun00", { blockedEdges: shut }), undefined)
  // A Warper is used only when one stands in view.
  const seen = planWorldRoute(graph, "prt_fild05", "geffen", { visibleWarper: { id: 9, position: { x: 1, y: 1 }, mode: "all" } })
  assert.equal(seen.steps[0].kind, "warper")
})
