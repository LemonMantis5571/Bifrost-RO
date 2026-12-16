// How battleground bots (Bifrost's own) fight as a team: the formation, the called target, the split into attack and
// defence, backing off when hurt, and each job's openers and combos from its playbook.
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  battleSpot, battleView, chooseFocus, castWindowMs, dutyFor, dutyPoint, flankCell, freshFieldState, freshTeamPlan,
  noteAnnouncement, noteArea, noteDanger, noteOpened, refugeFor, retreating, teamFocus, teamShape, marchIndependently,
  unstackCell,
} from "../bots/battle.mjs"
import { canCast, decideAction } from "../bots/combat.mjs"
import { buildSkills, consumables, efst, jobOf, jobs, skills } from "../bots/builds.mjs"
import { battleMove, forbiddenInBattle, nextBuff, playbooks } from "../bots/playbooks.mjs"

const NOW = 1_000_000

test("a team forms up: casters at their reach behind the front line, healers behind them", () => {
  const front = { x: 50, y: 50 }
  const self = { x: 40, y: 40 }
  const engaged = { x: 51, y: 50 }
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, front, enemy: engaged, self }), { x: 43, y: 50 })
  assert.deepEqual(battleSpot({ line: "back", reach: 8, front, enemy: engaged, self }), { x: 42, y: 50 })
  // The front has not reached the enemy yet: a wizard waits two cells behind it rather than walk past it.
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, front, enemy: { x: 62, y: 50 }, self }), { x: 48, y: 50 })
  // Neighbours in a row stand two cells apart across the line of the fight.
  const row = [0, 1, 2].map(slot => battleSpot({ line: "mid", reach: 8, front, enemy: engaged, self, slot, slots: 3 }))
  assert.deepEqual(row, [{ x: 43, y: 48 }, { x: 43, y: 50 }, { x: 43, y: 52 }])
  // On the march, with no enemy in sight: the casters three cells behind the front, the healers six.
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, front, goal: { x: 50, y: 90 }, self }), { x: 50, y: 47 })
  assert.deepEqual(battleSpot({ line: "back", reach: 8, front, goal: { x: 50, y: 90 }, self }), { x: 50, y: 44 })
  assert.equal(battleSpot({ line: "front", reach: 1, front, enemy: engaged, self }), undefined, "the front row walks into the fight")
  // The fronts have mixed and the nearest enemy stands a cell on this side of the front: from the front alone the
  // rows would face the wrong way and stand among the other team; facing from their base they stay on their side.
  const mixed = { x: 49, y: 50 }
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, front, enemy: mixed, self }), { x: 57, y: 50 })
  const home = { x: 0, y: 50 }
  const goal = { x: 100, y: 50 }
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, front, enemy: mixed, goal, self, home }), { x: 41, y: 50 })
  assert.deepEqual(battleSpot({ line: "back", reach: 8, front, enemy: mixed, goal, self, home }), { x: 42, y: 50 })
})

// A fight on KVM's field: this bot (account 1) and its team on camp 1, the other team on camp 2.
const player = (id, job, x, y, extra = {}) => [id, { id, kind: 0, name: `P${id}`, job, position: { x, y }, ...extra }]
const fight = (self, units, extra = {}) => ({
  now: NOW, map: "bat_c01", units: new Map(units), self: { accountId: 1, name: "Me", position: self }, party: undefined, ...extra,
})
const camps = new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [10, 2], [11, 2], [12, 2], [13, 2]])

test("a bot finds its team's front line, the enemy at that line, and its own place in its row", () => {
  const units = [
    player(2, 4008, 50, 49), player(3, 4015, 50, 51), player(4, 4009, 42, 50), player(5, 4010, 41, 52),
    player(10, 4009, 60, 50), player(11, 4008, 52, 50),
  ]
  const view = battleView(fight({ x: 40, y: 50 }, units), { camp: 1, camps })
  const shape = teamShape(view, "mid")
  assert.deepEqual(shape, { front: { x: 50, y: 50 }, enemy: { x: 52, y: 50 }, slot: 0, slots: 2, rows: 2 })
  assert.deepEqual(battleSpot({ line: "mid", reach: 8, ...shape, self: { x: 40, y: 50 } }), { x: 44, y: 49 })
})

