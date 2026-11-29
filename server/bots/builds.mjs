// Bot builds, roster planning, and SQL provisioning for Pre-Renewal Ragnarok Online.
//
// Each job carries full, job-valid Pre-Renewal equipment (+7 refined), a balanced stat spread, authentic
// class skills (including Basic Skill Lv.9 so bots can sit, emote, join parties, and trade), and a weight-
// safe supply kit (<50% weight even for 1-STR casters so natural HP/SP regeneration stays active).
import { randomBytes } from "node:crypto"
import { botNames, huntZones, townZones, worldZoneFor } from "./world.mjs"

export { botNames, huntZones, townZones, worldZoneFor }

export const buildVersion = 4

// Equipment locations (rAthena's EQP_*): which bits of `inventory.equip` an item fills when worn.
export const wear = {
  headLow: 1,
  rightHand: 2,
  garment: 4,
  accLeft: 8,
  armor: 16,
  leftHand: 32,
  bothHands: 34,
  shoes: 64,
  accRight: 128,
  headTop: 256,
  headMid: 512,
  arrow: 32768,
}

// Verified Pre-Renewal skill IDs (db/pre-re/skill_db.yml).
export const skills = {
  // Basic
  basic: 1,
  // Swordsman / Knight / Lord Knight / Crusader / Paladin
  bash: 5,
  provoke: 6,
  magnumBreak: 7,
  endure: 8,
  pierce: 56,
  twoHandQuicken: 60,
  bowlingBash: 62,
  autoGuard: 249,
  shieldCharge: 250,
  shieldBoomerang: 251,
  grandCross: 254,
  devotion: 255,
  defender: 257,
  auraBlade: 355,
  parrying: 356,
  lkConcentration: 357,
  pressure: 367,
  spiralPierce: 397,
  // Acolyte / Priest / High Priest
  safetyWall: 12,
  pneuma: 25,
  heal: 28,
  agility: 29,
  angelus: 33,
  blessing: 34,
  cure: 35,
  resurrection: 54,
  impositio: 66,
  suffragium: 67,
  sanctuary: 70,
  statusRecovery: 72,
  kyrie: 73,
  magnificat: 74,
  gloria: 75,
  lexDivina: 76,
  lexAeterna: 78,
  assumptio: 361,
  meditatio: 363,
  // Mage / Wizard / High Wizard / Sage / Professor
  coldBolt: 14,
  frostDiver: 15,
  fireWall: 18,
  fireBolt: 19,
  lightningBolt: 20,
  meteorStorm: 83,
  jupitelThunder: 84,
  lordOfVermilion: 85,
  stormGust: 89,
  earthSpike: 90,
  heavensDrive: 91,
  quagmire: 92,
  energyCoat: 157,
  spellBreaker: 277,
  freeCast: 278,
  landProtector: 288,
  dispell: 289,
  magicPower: 366,
  hpConversion: 373,
  soulChange: 374,
  doubleCasting: 482,
  // Archer / Hunter / Sniper / Bard / Dancer
  concentration: 45,
  doubleStrafe: 46,
  arrowShower: 47,
  poemOfBragi: 321,
  appleOfIdun: 322,
  fortuneKiss: 329,
  serviceForYou: 330,
  trueSight: 380,
  sharpShooting: 382,
  windWalk: 383,
  // Thief / Assassin / Assassin Cross / Rogue
  cloaking: 135,
  sonicBlow: 136,
  backStab: 212,
  edp: 378,
  soulBreaker: 379,
  meteorAssault: 406,
  // Merchant / Blacksmith / Alchemist
  adrenalineRush: 111,
  weaponPerfection: 112,
  overthrust: 113,
  maximizePower: 114,
  demonstration: 229,
  acidTerror: 230,
  potionPitcher: 231,
  // Monk / Champion
  callSpirits: 261,
  absorbSpirits: 262,
  bodyRelocation: 264,
  investigate: 266,
  fingerOffensive: 267,
  steelBody: 268,
  explosionSpirits: 270,
  asuraStrike: 271,
  palmStrike: 370,
  zen: 401,
}

