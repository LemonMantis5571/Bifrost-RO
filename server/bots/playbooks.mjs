// How each job a battleground bot plays fights other players (Bifrost's own bot logic): its row in the team's
// formation, how far it keeps from the enemy, whom it goes after, when it backs off to its healers, the buffs it
// keeps up and the openers and combos it uses on players. The class AI in combat.mjs is built for monsters; in a
// battleground a bot tries its job's moves from this table first and leaves heals, resurrection, potions,
// walking into reach and plain attacks to the class AI.
//
// What each job does follows how players fight Pre-Renewal battlegrounds and War of Emperium: iRO Wiki Classic's
// job and skill pages (https://irowiki.org/classic/High_Wizard, /Paladin, /High_Priest, /Professor, /Champion,
// /Sniper, /Assassin_Cross, /Lord_Knight, /Biochemist, /Storm_Gust, /Sacrifice, /Guillotine_Fist). Every skill
// is one the job's build in builds.mjs learns; ranges, costs and catalysts are those of rAthena's
// db/pre-re/skill_db.yml at the commit rathena/Dockerfile pins.
import { consumables, efst, jobs, skills } from "./builds.mjs"
import { castWouldBreak } from "./combat.mjs"
import { distance, findDenseCluster, isBehind } from "./navigation.mjs"

// Skills rAthena refuses on a battleground map (flag 8 in db/pre-re/skill_nocast_db.txt) that a bot build learns:
// Body Relocation, Assumptio and Intimidate. A bot that tried them only got "skill failed" back.
export const forbiddenInBattle = new Set([skills.bodyRelocation, skills.assumptio, skills.intimidate])

// The part each job plays in a fight, for picking whom to go after: the bot roster's own jobs, and the other
// Transcendent and 2nd jobs a player may bring.
export const roleOf = new Map([
  [8, "support"], [4009, "support"], [9, "caster"], [4010, "caster"], [16, "caster"], [4017, "caster"],
  [11, "ranged"], [4012, "ranged"], [19, "ranged"], [20, "ranged"], [4020, "ranged"], [4021, "ranged"],
  [7, "tank"], [4008, "tank"], [14, "tank"], [4015, "tank"],
])

// Whom a bot goes after by the enemy's part (battle.mjs chooseFocus): healers and casters first, as players
// call targets in War of Emperium, and the tank in front of them last. `peel` is for an enemy who is hitting
// one of the bot's own casters or healers.
const backLineFirst = Object.freeze({ support: 6, caster: 5, ranged: 2, tank: -3, peel: 2 })
// A front line holds: it hits what reaches it and what goes for its casters, whatever that enemy plays.
const holdTheLine = Object.freeze({ support: 1, caster: 1, ranged: 0, tank: 0, peel: 8 })
// Assassins dive past the front for the healers and casters behind it.
const diveTheBack = Object.freeze({ support: 10, caster: 9, ranged: 4, tank: -8, peel: 0 })

const buff = (skill, level, status, ms, sp, extra = {}) => ({ skill, level, status, ms, sp, ...extra })

/**
 * The playbook of every job a battleground bot plays, by job name.
 *   line       its row: "front" fights at the contact line, "mid" casts and shoots from `reach` cells off the
 *              enemy behind its front, "back" heals from `reach` cells behind the front line.
 *   reach      how far it keeps from the enemy (mid) or behind its own front line (back).
 *   picks      "team" fights the team's called target; "own" picks its own (tanks peel, assassins dive).
 *   prey       how much an enemy's part counts when it picks its own target.
 *   retreatAt  the share of HP at which it backs off to its healers (battle.mjs retreating).
 *   healsFirst its class AI's heals and resurrection come before any move.
 *   buffs      self buffs it keeps up; `fight` ones only once an enemy is in sight, as a poison coat or Fury
 *              are not worn out walking.
 *   moves      openers and combos on players, tried in order (battleMove).
 *   spares     skills its class AI leaves alone in a battleground, as they spend what a move needs.
 */