test("a row that fell behind follows its front line out of sight, known from the battleground minimap", () => {
  // The Lord Knight (2) is 30 cells ahead, out of view; the server's team packets still say where it is.
  const view = battleView(fight({ x: 40, y: 50 }, []), { camp: 1, camps, teamPositions: new Map([[2, { position: { x: 70, y: 50 }, job: 4008 }]]) })
  const shape = teamShape(view, "back")
  assert.deepEqual(shape.front, { x: 70, y: 50 })
  assert.deepEqual(battleSpot({ line: "back", reach: 8, ...shape, goal: { x: 120, y: 50 }, self: { x: 40, y: 50 } }), { x: 64, y: 50 })
  // Nobody heals or resurrects a teammate it only knows from the minimap.
  assert.equal(view.party.members.get(2).hp, undefined)
  // A Paladin defending its camp's post stands right here; the main body's healer still follows its own front.
  const guarded = battleView(fight({ x: 40, y: 50 }, []), {
    camp: 1, camps, teamPositions: new Map([[2, { position: { x: 70, y: 50 }, job: 4008, name: "Ahead" }], [3, { position: { x: 41, y: 50 }, job: 4015, name: "Guard" }]]),
  })
  const duties = new Map([["Guard", "defend"]])
  assert.deepEqual(teamShape(guarded, "back").front, { x: 41, y: 50 })
  assert.deepEqual(teamShape(guarded, "back", { with: member => duties.get(member.name) !== "defend" }).front, { x: 70, y: 50 })
})

test("a team hits the target it called; a front line peels whoever hits its healer", () => {
  const units = [player(4, 4009, 42, 50), player(10, 4009, 54, 52), player(11, 4008, 52, 50), player(12, 4012, 42, 60)]
  const team = freshTeamPlan()
  // The wizard calls the enemy healer, not the Lord Knight nearer to it.
  const wizard = battleView(fight({ x: 44, y: 50 }, units), { camp: 1, camps })
  assert.equal(teamFocus(team, wizard, { now: NOW }), 10)
  // An archer nearer to the enemy Sniper would pick that one, but takes up the call.
  const archer = battleView(fight({ x: 44, y: 58 }, units), { camp: 1, camps })
  assert.equal(chooseFocus(archer, { now: NOW }), 12)
  assert.equal(teamFocus(team, archer, { now: NOW + 1000 }), 10)
  // Once the call runs out the next bot calls again.
  assert.equal(teamFocus(team, archer, { now: NOW + 9000 }), 12)

  // An Assassin Cross (13) is hitting the team's High Priest (4): the Paladin goes for it, not the nearer knight.
  const raid = [...units, player(13, 4013, 44, 51)]
  const tank = { picks: "own", prey: playbooks.Paladin.prey }
  const hit = battleView(fight({ x: 50, y: 50 }, raid, { aggroTargets: new Map([[13, 4]]) }), { camp: 1, camps })
  assert.equal(teamFocus(freshTeamPlan(), hit, { now: NOW, ...tank }), 13)
  const calm = battleView(fight({ x: 50, y: 50 }, raid, { aggroTargets: new Map() }), { camp: 1, camps })
  assert.equal(teamFocus(freshTeamPlan(), calm, { now: NOW, ...tank }), 11)
})