// What each skill needs learned first (db/pre-re/skill_tree.yml, the highest level any bot job asks for).
// rAthena drops a saved skill at sign-in when these are missing (pc_calc_skilltree), so a build that lists
// Storm Gust without Jupitel Thunder 3 and Frost Diver 1 signs in without Storm Gust.
export const skillRequirements = {
  3: [[2, 1]], // SM_TWOHAND
  7: [[5, 5]], // SM_MAGNUM
  8: [[6, 5]], // SM_ENDURE
  12: [[11, 7], [13, 5]], // MG_SAFETYWALL (the Mage tree; Priests use priestRequirements)
  13: [[11, 4]], // MG_SOULSTRIKE
  15: [[14, 5]], // MG_FROSTDIVER
  21: [[20, 4]], // MG_THUNDERSTORM
  23: [[22, 3]], // AL_DEMONBANE
  25: [[27, 4]], // AL_PNEUMA
  26: [[24, 1]], // AL_TELEPORT
  27: [[26, 2]], // AL_WARP
  29: [[28, 3]], // AL_INCAGI
  33: [[22, 3]], // AL_ANGELUS
  34: [[22, 5]], // AL_BLESSING
  35: [[28, 2]], // AL_CURE
  44: [[43, 3]], // AC_VULTURE
  45: [[44, 1]], // AC_CONCENTRATION
  47: [[46, 5]], // AC_SHOWER
  51: [[50, 5]], // TF_HIDING
  53: [[52, 3]], // TF_DETOXIFY
  54: [[72, 1], [9, 4]], // ALL_RESURRECTION
  56: [[55, 1]], // KN_PIERCE
  58: [[56, 5]], // KN_SPEARSTAB
  60: [[3, 1]], // KN_TWOHANDQUICKEN
  61: [[3, 1]], // KN_AUTOCOUNTER
  62: [[5, 10], [7, 3], [3, 5], [60, 10], [61, 5]], // KN_BOWLINGBASH
  63: [[8, 1]], // KN_RIDING
  67: [[66, 2]], // PR_SUFFRAGIUM
  68: [[31, 1], [66, 3]], // PR_ASPERSIO
  70: [[28, 1]], // PR_SANCTUARY
  73: [[33, 2]], // PR_KYRIE
  75: [[73, 4], [74, 3]], // PR_GLORIA
  76: [[24, 1]], // PR_LEXDIVINA
  78: [[76, 5]], // PR_LEXAETERNA
  81: [[20, 1], [10, 1]], // WZ_SIGHTRASHER
  83: [[81, 2], [21, 1]], // WZ_METEOR
  84: [[11, 1], [20, 1]], // WZ_JUPITEL
  85: [[21, 1], [84, 5]], // WZ_VERMILION
  89: [[15, 1], [84, 3]], // WZ_STORMGUST
  90: [[16, 1]], // WZ_EARTHSPIKE
  91: [[90, 3]], // WZ_HEAVENDRIVE
  92: [[91, 1]], // WZ_QUAGMIRE
  107: [[105, 1]], // BS_WEAPONRESEARCH
  111: [[110, 2]], // BS_ADRENALINE
  112: [[107, 2], [111, 2]], // BS_WEAPONPERFECT
  113: [[111, 3]], // BS_OVERTHRUST
  114: [[112, 3], [113, 2]], // BS_MAXIMIZE
  127: [[126, 1]], // HT_FALCON
  135: [[51, 2]], // AS_CLOAKING
  136: [[134, 4]], // AS_SONICBLOW
  138: [[52, 1]], // AS_ENCHANTPOISON
  210: [[50, 1]], // RG_SNATCHER
  211: [[210, 4]], // RG_STEALCOIN
  212: [[211, 4]], // RG_BACKSTAP
  228: [[227, 5]], // AM_PHARMACY
  229: [[228, 4]], // AM_DEMONSTRATION
  230: [[228, 5]], // AM_ACIDTERROR
  231: [[228, 3]], // AM_POTIONPITCHER
  250: [[249, 5]], // CR_SHIELDCHARGE
  251: [[250, 3]], // CR_SHIELDBOOMERANG
  252: [[251, 3]], // CR_REFLECTSHIELD
  253: [[248, 7]], // CR_HOLYCROSS
  254: [[253, 6], [248, 10]], // CR_GRANDCROSS
  255: [[252, 5], [254, 4]], // CR_DEVOTION
  257: [[251, 1]], // CR_DEFENDER
  259: [[23, 10], [22, 10]], // MO_IRONHAND
  260: [[269, 2]], // MO_SPIRITSRECOVERY
  261: [[259, 2]], // MO_CALLSPIRITS
  262: [[261, 5]], // MO_ABSORBSPIRITS
  263: [[265, 5]], // MO_TRIPLEATTACK
  264: [[271, 3], [260, 2], [268, 3]], // MO_BODYRELOCATION
  265: [[259, 5], [261, 5]], // MO_DODGE
  266: [[261, 5]], // MO_INVESTIGATE
  267: [[266, 3]], // MO_FINGEROFFENSIVE
  268: [[273, 3]], // MO_STEELBODY
  269: [[265, 5]], // MO_BLADESTOP
  270: [[262, 1]], // MO_EXPLOSIONSPIRITS
  271: [[270, 3], [267, 3]], // MO_EXTREMITYFIST
  272: [[263, 5]], // MO_CHAINCOMBO
  273: [[272, 3]], // MO_COMBOFINISH
  275: [[274, 2]], // SA_CASTCANCEL
  276: [[274, 4]], // SA_MAGICROD
  277: [[276, 1]], // SA_SPELLBREAKER
  278: [[275, 1]], // SA_FREECAST
  279: [[278, 4]], // SA_AUTOSPELL
  280: [[19, 1], [274, 5]], // SA_FLAMELAUNCHER
  281: [[14, 1], [274, 5]], // SA_FROSTWEAPON
  282: [[20, 1], [274, 5]], // SA_LIGHTNINGLOADER
  285: [[280, 2]], // SA_VOLCANO
  286: [[281, 2]], // SA_DELUGE
  287: [[282, 2]], // SA_VIOLENTGALE
  288: [[285, 3], [286, 3], [287, 3]], // SA_LANDPROTECTOR
  289: [[277, 3]], // SA_DISPELL
  317: [[315, 1], [304, 1]], // BA_DISSONANCE
  321: [[317, 3]], // BA_POEMBRAGI
  322: [[317, 3]], // BA_APPLEIDUN
  325: [[323, 1], [304, 1]], // DC_UGLYDANCE
  329: [[325, 3]], // DC_FORTUNEKISS
  330: [[325, 3]], // DC_SERVICEFORYOU
  355: [[5, 5], [7, 5], [3, 5]], // LK_AURABLADE
  356: [[3, 10], [6, 5], [60, 3]], // LK_PARRYING
  357: [[4, 5], [55, 5], [63, 1]], // LK_CONCENTRATION
  361: [[33, 1], [9, 3], [66, 3]], // HP_ASSUMPTIO
  363: [[68, 3], [9, 5], [76, 5]], // HP_MEDITATIO
  367: [[8, 5], [248, 5], [250, 2]], // PA_PRESSURE
  370: [[259, 7], [261, 5]], // CH_PALMSTRIKE
  373: [[9, 1], [276, 1]], // PF_HPCONVERSION
  374: [[276, 3], [277, 2]], // PF_SOULCHANGE
  378: [[407, 1]], // ASC_EDP
  379: [[48, 5], [135, 3], [138, 6], [52, 5]], // ASC_BREAKER
  380: [[43, 10], [44, 10], [45, 10], [127, 1]], // SN_SIGHT
  382: [[45, 10], [46, 5]], // SN_SHARPSHOOTING
  383: [[45, 9]], // SN_WINDWALK
  397: [[55, 10], [56, 5], [58, 5], [63, 1]], // LK_SPIRALPIERCE
  401: [[261, 5], [262, 1], [270, 5]], // CH_SOULCOLLECT
  406: [[132, 3], [134, 5], [136, 5], [379, 1]], // ASC_METEORASSAULT
  407: [[52, 10], [53, 1], [138, 5]], // ASC_CDP
  482: [[279, 1]], // PF_DOUBLECASTING
}

