// Buffs players ask bots for (bots/buffs.mjs) and how a bot casts them (combat.mjs orderedBuff). Synthetic contexts only.
import assert from "node:assert/strict"
import test from "node:test"
import { buffOrder, givenKey, listBuffs, outOfSightBuffs, readBuffRequest, shareBuffs, supportBuffs } from "../bots/buffs.mjs"
import { consumables, efst, jobOf, skills } from "../bots/builds.mjs"
import { buffsLeft, decideAction, orderedBuff } from "../bots/combat.mjs"
import { nameIn, parseCommand, socialReply } from "../bots/social.mjs"

const names = ["Vaelane", "Galen"]
const row = id => supportBuffs.find(buff => buff.id === id)

test("a request for buffs is read in a player's own words, and talk about buffs is not one", () => {
  const cases = {
    "Hi Vaelane! Buffs please": [[], true, true],
    "buff me pls": [[], false, true],
    "buff": [[], true, true], // also what the companion window's Buff button sends
    "buffs and bragi please": [["bragi"], true, true],
    "buff me agi": [["agility"], false],
    "AGI please": [["agility"], false],
    "agi?": [["agility"], false],
    "agility?": [["agility"], false],
    "angelus": [["angelus"], false],
    "can i get kyrie and bless": [["kyrie", "blessing"], false],
    "increase agi for everyone": [["agility"], true],
    "fortune's kiss plz": [["fortuneKiss"], false],
    "do you have assumptio?": [["assumptio"], false],
  }
  for (const [text, [buffs, everyone, common = false]] of Object.entries(cases)) assert.deepEqual(readBuffRequest(text, names), { buffs, common, everyone }, text)
  for (const text of ["agi stat?", "what agi do you have", "ur such a blessing", "anyone need agi?", "i can buff you", "bless you", "thanks for the buffs", "no buffs", "hi", ""]) {
    assert.equal(readBuffRequest(text, names), undefined, text)
  }
})

test("every buff in the table is a skill some bot learns, under a name no other buff has", () => {
  const learned = new Set(["High Priest", "Sniper", "Blacksmith", "Creator", "Clown", "Gypsy", "Bard", "Dancer"].flatMap(name => jobOf(name)?.skills.map(([id]) => id) ?? []))
  for (const buff of supportBuffs) assert.ok(learned.has(buff.skill), buff.id)
  const words = supportBuffs.flatMap(buff => buff.words)
  assert.equal(new Set(words).size, words.length)
})

test("party chat passes on buffs, Sit and Stand, and leaves the rest to conversation", () => {
  assert.deepEqual(parseCommand("Sohvi : Hi Vaelane! Buffs please", names), { action: "buff", targetBot: "Vaelane", raw: "Hi Vaelane! Buffs please" })
  assert.equal(parseCommand("Sohvi : agi stat?", names), undefined)
  assert.equal(parseCommand("Sohvi : heal", names).action, "heal")
  assert.equal(parseCommand("Sohvi : Sit", names).action, "sit")
  assert.equal(parseCommand("Sohvi : stand up", names).action, "stand")
  assert.equal(parseCommand("Sohvi : hold", names).action, "stay")
  assert.equal(nameIn("galen, agi?", names), "Galen")
  // A bot that can cast has cast before it would say anything, so nothing is promised, and stat talk is let be.
  assert.equal(socialReply("buffs please", "Galen", "Priest"), "I can't right now, sorry.")
  assert.match(socialReply("agi?", "Galen", "Knight"), /one of our Priests/)
  assert.equal(socialReply("agi stat?", "Galen", "Knight"), undefined)
  assert.equal(socialReply("bragi pls", "Orin", "Bard"), "I can't right now, sorry.")
  assert.match(socialReply("bragi pls", "Galen", "Priest"), /a Bard or a Dancer/)
})