test("in Tierra Gorge and Flavius a team splits into raiders, defenders and a main body", () => {
  // A team arriving in its parts' turns; the last damage dealer is a Creator, who throws from the mid row.
  const arrivals = [
    ["healer", "back"], ["front", "front"], ["magic", "mid"], ["range", "mid"], ["damage", "front"],
    ["healer", "back"], ["front", "front"], ["magic", "mid"], ["range", "mid"], ["damage", "mid"],
  ]
  const split = map => {
    const team = freshTeamPlan()
    return arrivals.map(([group, line], index) => dutyFor(team, map, { name: `b${index}`, group, line }))
  }
  assert.deepEqual(split("bat_a01"), ["hold", "defend", "hold", "hold", "raid", "hold", "hold", "hold", "hold", "defend"])
  assert.deepEqual(split("bat_b02"), ["attack", "defend", "attack", "attack", "raid", "attack", "attack", "attack", "attack", "defend"])
  assert.deepEqual(new Set(split("bat_c01")), new Set(["attack"]), "KVM has no camp to defend")
  // A duty is kept for the match.
  const team = freshTeamPlan()
  dutyFor(team, "bat_a01", { name: "x", group: "front", line: "front" })
  assert.equal(dutyFor(team, "bat_a01", { name: "x", group: "damage", line: "front" }), "defend")

  const state = freshFieldState()
  assert.deepEqual(dutyPoint("bat_a01", "guillaume", "hold", state), { x: 273, y: 203 }, "the main body takes the flag first")
  assert.deepEqual(dutyPoint("bat_a01", "guillaume", "defend", state), { x: 176, y: 335 })
  assert.deepEqual(dutyPoint("bat_b01", "croix", "defend", state), { x: 315, y: 150 })
  assert.equal(noteAnnouncement(state, "Croix captured a Neutrality Flag, so they have an advantage."), true)
  assert.equal(state.flag, "croix")
  assert.deepEqual(dutyPoint("bat_a01", "guillaume", "hold", state), { x: 168, y: 54 }, "then it pushes on the Food Depot")
})

test("a hurt bot backs off at its playbook's share of HP and goes back in once healed", () => {
  assert.equal(retreating(false, 0.29, 0.3, "bat_a01"), true)
  assert.equal(retreating(false, 0.35, 0.3, "bat_a01"), false)
  assert.equal(retreating(true, 0.6, 0.3, "bat_a01"), true, "still healing")
  assert.equal(retreating(true, 0.8, 0.3, "bat_a01"), false)
  assert.equal(retreating(false, 0.35, 0.3, "bat_c01"), true, "sooner in KVM, where a death is not undone")

  // It backs off to its team's healer; a healer backs off to its team's rear; with no healer on the field a bot
  // has nobody to back off to and fights on, drinking its potions.
  const rear = { x: 30, y: 50 }
  const units = [player(4, 4009, 42, 50), player(2, 4008, 50, 49)]
  assert.deepEqual(refugeFor(battleView(fight({ x: 48, y: 50 }, units), { camp: 1, camps }), "front", rear), { x: 42, y: 50 })
  assert.deepEqual(refugeFor(battleView(fight({ x: 48, y: 50 }, units), { camp: 1, camps }), "back", rear), { x: 30, y: 50 })
  assert.equal(refugeFor(battleView(fight({ x: 48, y: 50 }, [player(2, 4008, 50, 49)]), { camp: 1, camps }), "mid", rear), undefined)
})

// A bot in a fight for battleMove and nextBuff: `foes` are enemy players as the battle view shows them.
const foe = (id, job, x, y, extra = {}) => [id, { id, kind: 5, player: true, job, position: { x, y }, ...extra }]
const fighter = (name, { at = { x: 10, y: 10 }, sp = 600, spirits = 0, mine = [], foes = [], members = [], items = [] } = {}) => {
  const job = jobOf(name)
  return {
    now: NOW, map: "bat_a01", job,
    self: { accountId: 1, name: "Me", jobId: job.id, position: at, hp: 9000, maxHp: 9000, sp, maxSp: 600, spirits },
    units: new Map(foes), party: { members: new Map([[1, { accountId: 1 }], ...members.map(member => [member.accountId, member])]) },
    learnedSkills: new Map(buildSkills(job)), cooldowns: new Map(), statuses: new Map([[1, new Map(mine.map(status => [status, Infinity]))]]),
    inventory: new Map(items.map((id, index) => [index, { index, id, count: 10 }])),
  }
}
const cast = action => action && { skill: action.skill, target: action.targetId ?? `${action.x},${action.y}` }