// Legacy export kept for callers & tests: core Acolyte buffs.
export const buffs = { heal: skills.heal, agility: skills.agility, blessing: skills.blessing }

// Verified EFST status icon IDs (from .bifrost/locale/en/status.json).
export const efst = {
  provoke: 0,
  endure: 1,
  twoHandQuicken: 2,
  concentration: 3,
  angelus: 9,
  blessing: 10,
  incAgi: 12,
  impositio: 15,
  suffragium: 16,
  kyrie: 19,
  magnificat: 20,
  gloria: 21,
  lexAeterna: 22,
  adrenaline: 23,
  weaponPerfect: 24,
  overthrust: 25,
  energyCoat: 31,
  autoGuard: 58,
  devotion: 60,
  defender: 62,
  explosionSpirits: 86,
  steelBody: 87,
  auraBlade: 103,
  parrying: 104,
  lkConcentration: 105,
  assumptio: 110,
  magicPower: 113,
  edp: 114,
  trueSight: 115,
  windWalk: 116,
  doubleCasting: 186,
  sleep: 878,
  poison: 883,
  curse: 884,
  silence: 885,
  heavyPoison: 890,
}

// Verified Pre-Renewal consumables & catalysts (db/pre-re/item_db_*.yml).
export const consumables = {
  whitePot: 547,        // Condensed White Potion (2 weight)
  bluePot: 505,         // Blue Potion (15 weight)
  greenPot: 506,        // Green Potion (7 weight)
  mastela: 522,         // Mastela Fruit (3 weight)
  panacea: 525,         // Panacea (10 weight)
  flyWing: 601,         // Fly Wing
  butterflyWing: 602,   // Butterfly Wing
  yggBerry: 607,        // Yggdrasil Berry
  yggSeed: 608,         // Yggdrasil Seed
  poisonBottle: 678,    // Poison Bottle (Assassin Cross EDP)
  blueGem: 717,         // Blue Gemstone
  arrow: 1750,          // Neutral Arrow
  silverArrow: 1751,    // Holy Arrow (Undead/Shadow MVPs)
  fireArrow: 1752,      // Fire Arrow
  immaterialArrow: 1757,// Ghost Arrow
  fireBottle: 7135,     // Bottle Grenade
  acidBottle: 7136,     // Acid Bottle
  token: 7621,          // Token of Siegfried
}

// Overhead emote IDs (rAthena enum emotion_type for CZ_REQ_EMOTION 0x00bf).
export const emotes = {
  surprise: 0,
  question: 1,
  music: 2,
  heart: 3,
  sweat: 4,
  aha: 5,
  anger: 7,
  money: 8,
  think: 9,
  thanks: 15,
  sorry: 17,
  smile: 18,
  ok: 21,
  help: 26,
  go: 27,
  cry: 28,
  gg: 29,
  nod: 33,
}

