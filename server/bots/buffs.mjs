// The buffs players ask bots for: what they call them, whom each one reaches, and how a request is read from a chat line.
//
// Costs, durations and reach are rAthena's at the pinned commit (db/pre-re/skill_db.yml and src/map/skills), at the
// level the bots learn each skill (builds.mjs). A request becomes an order, which combat.mjs `orderedBuff` carries out.
import { consumables, efst, skills } from "./builds.mjs"

/**
 * One row per buff. `reach` says who can get it:
 *   "anyone"  any player in range, in the caster's party or not (the skill's target is a friend, not a party member)
 *   "member"  one member of the caster's party; the skill takes anyone, but a bot spends its own bottles on it
 *   "party"   cast on the caster, reaches its whole party (party_foreachsamemap in the skill's source)
 *   "song"    performed by the caster, reaches everyone else within three cells, party or not (Unit Layout 3 and no
 *             Target in skill_db.yml); it takes an instrument or a whip in hand
 * `common` marks what "buffs please" means. Aspersio and B.S. Sacramenti are left out because no bot learns them, and
 * Adrenaline Rush reaches only members with an axe or a mace in hand.
 */
export const supportBuffs = [
  { id: "heal", name: "Heal", skill: skills.heal, level: 10, sp: 40, reach: "anyone", words: ["heal", "heals", "healing"] },
  { id: "blessing", name: "Blessing", skill: skills.blessing, level: 10, sp: 64, status: efst.blessing, ms: 240000, reach: "anyone", common: true, words: ["bless", "blessing", "blessings"] },
  { id: "agility", name: "Increase AGI", skill: skills.agility, level: 10, sp: 45, status: efst.incAgi, ms: 240000, reach: "anyone", common: true, words: ["agi", "agility", "increase agi", "increase agility", "inc agi", "agi up"] },
  { id: "assumptio", name: "Assumptio", skill: skills.assumptio, level: 5, sp: 60, status: efst.assumptio, ms: 100000, reach: "anyone", common: true, words: ["assumptio", "assump", "assu"] },
  { id: "kyrie", name: "Kyrie Eleison", skill: skills.kyrie, level: 10, sp: 35, status: efst.kyrie, ms: 120000, reach: "anyone", common: true, words: ["kyrie eleison", "kyrie", "ke"] },
  { id: "impositio", name: "Impositio Manus", skill: skills.impositio, level: 5, sp: 25, status: efst.impositio, ms: 60000, reach: "anyone", words: ["impositio manus", "impositio", "impo"] },
  { id: "suffragium", name: "Suffragium", skill: skills.suffragium, level: 3, sp: 8, status: efst.suffragium, ms: 10000, reach: "anyone", notSelf: true, words: ["suffragium", "suffra", "suff"] },
  { id: "magnificat", name: "Magnificat", skill: skills.magnificat, level: 5, sp: 40, status: efst.magnificat, ms: 90000, reach: "party", common: true, words: ["magnificat", "magni", "mag"] },
  { id: "angelus", name: "Angelus", skill: skills.angelus, level: 10, sp: 50, status: efst.angelus, ms: 300000, reach: "party", words: ["angelus"] },
  { id: "gloria", name: "Gloria", skill: skills.gloria, level: 5, sp: 20, status: efst.gloria, ms: 30000, reach: "party", words: ["gloria"] },
  { id: "windWalk", name: "Wind Walk", skill: skills.windWalk, level: 10, sp: 100, status: efst.windWalk, ms: 400000, reach: "party", words: ["wind walk", "wind walker", "windwalk", "ww"] },
  { id: "adrenalineRush", name: "Adrenaline Rush", skill: skills.adrenalineRush, level: 5, sp: 32, status: efst.adrenaline, ms: 150000, reach: "party", words: ["adrenaline rush", "adrenaline", "ar"] },
  { id: "weaponPerfection", name: "Weapon Perfection", skill: skills.weaponPerfection, level: 5, sp: 10, status: efst.weaponPerfect, ms: 50000, reach: "party", words: ["weapon perfection", "wp"] },
  { id: "overthrust", name: "Power-Thrust", skill: skills.overthrust, level: 5, sp: 10, status: efst.overthrust, ms: 100000, reach: "party", words: ["power thrust", "over thrust", "overthrust", "ot"] },
  { id: "fullProtection", name: "Full Chemical Protection", skill: skills.fullProtection, level: 5, sp: 40, status: efst.cpWeapon, ms: 600000, range: 1.5, item: consumables.coatingBottle, reach: "member", words: ["full chemical protection", "full protection", "fcp", "coat", "coating"] },
  { id: "bragi", name: "Poem of Bragi", skill: skills.poemOfBragi, level: 10, sp: 85, reach: "song", words: ["poem of bragi", "bragi"] },
  { id: "idun", name: "Apple of Idun", skill: skills.appleOfIdun, level: 10, sp: 85, reach: "song", words: ["apple of idun", "apples of idun", "idun"] },
  { id: "fortuneKiss", name: "Fortune's Kiss", skill: skills.fortuneKiss, level: 10, sp: 70, reach: "song", words: ["fortunes kiss", "fortune kiss"] },
  { id: "serviceForYou", name: "Service for You", skill: skills.serviceForYou, level: 10, sp: 85, reach: "song", words: ["service for you", "sfy"] },
]

const buffOf = id => supportBuffs.find(buff => buff.id === id)
const phrases = supportBuffs.flatMap(buff => buff.words.map(words => ({ words: words.split(" "), id: buff.id })))
  .sort((a, b) => b.words.length - a.words.length)