test("a Bard plays Bragi among its team once a fight is on, not on the march, where a performer slows it down", () => {
  const company = [{ accountId: 5, job: 4010, x: 11, y: 10 }, { accountId: 6, job: 4009, x: 9, y: 11 }]
  assert.equal(battleMove(fighter("Bard", { members: company }), playbooks.Bard, {}), undefined)
  const playing = fighter("Bard", { members: company, foes: [foe(70, 4008, 20, 10)] })
  assert.deepEqual(cast(battleMove(playing, playbooks.Bard, { focus: 70 })), { skill: skills.poemOfBragi, target: 1 })
})

test("transcendent performers shoot between songs and Stalkers allow time between strip attempts", () => {
  const foes = [foe(70, 4008, 11, 10)]
  const tactics = { focus: 70 }
  for (const [name, strike] of [["Clown", skills.musicalStrike], ["Gypsy", skills.throwArrow]]) {
    const bot = fighter(name, { foes, items: [consumables.arrow] })
    assert.equal(battleMove(bot, playbooks[name], tactics)?.skill, skills.arrowVulcan)
    assert.equal(battleMove({ ...bot, actDelayUntil: NOW + 500 }, playbooks[name], tactics), undefined)
    bot.performingUntil = NOW + 5000
    assert.equal(battleMove(bot, playbooks[name], tactics)?.skill, strike)
    bot.inventory.clear()
    assert.equal(battleMove(bot, playbooks[name], tactics), undefined)
  }
  const stalker = fighter("Stalker", { foes })
  assert.equal(battleMove(stalker, playbooks.Stalker, tactics)?.skill, skills.fullStrip)
  tactics.lastMoves = new Map([[skills.fullStrip, NOW - 1000]])
  // rAthena takes Back Stab only from behind: the Stalker stands west of its foe, who faces west (2), then east (6).
  assert.equal(battleMove(stalker, playbooks.Stalker, tactics), undefined, "no facing known")
  stalker.units.get(70).facing = 2
  assert.equal(battleMove(stalker, playbooks.Stalker, tactics), undefined)
  stalker.units.get(70).facing = 6
  assert.equal(battleMove(stalker, playbooks.Stalker, tactics)?.skill, skills.backStab)
  const smith = fighter("Whitesmith", { foes, mine: [efst.adrenaline, efst.weaponPerfect, efst.overthrust] })
  assert.equal(nextBuff(smith, playbooks.Whitesmith, { fighting: true })?.skill, skills.meltdown)
})

test("a Champion keeps its spheres and Fury, then Asura Strikes the target the team opened", () => {
  const knight = [foe(20, 4008, 11, 10)]
  const team = freshTeamPlan()
  // Out of the enemy's reach it calls its spheres with Zen; with a knight next to it, which would break Zen's
  // two-second cast, it leaves them to its class AI's Call Spirits.
  assert.deepEqual(cast(battleMove(fighter("Champion", { foes: [foe(20, 4008, 22, 10)] }), playbooks.Champion, { focus: 20, team })), { skill: skills.zen, target: 1 })
  assert.equal(battleMove(fighter("Champion", { foes: knight }), playbooks.Champion, { focus: 20, team }), undefined)
  const pressed = { ...fighter("Champion", { foes: knight }), stance: "aggressive", inventory: new Map(), aggroTargets: new Map(), failedResTargets: new Map(), focus: 20 }
  assert.deepEqual(cast(decideAction(pressed)), { skill: skills.callSpirits, target: 1 })
  assert.deepEqual(cast(nextBuff(fighter("Champion", { spirits: 5, foes: knight }), playbooks.Champion, { fighting: true })), { skill: skills.explosionSpirits, target: 1 })
  const ready = fighter("Champion", { spirits: 5, mine: [efst.explosionSpirits], foes: knight })
  assert.deepEqual(cast(battleMove(ready, playbooks.Champion, { focus: 20, team })), { skill: skills.investigate, target: 20 }, "a knight that is not opened")
  noteOpened(team, 20, NOW)
  assert.deepEqual(cast(battleMove(ready, playbooks.Champion, { focus: 20, team })), { skill: skills.asuraStrike, target: 20 })
})