// Shared skill blocks for each job family.
const priestSkills = [
  [skills.heal, 10], [skills.agility, 10], [skills.blessing, 10], [skills.cure, 1],
  [skills.pneuma, 1], [skills.angelus, 10], [skills.resurrection, 4], [skills.statusRecovery, 1],
  [skills.kyrie, 10], [skills.magnificat, 5], [skills.gloria, 5], [skills.sanctuary, 7],
  [skills.impositio, 5], [skills.suffragium, 3], [skills.lexDivina, 5], [skills.lexAeterna, 1],
  [skills.safetyWall, 10],
]
// The Priest tree reaches Safety Wall through Aspersio and Sanctuary instead of Napalm Beat and Soul Strike.
const priestRequirements = { [skills.safetyWall]: [[68, 4], [skills.sanctuary, 3]] }
const highPriestSkills = [...priestSkills, [skills.assumptio, 5], [skills.meditatio, 10]]
const knightSkills = [
  [skills.bash, 10], [skills.provoke, 10], [skills.magnumBreak, 10], [skills.endure, 10],
  [skills.twoHandQuicken, 10], [skills.bowlingBash, 10],
]
const lordKnightSkills = [
  ...knightSkills, [skills.auraBlade, 5], [skills.parrying, 10], [skills.lkConcentration, 5], [skills.spiralPierce, 5],
]
const crusaderSkills = [
  [skills.bash, 10], [skills.provoke, 10], [skills.endure, 10], [skills.autoGuard, 10],
  [skills.shieldCharge, 5], [skills.shieldBoomerang, 5], [skills.devotion, 5], [skills.defender, 5], [skills.grandCross, 10],
]
const paladinSkills = [...crusaderSkills, [skills.pressure, 5]]
const wizardSkills = [
  [skills.safetyWall, 10], [skills.coldBolt, 10], [skills.fireBolt, 10], [skills.lightningBolt, 10],
  [skills.energyCoat, 1], [skills.stormGust, 10], [skills.lordOfVermilion, 10], [skills.meteorStorm, 10],
  [skills.jupitelThunder, 10], [skills.heavensDrive, 5], [skills.quagmire, 5],
]
const highWizardSkills = [...wizardSkills, [skills.magicPower, 10]]
const hunterSkills = [[skills.concentration, 10], [skills.doubleStrafe, 10], [skills.arrowShower, 10]]
const sniperSkills = [...hunterSkills, [skills.trueSight, 10], [skills.sharpShooting, 5], [skills.windWalk, 10]]
const sageSkills = [
  [skills.safetyWall, 10], [skills.coldBolt, 10], [skills.fireBolt, 10], [skills.lightningBolt, 10],
  [skills.earthSpike, 5], [skills.heavensDrive, 5],
  [skills.energyCoat, 1], [skills.spellBreaker, 5], [skills.freeCast, 10], [skills.landProtector, 5], [skills.dispell, 5],
]
// Sages reach Earth Spike through Seismic Weapon (Stone Curse 1, Advanced Book 5), not through the Wizard tree.
const sageRequirements = {
  [skills.earthSpike]: [[283, 1]],
  [skills.heavensDrive]: [[skills.earthSpike, 1]],
  283: [[16, 1], [274, 5]], // SA_SEISMICWEAPON
}
const professorSkills = [...sageSkills, [skills.hpConversion, 5], [skills.soulChange, 1], [skills.doubleCasting, 5]]
const monkSkills = [
  [skills.heal, 10], [skills.agility, 10], [skills.blessing, 10], [skills.pneuma, 1],
  [skills.callSpirits, 5], [skills.absorbSpirits, 1], [skills.bodyRelocation, 1], [skills.investigate, 5],
  [skills.fingerOffensive, 5], [skills.steelBody, 5], [skills.explosionSpirits, 5], [skills.asuraStrike, 5],
]
const championSkills = [...monkSkills, [skills.palmStrike, 5], [skills.zen, 1]]
const assassinSkills = [[skills.cloaking, 10], [skills.sonicBlow, 10]]
const sinxSkills = [...assassinSkills, [skills.edp, 5], [skills.soulBreaker, 10], [skills.meteorAssault, 10]]
const blacksmithSkills = [
  [skills.adrenalineRush, 5], [skills.weaponPerfection, 5], [skills.overthrust, 5], [skills.maximizePower, 5],
]
const rogueSkills = [[skills.backStab, 10]]
const alchemistSkills = [[skills.demonstration, 5], [skills.acidTerror, 5], [skills.potionPitcher, 5]]
const bardSkills = [[skills.concentration, 10], [skills.doubleStrafe, 10], [skills.poemOfBragi, 10], [skills.appleOfIdun, 10]]
const dancerSkills = [[skills.concentration, 10], [skills.doubleStrafe, 10], [skills.fortuneKiss, 10], [skills.serviceForYou, 10]]