test("helpers share a request out: each buff once, and one shield per person", () => {
  const helper = (...ids) => ({ ids, knows: buff => ids.includes(buff.id) })
  const ids = (shares, who) => shares.get(who)?.map(buff => buff.id)
  const priest = helper("blessing", "agility", "kyrie", "magnificat")
  const highPriest = helper("blessing", "agility", "kyrie", "assumptio", "magnificat")
  const all = shareBuffs({ buffs: [], common: true }, [priest, highPriest])
  assert.deepEqual([ids(all, priest), ids(all, highPriest)], [["blessing", "agility", "magnificat"], ["assumptio"]])
  assert.deepEqual(ids(shareBuffs({ buffs: [], common: true }, [priest]), priest), ["blessing", "agility", "kyrie", "magnificat"])
  assert.deepEqual(ids(shareBuffs({ buffs: ["kyrie"] }, [highPriest]), highPriest), ["kyrie"], "asked for by name")
  assert.deepEqual(ids(shareBuffs({ buffs: ["kyrie"], common: true }, [highPriest]), highPriest), ["blessing", "agility", "kyrie", "magnificat"], "instead of Assumptio")
  assert.equal(shareBuffs({ buffs: ["angelus"] }, [priest]).size, 0)
  assert.equal(listBuffs([row("blessing"), row("agility"), row("kyrie")]), "Blessing, Increase AGI and Kyrie Eleison")
})

const bot = 100, player = 200, bard = 300
function context(job, { buffOrder: order, party = true, ...overrides } = {}) {
  const build = jobOf(job)
  const member = (accountId, jobId, x, leader = false) => [accountId, { accountId, name: String(accountId), job: jobId, online: true, leader, hp: 9000, maxHp: 9000, x, y: 20 }]
  return {
    now: 100000, map: "prt_fild08", job: build, stance: "balanced", anchor: { x: 20, y: 20 },
    grid: { width: 40, height: 40, cells: new Uint8Array(1600).fill(1) },
    self: { accountId: bot, name: "Bot", jobId: build.id, position: { x: 20, y: 20 }, hp: 9000, maxHp: 9000, sp: 5000, maxSp: 5000, dead: false, opt1: 0, opt2: 0 },
    party: party ? { name: "Crew", members: new Map([member(bot, build.id, 20), member(player, 4008, 21, true), member(bard, 19, 22)]) } : undefined,
    units: new Map(), learnedSkills: new Map(build.skills), statuses: new Map(), cooldowns: new Map(), aggroTargets: new Map(),
    inventory: new Map([[1, { index: 1, id: consumables.coatingBottle, count: 5 }]]),
    buffOrder: order, ...overrides,
  }
}
/** Lets a bot act until it has nothing to cast, taking each cast as the server's yes, and returns the casts in order. */
function castAll(ctx, decide = decideAction) {
  const casts = []
  for (let turn = 0; turn < 30; turn++) {
    const action = decide(ctx)
    if (action?.type !== "useSkill") break
    casts.push(`${action.skill}>${action.targetId}`)
    if (action.ordered) ctx.buffOrder.given.add(givenKey(action.skill, action.targetId))
    const status = action.tracksStatus ?? (action.skill === skills.magnificat ? efst.magnificat : undefined)
    if (status !== undefined) ctx.statuses.set(action.targetId, new Map(ctx.statuses.get(action.targetId)).set(status, ctx.now + action.statusMs))
    ctx.now += 1000
  }
  return casts
}
const both = id => [`${skills.blessing}>${id}`, `${skills.agility}>${id}`]

test("\"buffs please\" renews each buff once on everyone, the asker first, and never loops on the Priest", () => {
  const ctx = context("High Priest", { buffOrder: buffOrder([row("blessing"), row("agility"), row("assumptio"), row("magnificat")], { askerId: player, everyone: true, until: Infinity }) })
  // Blessing and Increase AGI are still up on everyone: a request renews them all the same.
  for (const id of [bot, player, bard]) ctx.statuses.set(id, new Map([[efst.blessing, Infinity], [efst.incAgi, Infinity]]))
  assert.deepEqual(castAll(ctx), [
    ...both(player), `${skills.assumptio}>${player}`, ...both(bot), `${skills.assumptio}>${bot}`, ...both(bard), `${skills.magnificat}>${bot}`,
  ])
})