test("a Champion with its spheres walks up to its target instead of spending them on Finger Offensive", () => {
  const job = jobOf("Champion")
  const ctx = {
    now: NOW, map: "bat_c01", job, stance: "balanced", inventory: new Map(), aggroTargets: new Map(), failedResTargets: new Map(),
    grid: { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) }, party: undefined, cooldowns: new Map(),
    self: { accountId: 1, name: "Me", jobId: job.id, position: { x: 10, y: 10 }, hp: 9000, maxHp: 9000, sp: 600, maxSp: 600, spirits: 5, dead: false },
    units: new Map([player(20, 4008, 15, 10), player(21, 4009, 16, 12)]), learnedSkills: new Map(buildSkills(job)),
    statuses: new Map([[1, new Map([[efst.explosionSpirits, Infinity]])]]),
  }
  const sides = { camp: 1, camps: new Map([[1, 1], [20, 2], [21, 2]]), focus: 20 }
  assert.equal(decideAction(battleView(ctx, sides)).skill, skills.fingerOffensive, "a monster-hunting Champion throws it")
  assert.equal(decideAction(battleView(ctx, { ...sides, spares: playbooks.Champion.spares })).type, "move")
})

test("a High Wizard freezes a clump with Storm Gust, picks another spell where a teammate's already lands, and Jupitels the frozen", () => {
  const clump = [foe(30, 4009, 16, 10), foe(31, 4010, 17, 11)]
  const team = freshTeamPlan()
  assert.deepEqual(cast(battleMove(fighter("High Wizard", { foes: clump }), playbooks["High Wizard"], { focus: 30, team })), { skill: skills.magicPower, target: 1 })
  const amplified = fighter("High Wizard", { mine: [efst.magicPower], foes: clump })
  assert.deepEqual(cast(battleMove(amplified, playbooks["High Wizard"], { focus: 30, team })), { skill: skills.stormGust, target: "16,10" })
  noteArea(team, { skill: skills.stormGust, x: 16, y: 10, now: NOW, castMs: 5000 })
  assert.deepEqual(cast(battleMove(amplified, playbooks["High Wizard"], { focus: 30, team })), { skill: skills.meteorStorm, target: "16,10" })
  const frozen = fighter("High Wizard", { mine: [efst.magicPower], foes: [foe(30, 4009, 16, 10, { opt1: 2 }), clump[1]] })
  assert.deepEqual(cast(battleMove(frozen, playbooks["High Wizard"], { focus: 30, team })), { skill: skills.jupitelThunder, target: 30 })
})

test("a High Priest opens the team's target with Lex Aeterna once, and walls itself when a melee player reaches it", () => {
  const team = freshTeamPlan()
  const priest = fighter("High Priest", { foes: [foe(40, 4008, 16, 10)], items: [consumables.blueGem] })
  const lex = battleMove(priest, playbooks["High Priest"], { focus: 40, team })
  assert.deepEqual({ ...cast(lex), opens: lex.opens }, { skill: skills.lexAeterna, target: 40, opens: true })
  noteOpened(team, 40, NOW)
  assert.equal(battleMove(priest, playbooks["High Priest"], { focus: 40, team }), undefined, "no second Lex on an opened target")
  const pressed = fighter("High Priest", { foes: [foe(41, 4013, 11, 11)], items: [consumables.blueGem] })
  assert.deepEqual(cast(battleMove(pressed, playbooks["High Priest"], { focus: 41, team })), { skill: skills.safetyWall, target: "10,10" })
})

test("a Paladin Devotes its casters and knocks an enemy out of a cast", () => {
  const wizard = { accountId: 5, job: 4010, x: 12, y: 10, dead: false }
  const caster = [foe(50, 4010, 18, 10, { castingUntil: NOW + 3000 })]
  assert.deepEqual(cast(battleMove(fighter("Paladin", { foes: caster, members: [wizard] }), playbooks.Paladin, { focus: 50 })), { skill: skills.devotion, target: 5 })
  const devoted = fighter("Paladin", { foes: caster, members: [wizard] })
  devoted.statuses.set(5, new Map([[efst.devotion, Infinity]]))
  assert.deepEqual(cast(battleMove(devoted, playbooks.Paladin, { focus: 50 })), { skill: skills.shieldBoomerang, target: 50 })
  // A second Paladin leaves the wizard its teammate already devoted (rAthena refuses a second Devotion) and takes the priest.
  const team = freshTeamPlan()
  team.guarded.set(5, NOW + 60000)
  const priest = { accountId: 6, job: 4009, x: 9, y: 11, dead: false }
  assert.deepEqual(cast(battleMove(fighter("Paladin", { foes: caster, members: [wizard, priest] }), playbooks.Paladin, { focus: 50, team })), { skill: skills.devotion, target: 6 })
})