// Full Pre-Renewal gear sets (every item verified against db/pre-re/item_db_equip.yml for job & class flags).
const valkyrieSet = (acc) => ({ armor: 2357, garment: 2524, shoes: 2421, acc })

// The jobs bots take. Indices 0..17 preserve the established roster order; 18..20 add key ET Transcendent classes.
export const jobs = [
  {
    name: "Knight", id: 7, jobLevel: 50, archetype: "tank",
    weapon: [1163, wear.bothHands], armor: 2317, garment: 2506, shoes: 2411, acc: 2601,
    stats: [90, 60, 80, 10, 50, 10], skills: knightSkills,
  },
  {
    name: "Priest", id: 8, jobLevel: 50, archetype: "support", buffer: true, gems: 40,
    weapon: [1522, wear.rightHand], shield: 2115, armor: 2327, garment: 2504, shoes: 2404, acc: 2602,
    stats: [15, 20, 75, 95, 65, 10], skills: priestSkills, requires: priestRequirements,
  },
  {
    name: "Wizard", id: 9, jobLevel: 50, archetype: "caster", gems: 25,
    weapon: [1617, wear.rightHand], shield: 2115, armor: 2322, garment: 2504, shoes: 2404, acc: 2602,
    stats: [10, 15, 50, 99, 85, 10], skills: wizardSkills,
  },
  {
    name: "Hunter", id: 11, jobLevel: 50, archetype: "ranged", arrows: true,
    weapon: [1718, wear.bothHands], armor: 2331, garment: 2504, shoes: 2406, acc: 2604,
    stats: [20, 85, 35, 15, 99, 20], skills: hunterSkills,
  },
  {
    name: "Assassin", id: 12, jobLevel: 50, archetype: "melee",
    weapon: [1254, wear.bothHands], armor: 2336, garment: 2506, shoes: 2406, acc: 2605,
    stats: [80, 95, 45, 10, 55, 20], skills: assassinSkills,
  },
  {
    name: "Blacksmith", id: 10, jobLevel: 50, archetype: "melee",
    weapon: [1351, wear.bothHands], armor: 2315, garment: 2506, shoes: 2406, acc: 2601,
    stats: [90, 60, 65, 15, 60, 15], skills: blacksmithSkills,
  },
  {
    name: "High Priest", id: 4009, jobLevel: 70, archetype: "support", buffer: true, gems: 50,
    weapon: [1631, wear.rightHand], shield: 2115, ...valkyrieSet(2602),
    stats: [25, 20, 80, 99, 75, 10], skills: highPriestSkills, requires: priestRequirements,
  },
  {
    name: "Lord Knight", id: 4008, jobLevel: 70, archetype: "tank",
    weapon: [1181, wear.bothHands], ...valkyrieSet(2621),
    stats: [95, 65, 85, 15, 60, 10], skills: lordKnightSkills,
  },
  {
    name: "Monk", id: 15, jobLevel: 50, archetype: "melee",
    weapon: [1810, wear.rightHand], shield: 2115, armor: 2326, garment: 2504, shoes: 2404, acc: 2601,
    stats: [90, 40, 50, 60, 70, 10], skills: monkSkills,
  },
  {
    name: "Sage", id: 16, jobLevel: 50, archetype: "utility", gems: 30,
    weapon: [1550, wear.rightHand], shield: 2115, armor: 2322, garment: 2504, shoes: 2404, acc: 2602,
    stats: [15, 20, 65, 90, 80, 10], skills: sageSkills, requires: sageRequirements,
  },
  {
    name: "Crusader", id: 14, jobLevel: 50, archetype: "tank",
    weapon: [1415, wear.rightHand], shield: 2115, armor: 2341, garment: 2506, shoes: 2411, acc: 2603,
    stats: [70, 30, 95, 30, 60, 10], skills: crusaderSkills,
  },
  {
    name: "Sniper", id: 4012, jobLevel: 70, archetype: "ranged", arrows: true,
    weapon: [1718, wear.bothHands], ...valkyrieSet(2624),
    stats: [30, 90, 40, 20, 99, 20], skills: sniperSkills,
  },
  {
    name: "Rogue", id: 17, jobLevel: 50, archetype: "melee",
    weapon: [1220, wear.rightHand], shield: 2115, armor: 2336, garment: 2506, shoes: 2406, acc: 2605,
    stats: [75, 90, 50, 15, 60, 15], skills: rogueSkills,
  },
  {
    name: "Alchemist", id: 18, jobLevel: 50, archetype: "melee", bottles: true,
    weapon: [1301, wear.rightHand], shield: 2115, armor: 2315, garment: 2506, shoes: 2406, acc: 2602,
    stats: [70, 35, 65, 70, 65, 10], skills: alchemistSkills,
  },
  {
    name: "Bard", id: 19, jobLevel: 50, archetype: "utility", sex: "M",
    weapon: [1901, wear.rightHand], shield: 2115, armor: 2331, garment: 2504, shoes: 2406, acc: 2604,
    stats: [15, 40, 60, 75, 90, 10], skills: bardSkills,
  },
  {
    name: "Dancer", id: 20, jobLevel: 50, archetype: "utility", sex: "F",
    weapon: [1950, wear.rightHand], shield: 2115, armor: 2331, garment: 2504, shoes: 2406, acc: 2604,
    stats: [15, 40, 60, 75, 90, 10], skills: dancerSkills,
  },
  {
    name: "Assassin Cross", id: 4013, jobLevel: 70, archetype: "melee", poison: true,
    weapon: [1265, wear.bothHands], ...valkyrieSet(2625),
    stats: [90, 95, 50, 15, 60, 20], skills: sinxSkills,
  },
  {
    name: "High Wizard", id: 4010, jobLevel: 70, archetype: "caster", gems: 30,
    weapon: [1619, wear.rightHand], shield: 2115, ...valkyrieSet(2602),
    stats: [20, 15, 55, 99, 95, 10], skills: highWizardSkills,
  },
  {
    name: "Paladin", id: 4015, jobLevel: 70, archetype: "tank",
    weapon: [1420, wear.rightHand], shield: 2115, ...valkyrieSet(2603),
    stats: [65, 25, 99, 45, 70, 10], skills: paladinSkills,
  },
  {
    name: "Professor", id: 4017, jobLevel: 70, archetype: "utility", gems: 40,
    weapon: [1558, wear.rightHand], shield: 2115, ...valkyrieSet(2602),
    stats: [15, 20, 75, 99, 80, 10], skills: professorSkills, requires: sageRequirements,
  },
  {
    name: "Champion", id: 4016, jobLevel: 70, archetype: "melee",
    weapon: [1814, wear.rightHand], shield: 2115, ...valkyrieSet(2621),
    stats: [95, 30, 55, 75, 80, 10], skills: championSkills,
  },
]