const baseBooks = {
  // Lord Knights break the enemy's front with Bowling Bash on a clump and bleed a target with Head Crush.
  "Lord Knight": {
    line: "front", reach: 1, picks: "own", prey: holdTheLine, retreatAt: 0.3,
    buffs: [
      buff(skills.twoHandQuicken, 10, efst.twoHandQuicken, 300000, 50), buff(skills.auraBlade, 5, efst.auraBlade, 120000, 50),
      buff(skills.parrying, 10, efst.parrying, 60000, 50, { fight: true }), buff(skills.lkConcentration, 5, efst.lkConcentration, 45000, 30, { fight: true }),
      buff(skills.endure, 10, efst.endure, 37000, 10, { fight: true }),
    ],
    moves: [
      { skill: skills.bowlingBash, level: 10, on: "focus", if: "clump", range: 2, sp: 22 },
      { skill: skills.headCrush, level: 5, on: "focus", range: 4, sp: 23, every: 9000 },
      { skill: skills.bowlingBash, level: 10, on: "focus", range: 2, sp: 60 },
      { skill: skills.bash, level: 10, on: "focus", range: 1.5, sp: 15, every: 3500 },
    ],
  },
  Knight: {
    line: "front", reach: 1, picks: "own", prey: holdTheLine, retreatAt: 0.3,
    buffs: [buff(skills.twoHandQuicken, 10, efst.twoHandQuicken, 300000, 50), buff(skills.endure, 10, efst.endure, 37000, 10, { fight: true })],
    moves: [
      { skill: skills.bowlingBash, level: 10, on: "focus", if: "clump", range: 2, sp: 22 },
      { skill: skills.bowlingBash, level: 10, on: "focus", range: 2, sp: 60 },
    ],
  },
  // Paladins Devote the casters and healers behind them, knock a caster out of a cast with Shield Boomerang,
  // drain a healer's SP with Gloria Domini (Pressure) and Grand Cross a clump while their HP allows.
  Paladin: {
    line: "front", reach: 1, picks: "own", prey: holdTheLine, retreatAt: 0.25,
    buffs: [buff(skills.autoGuard, 10, efst.autoGuard, 300000, 30)],
    moves: [
      { skill: skills.devotion, level: 5, on: "guard", range: 11, sp: 25, tracks: efst.devotion, ms: 75000 },
      { skill: skills.shieldBoomerang, level: 5, on: "caster", range: 11, sp: 12, every: 3000 },
      { skill: skills.pressure, level: 5, on: "focus", if: "magic", range: 9, sp: 50, every: 8000 },
      { skill: skills.grandCross, level: 10, on: "self", min: 2, near: 2, hp: 0.7, sp: 100, every: 8000 },
      { skill: skills.shieldChain, level: 5, on: "focus", range: 4, sp: 40 },
      { skill: skills.shieldCharge, level: 5, on: "focus", range: 1.5, sp: 10, every: 5000 },
    ],
  },
  Crusader: {
    line: "front", reach: 1, picks: "own", prey: holdTheLine, retreatAt: 0.25,
    buffs: [buff(skills.autoGuard, 10, efst.autoGuard, 300000, 30)],
    moves: [
      { skill: skills.devotion, level: 5, on: "guard", range: 11, sp: 25, tracks: efst.devotion, ms: 75000 },
      { skill: skills.shieldBoomerang, level: 5, on: "caster", range: 11, sp: 12, every: 3000 },
      { skill: skills.grandCross, level: 10, on: "self", min: 2, near: 2, hp: 0.7, sp: 100, every: 8000 },
      { skill: skills.holyCross, level: 10, on: "focus", range: 2, sp: 20 },
    ],
  },
  // Priests heal and resurrect first (the class AI), put Safety Wall under themselves when a melee player
  // reaches them, and Lex Aeterna the team's target so the next hit on it lands double.
  "High Priest": {
    line: "back", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.4, healsFirst: true, buffs: [],
    moves: [
      { skill: skills.safetyWall, level: 10, on: "under", if: "pressed", sp: 40, every: 8000, needs: [consumables.blueGem] },
      { skill: skills.pneuma, level: 1, on: "under", if: "ranged", sp: 10, every: 10000 },
      { skill: skills.lexAeterna, level: 1, on: "focus", if: "fresh", range: 9, sp: 10, opens: true },
      { skill: skills.lexDivina, level: 5, on: "focus", if: "magic", range: 9, sp: 20, every: 12000 },
    ],
  },
  Priest: {
    line: "back", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.4, healsFirst: true, buffs: [],
    moves: [
      { skill: skills.safetyWall, level: 10, on: "under", if: "pressed", sp: 40, every: 8000, needs: [consumables.blueGem] },
      { skill: skills.pneuma, level: 1, on: "under", if: "ranged", sp: 10, every: 10000 },
      { skill: skills.lexAeterna, level: 1, on: "focus", if: "fresh", range: 9, sp: 10, opens: true },
      { skill: skills.lexDivina, level: 5, on: "focus", if: "magic", range: 9, sp: 20, every: 12000 },
    ],
  },
  // Wizards freeze a clump with Storm Gust and finish a frozen target with Jupitel Thunder (Wind on a frozen,
  // Water target). Storm Gust does not stack with itself, so a second wizard picks Lord of Vermilion or Meteor
  // Storm for the same clump (`spread`), and Quagmire slows the melee coming at them.
  "High Wizard": {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.45,
    buffs: [buff(skills.energyCoat, 1, efst.energyCoat, 300000, 30)],
    moves: [
      { skill: skills.jupitelThunder, level: 10, on: "focus", if: "frozen", range: 9, sp: 47 },
      { skill: skills.magicPower, level: 10, on: "self", min: 2, near: 9, sp: 50, every: 30000, tracks: efst.magicPower, ms: 30000 },
      { skill: skills.stormGust, level: 10, on: "cluster", min: 2, splash: 4, range: 9, sp: 78, spread: true },
      { skill: skills.lordOfVermilion, level: 10, on: "cluster", min: 3, splash: 4, range: 9, sp: 96, spread: true },
      { skill: skills.meteorStorm, level: 10, on: "cluster", min: 2, splash: 3, range: 9, sp: 64, spread: true },
      { skill: skills.quagmire, level: 5, on: "cluster", min: 2, splash: 2, range: 9, sp: 25, every: 15000, spread: true },
      { skill: skills.jupitelThunder, level: 10, on: "focus", range: 9, sp: 47 },
      { skill: skills.frostDiver, level: 1, on: "focus", if: "pressed", range: 5, sp: 25, every: 4500 },
      { skill: skills.magicCrasher, level: 1, on: "focus", range: 9, sp: 8, every: 1200 },
    ],
  },
  Wizard: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.45,
    buffs: [buff(skills.energyCoat, 1, efst.energyCoat, 300000, 30)],
    moves: [
      { skill: skills.jupitelThunder, level: 10, on: "focus", if: "frozen", range: 9, sp: 47 },
      { skill: skills.stormGust, level: 10, on: "cluster", min: 2, splash: 4, range: 9, sp: 78, spread: true },
      { skill: skills.lordOfVermilion, level: 10, on: "cluster", min: 3, splash: 4, range: 9, sp: 96, spread: true },
      { skill: skills.meteorStorm, level: 10, on: "cluster", min: 2, splash: 3, range: 9, sp: 64, spread: true },
      { skill: skills.quagmire, level: 5, on: "cluster", min: 2, splash: 2, range: 9, sp: 25, every: 15000, spread: true },
      { skill: skills.jupitelThunder, level: 10, on: "focus", range: 9, sp: 47 },
      { skill: skills.frostDiver, level: 1, on: "focus", if: "pressed", range: 5, sp: 25, every: 4500 },
    ],
  },
  // Professors and Sages break an enemy's cast with Spell Breaker, lay Land Protector under their team when
  // enemy wizards are about, and Dispell the buffs off an enemy front liner. A Professor also burns an enemy
  // caster's or healer's SP with Soul Burn.
  Professor: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.45,
    buffs: [buff(skills.energyCoat, 1, efst.energyCoat, 300000, 30)],
    moves: [
      { skill: skills.spellBreaker, level: 5, on: "caster", range: 9, sp: 10 },
      { skill: skills.fogWall, level: 1, on: "under", if: "ranged", sp: 25, every: 18000 },
      { skill: skills.landProtector, level: 5, on: "under", if: "wizards", sp: 50, every: 60000, needs: [consumables.blueGem, consumables.yellowGem] },
      { skill: skills.soulBurn, level: 5, on: "focus", if: "magic", range: 9, sp: 120, every: 15000 },
      { skill: skills.dispell, level: 5, on: "focus", if: "tank", range: 9, sp: 1, every: 10000, needs: [consumables.yellowGem] },
    ],
  },
  Sage: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.45,
    buffs: [buff(skills.energyCoat, 1, efst.energyCoat, 300000, 30)],
    moves: [
      { skill: skills.spellBreaker, level: 5, on: "caster", range: 9, sp: 10 },
      { skill: skills.landProtector, level: 5, on: "under", if: "wizards", sp: 50, every: 60000, needs: [consumables.blueGem, consumables.yellowGem] },
      { skill: skills.dispell, level: 5, on: "focus", if: "tank", range: 9, sp: 1, every: 10000, needs: [consumables.yellowGem] },
    ],
  },
  // Snipers shoot the team's target from afar; Sharp Shooting's line also hits whoever stands behind it.
  Sniper: {
    line: "mid", reach: 9, picks: "team", prey: backLineFirst, retreatAt: 0.4,
    buffs: [
      buff(skills.concentration, 10, efst.concentration, 240000, 70), buff(skills.windWalk, 10, efst.windWalk, 400000, 100),
      buff(skills.trueSight, 10, efst.trueSight, 30000, 40, { fight: true }),
    ],
    moves: [
      { skill: skills.sharpShooting, level: 5, on: "focus", range: 9, sp: 30 },
      { skill: skills.doubleStrafe, level: 10, on: "focus", range: 9, sp: 12 },
    ],
  },
  Hunter: {
    line: "mid", reach: 9, picks: "team", prey: backLineFirst, retreatAt: 0.4,
    buffs: [buff(skills.concentration, 10, efst.concentration, 240000, 70)],
    moves: [
      { skill: skills.arrowShower, level: 10, on: "cluster", min: 3, splash: 2, range: 9, sp: 15 },
      { skill: skills.doubleStrafe, level: 10, on: "focus", range: 9, sp: 12 },
    ],
  },
  // Bards and Dancers play among the casters once a fight is on: songs reach only the team around them, and a
  // performer walks slowly, so a song on the march leaves the team behind. Frost Joke and Scream freeze or stun
  // a crowd that comes close, and the rest is Musical Strike or Throw Arrow.
  Bard: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.4, buffs: [],
    moves: [
      { skill: skills.poemOfBragi, level: 10, on: "self", tag: "song", company: 2, min: 1, near: 14, sp: 85, every: 25000 },
      { skill: skills.frostJoke, level: 5, on: "self", min: 3, near: 7, sp: 20, every: 16000 },
      { skill: skills.musicalStrike, level: 5, on: "focus", range: 9, sp: 9, needs: [consumables.arrow] },
    ],
  },
  Dancer: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.4, buffs: [],
    moves: [
      { skill: skills.serviceForYou, level: 10, on: "self", tag: "song", company: 2, min: 1, near: 14, sp: 85, every: 25000 },
      { skill: skills.scream, level: 5, on: "self", min: 3, near: 7, sp: 20, every: 16000 },
      { skill: skills.throwArrow, level: 5, on: "focus", range: 9, sp: 9, needs: [consumables.arrow] },
    ],
  },
  // Assassin Crosses coat their blade with Enchant Deadly Poison before they dive, open from range with Soul
  // Breaker, and hunt the healers and casters with Sonic Blow; Meteor Assault when a clump is on them. Between two
  // Soul Breakers, which the server takes once in 3.5 seconds (combat.mjs reuseDelays), they close in.
  "Assassin Cross": {
    line: "front", reach: 1, picks: "own", prey: diveTheBack, retreatAt: 0.35,
    buffs: [buff(skills.edp, 5, efst.edp, 60000, 100, { fight: true, needs: [consumables.poisonBottle] })],
    moves: [
      { skill: skills.meteorAssault, level: 10, on: "self", min: 2, near: 2, sp: 28 },
      { skill: skills.soulBreaker, level: 10, on: "focus", range: 9, beyond: 2, sp: 30 },
      { skill: skills.sonicBlow, level: 10, on: "focus", range: 1.5, sp: 34 },
    ],
  },
  Assassin: {
    line: "front", reach: 1, picks: "own", prey: diveTheBack, retreatAt: 0.35, buffs: [],
    moves: [{ skill: skills.sonicBlow, level: 10, on: "focus", range: 1.5, sp: 34 }],
  },
  // Champions keep five spirit spheres and Fury up, then Asura Strike a target that is opened: frozen,
  // stunned, asleep, stone cursed or under the team's Lex Aeterna; a healer or caster also folds to one. Finger
  // Offensive at level 5 spends all five spheres from range, so a Champion that threw it never got to Asura.
  // Zen's two-second cast breaks on any hit (CastCancel is skill_db's default), so a Champion calls its spheres
  // with it out of the enemy's reach: one that cast it in the thick of a fight sent it 369 times in a match, got
  // 11 off and stood next to the enemy for minutes. In a fight its class AI calls them with Call Spirits.
  Champion: {
    line: "front", reach: 1, picks: "team", prey: backLineFirst, retreatAt: 0.35, spares: [skills.fingerOffensive],
    buffs: [buff(skills.explosionSpirits, 5, efst.explosionSpirits, 180000, 15, { fight: true, spheres: 5 })],
    moves: [
      { skill: skills.zen, level: 1, on: "self", if: "calm", below: 5, sp: 20 },
      { skill: skills.asuraStrike, level: 5, on: "focus", if: ["opened", "magic"], range: 2, spheres: 5, fury: true, spShare: 0.4 },
      { skill: skills.investigate, level: 5, on: "focus", range: 2, spheres: 1, sp: 40 },
      { skill: skills.palmStrike, level: 5, on: "focus", range: 1.5, fury: true, sp: 10, every: 4500 },
    ],
  },
  Monk: {
    line: "front", reach: 1, picks: "team", prey: backLineFirst, retreatAt: 0.35, spares: [skills.fingerOffensive],
    buffs: [buff(skills.explosionSpirits, 5, efst.explosionSpirits, 180000, 15, { fight: true, spheres: 5 })],
    moves: [
      { skill: skills.callSpirits, level: 5, on: "self", below: 5, sp: 8 },
      { skill: skills.asuraStrike, level: 5, on: "focus", if: ["opened", "magic"], range: 2, spheres: 5, fury: true, spShare: 0.4 },
      { skill: skills.investigate, level: 5, on: "focus", range: 2, spheres: 1, sp: 40 },
    ],
  },
  Rogue: {
    line: "front", reach: 1, picks: "team", prey: backLineFirst, retreatAt: 0.35, buffs: [],
    moves: [{ skill: skills.backStab, level: 10, on: "focus", if: "behind", range: 1.5, sp: 16 }],
  },
  // Blacksmiths fight with Adrenaline Rush, Weapon Perfection and Overthrust up, stun a clump with Hammer Fall.
  Blacksmith: {
    line: "front", reach: 1, picks: "team", prey: backLineFirst, retreatAt: 0.3,
    buffs: [
      buff(skills.adrenalineRush, 5, efst.adrenaline, 150000, 32, { fight: true }), buff(skills.weaponPerfection, 5, efst.weaponPerfect, 50000, 10, { fight: true }),
      buff(skills.overthrust, 5, efst.overthrust, 100000, 10, { fight: true }),
    ],
    moves: [
      { skill: skills.hammerFall, level: 5, on: "focus", if: "clump", ground: true, range: 1.5, sp: 10, every: 6000 },
      { skill: skills.mammonite, level: 10, on: "focus", range: 1.5, sp: 40 },
    ],
  },
  // Creators throw Acid Demonstration from behind their front; it hurts by the target's VIT, so they aim it at
  // the enemy front liners, and Full Chemical Protection keeps a Stalker's strip off them.
  Creator: {
    line: "mid", reach: 8, picks: "own", prey: { support: 2, caster: 2, ranged: 1, tank: 6, peel: 3 }, retreatAt: 0.4,
    buffs: [buff(skills.fullProtection, 5, efst.cpWeapon, 600000, 40, { needs: [consumables.coatingBottle] })],
    moves: [{ skill: skills.acidDemo, level: 10, on: "focus", range: 9, sp: 30, needs: [consumables.fireBottle, consumables.acidBottle] }],
  },
  Alchemist: {
    line: "mid", reach: 8, picks: "team", prey: backLineFirst, retreatAt: 0.4, buffs: [],
    moves: [
      { skill: skills.demonstration, level: 5, on: "cluster", min: 2, splash: 1, range: 9, sp: 10, every: 6500, needs: [consumables.fireBottle] },
      { skill: skills.acidTerror, level: 5, on: "focus", range: 9, sp: 15, needs: [consumables.acidBottle] },
    ],
  },
}