test("a bot can cast at will until something hits it or an archer has it in shot", () => {
  const at = foes => fighter("High Wizard", { foes })
  assert.equal(castWindowMs(at([]), { now: NOW, lastHitAt: NOW - 5000 }), Infinity)
  assert.equal(castWindowMs(at([]), { now: NOW, lastHitAt: NOW - 1000 }), 0)
  assert.equal(castWindowMs(at([foe(20, 4008, 11, 10)]), { now: NOW }), Infinity, "a Lord Knight next to it that has not hit it")
  assert.equal(castWindowMs(at([foe(21, 4012, 19, 10)]), { now: NOW }), 1000, "a Sniper nine cells off")
  assert.equal(castWindowMs(at([foe(21, 4012, 20, 10)]), { now: NOW }), Infinity, "a Sniper ten cells off")
  assert.equal(castWindowMs(at([foe(21, 4012, 19, 10, { dead: true })]), { now: NOW }), Infinity, "a fallen Sniper")
})

test("a bot holds the long casts a hit would cut off, and uses what no hit cuts", () => {
  const team = freshTeamPlan()
  const paladin = fighter("Paladin", { foes: [foe(20, 4008, 12, 10)] })
  assert.deepEqual(cast(battleMove(paladin, playbooks.Paladin, { focus: 20, team })), { skill: skills.shieldChain, target: 20 })
  assert.equal(battleMove({ ...paladin, castWindowMs: 0 }, playbooks.Paladin, { focus: 20, team }), undefined)
  assert.equal(canCast({ ...paladin, castWindowMs: 0 }, skills.grandCross), true, "skill_db says no hit cuts Grand Cross")
  const wizard = fighter("High Wizard", { mine: [efst.magicPower], foes: [foe(30, 4009, 16, 10, { opt1: 2 }), foe(31, 4010, 17, 11)] })
  assert.deepEqual(cast(battleMove(wizard, playbooks["High Wizard"], { focus: 30, team })), { skill: skills.jupitelThunder, target: 30 })
  assert.deepEqual(cast(battleMove({ ...wizard, castWindowMs: 0 }, playbooks["High Wizard"], { focus: 30, team })), { skill: skills.quagmire, target: "16,10" })
  // An archer in shot leaves about a second: its own cast bar says Kyrie Eleison takes 0.9 seconds and Magnificat 2.1.
  const priest = { ...fighter("High Priest"), castTimes: new Map([[skills.kyrie, 883], [skills.magnificat, 2100]]) }
  assert.equal(canCast({ ...priest, castWindowMs: 0 }, skills.heal), true)
  assert.equal(canCast({ ...priest, castWindowMs: 0 }, skills.kyrie), false)
  assert.equal(canCast({ ...priest, castWindowMs: 1000 }, skills.kyrie), true)
  assert.equal(canCast({ ...priest, castWindowMs: 1000 }, skills.magnificat), false)
  assert.equal(canCast(priest, skills.magnificat), true)
  assert.equal(canCast({ ...fighter("High Priest"), castWindowMs: 1000 }, skills.kyrie), false, "before its first Kyrie it goes by skill_db's two seconds")
})