const headgear = [
  [2214, wear.headTop], [2220, wear.headTop], [2208, wear.headTop], [2211, wear.headTop],
  [5010, wear.headTop], [2254, wear.headTop], [2213, wear.headTop], [5016, wear.headTop],
  [2244, wear.headTop], [2206, wear.headTop], [2255, wear.headTop], [5137, wear.headTop],
]
const glasses = [[2201, wear.headMid], [2203, wear.headMid], [2205, wear.headMid]]
const lowerHead = [[2269, wear.headLow], [2270, wear.headLow], [2268, wear.headLow]]

// What each solo role does, and the places they anchor to.
export const roles = ["wanderer", "buffer", "sitter", "hunter"]
export const places = {
  town: { map: "prontera", home: { x: 156, y: 185 }, radius: 16 },
  field: { map: "prt_fild08", home: { x: 200, y: 200 }, radius: 30 },
  towerLobby: { map: "e_tower", home: { x: 76, y: 109 }, stone: { x: 81, y: 105 } },
}

// Prontera landmarks bots visit during natural town routines.
export const townSpots = [
  { name: "fountain", x: 156, y: 185, radius: 9 },
  { name: "healer", x: 146, y: 190, radius: 3 },
  { name: "warper", x: 159, y: 189, radius: 3 },
  { name: "westSquare", x: 144, y: 178, radius: 6 },
  { name: "eastSquare", x: 168, y: 178, radius: 6 },
  { name: "southGate", x: 156, y: 165, radius: 7 },
]

/** A random number generator with a seed, so tests and a bot's look are the same every time. */
export function seeded(seed) {
  let value = seed >>> 0 || 1
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 4294967296
  }
}

const pick = (list, random) => list[Math.floor(random() * list.length)]

/**
 * The plan for `count` bots: who they are, where they live, and what they do. Bots already saved keep their
 * account, character and job; new ones are added after them and spread across all 80 Pre-Renewal world maps.
 */
export function planRoster(count, saved = []) {
  const roster = saved.slice(0, count).map((bot, index) => {
    const zone = bot.home ?? worldZoneFor(index, bot.role)
    return { ...bot, home: { map: zone.map, x: zone.x, y: zone.y, radius: zone.radius } }
  })
  for (let index = roster.length; index < count; index++) {
    const name = botNames[index % botNames.length] + (index >= botNames.length ? String(Math.floor(index / botNames.length) + 1) : "")
    const random = seeded(index * 7919 + 17)
    const job = jobs[index % jobs.length]
    // First 12 keep the classic town-heavy balance; larger rosters send ~45% into fields & dungeons worldwide.
    let role
    if (job.buffer) {
      role = "buffer"
    } else if (index < 12) {
      role = index % 4 === 3 ? "hunter" : index % 3 === 0 ? "sitter" : "wanderer"
    } else {
      role = index % 2 === 1 ? "hunter" : index % 5 === 0 ? "sitter" : "wanderer"
    }
    const zone = worldZoneFor(index, role)
    roster.push({
      name,
      username: `bot${name.toLowerCase()}`,
      password: randomBytes(10).toString("hex"),
      job: job.name,
      role,
      home: { map: zone.map, x: zone.x, y: zone.y, radius: zone.radius },
      sex: job.sex ?? (random() < 0.5 ? "M" : "F"),
      hair: 1 + Math.floor(random() * 17),
      hairColor: Math.floor(random() * 9),
      clothesColor: Math.floor(random() * 4),
      headTop: random() < 0.75 ? pick(headgear, random)[0] : 0,
      headMid: random() < 0.35 ? pick(glasses, random)[0] : 0,
      headLow: random() < 0.25 ? pick(lowerHead, random)[0] : 0,
      ready: false,
      version: buildVersion,
    })
  }
  return roster
}