// Songs and crowd control come first. A performer uses Arrow Vulcan between songs, with the
// inexpensive instrument or whip strike still available during SC_DANCING.
function advancedPerformer(book) {
  const moves = book.moves.slice()
  moves.splice(-1, 0, { skill: skills.arrowVulcan, level: 10, on: "focus", range: 9, sp: 30, needs: [consumables.arrow] })
  return { ...book, moves }
}

export const playbooks = Object.freeze({
  ...baseBooks,
  Clown: advancedPerformer(baseBooks.Bard),
  Gypsy: advancedPerformer(baseBooks.Dancer),
  Whitesmith: {
    ...baseBooks.Blacksmith,
    buffs: [...baseBooks.Blacksmith.buffs, buff(skills.meltdown, 10, efst.meltdown, 60000, 90, { fight: true })],
  },
  Stalker: {
    ...baseBooks.Rogue,
    buffs: [buff(skills.rejectSword, 5, efst.rejectSword, Infinity, 30, { fight: true })],
    moves: [{ skill: skills.fullStrip, level: 5, on: "focus", range: 1.5, sp: 30, every: 12000 }, ...baseBooks.Rogue.moves],
  },
})

const byJobId = new Map(jobs.map(job => [job.id, playbooks[job.name]]))

/** The playbook of a job by its name, or of a teammate or enemy by job id; undefined for jobs bots do not play. */
export const playbookOf = job => (typeof job === "number" ? byJobId.get(job) : playbooks[job])