test("an Assassin Cross coats its blade before a fight, opens with Soul Breaker and finishes with Sonic Blow", () => {
  assert.equal(nextBuff(fighter("Assassin Cross", { items: [consumables.poisonBottle] }), playbooks["Assassin Cross"]), undefined, "not walking")
  assert.deepEqual(cast(nextBuff(fighter("Assassin Cross", { items: [consumables.poisonBottle] }), playbooks["Assassin Cross"], { fighting: true })), { skill: skills.edp, target: 1 })
  assert.equal(nextBuff(fighter("Assassin Cross"), playbooks["Assassin Cross"], { fighting: true }), undefined, "no Poison Bottle")
  assert.deepEqual(cast(battleMove(fighter("Assassin Cross", { foes: [foe(60, 4009, 15, 10)] }), playbooks["Assassin Cross"], { focus: 60 })), { skill: skills.soulBreaker, target: 60 })
  assert.deepEqual(cast(battleMove(fighter("Assassin Cross", { foes: [foe(60, 4009, 11, 10)] }), playbooks["Assassin Cross"], { focus: 60 })), { skill: skills.sonicBlow, target: 60 })
  // The server takes no second Soul Breaker for 3.5 seconds, and the bot holds it that long after sending one: in
  // between, neither its move nor its class AI sends it again, and the class AI walks it in for Sonic Blow.
  const held = fighter("Assassin Cross", { foes: [foe(60, 4009, 15, 10)] })
  held.cooldowns.set(skills.soulBreaker, NOW + 2500)
  assert.equal(battleMove(held, playbooks["Assassin Cross"], { focus: 60 }), undefined)
  const job = jobOf("Assassin Cross")
  const diver = cooldowns => battleView({
    now: NOW, map: "bat_c01", job, stance: "balanced", inventory: new Map(), aggroTargets: new Map(), failedResTargets: new Map(),
    grid: { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) }, party: undefined, cooldowns, statuses: new Map(),
    self: { accountId: 1, name: "Me", jobId: job.id, position: { x: 10, y: 10 }, hp: 9000, maxHp: 9000, sp: 600, maxSp: 600, dead: false },
    units: new Map([player(20, 4009, 15, 10)]), learnedSkills: new Map(buildSkills(job)),
  }, { camp: 1, camps: new Map([[1, 1], [20, 2]]), focus: 20 })
  assert.deepEqual(decideAction(diver(new Map())), { type: "useSkill", skill: skills.soulBreaker, level: 10, targetId: 20 })
  assert.deepEqual(decideAction(diver(new Map([[skills.soulBreaker, NOW + 2500]]))), { type: "move", x: 14, y: 10 })
  // A Lord Knight walks in with Two-Hand Quicken and Aura Blade up, and puts Parrying up once the fight is on.
  assert.deepEqual(cast(nextBuff(fighter("Lord Knight"), playbooks["Lord Knight"])), { skill: skills.twoHandQuicken, target: 1 })
  const quick = fighter("Lord Knight", { mine: [efst.twoHandQuicken, efst.auraBlade] })
  assert.equal(nextBuff(quick, playbooks["Lord Knight"]), undefined)
  assert.deepEqual(cast(nextBuff(quick, playbooks["Lord Knight"], { fighting: true })), { skill: skills.parrying, target: 1 })
})

test("in a battleground a High Priest uses Kyrie Eleison, since the map forbids Assumptio", () => {
  const job = jobOf("High Priest")
  const statuses = new Map([[1, new Map([efst.blessing, efst.incAgi, efst.magnificat].map(status => [status, Infinity]))]])
  const ctx = {
    now: NOW, map: "bat_a01", job, units: new Map(), party: undefined, stance: "balanced", inventory: new Map(), statuses,
    self: { accountId: 1, name: "Me", jobId: job.id, position: { x: 10, y: 10 }, hp: 9000, maxHp: 9000, sp: 600, maxSp: 600, dead: false },
    learnedSkills: new Map(buildSkills(job)), cooldowns: new Map(), aggroTargets: new Map(), failedResTargets: new Map(),
  }
  assert.equal(decideAction(ctx).skill, skills.assumptio, "outside a battleground")
  assert.equal(decideAction(battleView(ctx, { camp: 1, camps: new Map([[1, 1]]) })).skill, skills.kyrie)
})