export const jobOf = name => jobs.find(job => job.name === name)

export const quote = value => `'${String(value).replaceAll("\\", "\\\\").replaceAll("'", "''")}'`

/**
 * The SQL that makes (or repairs) a bot's account: rAthena's login table has no unique key on the name, so the
 * row is changed when it is there and added when it is not.
 */
export function accountStatements(bot) {
  return [
    `UPDATE login SET user_pass=${quote(bot.password)}, sex=${quote(bot.sex)} WHERE userid=${quote(bot.username)};`,
    `INSERT INTO login (userid, user_pass, sex, group_id) SELECT ${quote(bot.username)}, ${quote(bot.password)}, ${quote(bot.sex)}, 0`
      + ` FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM login WHERE userid=${quote(bot.username)});`,
  ].join("\n")
}

/** Equipment and consumable inventory rows for a bot build: `[itemId, amount, equipMask, refine]`. */
export function buildInventory(bot, job = jobOf(bot.job)) {
  const items = [
    [job.weapon[0], 1, job.weapon[1], 7],
  ]
  if (job.shield) items.push([job.shield, 1, wear.leftHand, 7])
  if (job.armor) items.push([job.armor, 1, wear.armor, 7])
  if (job.garment) items.push([job.garment, 1, wear.garment, 7])
  if (job.shoes) items.push([job.shoes, 1, wear.shoes, 7])
  if (job.acc) {
    items.push([job.acc, 1, wear.accLeft, 0])
    items.push([job.acc, 1, wear.accRight, 0])
  }
  if (bot.headTop) items.push([bot.headTop, 1, wear.headTop, 7])
  if (bot.headMid) items.push([bot.headMid, 1, wear.headMid, 0])
  if (bot.headLow) items.push([bot.headLow, 1, wear.headLow, 0])

  // Weight-safe battle supplies (<48% weight across all 21 jobs so natural HP/SP regeneration stays active).
  items.push(
    [consumables.whitePot, 35, 0, 0],
    [consumables.mastela, 6, 0, 0],
    [consumables.bluePot, 10, 0, 0],
    [consumables.greenPot, 8, 0, 0],
    [consumables.yggBerry, 4, 0, 0],
    [consumables.butterflyWing, 3, 0, 0],
    [consumables.token, 5, 0, 0],
  )
  if (job.arrows) {
    items.push([consumables.arrow, 2000, wear.arrow, 0])
    items.push([consumables.silverArrow, 300, 0, 0])
    items.push([consumables.fireArrow, 200, 0, 0])
    items.push([consumables.immaterialArrow, 150, 0, 0])
  }
  if (job.gems) items.push([consumables.blueGem, job.gems, 0, 0])
  if (job.poison) items.push([consumables.poisonBottle, 10, 0, 0])
  if (job.bottles) {
    items.push([consumables.fireBottle, 25, 0, 0])
    items.push([consumables.acidBottle, 25, 0, 0])
  }
  return items
}

/**
 * Full skill list for a bot: Basic Skill Lv.9, all job skills, and every skill those need learned first, at the
 * level they need, so the server keeps them all at sign-in.
 */
export function buildSkills(job) {
  const levels = new Map([[skills.basic, 9]])
  const queue = []
  const want = (id, level) => {
    if ((levels.get(id) ?? 0) >= level) return
    levels.set(id, level)
    queue.push(id)
  }
  for (const [id, level] of job.skills ?? []) want(id, level)
  while (queue.length) {
    const id = queue.shift()
    for (const [need, level] of job.requires?.[id] ?? skillRequirements[id] ?? []) want(need, level)
  }
  return [...levels]
}

/**
 * The SQL that turns a freshly made Novice into (or upgrades an offline bot to) its full Pre-Renewal build.
 * The character must be offline when this runs.
 */