/** The formation row of a character with job id `jobId`: its playbook's, or by its part for a player's job. */
export function lineOf(jobId) {
  const own = byJobId.get(jobId)?.line
  if (own) return own
  const role = roleOf.get(jobId)
  return role === "support" ? "back" : role === "caster" || role === "ranged" ? "mid" : "front"
}

const has = (ctx, itemId) => [...(ctx.inventory?.values() ?? [])].some(item => item.id === itemId && item.count > 0)
const statusOn = (ctx, id, status) => {
  const until = ctx.statuses?.get(id)?.get(status)
  return until !== undefined && (until === Infinity || until > ctx.now + 4000)
}
const ready = (ctx, entry, lastMoves) => {
  const { self, learnedSkills, cooldowns, now } = ctx
  if (now < (ctx.actDelayUntil ?? 0)) return false
  if (learnedSkills?.size && !learnedSkills.has(entry.skill)) return false
  if (castWouldBreak(ctx, entry.skill)) return false
  if (now < (cooldowns?.get(entry.skill) ?? 0)) return false
  if (entry.every && now - (lastMoves?.get(entry.skill) ?? -Infinity) < entry.every) return false
  if (self.maxSp > 0 && self.sp < (entry.sp ?? 0)) return false
  if (entry.spShare && self.maxSp > 0 && self.sp / self.maxSp < entry.spShare) return false
  if (entry.hp && self.maxHp > 0 && self.hp / self.maxHp < entry.hp) return false
  if (entry.spheres && (self.spirits ?? 0) < entry.spheres) return false
  if (entry.below !== undefined && (self.spirits ?? 0) >= entry.below) return false
  if (entry.fury && !statusOn(ctx, self.accountId, efst.explosionSpirits)) return false
  return (entry.needs ?? []).every(itemId => has(ctx, itemId))
}