test("a buff asked for by name goes to the asker alone, and a Kyrie Eleison is not cast over", () => {
  const ctx = context("High Priest", { buffOrder: buffOrder([row("kyrie")], { askerId: player, until: Infinity }) })
  for (const id of [bot, player, bard]) ctx.statuses.set(id, new Map([[efst.blessing, Infinity], [efst.incAgi, Infinity], [efst.magnificat, Infinity]]))
  assert.deepEqual(castAll(ctx), [`${skills.kyrie}>${player}`, `${skills.assumptio}>${bot}`])
})

test("a player outside the party is buffed where they stand, and only with what they lack when nobody asked", () => {
  const order = buffOrder([row("blessing"), row("agility")], { askerId: 900, refresh: false, until: Infinity })
  const ctx = context("Priest", { party: false, buffOrder: order })
  assert.deepEqual(buffsLeft(ctx, []), [], "out of sight")
  ctx.units.set(900, { id: 900, kind: 0, position: { x: 32, y: 20 } })
  assert.equal(orderedBuff(ctx, []).type, "move")
  ctx.units.get(900).position = { x: 24, y: 20 }
  ctx.statuses.set(900, new Map([[efst.blessing, Infinity]]))
  assert.deepEqual(castAll(ctx, view => orderedBuff(view, [])), [`${skills.agility}>900`])
})

test("other jobs give their own buffs: a Sniper's Wind Walk, a Creator's coating, a Bard's song", () => {
  const ask = (job, id) => decideAction(context(job, { buffOrder: buffOrder([row(id)], { askerId: player, until: Infinity }) }))
  assert.deepEqual([ask("Sniper", "windWalk").skill, ask("Sniper", "windWalk").targetId], [skills.windWalk, bot])
  assert.deepEqual([ask("Creator", "fullProtection").skill, ask("Creator", "fullProtection").targetId], [skills.fullProtection, player])
  const song = ask("Bard", "bragi")
  assert.deepEqual([song.skill, song.tag], [skills.poemOfBragi, "song"])
  // A song reaches three cells, so the Bard first walks up to whoever asked, in its party or not.
  const far = context("Bard", { party: false, buffOrder: buffOrder([row("bragi")], { askerId: 900, until: Infinity }) })
  assert.deepEqual(buffsLeft(far, []), [], "nobody to play for")
  far.units.set(900, { id: 900, kind: 0, position: { x: 27, y: 20 } })
  const step = orderedBuff(far, [])
  assert.equal(step.type, "move")
  far.self.position = { x: 25, y: 20 }
  assert.equal(orderedBuff(far, []).skill, skills.poemOfBragi)
  // With no fight to play for, the song asked for goes on until its encore is over.
  const playing = { performingUntil: 200000, lastSongAt: 90000, learnedSkills: new Map([...jobOf("Bard").skills, [skills.adaptation, 1]]) }
  assert.equal(decideAction(context("Bard", { ...playing, encoreUntil: 150000 })), undefined)
  assert.equal(decideAction(context("Bard", playing)).skill, skills.adaptation)
})

test("out of sight a teammate keeps the buffs that last, and nothing else is remembered", () => {
  const now = 100000
  const known = new Map([
    [efst.blessing, now + 60000], [efst.assumptio, now + 30000], [efst.cpArmor, now + 60000],
    [efst.incAgi, now - 1], // over
    [efst.kyrie, now + 60000], // hits break it
    [efst.devotion, now + 60000], // distance ends it
    [efst.poison, now + 60000], [efst.sleep, Infinity], // cured or not, nobody says
    [efst.gloria, Infinity], // its end would never be told
  ])
  assert.deepEqual([...outOfSightBuffs(known, now).keys()], [efst.blessing, efst.assumptio, efst.cpArmor])
  assert.equal(known.size, 9, "the table it is made from is left as it was")
})