export function setupStatements(bot, charId, spawn, { preserveMap = false } = {}) {
  const job = jobOf(bot.job)
  const [str, agi, vit, int, dex, luk] = job.stats
  const clothesColor = Number.isInteger(bot.clothesColor) ? bot.clothesColor : 0
  const items = buildInventory(bot, job)
  const skillRows = buildSkills(job)
  const mapClause = preserveMap
    ? ""
    : `, last_map=${quote(spawn.map)}, last_x=${spawn.x}, last_y=${spawn.y}, save_map='prontera', save_x=156, save_y=185`

  const statements = [
    `UPDATE \`char\` SET class=${job.id}, base_level=99, job_level=${job.jobLevel}, str=${str}, agi=${agi}, vit=${vit}, \`int\`=${int}, dex=${dex}, luk=${luk},`
      + ` status_point=0, skill_point=0, hair=${bot.hair}, hair_color=${bot.hairColor}, clothes_color=${clothesColor}, zeny=100000, hp=99999, sp=99999${mapClause} WHERE char_id=${charId};`,
    `DELETE FROM inventory WHERE char_id=${charId};`,
    `INSERT INTO inventory (char_id, nameid, amount, equip, identify, refine) VALUES ${items.map(([id, amount, equip, refine]) => `(${charId}, ${id}, ${amount}, ${equip}, 1, ${refine})`).join(", ")};`,
    `DELETE FROM skill WHERE char_id=${charId};`,
    `INSERT INTO skill (char_id, id, lv, flag) VALUES ${skillRows.map(([id, lv]) => `(${charId}, ${id}, ${lv}, 0)`).join(", ")};`,
  ]
  return statements.join("\n")
}

/** Batched SQL to create or refresh many bot accounts in one database round-trip. */
export function batchAccountStatements(bots) {
  return bots.map(bot => accountStatements(bot)).join("\n")
}

/**
 * Batched SQL to directly insert brand-new bot characters into `char` (with full stats, look, and world spawn)
 * and update any outdated offline characters — provisions 500 bots in under a second.
 */
export function batchCharacterStatements(creates, updates) {
  const statements = []
  const chunkSize = 100
  for (let i = 0; i < creates.length; i += chunkSize) {
    const chunk = creates.slice(i, i + chunkSize)
    const values = chunk.map(({ bot, accountId, spawn }) => {
      const job = jobOf(bot.job)
      const [str, agi, vit, int, dex, luk] = job.stats
      const clothesColor = Number.isInteger(bot.clothesColor) ? bot.clothesColor : 0
      return `(${accountId}, 0, ${quote(bot.name)}, ${quote(bot.sex)}, ${job.id}, 99, ${job.jobLevel},`
        + ` ${str}, ${agi}, ${vit}, ${int}, ${dex}, ${luk}, 0, 0, ${bot.hair}, ${bot.hairColor}, ${clothesColor},`
        + ` 100000, 99999, 99999, 99999, 99999, ${quote(spawn.map)}, ${spawn.x}, ${spawn.y}, 'prontera', 156, 185)`
    })
    statements.push(
      `INSERT INTO \`char\` (account_id, char_num, name, sex, class, base_level, job_level, str, agi, vit, \`int\`, dex, luk,`
        + ` status_point, skill_point, hair, hair_color, clothes_color, zeny, hp, max_hp, sp, max_sp,`
        + ` last_map, last_x, last_y, save_map, save_x, save_y) VALUES ${values.join(", ")};`,
    )
  }
  for (const { bot, charId } of updates) {
    const job = jobOf(bot.job)
    const [str, agi, vit, int, dex, luk] = job.stats
    const clothesColor = Number.isInteger(bot.clothesColor) ? bot.clothesColor : 0
    statements.push(
      `UPDATE \`char\` SET class=${job.id}, base_level=99, job_level=${job.jobLevel}, str=${str}, agi=${agi}, vit=${vit}, \`int\`=${int}, dex=${dex}, luk=${luk},`
        + ` status_point=0, skill_point=0, hair=${bot.hair}, hair_color=${bot.hairColor}, clothes_color=${clothesColor}, zeny=100000, hp=99999, sp=99999 WHERE char_id=${charId};`,
    )
  }
  return statements.join("\n")
}

/** Batched SQL to replace inventories and skills for many offline bots in one database round-trip. */
export function batchLoadoutStatements(entries) {
  if (!entries.length) return ""
  const statements = []
  const chunkSize = 60
  for (let i = 0; i < entries.length; i += chunkSize) {
    const chunk = entries.slice(i, i + chunkSize)
    const ids = chunk.map(e => e.charId).join(", ")
    const invRows = []
    const skillRows = []
    for (const { bot, charId } of chunk) {
      const job = jobOf(bot.job)
      for (const [id, amount, equip, refine] of buildInventory(bot, job)) {
        invRows.push(`(${charId}, ${id}, ${amount}, ${equip}, 1, ${refine})`)
      }
      for (const [id, lv] of buildSkills(job)) {
        skillRows.push(`(${charId}, ${id}, ${lv}, 0)`)
      }
    }
    statements.push(`DELETE FROM inventory WHERE char_id IN (${ids});`)
    if (invRows.length) statements.push(`INSERT INTO inventory (char_id, nameid, amount, equip, identify, refine) VALUES ${invRows.join(", ")};`)
    statements.push(`DELETE FROM skill WHERE char_id IN (${ids});`)
    if (skillRows.length) statements.push(`INSERT INTO skill (char_id, id, lv, flag) VALUES ${skillRows.join(", ")};`)
  }
  return statements.join("\n")
}