const enemiesOf = ctx => [...ctx.units.values()].filter(unit => unit.player && !unit.dead && unit.position)

/**
 * The self buff this bot should put up now, if one is missing: its playbook's `buffs` in order. Buffs marked
 * `fight` wait until an enemy is in sight (`fighting`).
 * @param {any} ctx
 * @param {any} playbook
 * @param {{ fighting?: boolean, lastMoves?: any }} [options]
 * @returns {import("./types.d.ts").BotAction | undefined}
 */
export function nextBuff(ctx, playbook, { fighting = false, lastMoves } = {}) {
  for (const entry of playbook?.buffs ?? []) {
    if (entry.fight && !fighting) continue
    if (statusOn(ctx, ctx.self.accountId, entry.status) || !ready(ctx, entry, lastMoves)) continue
    return { type: "useSkill", skill: entry.skill, level: entry.level, targetId: ctx.self.accountId, tracksStatus: entry.status, statusMs: entry.ms }
  }
  return undefined
}

// Conditions a move can ask of its target (`if`; a list means any of them).
const checks = {
  // Frozen, stunned, asleep or stone cursed (opt1), or under the team's Lex Aeterna: a finisher lands in full.
  opened: (unit, ctx, team) => [1, 2, 3, 4].includes(unit.opt1) || (team?.opened?.get(unit.id) ?? 0) > ctx.now,
  fresh: (unit, ctx, team) => !checks.opened(unit, ctx, team),
  frozen: unit => unit.opt1 === 2,
  magic: unit => roleOf.get(unit.job) === "support" || roleOf.get(unit.job) === "caster",
  // Elsewhere the class AI steps round the target first (combat.mjs decideMelee).
  behind: (unit, ctx) => isBehind(ctx.self.position, unit),
  tank: unit => roleOf.get(unit.job) === "tank",
  clump: (unit, ctx) => enemiesOf(ctx).filter(other => distance(other.position, unit.position) <= 2).length >= 2,
  pressed: (_, ctx) => enemiesOf(ctx).some(enemy => distance(enemy.position, ctx.self.position) <= 2.5),
  // No enemy in reach to break a cast.
  calm: (_, ctx) => !enemiesOf(ctx).some(enemy => distance(enemy.position, ctx.self.position) <= 9),
  wizards: (_, ctx) => enemiesOf(ctx).some(enemy => roleOf.get(enemy.job) === "caster" && distance(enemy.position, ctx.self.position) <= 14),
  ranged: (_, ctx) => enemiesOf(ctx).some(enemy => roleOf.get(enemy.job) === "ranged" && distance(enemy.position, ctx.self.position) <= 11),
}
const passes = (entry, unit, ctx, team) => {
  if (!entry.if) return true
  return [].concat(entry.if).some(name => checks[name](unit, ctx, team))
}

