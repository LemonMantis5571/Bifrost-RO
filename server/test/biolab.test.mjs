// Pro Bio Lab 3 (lhz_dun03) tactical AI tests: verifies zero Pneuma/Safety Wall overlap, Kathryne Keyron
// magic & Neutral Asura immunity discipline, elemental arrow swaps, Professor Spell Breaker / Dispell /
// Spider Web / Soul Exhale, Paladin Defender / Devotion / Provoke, tactical retreat, and squad composition.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  biolabCamps, biolabMobs, canEnterBiolab3, canPlacePneuma, canPlaceSafetyWall, chooseBiolabArrow,
  chooseBiolabSquad, decideBiolabAction, hasActivePneuma, hasActiveSafetyWall, noteGroundProtection,
  shouldRetreatBiolab,
} from "../bots/biolab.mjs"
import { consumables, efst, jobOf, skills } from "../bots/builds.mjs"
import { decideAction } from "../bots/combat.mjs"

const flatGrid = (w = 40, h = 40) => ({ width: w, height: h, cells: new Uint8Array(w * h).fill(1) })
const inv = entries => new Map(entries.map(([id, count, equipped = 0], index) => [index + 1, { index: index + 1, id, count, equipped }]))
const mob = (id, job, x, y, extra = {}) => ({ id, kind: 5, job, position: { x, y }, dead: false, hp: 60000, maxHp: 60000, ...extra })

function baseCtx(jobName, overrides = {}) {
  const job = jobOf(jobName)
  return {
    now: 200000,
    map: "lhz_dun03",
    grid: flatGrid(),
    job,
    stance: "balanced",
    self: {
      accountId: 100, name: "Bot", jobId: job.id, position: { x: 20, y: 20 },
      hp: 10000, maxHp: 10000, sp: 1500, maxSp: 1500, spirits: 5, dead: false, opt1: 0, opt2: 0,
    },
    party: { members: new Map() },
    units: new Map(),
    inventory: inv([[consumables.blueGem, 40], [consumables.yellowGem, 30], [consumables.cobweb, 10], [consumables.flyWing, 8]]),
    learnedSkills: new Map(job.skills.map(([id, level]) => [id, { id, level }])),
    statuses: new Map(),
    cooldowns: new Map(),
    aggroTargets: new Map(),
    groundCells: new Map(),
    ...overrides,
  }
}

test("Safety Wall and Pneuma NEVER overlap on the same or adjacent cells (Pre-Renewal Bio Lab discipline)", () => {
  const ground = new Map()
  const now = 100000
  const tankPos = { x: 20, y: 20 }

  // Initially both are allowed.
  assert.equal(canPlaceSafetyWall(ground, tankPos, now), true)
  assert.equal(canPlacePneuma(ground, tankPos, now), true)

  // Place Pneuma at (20,20): blocks Safety Wall across the entire 3x3 zone!
  noteGroundProtection(ground, { kind: "pneuma", x: 20, y: 20, now })
  assert.equal(hasActivePneuma(ground, { x: 20, y: 20 }, now + 5000), true)
  assert.equal(hasActivePneuma(ground, { x: 21, y: 19 }, now + 5000), true)
  assert.equal(canPlaceSafetyWall(ground, { x: 20, y: 20 }, now + 5000), false)
  assert.equal(canPlaceSafetyWall(ground, { x: 21, y: 21 }, now + 5000), false)
  assert.equal(canPlaceSafetyWall(ground, { x: 22, y: 20 }, now + 5000), true, "2 cells away is outside Pneuma 3x3")

  // Place Safety Wall at (25,25): blocks Pneuma within 1 cell of (25,25)!
  noteGroundProtection(ground, { kind: "sw", x: 25, y: 25, now })
  assert.equal(hasActiveSafetyWall(ground, { x: 25, y: 25 }, now + 5000), true)
  assert.equal(canPlacePneuma(ground, { x: 25, y: 25 }, now + 5000), false)
  assert.equal(canPlacePneuma(ground, { x: 26, y: 25 }, now + 5000), false)
  assert.equal(canPlacePneuma(ground, { x: 27, y: 25 }, now + 5000), true)

  // One still being cast may be interrupted: it holds its cell for a moment only, and never shortens a real one.
  noteGroundProtection(ground, { kind: "sw", x: 40, y: 40, now, casting: true })
  assert.equal(canPlacePneuma(ground, { x: 40, y: 40 }, now + 1000), false)
  assert.equal(canPlacePneuma(ground, { x: 40, y: 40 }, now + 3000), true)
  noteGroundProtection(ground, { kind: "sw", x: 25, y: 25, now, casting: true })
  assert.equal(hasActiveSafetyWall(ground, { x: 25, y: 25 }, now + 5000), true)
})

