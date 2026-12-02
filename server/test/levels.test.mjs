// World bots' levels (server/bots/builds.mjs and world.mjs): how they spread, the stats and gear each level has,
// and the hunting grounds a level can hold. Item levels and status points are rAthena's Pre-Renewal tables.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  buildInventory, equipLevels, gearForLevel, isTranscendent, jobOf, jobs, levelFor, lowestLevel, planRoster,
  setupStatements, statCost, statsForLevel, statusPoints,
} from "../bots/builds.mjs"
import { fitsLevel, homeLoad, huntZones, placeHome } from "../bots/world.mjs"

test("status points and stat costs follow rAthena's Pre-Renewal tables", () => {
  // db/pre-re/statpoint.yml.
  assert.equal(statusPoints(1), 48)
  assert.equal(statusPoints(6), 64)
  assert.equal(statusPoints(50), 420)
  assert.equal(statusPoints(99), 1273)
  assert.equal(statusPoints(99, true), 1325)
  // From 1 to 11: ten points at 2 each; the eleventh costs 3.
  assert.equal(statCost([11, 1, 1, 1, 1, 1]), 20)
  assert.equal(statCost([12, 1, 1, 1, 1, 1]), 23)
})

test("a lower level has the same build brought down alike, and 99 the build itself", () => {
  for (const job of jobs) {
    assert.deepEqual(statsForLevel(job, 99), job.stats)
    let before
    for (let level = lowestLevel(job); level <= 99; level += 7) {
      const stats = statsForLevel(job, level)
      assert.ok(stats.every(value => value >= 1 && value <= 99), `${job.name} ${level}: ${stats}`)
      const share = statusPoints(level, isTranscendent(job)) / statusPoints(99, isTranscendent(job))
      assert.ok(statCost(stats) <= statCost(job.stats) * share + 1e-9, `${job.name} ${level} spends no more than its share`)
      if (before) assert.ok(stats.every((value, index) => value >= before[index]), `${job.name} grows with its level`)
      before = stats
    }
  }
  // The build's shape stays: a Knight's STR leads, a Wizard's INT.
  const knight = statsForLevel(jobOf("Knight"), 55)
  assert.equal(knight.indexOf(Math.max(...knight)), 0)
  const wizard = statsForLevel(jobOf("Wizard"), 55)
  assert.equal(wizard.indexOf(Math.max(...wizard)), 3)
})

test("bots' levels spread from a second job's first steps to 99, the same for the same bot", () => {
  const roster = planRoster(500)
  for (const bot of roster) {
    const job = jobOf(bot.job)
    assert.equal(bot.level, levelFor(bot.name, bot.job))
    assert.ok(bot.level >= lowestLevel(job) && bot.level <= 99, `${bot.name} ${bot.job} ${bot.level}`)
  }
  assert.equal(lowestLevel(jobOf("Knight")), 50)
  assert.equal(lowestLevel(jobOf("Lord Knight")), 70)
  const count = test => roster.filter(test).length
  assert.ok(count(bot => bot.level < 65) > 50, "plenty on their way up")
  assert.ok(count(bot => bot.level === 99) > 40 && count(bot => bot.level === 99) < 150, "some at the top")
  // A saved bot keeps the level it has grown to; one saved before levels gets its own.
  const [first] = roster
  const [kept] = planRoster(1, [{ ...first, level: 77 }])
  assert.equal(kept.level, 77)
  const { level, ...older } = first
  assert.equal(planRoster(1, [older])[0].level, first.level)
})