/**
 * The opener or combo this bot's playbook calls for now, if any: the first of its `moves` whose target is in
 * reach and whose conditions hold. `focus` is the enemy player the bot fights, `team` its team's shared plan
 * (battle.mjs freshTeamPlan: Lex Aeterna marks and the area spells it has down), `lastMoves` when it last used
 * each skill. Moves never walk: a target out of reach is left to the class AI and the formation.
 * @param {any} ctx
 * @param {any} playbook
 * @param {{ focus?: any, team?: any, lastMoves?: any }} [options]
 * @returns {import("./types.d.ts").BotAction | undefined}
 */
export function battleMove(ctx, playbook, { focus, team, lastMoves } = {}) {
  const { self, now } = ctx
  if (!playbook || !self.position) return undefined
  const enemies = enemiesOf(ctx)
  const target = focus === undefined ? undefined : ctx.units.get(focus)
  const focusEnemy = target?.player && !target.dead && target.position ? target : undefined
  for (const entry of playbook.moves) {
    if (ctx.performingUntil > now && entry.skill !== skills.musicalStrike && entry.skill !== skills.throwArrow) continue
    if (!ready(ctx, entry, lastMoves)) continue
    const cast = { type: "useSkill", skill: entry.skill, level: entry.level }
    switch (entry.on) {
      case "focus": {
        if (!focusEnemy || !passes(entry, focusEnemy, ctx, team)) continue
        const away = distance(self.position, focusEnemy.position)
        if (away > entry.range || away <= (entry.beyond ?? -1)) continue
        if (entry.ground) return { type: "useSkillAt", skill: entry.skill, level: entry.level, x: focusEnemy.position.x, y: focusEnemy.position.y }
        return { ...cast, targetId: focusEnemy.id, ...(entry.opens ? { opens: true } : {}) }
      }
      case "caster": {
        const caster = enemies.find(enemy => (enemy.castingUntil ?? 0) > now && distance(self.position, enemy.position) <= entry.range)
        if (caster) return { ...cast, targetId: caster.id }
        continue
      }
      case "cluster": {
        const spot = findDenseCluster(enemies, self.position, entry.range, entry.splash ?? 2)
        if (!spot || spot.count < (entry.min ?? 2)) continue
        if (entry.spread && team?.areas?.some(area => area.skill === entry.skill && area.until > now && distance(area, spot) <= 3)) continue
        return { type: "useSkillAt", skill: entry.skill, level: entry.level, x: spot.x, y: spot.y, area: Boolean(entry.spread) }
      }
      case "self": {
        if (!passes(entry, undefined, ctx, team)) continue
        if (entry.min && enemies.filter(enemy => distance(self.position, enemy.position) <= entry.near).length < entry.min) continue
        if (entry.company) {
          const near = [...(ctx.party?.members.values() ?? [])].filter(member => member.accountId !== self.accountId && !member.dead
            && (member.x || member.y) && distance(self.position, member) <= 3)
          if (near.length < entry.company) continue
        }
        if (entry.tracks !== undefined && statusOn(ctx, self.accountId, entry.tracks)) continue
        return { ...cast, targetId: self.accountId, ...(entry.tag ? { tag: entry.tag } : {}), ...(entry.tracks !== undefined ? { tracksStatus: entry.tracks, statusMs: entry.ms } : {}) }
      }
      case "under": {
        if (!passes(entry, undefined, ctx, team)) continue
        return { type: "useSkillAt", skill: entry.skill, level: entry.level, x: self.position.x, y: self.position.y }
      }
      case "guard": {
        // A teammate who casts, shoots or heals, in reach and not yet guarded by this bot or another of its team.
        const ward = [...(ctx.party?.members.values() ?? [])].find(member => member.accountId !== self.accountId && !member.dead
          && lineOf(member.job) !== "front" && (member.x || member.y) && distance(self.position, member) <= entry.range
          && !statusOn(ctx, member.accountId, entry.tracks) && !((team?.guarded?.get(member.accountId) ?? 0) > now))
        if (ward) return { ...cast, targetId: ward.accountId, tracksStatus: entry.tracks, statusMs: entry.ms, guards: true }
        continue
      }
    }
  }
  return undefined
}