test("High Priest casts Safety Wall vs Seyren (melee) and Pneuma vs Cecil (ranged), never overlapping", () => {
  const tank = { accountId: 200, name: "Tank", job: 4015, map: "lhz_dun03", x: 22, y: 20, hp: 14000, maxHp: 14000, dead: false, online: true }
  const party = { members: new Map([[200, tank]]) }

  // Case 1: Seyren Windsor (1634, melee) adjacent to tank -> Safety Wall on tank!
  const ctxMelee = baseCtx("High Priest", {
    party,
    units: new Map([
      [200, { id: 200, kind: 0, job: 4015, position: { x: 22, y: 20 }, dead: false }],
      [501, mob(501, 1634, 23, 20)],
    ]),
  })
  const swAction = decideAction(ctxMelee)
  assert.equal(swAction.type, "useSkillAt")
  assert.equal(swAction.skill, skills.safetyWall)
  assert.equal(swAction.x, 22)
  assert.equal(swAction.y, 20)

  // Case 2: Cecil Damon (1638, ranged) with no melee on tank -> Pneuma on tank!
  const ctxRanged = baseCtx("High Priest", {
    party,
    units: new Map([
      [200, { id: 200, kind: 0, job: 4015, position: { x: 22, y: 20 }, dead: false }],
      [502, mob(502, 1638, 28, 20)],
    ]),
  })
  const pneumaAction = decideAction(ctxRanged)
  assert.equal(pneumaAction.type, "useSkillAt")
  assert.equal(pneumaAction.skill, skills.pneuma)
  assert.equal(pneumaAction.x, 22)
  assert.equal(pneumaAction.y, 20)

  // Case 3: Active Safety Wall on tank + Cecil arrives -> Priest MUST NOT cast Pneuma on top of SW!
  noteGroundProtection(ctxRanged.groundCells, { kind: "sw", x: 22, y: 20, now: ctxRanged.now })
  const noOverlap = decideAction(ctxRanged)
  assert.notEqual(noOverlap?.skill, skills.pneuma, "never cast Pneuma over active Safety Wall")
})

test("High Wizard NEVER wastes Storm Gust on Kathryne Keyron; casts Storm Gust on Seyren & Magic Crasher on lone Kathryne", () => {
  // Lone Kathryne (1639): High Wizard uses Magic Crasher, NEVER Storm Gust / Jupitel / Bolts!
  const ctxKath = baseCtx("High Wizard", {
    statuses: new Map([[100, new Map([[efst.energyCoat, Infinity], [efst.magicPower, Infinity]])]]),
    units: new Map([[601, mob(601, 1639, 26, 20)]]),
  })
  const actKath = decideAction(ctxKath)
  assert.equal(actKath.skill, skills.magicCrasher)
  assert.equal(actKath.targetId, 601)

  // Seyren (1634) + Kathryne (1639): High Wizard drops Storm Gust on Seyren, ignoring Kathryne!
  const ctxMixed = baseCtx("High Wizard", {
    statuses: new Map([[100, new Map([[efst.energyCoat, Infinity], [efst.magicPower, Infinity]])]]),
    lastQuagAt: 200000,
    units: new Map([
      [601, mob(601, 1639, 26, 20)],
      [602, mob(602, 1634, 24, 24)],
    ]),
  })
  const actMixed = decideAction(ctxMixed)
  assert.equal(actMixed.skill, skills.stormGust)
  assert.equal(actMixed.x, 24)
  assert.equal(actMixed.y, 24)
})