test("every job a battleground bot plays has a playbook of skills its build learns, none the map forbids", () => {
  for (const job of jobs) {
    const playbook = playbooks[job.name]
    assert.ok(playbook, job.name)
    const learned = new Map(buildSkills(job))
    for (const entry of [...playbook.buffs, ...playbook.moves]) {
      assert.ok((learned.get(entry.skill) ?? 0) >= entry.level, `${job.name} learns skill ${entry.skill} to level ${entry.level}`)
      assert.ok(!forbiddenInBattle.has(entry.skill), `${job.name} skill ${entry.skill}`)
    }
  }
})

test("casters and healers advance when their melee teammate stays still, with individual patience", () => {
  const goal = { x: 100, y: 50 }
  const front = { x: 30, y: 50 }
  const impatient = {}, patient = {}
  for (const [memory, patience] of [[impatient, 2500], [patient, 6500]]) {
    assert.equal(marchIndependently(memory, { front, goal, now: 1000, patience }), false)
  }
  assert.equal(marchIndependently(impatient, { front, goal, now: 4000, patience: 2500 }), true)
  assert.equal(marchIndependently(patient, { front, goal, now: 4000, patience: 6500 }), false)
  assert.equal(marchIndependently(patient, { front, goal, now: 8000, patience: 6500 }), true)
  // A moving front can be followed again; no front at all also permits an independent advance.
  assert.equal(marchIndependently(impatient, { front: { x: 34, y: 50 }, goal, now: 8100 }), false)
  assert.equal(marchIndependently({}, { goal, now: 1000 }), true)
})

test("bots unstack off shared tiles, flank around ground AoEs, and use instant PvP counterplay skills", () => {
  const grid = { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) }
  const stacked = battleView(fight({ x: 10, y: 10 }, [player(2, 4008, 10, 10)]), { camp: 1, camps })
  const step = unstackCell(grid, { x: 10, y: 10 }, stacked, new Map(), NOW, { towards: { x: 20, y: 10 } })
  assert.ok(step && (step.x !== 10 || step.y !== 10), "stacked bot moves off shared tile")

  const clear = battleView(fight({ x: 10, y: 10 }, [player(2, 4008, 12, 10)]), { camp: 1, camps })
  assert.equal(unstackCell(grid, { x: 10, y: 10 }, clear, new Map(), NOW), undefined)

  const dangers = new Map()
  noteDanger(dangers, { source: 99, skill: 89, x: 15, y: 10, now: NOW })
  const flank = flankCell(grid, { x: 9, y: 10 }, { x: 15, y: 10 }, dangers, NOW, { towards: { x: 5, y: 10 } })
  assert.ok(flank && Math.max(Math.abs(flank.x - 15), Math.abs(flank.y - 10)) > 5, "flank stays outside Storm Gust")

  // High Priest places Pneuma against an enemy Sniper and silences an opened enemy caster with Lex Divina.
  const vsSniper = fighter("High Priest", { foes: [foe(40, 4012, 18, 10)] })
  assert.deepEqual(cast(battleMove(vsSniper, playbooks["High Priest"], { focus: 40 })), { skill: skills.pneuma, target: "10,10" })
  const team = freshTeamPlan()
  noteOpened(team, 42, NOW)
  const vsCaster = fighter("High Priest", { foes: [foe(42, 4010, 16, 10)] })
  assert.deepEqual(cast(battleMove(vsCaster, playbooks["High Priest"], { focus: 42, team })), { skill: skills.lexDivina, target: 42 })

  // Professor lays Wall of Fog against an enemy Sniper.
  const prof = fighter("Professor", { foes: [foe(43, 4012, 18, 10)] })
  assert.deepEqual(cast(battleMove(prof, playbooks.Professor, { focus: 43 })), { skill: skills.fogWall, target: "10,10" })

  // High Wizard falls back to instant Magic Crasher when under fire (castWindowMs = 0).
  const hw = { ...fighter("High Wizard", { foes: [foe(44, 4008, 16, 10)] }), castWindowMs: 0 }
  assert.deepEqual(cast(battleMove(hw, playbooks["High Wizard"], { focus: 44 })), { skill: skills.magicCrasher, target: 44 })
})