test("no bot wears gear above its level: stand-ins of its job take the place, with the piece's refine and cards", () => {
  for (const job of jobs) {
    for (let level = lowestLevel(job); level <= 99; level++) {
      for (const [id, , equip] of buildInventory({ job: job.name, level, headTop: 0, headMid: 0, headLow: 0 })) {
        if (equip) assert.ok((equipLevels[id] ?? 0) <= level, `${job.name} at ${level} wears item ${id}`)
      }
    }
  }
  // A level-55 Knight: Plate Armor [1] for its Assaulter Plate with the same Marc card and +9, Manteau [1] with
  // the Raydric card for its Skin of Ventus, Boots [1] for its Battle Greaves, and its own +10 Zweihander.
  const knight = gearForLevel(jobOf("Knight"), 55)
  assert.deepEqual([knight.armor.id, knight.armor.refine, knight.armor.cards], [2317, 9, jobOf("Knight").armor.cards])
  assert.deepEqual([knight.garment.id, knight.garment.cards], [2506, jobOf("Knight").garment.cards])
  assert.equal(knight.shoes.id, 2406)
  assert.equal(knight.weapon, jobOf("Knight").weapon)
  assert.equal(knight.headLow, undefined, "the Gangster Scarf (60) is left off")
  // Weapons stay the kind the job's skills need.
  assert.equal(gearForLevel(jobOf("Bard"), 60).weapon.id, 1912, "an instrument")
  assert.equal(gearForLevel(jobOf("Dancer"), 60).weapon.id, 1961, "a whip")
  assert.equal(gearForLevel(jobOf("Lord Knight"), 80).weapon.id, 1171, "a two-handed sword")
  // A transcendent bot below 90 keeps Skin of Ventus and Diabolus Rings; a mage line holds a Guard, not a Buckler.
  const sniper = gearForLevel(jobOf("Sniper"), 75)
  assert.deepEqual([sniper.garment.id, sniper.shoes.id], [2536, 2433])
  assert.equal(gearForLevel(jobOf("Wizard"), 55).shield.id, 2102)
  assert.equal(gearForLevel(jobOf("Priest"), 55).shield.id, 2104)
  // At 99 the build is whole.
  for (const job of jobs) assert.deepEqual(gearForLevel(job, 99), job)
})

test("a bot's character row carries its level, its stats and the look of the shield it holds", () => {
  const priest = { ...planRoster(2)[1], level: 60 }
  assert.equal(priest.job, "Priest")
  const sql = setupStatements(priest, 9, { map: "prontera", x: 156, y: 185 })
  assert.match(sql, /class=8, base_level=60, base_exp=0, job_level=50/)
  assert.match(sql, new RegExp(`str=${statsForLevel(jobOf("Priest"), 60)[0]},`))
  assert.match(sql, /shield=2,/, "a Buckler's look until Valkyrja's Shield at 65")
  assert.match(sql, /[(]9, 2104, 1, 32, 1, 9, 4413, 0, 0, 0[)]/, "+9 Buckler [Hodremlin]")
})

test("hunters live on ground their level can hold", () => {
  assert.equal(fitsLevel("prt_fild08", 50), true)
  assert.equal(fitsLevel("mag_dun02", 60), false)
  assert.equal(fitsLevel("mag_dun02", 75), true, "a little over its level is fair game")
  assert.equal(fitsLevel("prontera", 1), true, "towns are no hunting ground")
  for (const zone of huntZones) assert.ok(Number.isInteger(zone.level), zone.map)
  const load = homeLoad()
  for (let index = 12; index < 200; index++) {
    const zone = placeHome(index, "hunter", "Knight", load, 52)
    assert.ok(zone.level <= 57, `${zone.map} (${zone.level}) for a level 52`)
  }
  for (const bot of planRoster(500).filter(entry => entry.role === "hunter")) assert.ok(fitsLevel(bot.home.map, bot.level), `${bot.name} on ${bot.home.map}`)
})

test("a saved hunter on ground too strong for its level is moved before it signs in", () => {
  const roster = planRoster(300)
  const index = roster.findIndex(bot => bot.role === "hunter" && bot.level < 60)
  const strong = huntZones.find(zone => zone.map === "mag_dun02")
  const saved = roster.map((bot, at) => (at === index ? { ...bot, home: { map: strong.map, x: strong.x, y: strong.y, radius: strong.radius } } : bot))
  const again = planRoster(300, saved)
  assert.equal(again[index].relocate, true)
  assert.ok(fitsLevel(again[index].home.map, again[index].level))
  assert.ok(again.every((bot, at) => at === index || !bot.relocate), "the others stay")
})