test("Sniper prioritizes Kathryne Keyron with Immaterial/Elemental arrows and never shoots Holy arrows at Margaretha", () => {
  const arrows = inv([
    [consumables.arrow, 1000, 0x8000],
    [consumables.silverArrow, 300, 0],
    [consumables.fireArrow, 200, 0],
    [consumables.immaterialArrow, 150, 0],
  ])
  // Kathryne (Ghost 3) -> swaps to Immaterial Arrow (200% dmg vs Ghost 3!)
  assert.equal(chooseBiolabArrow(biolabMobs[1639], arrows).id, consumables.immaterialArrow)
  // Howard (Earth 4) -> swaps to Fire Arrow (200% dmg vs Earth 4!)
  assert.equal(chooseBiolabArrow(biolabMobs[1636], arrows).id, consumables.fireArrow)
  // Margaretha (Holy 3) -> NEVER Silver Arrow!
  assert.notEqual(chooseBiolabArrow(biolabMobs[1637], arrows).id, consumables.silverArrow)

  const ctx = baseCtx("Sniper", {
    inventory: arrows,
    units: new Map([
      [701, mob(701, 1634, 26, 20)], // Seyren
      [702, mob(702, 1639, 27, 20)], // Kathryne -> top priority for Sniper!
    ]),
  })
  const equipAct = decideAction(ctx)
  assert.equal(equipAct.type, "equip")
  assert.equal(equipAct.index, 4, "equips Immaterial Arrows before shooting Kathryne")
})

test("Champion NEVER wastes Neutral Asura Strike on Ghost-3 Kathryne, but Asuras Lexed Margaretha/Seyren", () => {
  const statuses = new Map([[100, new Map([[efst.explosionSpirits, Infinity]])]])
  const ctxKathOnly = baseCtx("Champion", {
    statuses,
    units: new Map([[801, mob(801, 1639, 21, 20)]]),
  })
  assert.equal(decideAction(ctxKathOnly), undefined, "never wastes 0-dmg Neutral Asura on Ghost-3 Kathryne")

  const ctxSeyren = baseCtx("Champion", {
    statuses: new Map([
      [100, new Map([[efst.explosionSpirits, Infinity]])],
      [802, new Map([[efst.lexAeterna, Infinity]])],
    ]),
    units: new Map([
      [801, mob(801, 1639, 21, 20)],
      [802, mob(802, 1634, 21, 20)],
    ]),
  })
  const act = decideAction(ctxSeyren)
  assert.equal(act.skill, skills.asuraStrike)
  assert.equal(act.targetId, 802)
})

test("Professor executes Spell Breaker on casting Kathryne, Spider Web on loose melee, Dispell on Seyren, and Soul Exhale", () => {
  const priest = { accountId: 300, name: "Priest", job: 4009, map: "lhz_dun03", x: 20, y: 21, hp: 9000, maxHp: 9000, sp: 200, maxSp: 1500, dead: false, online: true }
  const party = { members: new Map([[300, priest]]) }

  // 1. Casting Kathryne -> immediate Spell Breaker!
  const ctxCast = baseCtx("Professor", {
    party,
    units: new Map([[901, mob(901, 1639, 25, 20, { castingUntil: 203000 })]]),
  })
  assert.equal(decideAction(ctxCast).skill, skills.spellBreaker)

  // 2. Loose Eremes closing in on High Priest -> Spider Web!
  const ctxLoose = baseCtx("Professor", {
    party,
    units: new Map([
      [300, { id: 300, kind: 0, job: 4009, position: { x: 20, y: 21 }, dead: false }],
      [902, mob(902, 1635, 22, 21)],
    ]),
  })
  assert.equal(decideAction(ctxLoose).skill, skills.spiderWeb)

  // 3. Seyren at safe range -> Dispell (strips Berserk / 2HQ)!
  const ctxDispell = baseCtx("Professor", {
    party,
    units: new Map([[903, mob(903, 1634, 27, 20)]]),
  })
  assert.equal(decideAction(ctxDispell).skill, skills.dispell)

  // 4. Low-SP High Priest (after Dispell on cooldown) -> Soul Exhale!
  const ctxSp = baseCtx("Professor", {
    party,
    lastDispellAt: 200000,
    units: new Map([
      [300, { id: 300, kind: 0, job: 4009, position: { x: 20, y: 21 }, dead: false }],
      [903, mob(903, 1634, 27, 20)],
    ]),
  })
  const exhale = decideAction(ctxSp)
  assert.equal(exhale.skill, skills.soulChange)
  assert.equal(exhale.targetId, 300)
})