const everything = new Set(["buff", "buffs"])
const group = new Set(["all", "everyone", "everybody", "us", "party", "team", "squad", "guys"])
// The other words a request may hold. One word outside these lists and the line is not one: "agi stat?", "what agi do
// you have", "such a blessing". Reading too little costs a second try; reading too much has bots cast at small talk.
const asking = new Set([
  ..."hi hello hey hiya yo can could may would will i we you u get got have give gimme cast use do need want some a an the any".split(" "),
  ..."anyone anybody someone somebody more another me my our and n plus with for to on of up again now quick quickly full help".split(" "),
])
const please = /^(?:pl+e+a+s+e+|p+l+[sxz]+)$/
// Made of the same words, but offering or wishing: "anyone need agi?", "i can buff you", "bless you".
const offering = /\b(?:any ?one|any ?body|who|you|u|everyone|guys) (?:need|want)\b|^(?:i|we) (?:have|got|get|give|cast|use|can|could|will|do)\b|\b(?:buffs?|bless|heal) (?:you|u)\b/

/**
 * The buffs a chat line asks for, or undefined when it asks for none. `names` are bots' names, which may stand
 * anywhere in it. `buffs` holds the ids of `supportBuffs` it names and `common` is whether it wants the common ones, as
 * "buffs please" and "buffs and bragi" do ("buff me agi" names its buff); `everyone` is whether they are
 * for the whole party: a request for the common ones is unless it says "me", and a named buff is when it says so ("agi for all").
 * @param {string} text
 * @param {Iterable<string>} [names]
 */
export function readBuffRequest(text, names = []) {
  const called = new Set(Array.from(names, name => name.toLowerCase()))
  const words = text.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}_]+/u).filter(word => word && !called.has(word))
  if (offering.test(words.join(" "))) return undefined
  const buffs = new Set()
  let plain = false
  let plural = false
  let forGroup = false
  for (let at = 0; at < words.length;) {
    const phrase = phrases.find(entry => entry.words.every((word, offset) => words[at + offset] === word))
    if (phrase) {
      buffs.add(phrase.id)
      at += phrase.words.length
      continue
    }
    const word = words[at++]
    if (everything.has(word)) {
      plain = true
      plural ||= word === "buffs"
    } else if (group.has(word)) forGroup = true
    else if (!asking.has(word) && !please.test(word)) return undefined
  }
  if (!buffs.size && !plain) return undefined
  const common = plural || !buffs.size
  return { buffs: [...buffs], common, everyone: forGroup || (common && !words.includes("me")) }
}

/**
 * Which of `helpers` gives each buff a request asks for, so that two Priests do not both cast the lot: the first that
 * knows it, in the order given. Of the common ones, Kyrie Eleison is cast only where nobody knows Assumptio or it is
 * asked for by name, since each ends the other (EndOnStart in db/pre-re/status.yml).
 * @template {{ knows: (buff: any) => boolean }} Helper
 * @param {{ buffs: string[], common?: boolean }} request
 * @param {Helper[]} helpers
 * @returns {Map<Helper, any[]>}  the buffs each helper gives; one that gives none has no entry
 */
export function shareBuffs(request, helpers) {
  const named = new Set(request.buffs)
  const wanted = supportBuffs.filter(buff => named.has(buff.id) || (request.common && buff.common))
  const shares = new Map()
  let shielded = named.has("kyrie")
  for (const buff of wanted) {
    if (["assumptio", "kyrie"].includes(buff.id) && shielded && !named.has(buff.id)) continue
    const helper = helpers.find(candidate => candidate.knows(buff))
    if (!helper) continue
    if (buff.id === "assumptio") shielded = true
    shares.set(helper, [...(shares.get(helper) ?? []), buff])
  }
  return shares
}

/**
 * What a bot has been asked to cast. `given` fills with `givenKey`s as the server takes each cast, so every buff goes
 * round once. `askerId` is the one it is for, `everyone` the asker's whole party. `refresh` renews buffs they still have.
 * `coats` is an Alchemist's part in "buffs please": Chemical Protection for those hits go for (decideAlchemist).
 */
export function buffOrder(buffs, { askerId, everyone = false, refresh = true, coats = false, until }) {
  return { buffs, askerId, everyone, refresh, coats, until, given: new Set() }
}

// The buffs that last their whole time wherever their bearer goes. Hits break Kyrie Eleison, a cast spends Suffragium,
// distance ends Devotion and an ailment may be cured, so a bot cannot count on those once it does not see them.
const lasting = new Set([
  ...supportBuffs.map(buff => buff.status).filter(status => status !== undefined && ![efst.kyrie, efst.suffragium].includes(status)),
  efst.cpShield, efst.cpArmor, efst.cpHelm,
])

/**
 * What a bot still counts on a party member that left its sight, from the statuses it knew (status id -> until).
 * The server does not tell a member's Blessing or Assumptio again when it comes back: clif_efst_status_change_sub
 * (clif.cpp) sends only the statuses flagged DisplayPc in status.yml, and none of these is. Forgotten, each step out
 * of view and back would cost the member's Priest the whole round of buffs again.
 */
export const outOfSightBuffs = (known, now) => new Map([...known].filter(([status, until]) => lasting.has(status) && until !== Infinity && until > now))

export const givenKey = (skill, targetId) => `${skill}:${targetId}`

/** Whether every buff a request names is a song, which only Bards, Dancers, Clowns and Gypsies have. */
export const asksForSongs = request => !request.common && request.buffs.every(id => buffOf(id).reach === "song")

/** "Blessing", "Blessing and Increase AGI", "Blessing, Increase AGI and Assumptio". */
export function listBuffs(buffs) {
  const names = buffs.map(buff => buff.name)
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? ""
}