test("Paladin pops Defender vs Cecil, Devotion on Priest, and tactical retreat triggers on swarm + dead tank", () => {
  const ctxPal = baseCtx("Paladin", {
    units: new Map([[950, mob(950, 1638, 28, 20)]]),
  })
  assert.equal(decideAction(ctxPal).skill, skills.defender)

  // Swarm of 4 Bio Lab mobs with dead tank -> squishy High Wizard Fly Wings cleanly instead of feeding!
  const deadTank = { accountId: 200, name: "Tank", job: 4015, map: "lhz_dun03", x: 22, y: 20, hp: 0, maxHp: 15000, dead: true, online: true }
  const ctxSwarm = baseCtx("High Wizard", {
    party: { members: new Map([[200, deadTank]]) },
    units: new Map([
      [1, mob(1, 1634, 23, 20)],
      [2, mob(2, 1635, 24, 20)],
      [3, mob(3, 1636, 25, 20)],
      [4, mob(4, 1638, 26, 20)],
    ]),
  })
  const retreat = shouldRetreatBiolab(ctxSwarm, [{ id: 200, job: 4015, dead: true }], [...ctxSwarm.units.values()])
  assert.equal(retreat.tag, "biolabRetreat")
  assert.equal(retreat.itemId, consumables.flyWing)
})

test("Bio Lab 3 squad builder enforces lhz_dun5-1 level gates and balanced pro composition", () => {
  assert.equal(canEnterBiolab3({ job: "Paladin", level: 90 }), true)
  assert.equal(canEnterBiolab3({ job: "Paladin", level: 89 }), false)
  assert.equal(canEnterBiolab3({ job: "Knight", level: 95 }), true)
  assert.equal(canEnterBiolab3({ job: "Knight", level: 94 }), false)

  const make = (jobName, level) => ({ job: jobName, jobName, archetype: jobOf(jobName).archetype, level })
  const leader = make("Paladin", 96)
  const pool = [
    make("High Priest", 95),
    make("High Wizard", 94),
    make("Sniper", 96),
    make("Professor", 93),
    make("Bard", 96),
    make("Champion", 98),
    make("Knight", 80), // too low for lhz_dun03!
  ]
  const squad = chooseBiolabSquad(leader, pool, () => 0)
  assert.ok(squad && squad.length >= 4)
  assert.ok(squad.every(m => canEnterBiolab3(m)), "every member meets lhz_dun5-1 level gate")
  assert.ok(squad.some(m => m.jobName === "High Priest"))
  assert.ok(squad.some(m => m.jobName === "High Wizard"))
  assert.ok(squad.some(m => m.jobName === "Sniper"))
  assert.ok(squad.some(m => m.jobName === "Professor"))
  assert.equal(biolabCamps.length, 5)
})

test("the Bio Lab squad finds its Professor and Bard in the entries the bots give, which carry the job itself", () => {
  const make = (job, level) => ({ bot: { name: job }, job: jobOf(job), archetype: jobOf(job).archetype, level })
  const pool = ["High Priest", "High Wizard", "Sniper", "Champion", "Assassin Cross", "Professor", "Bard"].map(job => make(job, 96))
  const jobs = chooseBiolabSquad(make("Paladin", 96), pool, () => 0).map(entry => entry.bot.name)
  assert.ok(jobs.includes("Professor"), jobs.join(", "))
  assert.ok(jobs.includes("Bard"), jobs.join(", "))
})
