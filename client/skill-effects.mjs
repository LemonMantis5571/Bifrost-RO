// Which of the game's effect files (data/texture/effect/<name>.str) a skill shows and which sound
// (data/wav/<sound>.wav) it makes. Covers Pre-Renewal 1st, 2nd, Transcendent, and Extended jobs,
// including official Korean-named GRF WAV/STR files built from code points to keep source pure ASCII.
//
//   hit     on each target the skill reaches, when the blow lands
//   target  on the target of a supportive skill (Heal, Blessing, ...)
//   self    on the caster
//   ground  on the cell a ground skill was aimed at
//   element the colour of the casting circle while the skill is being cast
//   sound   played once when the skill takes effect: where it lands, or on the cell it was aimed at
//   area    the skill stays on the ground and hurts whoever touches it; its sound belongs to placing it,
//           not to each of those blows
//   selfShows, targetShows, groundShows
//           the numbers of effects (specialEffects) on the caster, on the target or on the cell it was aimed at: one, or several
const fx = "effect/"
const u = (...codes) => String.fromCodePoint(...codes)

// Official RO Korean-named WAV/STR assets (verified against GRF).
const monFury = u(0x6d, 0x6f, 0x6e, 0x5f, 0xd3ed, 0xae30) // Critical Explosion / Fury
const monSteel = u(0x6d, 0x6f, 0x6e, 0x5f, 0xae08, 0xac15, 0xbd88, 0xad34) // Steel Body
const monAsura = u(0x6d, 0x6f, 0x6e, 0x5f, 0xc544, 0xc218, 0xb77c, 0x20, 0xd328, 0xd669, 0xad8c) // Guillotine Fist
const monChain = u(0x6d, 0x6f, 0x6e, 0x5f, 0xc5f0, 0xd658) // Chain Combo
const monFinish = u(0x6d, 0x6f, 0x6e, 0x5f, 0xb9f9, 0xb8e1, 0xacfc, 0xac15) // Combo Finish
const monOccult = u(0x6d, 0x6f, 0x6e, 0x5f, 0xce68, 0xd22c, 0xacbd) // Occult Impaction
const monThrow = u(0x6d, 0x6f, 0x6e, 0x5f, 0xd0c4, 0xc9c0, 0xc2e0, 0xd1b5) // Throw Spirit Sphere
const monCall = u(0xae30, 0xacf5, 0xd3ec) // Soul Destroyer
const monAbsorb = u(0xd761, 0xae30) // Absorb Spirit Sphere
const monPalm = u(0xb9f9, 0xd638, 0xacbd, 0xd30c, 0xc0b0) // Palm Push Strike
const monCrush = u(0xc5f0, 0xc8fc, 0xbd95, 0xaca9) // Chain Crush Combo

const lkAuraBlade = u(0xc624, 0xb77c, 0x20, 0xbe14, 0xb808, 0xc774, 0xb4dc) // Aura Blade
const lkBerserk = u(0xbc84, 0xc11c, 0xd06c) // Frenzy / Berserk (WAV & STR)
const lkHeadCrush = u(0xd5e4, 0xb4dc, 0x20, 0xd06c, 0xb7ec, 0xc26c) // Head Crush
const paPressure = u(0xd504, 0xb808, 0xc154) // Gloria Domini / Pressure
const paSacrifice = u(0xc138, 0xd06c, 0xb9ac, 0xd30c, 0xc774, 0xc2a4) // Martyr's Reckoning / Sacrifice
const paGospel = u(0xac00, 0xc2a4, 0xd3a0) // Battle Chant / Gospel
const hpAssumptio = u(0xc544, 0xc228, 0xd504, 0xd2f0, 0xc624) // Assumptio
const hpBasilica = u(0xbc14, 0xc2e4, 0xb9ac, 0xce74) // Basilica
const hwAmp = u(0xb9c8, 0xbc95, 0xb825, 0x20, 0xc99d, 0xd3ed) // Mystical Amplification
const pfSoulChange = u(0xc18c, 0xc6b8, 0x20, 0xccb4, 0xc778, 0xc9c0) // Soul Exhale / Change
const snSharpshoot = u(0xc0e4, 0xd504, 0xc288, 0xd305) // Focused Arrow Strike
const snWindWalk = u(0xc708, 0xb4dc, 0xc6cc, 0xd06c) // Wind Walk
const ascMeteor = u(0xba54, 0xd14c, 0xc624, 0x20, 0xc5b4, 0xc370, 0xd2b8) // Meteor Assault
const strMagicRod = u(0xb9e4, 0xc9c1, 0xb85c, 0xb4dc) // Magic Rod STR
const strDispell = u(0xb514, 0xc2a4, 0xd3a0) // Dispell STR
const strSoulBurn = u(0xc18c, 0xc6b8, 0xbc88) // Soul Burn STR

const bdBragi = u(0xbe0c, 0xb77c, 0xae30, 0xc758, 0x20, 0xc2dc) // Poem of Bragi
const bdIdun = u(0xc774, 0xb454, 0xc758, 0x20, 0xc0ac, 0xacfc) // Apple of Idun
const bdAssassin = u(0xc11d, 0xc591, 0xc758, 0x20, 0xc5b4, 0xc314, 0xc2e0) // Assassin Cross of Sunset
const dcService = u(0xb2f9, 0xc2e0, 0xc744, 0x20, 0xc704, 0xd55c, 0x20, 0xc11c, 0xbe44, 0xc2a4) // Service for You
const dcForget = u(0xb098, 0xb97c, 0xc78a, 0xc9c0, 0xb9d0, 0xc544, 0xc694) // Please Don't Forget Me
const dcFortune = u(0xd589, 0xc6b4, 0xc758) // Fortune's Kiss
const dcHumming = u(0xd765, 0xc5bc, 0xac70, 0xb9bc) // Humming
const bdLullaby = u(0xc790, 0xc7a5, 0xac00) // Lullaby
const bdKim = u(0xae40, 0xc11c, 0xbc29, 0xb3c8) // Mr. Kim A Rich Man
const bdChaos = u(0xc601, 0xc6d0, 0xc758, 0x20, 0xd63c, 0xb3c8) // Eternal Chaos
const bdDrum = u(0xc804, 0xc7a5, 0xc758) // Drum on the Battlefield
const bdRing = u(0xb2c8, 0xbca8, 0xb8fd, 0xac90, 0xc758, 0x20, 0xbc18, 0xc9c0) // Ring of Nibelungen
const bdLoki = u(0xb85c, 0xd0a4) // Loki's Veil
const bdAbyss = u(0xc2ec, 0xc5f0, 0xc18d, 0xc73c, 0xb85c) // Into the Abyss
const bdSiegfried = u(0xbd88, 0xc0ac, 0xc2e0) // Invulnerable Siegfried
const baWhistle = u(0xb2ec, 0xbe5b, 0xc138, 0xb808, 0xb098, 0xb370) // Perfect Tablature / Whistle
const cgVulcan = u(0xc560, 0xb85c, 0xc6b0, 0x20, 0xbc1c, 0xce78) // Arrow Vulcan
const cgMoonlit = u(0xb2ec, 0xbe5b) // Moonlit Water Mill
const cgHermode = u(0xd5e4, 0xb974, 0xbaa8, 0xb4dc, 0xc758, 0x20, 0xc9c0, 0xd321, 0xc774) // Wand of Hermode
const dcScream = u(0xace0, 0xc131, 0xbc29, 0xac00) // Scream / Dazzler

const tkRun = u(0x74, 0x5f, 0xb2ec, 0xb9ac, 0xae30) // Sprint
const tkTornado = u(0x74, 0x5f, 0xd68c, 0xc624, 0xb9ac, 0xcc28, 0xae30) // Tornado Kick
const tkHeel = u(0x74, 0x5f, 0xb0b4, 0xb824, 0xcc0d, 0xae30) // Heel Drop
const tkRound = u(0x74, 0x5f, 0xb3cc, 0xb824, 0xcc28, 0xae30) // Roundhouse Kick
const tkCounter = u(0x74, 0x5f, 0xccd0, 0xb0b4, 0xae30) // Counter Kick
const tkTumble = u(0x74, 0x5f, 0xb099, 0xbc95) // Tumbling
const tkFly = u(0x74, 0x5f, 0xb0a0, 0xb77c, 0xcc28, 0xae30) // Flying Kick
const tkJump = u(0x74, 0x5f, 0xc810, 0xd504) // High Jump
const slBuff = u(0x74, 0x5f, 0xbcf4, 0xc870, 0xb9c8, 0xbc95) // Ka-skills
const slMagic = u(0x74, 0x5f, 0xb9c8, 0xbc95) // Es-skills
const sgRecord = u(0x74, 0x5f, 0xb4f1, 0xb85d) // Hatred of the Sun, Moon and Stars
const slRing = u(0x74, 0x5f, 0xce58, 0xc789) // Kaupe
const slMirror = u(0x74, 0x5f, 0xb9c8, 0xbc95, 0xbc18, 0xc0ac) // Kaite
const sgComfort = u(0x74, 0x5f, 0xc548, 0xb77d, 0xd55c, 0xb9c8, 0xbc95) // Comfort of the Sun, the Moon and the Stars
const tkWind = u(0x74, 0x5f, 0xbc14, 0xb78c, 0xbc29, 0xcd9c) // Mild Wind
const slPower = u(0x74, 0x5f, 0xacf5, 0xaca9, 0xb825) // Eske
const slGuard = u(0x74, 0x5f, 0xbc29, 0xc5b4, 0xd615) // Eska
const tkMission = u(0x74, 0x5f, 0xd53c, 0xb9c1) // Taekwon Mission
const slCast = u(0x74, 0x5f, 0xce90, 0xc2a4, 0xd305) // A soul is called
const sgWarmth = u(0x74, 0x5f, 0xb530, 0xb4ef, 0xd55c, 0xb9c8, 0xbc95) // Warmth of the Sun, the Moon and the Stars
const fireworks = u(0xd3ed, 0xc8fd) // A firework
const slSpirit = u(0x74, 0x5f, 0xc601, 0xd63c) // Soul Linker Spirit
const njDodge1 = u(0x74, 0x5f, 0xd68c, 0xd53c) // Cicada Skin Shed
const njDodge2 = u(0x74, 0x5f, 0xd68c, 0xd53c, 0x32) // Mirror Image
const njThrow = u(0xb2cc, 0xc790, 0x5f, 0xb358, 0xc9c0, 0xae30) // Ninja Throw
const njTatami = u(0xb2e4, 0xb2e4, 0xbbf8, 0xb4a4, 0xc9d1, 0xae30) // Flip Tatami
const njHaze = u(0xc548, 0xac1c, 0xbca0, 0xae30) // Haze Slasher
const njShadow = u(0xadf8, 0xb9bc, 0xc790, 0xbca0, 0xae30) // Shadow Slash
const njFinal = u(0xc77c, 0xc12c) // Killing Strike
const njFireWall = u(0xd654, 0xc5fc, 0xc9c4) // Crimson Fire Formation
const njDragon = u(0xd3ed, 0xc5fc, 0xb8e1) // Raging Fire Dragon
const njWater = u(0xc218, 0xb454) // Watery Evasion
const njSnow = u(0xbe59, 0xc815, 0xb77d) // Snow Flake Draft
const njWind = u(0xd48d, 0xc778) // Wind Blade

const gsTriple = u(0xd2b8, 0xb9ac, 0xd50c, 0xc561, 0xc158) // Triple Action
const gsFlip = u(0xd50c, 0xb9bd) // Flip the Coin
const gsBullseyeStr = u(0xbd88, 0xc2a4, 0xc544, 0xc774) // Bull's Eye STR
const gsMagBullet = u(0xb9e4, 0xc9c0, 0xceec, 0xbe14, 0xb9bf) // Magical Bullet
const gsCracker = u(0xd06c, 0xb798, 0xcee4) // Cracker
const gsTrackStr = u(0xd2b8, 0xb799, 0xd0b9) // Tracking STR
const gsDisarm = u(0xb514, 0xc2a4, 0xc554) // Disarm
const gsPiercing = u(0xd53c, 0xc5b4, 0xc2f1, 0xc0f7) // Piercing Shot
const gsRapid = u(0xb798, 0xd53c, 0xb4dc, 0xc0e4, 0xc6cc) // Rapid Shower
const gsDesperado = u(0xb370, 0xc2a4, 0xd398, 0xb77c, 0xb3c4) // Desperado
const gsDust = u(0xb354, 0xc2a4, 0xd2b8, 0xc0f7) // Dust
const gsFullBuster = u(0xd480, 0xbc84, 0xc2a4, 0xd130) // Full Buster
const gsGround = u(0xadf8, 0xb77c, 0xc6b4, 0xb4dc) // Ground Drift
const hwMagicCrash = u(0xb9e4, 0xc9c1, 0x20, 0xd06c, 0xb798, 0xc26c) // Stave Crasher

// Item pictures the original client throws (data/texture/<interface>/item/<this>.bmp): a stone, a Venom Knife, a
// Shuriken, a poisoned Kunai and a Huuma Shuriken (the client's effects 308, 600, 613, 614 and 615).
const thrownStone = u(0xb3cc)
const thrownVenomKnife = u(0xbca0, 0xb118, 0xb098, 0xc774, 0xd504)
const thrownShuriken = u(0xc218, 0xb9ac, 0xac80)
const thrownKunai = u(0xcfe0, 0xb098, 0xc774, 0x5f, 0xb3c5)
const thrownHuuma = u(0xd48d, 0xb9c8, 0x5f, 0xb1cc, 0xc6b0)
// Flip Tatami's sprite has a space in its name that its sound lacks (effect 631).
const njTatamiSprite = u(0xb2e4, 0xb2e4, 0xbbf8, 0x20, 0xb4a4, 0xc9d1, 0xae30)

// Heal's light by the amount healed, the largest first: from this amount, this effect. Measured on recordings of the original
// client. Below 200 it is the light of food.
const healSizes = [[4000, "heal_tall"], [2000, "heal_ring"], [200, "heal"], [1, "food"]]
// What a spell sounds like when it hits somebody: the original client picks one of the four at random.
const spellHits = [1, 2, 3, 4].map(n => `_enemy_hit_normal${n}`)
// What Signum Crucis adds half a second after its cross.
const signumFlash = { after: 500, builtin: "signum_rays", sounds: [`${fx}ef_signum`, `${fx}ef_bash`] }

export const skillEffects = {
  // ---- 1st jobs ----
  5: { hitBuiltin: "hit_normal", firstHitSound: `${fx}ef_hit2` }, // Bash
  6: { target: "provoke", sound: `${fx}swordman_provoke`, notifyOnly: true }, // Provoke
  7: { selfBuiltin: "magnum", hit: "firehit1", element: "fire", sound: `${fx}ef_magnumbreak`, quake: 0.25 }, // Magnum Break
  8: { selfBuiltin: "endure", sound: `${fx}ef_endure`, notifyOnly: true }, // Endure
  10: { element: "fire" }, // Sight: rendered from OPTION_SIGHT
  11: { hitBuiltin: "napalm_hit", element: "ghost", sound: `${fx}ef_napalmbeat` }, // Napalm Beat
  12: { element: "neutral", sound: `${fx}ef_glasswall`, area: true }, // Safety Wall
  13: { targetBuiltin: "bolt_soul", hit: "holyhit", element: "ghost", sound: `${fx}ef_soulstrike` }, // Soul Strike
  14: { targetBuiltin: "bolt_cold", hitBuiltin: "hit_cold", element: "water", sound: `${fx}ef_icearrow` }, // Cold Bolt
  15: { hit: "freeze", hitBuiltin: "hit_cold", element: "water", sound: `${fx}ef_frostdiver` }, // Frost Diver
  16: { hit: "stonecurse", element: "earth", sound: `${fx}ef_stonecurse` }, // Stone Curse
  17: { projectile: "projectile_fireball", hit: "firehit1", element: "fire", sound: `${fx}ef_fireball` }, // Fire Ball
  18: { element: "fire", sound: `${fx}ef_firewall`, area: true }, // Fire Wall
  19: { targetBuiltin: "bolt_fire", hit: "firehit1", element: "fire", sound: `${fx}ef_firearrow` }, // Fire Bolt
  20: { hit: "lightning", element: "wind", sound: `${fx}ef_lightbolt` }, // Lightning Bolt
  21: { ground: "thunderstorm", element: "wind", sound: `${fx}magician_thunderstorm`, area: true }, // Thunderstorm
  24: { element: "holy", hitBuiltin: "spell_hit", hitSound: `${fx}ef_hit2`, hitSounds: spellHits }, // Ruwach: orbit from OPTION_RUWACH
  25: { element: "neutral", area: true }, // Pneuma
  26: { selfBuiltin: "teleport", element: "neutral", sound: `${fx}ef_teleportation` }, // Teleport
  27: { element: "neutral", sound: `${fx}ef_readyportal`, area: true }, // Warp Portal
  28: { targetBuiltin: "heal", bySize: healSizes, targetOnUse: true, enemyBuiltin: "offensive_heal", hitBuiltin: "spell_hit", hitSound: `${fx}ef_hit2`, hitSounds: spellHits, attackSound: true, element: "holy", sound: "_heal_effect" }, // Heal; `enemyBuiltin` is its light on the undead, before the hit
  29: { targetBuiltin: "incagi", element: "holy", sound: `${fx}ef_incagility` }, // Increase AGI
  30: { targetBuiltin: "slow", element: "holy", sound: `${fx}ef_decagility` }, // Decrease AGI
  31: { targetBuiltin: "aqua_benedicta", element: "holy", sound: `${fx}ef_aqua` }, // Aqua Benedicta
  32: { target: "cross", drop: 0, element: "holy", later: signumFlash }, // Signum Crucis
  33: { self: "angelus", drop: 0, element: "holy", sound: `${fx}ef_angelus` }, // Angelus
  34: { targetBuiltin: "blessing", element: "holy", sound: `${fx}ef_blessing` }, // Blessing
  35: { target: "cure", drop: 0, element: "holy", sound: `${fx}acolyte_cure` }, // Cure
  42: { hit: "maemor", sound: `${fx}merch_maemor` }, // Mammonite
  45: { self: "concentration", sound: `${fx}ac_concentration`, soundAtCaster: true, notifyOnly: true }, // Improve Concentration
  46: { projectile: "projectile_arrow", selfBuiltin: "bash_column", hitBuiltin: "hit_normal", firstHitSound: `${fx}ef_hit2`, sound: `${fx}ef_bash`, soundAtCaster: true }, // Double Strafe
  47: { projectile: "projectile_arrow", damageBuiltin: "arrow_shower", hitBuiltin: "hit_normal", hitSound: `${fx}ef_hit2`, area: true, bowRelease: true }, // Arrow Shower
  50: { sound: `${fx}ef_steal` }, // Steal
  51: { sound: `${fx}ef_hiding` }, // Hiding
  52: { hit: "poison", sound: `${fx}thief_invenom` }, // Envenom
  53: { target: "detoxication", sound: `${fx}ef_detoxication` }, // Detoxify
  54: { target: "resurrection", element: "holy", sound: `${fx}priest_resurrection` }, // Resurrection
  // ---- effects the game's files hold for skills that had none; "effect N" is the original client's effect
  // id for the skill, which names the file ----
  152: { projectile: `thrown:${thrownStone}` }, // Stone Fling: the stone flies (effect 308)
  495: { self: "twohand", sound: `${fx}knight_twohandquicken` }, // Onehand Quicken: as Two-Hand Quicken
  1013: { sound: `${fx}ef_entry` }, // Greed (ef_greed_sound)
  1004: { projectile: `thrown:${thrownVenomKnife}` }, // Throw Venom Knife: the knife flies (effect 600)
  1005: { targetBuiltin: "sprite:cconfine", sound: `${fx}ef_hit6` }, // Close Confine (effect 604)
  1010: { targetBuiltin: "sprite:fvoice", sound: "amon_ra_die01", notifyOnly: true }, // Pang Voice: only when it works (effect 606)
  1011: { targetBuiltin: "sprite:wink", notifyOnly: true }, // Wink of Charm: only when it works (effect 607)
  365: { hit: "hit", sound: `${fx}${hwMagicCrash}` }, // Stave Crasher (effect 380)
  390: { self: "sword", sound: `${fx}kyrie_guard` }, // Counter Instinct (effect 392)
  475: { sound: `${fx}black_maximize_power_sword_bic` }, // Preserve (effect 496)
  444: { quake: 0.3 }, // Union of the Sun Moon and Stars: the screen shakes (its effect 433 has no file)
  // ---- Knight / Priest / Wizard / Blacksmith / Hunter / Assassin ----
  56: { self: "pierce", hit: "earthhit" }, // Pierce
  57: { self: "brandish2", attackTarget: "brandish", sound: `${fx}knight_brandish_spear`, noAura: true, noBar: true }, // Brandish Spear
  58: { self: "spearstab", sound: "_enemy_hit_normal1", soundAtCaster: true, noGenericHit: true }, // Spear Stab
  59: { self: "spearboomerang", projectile: "projectile_spear", hitSound: `${fx}ef_fireball`, sound: `${fx}knight_spear_boomerang`, soundAtCaster: true, attackSound: true, noGenericHit: true }, // Spear Boomerang
  60: { self: "twohand", sound: `${fx}knight_twohandquicken` }, // Two-Hand Quicken
  61: { noAura: true, cancelEffect: "autocounter", cancelSound: `${fx}knight_autocounter` }, // Auto Counter
  62: { self: "bowling", hitBuiltin: "ruwach_hit", hitSound: `${fx}ef_hit2`, sound: "_enemy_hit_normal1", soundAtCaster: true, attackSound: true, noAura: true, noBar: true }, // Bowling Bash
  66: { target: "impositio", element: "holy", sound: `${fx}priest_impositio` }, // Impositio Manus
  67: { target: "suffragium", element: "holy", sound: `${fx}priest_suffragium` }, // Suffragium
  68: { target: "aspersio", element: "holy", sound: `${fx}priest_aspersio` }, // Aspersio
  69: { ground: "benedictio", target: "benedictio", element: "holy", sound: `${fx}priest_benedictio` }, // B.S. Sacramenti
  70: { ground: "sanctuary", target: "sanctuary", element: "holy", sound: `${fx}priest_sanctuary`, area: true, noUseMotion: true }, // Sanctuary
  71: { target: "slowp", element: "holy", sound: `${fx}priest_slowpoison` }, // Slow Poison
  72: { target: "recovery", element: "holy", sound: `${fx}priest_recovery` }, // Status Recovery
  73: { target: "kyrie", element: "holy", sound: `${fx}priest_kyrie_eleison_a` }, // Kyrie Eleison
  74: { self: "magnificat", element: "holy", sound: `${fx}priest_magnificat` }, // Magnificat
  75: { self: "gloria", element: "holy", sound: `${fx}priest_gloria` }, // Gloria
  76: { target: "lexdivina", element: "holy", sound: `${fx}priest_lexdivina` }, // Lex Divina
  77: { hit: "holyhit", element: "holy", sound: `${fx}priest_turn_undead` }, // Turn Undead
  78: { target: "lexaeterna", element: "holy", sound: `${fx}priest_lexaeterna` }, // Lex Aeterna
  79: { ground: "magnus", hit: "holyhit", element: "holy", sound: `${fx}priest_magnus`, area: true, impactOnly: true, groundSound: true }, // Magnus Exorcismus
  80: { element: "fire", sound: `${fx}wizard_fire_pillar_a`, area: true }, // Fire Pillar
  81: { selfBuiltin: "magnum", hit: "firehit1", element: "fire", sound: `${fx}wizard_sightrasher` }, // Sightrasher
  83: { ground: ["meteor1", "meteor2", "meteor3", "meteor4"], hit: "firehit2", element: "fire", sound: `${fx}wizard_meteor`, area: true, quake: 0.28 }, // Meteor Storm
  84: { projectile: "projectile_jupitel", hit: "lightning", element: "wind", sound: `${fx}ef_lightbolt` }, // Jupitel Thunder
  85: { ground: "lord", hit: "lightning", element: "wind", sound: `${fx}ef_thunderstorm`, area: true, quake: 0.28 }, // Lord of Vermilion
  86: { hit: "icecrash", element: "water", sound: `${fx}wizard_waterball_chulung` }, // Water Ball
  87: { element: "water", sound: `${fx}wizard_icewall`, area: true }, // Ice Wall
  88: { targetShows: 28, element: "water" }, // Frost Nova
  89: { ground: "stormgust", hit: "icecrash", element: "water", sound: `${fx}wizard_stormgust`, area: true, quake: 0.22 }, // Storm Gust
  90: { hit: "earthhit", element: "earth", sound: `${fx}wizard_earthspike` }, // Earth Spike
  91: { ground: "earthhit", hit: "earthhit", element: "earth", sound: `${fx}wizard_earthspike`, area: true }, // Heaven's Drive
  92: { element: "earth", sound: `${fx}wizard_quagmire`, area: true }, // Quagmire
  108: { target: "repairweapon", sound: `${fx}black_weapon_repair` }, // Weapon Repair
  110: { ground: "black_hammerfall", sound: `${fx}black_hammerfall` }, // Hammer Fall
  111: { self: "adrenaline", sound: `${fx}black_adrenalinerush` }, // Adrenaline Rush
  112: { self: "weaponperfection", sound: `${fx}black_weapon_perfection` }, // Weapon Perfection
  113: { self: "twohand", sound: `${fx}black_overthrust` }, // Power Thrust
  114: { self: "maximizepower", sound: `${fx}black_maximize_power_sword` }, // Maximize Power
  115: { area: true }, // Skid Trap: the unit's look change supplies the trigger
  116: { hit: "landmine", area: true, impactOnly: true }, // Land Mine
  117: { area: true }, // Ankle Snare
  118: { targetBuiltin: "shockwave_trap", sound: `${fx}hunter_shockwavetrap`, hit: "shockwavehit", area: true, impactOnly: true }, // Shockwave Trap
  119: { hit: "sandman", hitSound: `${fx}hunter_sandman`, area: true, impactOnly: true }, // Sandman
  120: { hitSound: `${fx}hunter_flasher`, area: true, impactOnly: true }, // Flasher
  121: { hit: "freezing", hitSound: `${fx}hunter_freezingtrap`, area: true, impactOnly: true }, // Freezing Trap
  122: { hit: "blastmine", hitSound: `${fx}hunter_blastmine`, area: true, impactOnly: true }, // Blast Mine
  123: { hit: "claymore", hitSound: `${fx}hunter_claymoretrap`, area: true, impactOnly: true }, // Claymore Trap
  124: { sound: `${fx}hunter_removetrap` }, // Remove Trap
  125: { area: true }, // Talkie Box
  129: { falcon: true, sound: `${fx}hunter_blitzbeat` }, // Blitz Beat
  130: { falcon: true, sound: `${fx}hunter_detecting` }, // Detecting
  131: { target: "spring", ground: "spring", sound: `${fx}hunter_springtrap` }, // Spring Trap
  148: { projectile: "projectile_arrow", selfBuiltin: "bash_column", hitBuiltin: "hit_normal", sound: `${fx}ef_bash`, soundAtCaster: true, noAura: true }, // Arrow Repel
  149: { targetShows: 310 }, // Sand Attack
  135: { selfBuiltin: "cloak_puff", sound: `${fx}assasin_cloaking` }, // Cloaking
  136: { selfBuiltin: "sonicblow_ring", attackTarget: "sonicblow", hitTurn: 2, sound: `${fx}ef_stonecurse`, soundAtCaster: true }, // Sonic Blow
  137: { releaseBuiltin: "grimtooth_trail", hitBuiltin: "grimtooth_spikes", sound: `${fx}ef_frostdiver` }, // Grimtooth
  138: { targetBuiltin: "enchant_poison", sound: `${fx}ef_detoxication` }, // Enchant Poison
  139: { self: "poisonreact_1st", selfOnUse: true, hit: "poisonreact", hitSound: `${fx}assasin_poisonreact`, sound: `${fx}assasin_poisonreact` }, // Poison React
  140: { ground: "venomdust", sound: `${fx}assasin_poisonreact`, area: true }, // Venom Dust
  141: { target: "venomsplasher", sound: `${fx}assasin_venomsplasher`, notifyOnly: true }, // Venom Splasher
  // ---- Platinum / Quest Skills ----
  142: { target: "recovery", sound: "_heal_effect" }, // First Aid
  153: { hit: "cartrevolution", sound: `${fx}ef_bash` }, // Cart Revolution
  155: { self: "loud", sound: `${fx}ef_endure` }, // Crazy Uproar
  156: { hit: "holyhit", hitSounds: spellHits, element: "holy" }, // Holy Light
  157: { self: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Energy Coat
  // ---- Rogue / Alchemist / Crusader ----
  211: { target: "steal_coin", sound: `${fx}rog_steal coin` }, // Mug / Steal Coin
  212: { hit: "hit", sound: `${fx}rog_back stap` }, // Back Stab
  214: { selfBuiltin: "pulsestrike", hit: "hit", sound: `${fx}ef_hit2` }, // Sightless Mind / Raid
  215: { target: "strip_weapon", sound: `${fx}strip` }, // Divest Weapon
  216: { target: "strip_shield", sound: `${fx}strip` }, // Divest Shield
  217: { target: "strip_armor", sound: `${fx}strip` }, // Divest Armor
  218: { target: "strip_helm", sound: `${fx}strip` }, // Divest Helm
  219: { hit: "hit", selfShows: 227 }, // Snatch
  228: { self: "p_success", sound: `${fx}p_success` }, // Prepare Potion
  229: { ground: "fire", element: "fire", sound: `${fx}ef_fireball`, area: true }, // Demonstration / Bomb
  230: { hit: "poison", sound: `${fx}ef_poisonattack` }, // Acid Terror
  231: { targetBuiltin: "heal", sound: "_heal_effect" }, // Potion Pitcher
  234: { target: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Chemical Protection Weapon
  235: { target: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Chemical Protection Shield
  236: { target: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Chemical Protection Armor
  237: { target: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Chemical Protection Helm
  243: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_portal` }, // Call Homunculus
  244: { selfBuiltin: "teleport", element: "neutral", sound: `${fx}ef_teleportation` }, // Vaporize
  247: { self: "resurrection", element: "holy", sound: `${fx}priest_resurrection` }, // Resurrect Homunculus
  249: { selfBuiltin: "guard_shield", sound: `${fx}kyrie_guard` }, // Auto Guard
  250: { attackTarget: "shield_charge" }, // Shield Charge
  251: { projectile: "projectile_shield", sound: `${fx}cru_shield boomerang`, noGenericHit: true }, // Shield Boomerang
  252: { selfBuiltin: "reflect_shield" }, // Reflect Shield
  253: { hit: "holy_cross", element: "holy", sound: `${fx}cru_holy cross` }, // Holy Cross
  254: { selfBuiltin: "grandcross", groundBuiltin: "grandcross", hit: "holyhit", element: "holy", sound: `${fx}cru_grand cross`, quake: 0.3 }, // Grand Cross
  255: { target: "devotion", element: "holy" }, // Devotion
  256: { target: "providence", element: "holy" }, // Providence
  257: { selfBuiltin: "defender_shield" }, // Defender
  // ---- Monk / Champion ----
  258: { self: "twohand", sound: `${fx}knight_twohandquicken` }, // Spear Quicken
  261: {}, // Summon Spirit Sphere: the cast alone makes light and sound
  262: { selfBuiltin: "absorb", sound: `${fx}${monAbsorb}` }, // Absorb Spirit Sphere
  263: { atOnce: true, selfBuiltin: "trifecta_lines", hitBuiltin: "blow_hit", sounds: [[167, `${fx}ef_hit2`], [333, `${fx}ef_hit4`], [500, `${fx}ef_hit2`]] }, // Raging Trifecta Blow / Triple Attack
  264: {}, // Snap: no effect and no sound, only afterimages (actor.mjs)
  266: { targetBuiltin: "occult_hit", noWeaponSound: true, hitBuiltin: "blow_hit", hitSounds: spellHits, sound: `${fx}${monOccult}` }, // Occult Impaction
  267: { projectile: "projectile_spirit", hitBuiltin: "spell_hit", attackSound: true, hitSound: `${fx}ef_hit2`, sound: `${fx}${monThrow}` }, // Throw Spirit Sphere
  268: { selfBuiltin: "golden_waves_slow", sound: `${fx}${monSteel}`, sounds: [[0, `${fx}${monFinish}`]], quake: 0.3 }, // Mental Strength / Steel Body
  269: {}, // Root / Blade Stop
  270: { selfBuiltin: "golden_waves_slow", sound: `${fx}${monFury}`, quake: 0.3 }, // Fury / Critical Explosion
  271: { atOnce: true, noAura: true, noGenericHit: true, noWeaponSound: true, hitSounds: spellHits, castBuiltin: "asura", targetBuiltin: "asura_hit", sound: `${fx}${monAsura}`, quake: 0.45 }, // Guillotine Fist / Asura Strike
  272: { atOnce: true, selfBuiltin: "golden_waves", targetBuiltin: "chain_hit", attackTarget: "\uC5F0\uD658", hitBuiltin: "blow_hit", sound: `${fx}${monChain}` }, // Raging Quadruple Blow / Chain Combo
  273: { atOnce: true, total: true, selfBuiltin: "thrust_waves", hitBuiltin: "spell_hit", attackSound: true, hitSound: `${fx}ef_hit2`, sound: `${fx}${monFinish}`, quake: 0.28 }, // Raging Thrust / Combo Finish
  // ---- Sage / Professor ----
  275: { sound: `${fx}ef_beginspell` }, // Cast Cancel
  276: { self: strMagicRod, sound: `${fx}sage_magic rod` }, // Magic Rod
  277: { target: "mentalbreak", sound: `${fx}sage_spell breake` }, // Spell Breaker
  280: { target: "enc_fire", element: "fire", sound: `${fx}ef_firehit` }, // Endow Blaze
  281: { target: "enc_ice", element: "water", sound: `${fx}ef_icearrow` }, // Endow Tsunami
  282: { target: "enc_wind", element: "wind", sound: `${fx}ef_lightbolt` }, // Endow Tornado
  283: { target: "enc_earth", element: "earth", sound: `${fx}wizard_earthspike` }, // Endow Quake
  285: { element: "fire", sound: `${fx}ef_fireball`, area: true }, // Volcano
  286: { element: "water", sound: `${fx}ef_aqua`, area: true }, // Deluge
  287: { element: "wind", sound: `${fx}ef_lightbolt`, area: true }, // Violent Gale
  288: { element: "neutral", sound: `${fx}ef_beginspell`, area: true }, // Land Protector
  289: { target: strDispell, element: "neutral", sound: `${fx}sage_spell breake` }, // Dispell
  304: { selfShows: 848 }, // Amp
  // ---- Bard / Dancer / Clown / Gypsy ----
  306: { selfShows: 845, perform: true, sound: `${fx}${bdLullaby}` }, // Lullaby
  307: { selfShows: 842, perform: true, sound: `${fx}${bdKim}` }, // Mr. Kim A Rich Man
  308: { selfShows: 844, perform: true, sound: `${fx}${bdChaos}` }, // Eternal Chaos
  309: { selfShows: 842, perform: true, sound: `${fx}${bdDrum}` }, // Drum on the Battlefield
  310: { selfShows: 842, perform: true, sound: `${fx}${bdRing}` }, // Ring of Nibelungen
  311: { selfShows: 845, perform: true, sound: `${fx}${bdLoki}` }, // Loki's Veil
  312: { selfShows: 842, perform: true, sound: `${fx}${bdAbyss}` }, // Into the Abyss
  313: { selfShows: 842, perform: true, sound: `${fx}${bdSiegfried}` }, // Invulnerable Siegfried
  316: { hit: "arrowshot", noAura: true }, // Melody Strike
  317: { selfShows: 843, perform: true }, // Unchained Serenade / Dissonance
  318: { selfBuiltin: "wide_freeze", element: "water", sound: `${fx}ef_frostdiver` }, // Frost Joke
  319: { selfShows: 844, perform: true, sound: `${fx}${baWhistle}` }, // Perfect Tablature / Whistle
  320: { selfShows: 840, perform: true, sound: `${fx}${bdAssassin}` }, // Impressive Riff / Assassin Cross of Sunset
  321: { selfShows: 843, perform: true, sound: `${fx}${bdBragi}` }, // Magic Strings / A Poem of Bragi
  322: { selfShows: 841, perform: true, sound: `${fx}${bdIdun}` }, // Song of Lutie / The Apple of Idun
  324: { hit: "arrowshot", noAura: true }, // Slinging Arrow
  325: { selfShows: 843, perform: true }, // Hip Shaker / Ugly Dance
  326: { selfBuiltin: "wide_stun", element: "neutral", sound: `${fx}${dcScream}` }, // Scream / Dazzler
  327: { selfShows: 844, perform: true, sound: `${fx}${dcHumming}` }, // Focus Ballet / Humming
  328: { selfShows: 844, perform: true, sound: `${fx}${dcForget}` }, // Slow Grace / Please Don't Forget Me
  329: { selfShows: 840, perform: true, sound: `${fx}${dcFortune}` }, // Lady Luck / Fortune's Kiss
  330: { selfShows: 840, perform: true, sound: `${fx}${dcService}` }, // Gypsy's Kiss / Service for You
  // ---- Transcendent jobs ----
  355: { castAccent: "white_pulse", sound: `${fx}${lkAuraBlade}` }, // Aura Blade
  356: { selfBuiltin: "guard_shield", sound: `${fx}kyrie_guard` }, // Parrying
  357: { self: "twohand", sound: `${fx}knight_twohandquicken` }, // Concentration / Spear Dynamo
  359: { selfBuiltin: "fury", quake: 0.26, sound: `${fx}${lkBerserk}` }, // Frenzy / Berserk
  360: { selfBuiltin: "fury", quake: 0.26, sound: `${fx}${lkBerserk}` }, // Fury (Lord Knight)
  361: { target: "asum", element: "holy", sound: `${fx}${hpAssumptio}` }, // Assumptio
  362: { element: "holy", sound: `${fx}${hpBasilica}`, area: true }, // Basilica
  364: { selfBuiltin: "energydrain", targetShows: 379 }, // Soul Drain
  366: { self: "aura", element: "neutral", sound: `${fx}${hwAmp}` }, // Mystical Amplification
  367: { targetBuiltin: "pressure_cross", element: "holy", sound: `${fx}${paPressure}`, hitDelay: 500, noGenericHit: true }, // Gloria Domini / Pressure
  368: { selfBuiltin: "martyr_wave", element: "holy", sound: `${fx}${paSacrifice}` }, // Martyr's Reckoning / Sacrifice
  369: { element: "holy", sound: `${fx}${paGospel}` }, // Battle Chant / Gospel
  370: { targetBuiltin: "palm_hit", targetTint: { from: 150, until: 500, tint: [1, 0.47, 0.2] }, noWeaponSound: true, hitBuiltin: "blow_hit", hitSounds: spellHits, sound: `${fx}${monPalm}`, quake: 0.28 }, // Palm Push Strike
  371: { atOnce: true, total: true, selfBuiltin: "tiger_waves", selfFlash: 450, hitBuiltin: "spell_hit", attackSound: true, hitSound: `${fx}ef_hit2`, sound: `${fx}${monFinish}`, soundDelay: 83, quake: 0.25 }, // Tiger Knuckle Fist
  372: { selfBuiltin: "crush_waves", selfTint: { from: 333, until: 1667, tint: [1, 1, 0.59] }, hitBuiltin: "spell_hit", attackSound: true, hitSound: `${fx}ef_hit2`, sound: `${fx}${monCrush}`, soundDelay: 733, quake: 0.25, quakeDelay: 733 }, // Chain Crush Combo
  373: { self: "recovery", sound: `${fx}ef_healsp` }, // Indulge / Health Conversion
  374: { selfBuiltin: "soul_change", sound: `${fx}${pfSoulChange}` }, // Soul Exhale / Soul Change
  375: { target: strSoulBurn, element: "ghost" }, // Soul Siphon / Soul Burn
  378: { selfBuiltin: "edp_aura", sound: `${fx}assasin_cloaking` }, // Enchant Deadly Poison
  379: { releaseBuiltin: "soul_destroyer", sound: `${fx}${monCall}` }, // Soul Destroyer
  380: { self: "concentration", sound: `${fx}hunter_detecting` }, // True Sight / Falcon Eyes
  381: { falcon: true, quake: 0.26, quakeDelay: 300, sound: `${fx}hunter_blitzbeat`, noAura: true }, // Falcon Assault
  382: { projectile: "projectile_arrow", hit: "arrowshot", hitBuiltin: "hit_asura", hitSound: `${fx}${snSharpshoot}`, castAccent: "aiming_ring", noGenericHit: true }, // Focused Arrow Strike
  383: { selfBuiltin: "incagi", sound: `${fx}${snWindWalk}` }, // Wind Walk
  384: { self: "melt", sound: `${fx}black_overthrust` }, // Meltdown
  389: { selfBuiltin: "sprite:smoke" }, // Stealth
  394: { hit: "arrowshot", sound: `${fx}${cgVulcan}` }, // Arrow Vulcan
  395: { perform: true, sound: `${fx}${cgMoonlit}` }, // Moonlit Water Mill
  396: { target: "devotion", sound: `${fx}ef_blessing` }, // Marionette Control
  397: { projectile: "projectile_spear", hit: "pierce", hitBuiltin: "hit_asura", sound: "permeter_attack", hitSound: "_hit_spear", attackSound: true, castAccent: "white_pulse", quake: 0.2, noAura: true, noGenericHit: true }, // Clashing Spiral / Spiral Pierce
  398: { castAccent: "bash_column", castSound: `${fx}${lkHeadCrush}`, hit: "cwound", hitBuiltin: "hit_normal", hitSound: "_enemy_hit_normal1", noGenericHit: true }, // Head Crush
  399: { castAccent: "bash_column", castSound: `${fx}\uBE44\uD2B8 \uC870\uC778\uD2B8`, hit: "cwound", hitBuiltin: "hit_normal", hitSound: "_enemy_hit_normal1", noGenericHit: true }, // Joint Beat
  400: { hitBuiltin: "napalm_hit", element: "ghost", sound: `${fx}ef_napalmbeat` }, // Napalm Vulcan
  401: { castFlash: true }, // Zen (EF_PORTAL5 body flash)
  402: { target: "mentalbreak", sound: `${fx}sage_spell breake` }, // Mind Breaker
  403: { selfShows: 505 }, // Memorize
  404: { element: "water", area: true }, // Wall of Fog / Blinding Mist
  405: { sound: `${fx}hun_anklesnare`, area: true }, // Fiber Lock / Spider Web
  406: { selfBuiltin: "meteor_assault", noAura: true, sound: `${fx}${ascMeteor}`, soundAtCaster: true }, // Meteor Assault
  408: { targetShows: 408 }, // Baby
  476: { target: "strip_armor", sound: `${fx}strip` }, // Full Divestment
  478: { groundBuiltin: "heal", element: "holy", sound: "_heal_effect", area: true }, // Slim Potion Pitcher
  479: { targetShows: 500, target: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // Full Chemical Protection
  480: { projectile: "projectile_shield_chain", hitBuiltin: "hit_asura", sound: `${fx}cru_shield boomerang`, noGenericHit: true }, // Shield Chain
  482: { targetShows: 521, element: "neutral", sound: `${fx}${hwAmp}` }, // Double Casting
  483: { groundShows: 223 }, // Ganbantein
  484: { element: "ghost", sound: `${fx}earth_quake`, area: true }, // Gravitational Field
  485: { targetShows: 518 }, // Cart Termination
  486: { self: "twohand", sound: `${fx}black_overthrust` }, // Maximum Over Thrust
  487: { selfShows: 843, sound: `${fx}ac_concentration` }, // Longing for Freedom
  488: { perform: true, sound: `${fx}${cgHermode}` }, // Wand of Hermode
  489: { targetShows: 500, sound: `${fx}priest_slowpoison` }, // Tarot Card of Fate: the server shows the card itself (EF_TAROTCARD1 and on)
  490: { hit: "firehit2", element: "fire", sound: `${fx}ef_fireball` }, // Acid Demonstration
  491: { selfShows: 58 }, // Plant Cultivation: the circle of a holy spell
  493: { sound: `${fx}${tkMission}` }, // Taekwon Mission
  // ---- Taekwon / Star Gladiator / Soul Linker ----
  411: { sound: `${fx}${tkRun}` }, // Sprint
  413: { hit: "hit", sound: `${fx}${tkTornado}` }, // Tornado Kick
  415: { hit: "hit", sound: `${fx}${tkHeel}` }, // Heel Drop
  417: { hit: "hit", sound: `${fx}${tkRound}` }, // Roundhouse Kick
  419: { hit: "hit", sound: `${fx}${tkCounter}` }, // Counter Kick
  420: { sound: `${fx}${tkTumble}` }, // Tumbling
  421: { hit: "hit", sound: `${fx}${tkFly}` }, // Flying Kick
  425: { selfShows: 461, levelShows: 466, sound: `${fx}${tkWind}` }, // Mild Wind
  426: { sound: `${fx}${tkJump}` }, // High Jump
  431: { selfShows: [488, 543], element: "neutral" }, // Comfort of the Sun
  432: { selfShows: [488, 543], element: "neutral" }, // Comfort of the Moon
  433: { selfShows: [488, 543], element: "neutral" }, // Comfort of the Stars
  434: { targetShows: 543, sound: `${fx}${sgRecord}` }, // Hatred of the Sun, Moon and Stars
  445: { targetShows: 503, element: "holy" }, // Alchemist Spirit
  446: { targetBuiltin: "heal", sound: "_heal_effect" }, // Aid Berserk Potion: as Aid Potion
  447: { targetShows: 503, element: "holy" }, // Monk Spirit
  448: { targetShows: 503, element: "holy" }, // Star Gladiator Spirit
  449: { targetShows: 503, element: "holy" }, // Sage Spirit
  450: { targetShows: 503, element: "holy" }, // Crusader Spirit
  451: { targetShows: 503, element: "holy" }, // Super Novice Spirit
  452: { targetShows: 503, element: "holy" }, // Knight Spirit
  453: { targetShows: 503, element: "holy" }, // Wizard Spirit
  454: { targetShows: 503, element: "holy" }, // Priest Spirit
  455: { targetShows: 503, element: "holy" }, // Bard & Dancer Spirit
  456: { targetShows: 503, element: "holy" }, // Rogue Spirit
  457: { targetShows: 503, element: "holy" }, // Assassin Spirit
  458: { targetShows: 503, element: "holy" }, // Blacksmith Spirit
  459: { self: "adrenaline", sound: `${fx}black_adrenalinerush` }, // Advanced Adrenaline Rush: as Adrenaline Rush
  460: { targetShows: 503, element: "holy" }, // Hunter Spirit
  461: { targetShows: 503, element: "holy" }, // Soul Linker Spirit
  494: { targetShows: 503, element: "holy" }, // 1st Job Spirit
  462: { targetShows: [543, 590], element: "holy", sound: `${fx}priest_resurrection` }, // Kaizel
  463: { targetShows: 543, element: "holy", sound: `${fx}${slBuff}` }, // Kaahi
  464: { targetShows: 542, element: "holy", sound: `${fx}${slRing}` }, // Kaupe
  465: { targetShows: 542, element: "holy", sound: `${fx}${slMirror}` }, // Kaite
  467: { hit: "holyhit", element: "ghost", sound: `${fx}${slMagic}` }, // Estin
  468: { hit: "stun", hitSound: `${fx}_stun`, element: "ghost", sound: `${fx}${slMagic}` }, // Estun: stun.str and _stun.wav (ef_sl_stun)
  469: { hit: "holyhit", element: "ghost", sound: `${fx}${slMagic}` }, // Esma
  470: { target: "slowp", element: "ghost", sound: `${fx}${slMagic}` }, // Eswoo
  471: { targetShows: 427, element: "neutral", sound: `${fx}${slPower}` }, // Eske
  472: { targetShows: [254, 261], element: "neutral", sound: `${fx}${slGuard}` }, // Eska
  // ---- Gunslinger ----
  500: { sound: `${fx}${gsFlip}` }, // Flip the Coin: the flip sound (gunslinger_coin)
  501: { hit: "hit", sound: `${fx}ef_coin1` }, // Fling
  502: { hit: "hit", sound: `${fx}${gsTriple}` }, // Triple Action
  503: { hit: gsBullseyeStr, sound: `${fx}${gsPiercing}` }, // Bull's Eye
  504: { selfShows: 625 }, // Madness Canceller
  505: { selfShows: 626 }, // Adjustment
  506: { self: "concentration", sound: `${fx}ac_concentration` }, // Increase Accuracy
  507: { hit: "holyhit", element: "ghost", sound: `${fx}${gsMagBullet}` }, // Magical Bullet
  508: { target: "stun", sound: `${fx}${gsCracker}` }, // Cracker
  512: { hit: gsTrackStr, sound: `${fx}${gsPiercing}` }, // Tracking
  513: { target: "strip_weapon", sound: `${fx}${gsDisarm}` }, // Disarm
  514: { hit: "pierce", sound: `${fx}${gsPiercing}` }, // Piercing Shot
  515: { hit: "hit", sound: `${fx}${gsRapid}` }, // Rapid Shower
  516: { self: "firehit2", sound: `${fx}${gsDesperado}` }, // Desperado
  517: { selfShows: 626 }, // Gatling Fever
  518: { hit: "dust", sound: `${fx}${gsDust}` }, // Dust
  519: { hit: "firehit2", sound: `${fx}${gsFullBuster}` }, // Full Buster
  520: { hit: "hit", sound: `${fx}${gsDust}` }, // Spread Attack
  521: { ground: "blastmine", sound: `${fx}${gsGround}`, area: true }, // Ground Drift
  // ---- Ninja ----
  523: { projectile: `thrown:${thrownShuriken}`, hit: "hit", sound: `${fx}${njThrow}` }, // Throw Shuriken
  524: { projectile: `thrown:${thrownKunai}`, hit: "hit", sound: `${fx}${njThrow}` }, // Throw Kunai
  525: { projectile: `thrown:${thrownHuuma}`, hit: "hit", sound: `${fx}${njThrow}` }, // Throw Huuma Shuriken
  526: { hit: "maemor", sound: `${fx}ef_coin` }, // Throw Zeny
  527: { selfBuiltin: `sprite:${njTatamiSprite}`, sound: `${fx}${njTatami}` }, // Flip Tatami: the mat flips up by the caster (effect 631)
  528: { hitBuiltin: `sprite:${njHaze}`, sound: `${fx}${njHaze}` }, // Haze Slasher (effect 632)
  530: { hitBuiltin: `sprite:${njShadow}`, sound: `${fx}${njShadow}` }, // Shadow Slash (effect 630)
  531: { sound: `${fx}${njDodge1}` }, // Cicada Skin Shed
  532: { sound: `${fx}${njDodge2}` }, // Mirror Image
  544: { hitBuiltin: `sprite:${njFinal}`, sound: `${fx}${njFinal}` }, // Final Strike
  534: { hit: "firehit1", element: "fire", sound: `${fx}ef_firearrow` }, // Crimson Fire Petal
  535: { ground: "firewall", element: "fire", sound: `${fx}${njFireWall}`, area: true }, // Crimson Fire Formation
  536: { ground: "fire dragon", element: "fire", sound: `${fx}${njDragon}` }, // Raging Fire Dragon
  537: { hit: "icecrash", element: "water", sound: `${fx}ef_icearrow` }, // Freezing Spear
  538: { ground: "quagmire", element: "water", sound: `${fx}${njWater}`, area: true }, // Watery Evasion
  539: { ground: "stormgust", element: "water", sound: `${fx}${njSnow}` }, // Snow Flake Draft
  540: { hit: "windhit", element: "wind", sound: `${fx}${njWind}` }, // Wind Blade
  541: { ground: "lightning", element: "wind", sound: `${fx}ef_lightbolt` }, // Lightning Jolt
  542: { hit: "lightning", element: "wind", sound: `${fx}ef_thunderstorm` }, // First Wind
  // ---- Monster & MVP Skills (Pre-Renewal) ----
  158: { self: "pierce", hit: "pierce", sound: `${fx}knight_brandish_spear` }, // NPC_PIERCINGATT
  159: { hit: "mentalbreak", element: "ghost", sound: `${fx}sage_spell breake` }, // NPC_MENTALBREAKER
  160: { hit: "hit", sound: `${fx}ef_hit2` }, // NPC_RANGEATTACK
  161: { self: "aura", element: "neutral", sound: `${fx}ef_endure` }, // NPC_ATTRICHANGE
  162: { self: "enc_ice", element: "water", sound: `${fx}ef_icearrow` }, // NPC_CHANGEWATER
  163: { self: "enc_earth", element: "earth", sound: `${fx}wizard_earthspike` }, // NPC_CHANGEGROUND
  164: { self: "enc_fire", element: "fire", sound: `${fx}ef_firehit` }, // NPC_CHANGEFIRE
  165: { self: "enc_wind", element: "wind", sound: `${fx}ef_lightbolt` }, // NPC_CHANGEWIND
  166: { self: "poison", element: "earth", sound: `${fx}ef_poisonattack` }, // NPC_CHANGEPOISON
  167: { self: "angelus", element: "holy", sound: `${fx}ef_angelus` }, // NPC_CHANGEHOLY
  168: { self: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_CHANGEDARKNESS
  169: { self: "energycoat", element: "ghost", sound: `${fx}ef_soulstrike` }, // NPC_CHANGETELEKINESIS
  170: { hitBuiltin: "hit_asura", hit: "hit", sound: `${fx}ef_hit5` }, // NPC_CRITICALSLASH
  171: { hit: "hit", sound: `${fx}ef_hit3` }, // NPC_COMBOATTACK
  172: { hit: "homing", sound: `${fx}ef_hit2` }, // NPC_GUIDEDATTACK
  173: { self: "sui_explosion", hit: "firehit2", element: "fire", sound: `${fx}ef_fireball`, quake: 0.45 }, // NPC_SELFDESTRUCTION
  174: { selfBuiltin: "magnum", hit: "firehit1", element: "fire", sound: `${fx}ef_magnumbreak`, quake: 0.28 }, // NPC_SPLASHATTACK
  175: { self: "suicide", sound: `${fx}ef_hit2` }, // NPC_SUICIDE
  176: { hit: "poison", target: "poison", sound: `${fx}ef_poisonattack` }, // NPC_POISON
  177: { hit: "hit", target: "mentalbreak", sound: `${fx}_blind` }, // NPC_BLINDATTACK
  178: { hit: "silence", target: "silence", sound: `${fx}_silence` }, // NPC_SILENCEATTACK
  179: { hit: "stun", target: "stun", sound: `${fx}_stun` }, // NPC_STUNATTACK
  180: { hit: "stonecurse", target: "stonecurse", element: "earth", sound: `${fx}_stone` }, // NPC_PETRIFYATTACK
  181: { hit: "devil", target: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_CURSEATTACK
  182: { hit: "sleep", target: "sleep", sound: `${fx}widesleep` }, // NPC_SLEEPATTACK
  183: { hit: "hit", sound: `${fx}ef_hit2` }, // NPC_RANDOMATTACK
  184: { hit: "icecrash", element: "water", sound: `${fx}ef_icearrow` }, // NPC_WATERATTACK
  185: { hit: "earthhit", element: "earth", sound: `${fx}wizard_earthspike` }, // NPC_GROUNDATTACK
  186: { hit: "firehit1", element: "fire", sound: `${fx}ef_firehit` }, // NPC_FIREATTACK
  187: { hit: "windhit", element: "wind", sound: `${fx}ef_lightbolt` }, // NPC_WINDATTACK
  188: { hit: "poison", element: "earth", sound: `${fx}ef_poisonattack` }, // NPC_POISONATTACK
  189: { hit: "holyhit", element: "holy", sound: `${fx}ef_soulstrike` }, // NPC_HOLYATTACK
  190: { hit: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_DARKNESSATTACK
  191: { hit: "holyhit", element: "ghost", sound: `${fx}ef_soulstrike` }, // NPC_TELEKINESISATTACK
  192: { hit: "magical", element: "neutral", sound: `${fx}ef_soulstrike` }, // NPC_MAGICALATTACK
  193: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_portal` }, // NPC_METAMORPHOSIS
  194: { target: "provoke", sound: `${fx}swordman_provoke` }, // NPC_PROVOCATION
  196: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_portal` }, // NPC_SUMMONSLAVE
  198: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_portal` }, // NPC_TRANSFORMATION
  199: { selfBuiltin: "blooddrain", hit: "cwound", element: "ghost", sound: `${fx}ef_hit4` }, // NPC_BLOODDRAIN
  200: { selfBuiltin: "energydrain", hit: "mentalbreak", element: "ghost", sound: `${fx}ef_soulstrike` }, // NPC_ENERGYDRAIN
  201: { self: "keeping", element: "neutral", sound: `${fx}ef_endure` }, // NPC_KEEPING
  202: { selfBuiltin: "breath_dark", hit: "devil", element: "ghost", sound: `${fx}ef_devil`, quake: 0.25 }, // NPC_DARKBREATH
  203: { target: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_DARKBLESSING (Coma)
  204: { self: "defense", element: "neutral", sound: `${fx}ef_endure` }, // NPC_BARRIER
  205: { self: "deffender", element: "neutral", sound: `${fx}ef_endure` }, // NPC_DEFENDER
  207: { target: "unlucky", element: "ghost", sound: `${fx}ef_devil` }, // NPC_HALLUCINATION
  208: { self: "resurrection", element: "holy", sound: `${fx}priest_resurrection` }, // NPC_REBIRTH
  209: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_portal` }, // NPC_SUMMONMONSTER
  332: { selfBuiltin: "incagi", element: "wind", sound: `${fx}ef_incagility` }, // NPC_SPEEDUP
  334: { targetBuiltin: "heal", bySize: healSizes, sound: "_heal_effect" }, // I Will Protect You
  335: { targetShows: 253 }, // I Look up to You
  337: { projectile: "projectile_tomahawk", sound: `${fx}cru_shield boomerang`, noGenericHit: true }, // Throw Tomahawk: it sounds like Shield Boomerang in the original client
  338: { hit: "red_cross", element: "ghost", sound: `${fx}cru_holy cross` }, // NPC_DARKCROSS
  339: { selfBuiltin: "granddarkness", groundBuiltin: "granddarkness", hit: "devil", element: "ghost", sound: `${fx}cru_grand cross`, quake: 0.35 }, // NPC_GRANDDARKNESS
  340: { targetBuiltin: "bolt_soul", hit: "devil", element: "ghost", sound: `${fx}ef_soulstrike` }, // NPC_DARKSTRIKE
  341: { projectile: "projectile_jupitel", hit: "lightning", element: "ghost", sound: `${fx}ef_lightbolt` }, // NPC_DARKTHUNDER
  342: { target: "stun", element: "neutral", sound: `${fx}_stun` }, // NPC_STOP
  343: { target: "strip_weapon", hit: "strip_weapon", sound: `${fx}strip` }, // NPC_WEAPONBRAKER
  344: { target: "strip_armor", hit: "strip_armor", sound: `${fx}strip` }, // NPC_ARMORBRAKE
  345: { target: "strip_helm", hit: "strip_helm", sound: `${fx}strip` }, // NPC_HELMBRAKE
  346: { target: "strip_shield", hit: "strip_shield", sound: `${fx}strip` }, // NPC_SHIELDBRAKE
  347: { hit: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_UNDEADATTACK
  348: { self: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_CHANGEUNDEAD
  349: { selfBuiltin: "powerup", element: "fire", sound: `${fx}${monFury}`, quake: 0.25 }, // NPC_POWERUP (MVP Rush)
  350: { selfBuiltin: "incagi", element: "wind", sound: `${fx}ef_incagility` }, // NPC_AGIUP
  352: { selfBuiltin: "summon", element: "neutral", sound: `${fx}ef_readyportal` }, // NPC_CALLSLAVE
  653: { selfBuiltin: "earthquake", groundBuiltin: "earthquake", hit: "crashearth", element: "earth", sound: `${fx}earth_quake`, quake: 0.55 }, // NPC_EARTHQUAKE
  654: { selfBuiltin: "breath_fire", hit: "firehit2", element: "fire", sound: `${fx}ef_fireball`, quake: 0.25 }, // NPC_FIREBREATH
  655: { selfBuiltin: "breath_ice", hit: "icecrash", element: "water", sound: `${fx}ef_frostdiver`, quake: 0.22 }, // NPC_ICEBREATH
  656: { selfBuiltin: "breath_thunder", hit: "lightning", element: "wind", sound: `${fx}ef_thunderstorm`, quake: 0.25 }, // NPC_THUNDERBREATH
  657: { selfBuiltin: "breath_acid", hit: "poison", element: "earth", sound: `${fx}ef_poisonattack`, quake: 0.22 }, // NPC_ACIDBREATH
  658: { selfBuiltin: "breath_dark", hit: "devil", element: "ghost", sound: `${fx}ef_devil`, quake: 0.25 }, // NPC_DARKNESSBREATH
  659: { self: "dragon_h", ground: "dragon_h", target: "dfear", element: "neutral", sound: `${fx}dragonfear`, quake: 0.35 }, // NPC_DRAGONFEAR
  660: { hit: "cwound", target: "cwound", sound: `${fx}wideb` }, // NPC_BLEEDING
  661: { selfBuiltin: "pulsestrike", groundBuiltin: "pulsestrike", hit: "hit", element: "neutral", sound: `${fx}${ascMeteor}`, quake: 0.38 }, // NPC_PULSESTRIKE
  662: { selfBuiltin: "helljudgement", groundBuiltin: "helljudgement", hit: "devil", element: "ghost", sound: `${fx}ef_devil`, quake: 0.42 }, // NPC_HELLJUDGEMENT
  663: { selfBuiltin: "wide_silence", target: "silence", element: "neutral", sound: `${fx}_silence` }, // NPC_WIDESILENCE
  664: { selfBuiltin: "wide_freeze", self: "stormgust", target: "freeze", element: "water", sound: `${fx}wizard_stormgust`, quake: 0.25 }, // NPC_WIDEFREEZE
  665: { selfBuiltin: "wide_bleed", self: "wideb", target: "cwound", element: "ghost", sound: `${fx}wideb`, quake: 0.22 }, // NPC_WIDEBLEEDING
  666: { selfBuiltin: "wide_stone", target: "stonecurse", element: "earth", sound: `${fx}_stone` }, // NPC_WIDESTONE
  667: { self: "dfear", target: "dfear", element: "ghost", sound: `${fx}dragonfear` }, // NPC_WIDECONFUSE
  668: { selfBuiltin: "wide_sleep", target: "sleep", element: "ghost", sound: `${fx}widesleep` }, // NPC_WIDESLEEP
  669: { selfBuiltin: "wide_curse", element: "fire", sound: `${fx}ef_sight` }, // NPC_WIDESIGHT
  670: { ground: "devil", floor: "devil", element: "ghost", sound: `${fx}ef_devil`, area: true }, // NPC_EVILLAND
  671: { self: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // NPC_MAGICMIRROR
  672: { selfBuiltin: "wide_silence", target: "mentalbreak", element: "ghost", sound: `${fx}sage_spell breake` }, // NPC_SLOWCAST
  673: { hit: "cwound", target: "cwound", element: "ghost", sound: `${fx}wideb` }, // NPC_CRITICALWOUND
  675: { selfBuiltin: "steelbody", element: "earth", sound: `${fx}ef_endure` }, // NPC_STONESKIN
  676: { self: "energycoat", element: "neutral", sound: `${fx}ef_glasswall` }, // NPC_ANTIMAGIC
  677: { selfBuiltin: "wide_curse", target: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_WIDECURSE
  678: { selfBuiltin: "wide_stun", target: "stun", element: "earth", sound: `${fx}_stun`, quake: 0.25 }, // NPC_WIDESTUN
  679: { selfBuiltin: "blooddrain", hit: "cwound", element: "ghost", sound: `${fx}wideb` }, // NPC_VAMPIRE_GIFT
  680: { selfBuiltin: "wide_drain", target: "mentalbreak", element: "ghost", sound: `${fx}ef_soulstrike` }, // NPC_WIDESOULDRAIN
  683: { target: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_HELLPOWER
  684: { selfBuiltin: "wide_curse", target: "devil", element: "ghost", sound: `${fx}ef_devil` }, // NPC_WIDEHELLDIGNITY
  685: { selfBuiltin: "steelbody", element: "holy", sound: `${fx}ef_endure` }, // NPC_INVINCIBLE
  686: { self: "invincibleoff2", element: "neutral", sound: `${fx}sage_spell breake` }, // NPC_INVINCIBLEOFF
  687: { selfBuiltin: "heal", targetBuiltin: "heal", element: "holy", sound: "_heal_effect" }, // NPC_ALLHEAL (Full Heal)
  689: { targetBuiltin: "blessing", element: "holy", sound: `${fx}ef_blessing` }, // CASH_BLESSING
  690: { targetBuiltin: "incagi", element: "holy", sound: `${fx}ef_incagility` }, // CASH_INCAGI
  691: { target: "asum", element: "holy", sound: `${fx}${hpAssumptio}` }, // CASH_ASSUMPTIO
  693: { targetShows: 699 }, // Party Flee
  706: { ground: "poisonzone", hit: "poison", element: "earth", sound: `${fx}ef_poisonattack`, area: true }, // NPC_VENOMFOG
  1001: { castAccent: "white_pulse", hitSound: "_enemy_hit_normal1", noGenericHit: true }, // Charge Attack
  1002: { selfShows: 599 }, // Shrink
  1009: { projectile: "projectile_arrow", hitBuiltin: "ruwach_hit", hitSound: `${fx}ef_hit2` }, // Phantasmic Arrow
  // ---- Homunculus skills ----
  8001: { targetBuiltin: "heal", element: "holy", sound: "_heal_effect" }, // Healing Touch (Lif)
  8002: { selfBuiltin: "incagi", element: "wind", sound: `${fx}ef_incagility` }, // Urgent Escape (Lif)
  8004: { selfShows: 505 }, // Mental Change
  8005: { selfBuiltin: "teleport", element: "neutral", sound: `${fx}ef_teleportation` }, // Castling (Amistr)
  8006: { selfBuiltin: "guard_shield", element: "neutral", sound: `${fx}kyrie_guard` }, // Amistr Bulwark / Defense
  8008: { selfBuiltin: "powerup", element: "fire", sound: `${fx}ef_endure` }, // Bloodlust (Amistr)
  8009: { hitBuiltin: "hit_asura", sound: `${fx}ef_hit5` }, // Moonlight (Filir)
  8010: { selfBuiltin: "incagi", element: "wind", sound: `${fx}ef_incagility` }, // Fleeting Move (Filir)
  8011: { selfBuiltin: "incagi", element: "wind", sound: `${fx}ef_incagility` }, // Accelerated Flight (Filir)
  8012: { targetShows: 567 }, // S.B.R.44
  8013: { targetBuiltin: "bolt_fire", hit: "firehit1", element: "fire", sound: `${fx}ef_firearrow` }, // Caprice (Vanilmirth)
  8014: { targetBuiltin: "heal", element: "holy", sound: "_heal_effect" }, // Chaotic Blessings (Vanilmirth)
  8016: { self: "sui_explosion", hit: "firehit2", element: "fire", sound: `${fx}ef_fireball`, quake: 0.45 }, // Bio Explosion
}

// The reveal skills last as long as the server option remains on the actor.
export const optionEffects = {
  0x0001: { builtin: "sight_orbit", sound: `${fx}ef_sight` },
  0x2000: { builtin: "ruwach_orbit", sound: `${fx}ef_sight` }, // the original client plays the sound of Sight here too
}

// Special effects sent via ZC_NOTIFY_EFFECT2 (0x01f3) or translated from ZC_NOTIFY_EFFECT.
// `drop` is how many cells lower than its file says an effect stands (render/effects.mjs play). A row can have both a file
// (`effect`) and an effect that the client draws (`builtin`). `soundsLater` are more sounds, each with when it plays, in
// milliseconds, and `quakeAt` is when the screen shakes, if not at once. `redAt` and `redFor` say when the character turns light red and for how long, and `edgeFor` how long it has a
// bright edge then. `hidesFor` is how long its figure is not shown. One of `landSounds` plays each time a coin touches the
// ground. `tint` is a colour the character gets (Actor.colour). `weather` is a
// kind of weather (weather.mjs) that falls from then on, until the character leaves the map, and the
// later sounds of one with `soundAgain` come again after that many milliseconds for as long.
// The effects of a status: `shows` once as it begins, and `keeps` until it ends (StatusChangeEffects.js in roBrowserLegacy's src/Renderer/Effects/Status). The
// server tells of Warmth in no other way.
const warmth = { shows: 572, keeps: [418, 544] }
/** @type {Record<number, { shows: number, keeps: number[] }>} */
export const statusEffects = {
  165: warmth, // EFST_SG_SUN_WARM: rAthena has it for all three
  166: warmth, // EFST_SG_MOON_WARM
  167: warmth, // EFST_SG_STAR_WARM
}
// A light that flickers on a character every fourth tick for a second. How strong it is, 20 of 255, says nothing of the colour it makes: it is as
// light here as the red of EF_BASH3D.
const madness = color => ({ tint: { color, lasts: 1000, every: 4 } })
export const specialEffects = {
  0: { drawn: true }, // EF_HIT1
  1: { drawn: true, sound: `${fx}ef_hit2` }, // EF_HIT2
  2: { drawn: true, sound: `${fx}ef_hit3` }, // EF_HIT3
  3: { drawn: true, sound: `${fx}ef_hit4` }, // EF_HIT4
  4: { drawn: true, sound: `${fx}ef_hit5` }, // EF_HIT5
  5: { drawn: true, sound: `${fx}ef_hit6` }, // EF_HIT6
  6: { drawn: true }, // EF_ENTRY
  7: { drawn: true, sound: "_heal_effect" }, // EF_EXIT
  9: { builtin: "bright_pillar" }, // EF_ENHANCE
  10: { effect: "maemor", drop: 0, builtin: "coins", landSounds: [`${fx}ef_coin1`, `${fx}ef_coin2`, `${fx}ef_coin3`] }, // EF_COIN
  11: { builtin: "endure", sound: `${fx}ef_endure` }, // EF_ENDURE
  12: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL
  13: { drawn: true, sound: `${fx}ef_glasswall` }, // EF_GLASSWALL
  14: { builtin: "heal", sound: `${fx}ef_healsp` }, // EF_HEALSP
  16: { drawn: true, sound: `${fx}ef_bash` }, // EF_BASH
  17: { builtin: "magnum", sound: `${fx}ef_magnumbreak`, quake: 0.22 }, // EF_MAGNUMBREAK
  18: { builtin: "green_sparks", sound: `${fx}ef_steal` }, // EF_STEAL
  20: { drawn: true, sound: `${fx}assasin_enchantpoison`, soundsLater: [[0, `${fx}ef_poisonattack`]] }, // EF_PATTACK
  21: { drawn: true, sound: `${fx}ef_detoxication` }, // EF_DETOXICATION
  22: { ...optionEffects[0x0001], option: 0x0001 }, // EF_SIGHT
  23: { effect: "stonecurse", sound: `${fx}ef_stonecurse` }, // EF_STONECURSE
  24: { effect: "firehit1", sound: `${fx}ef_fireball` }, // EF_FIREBALL
  25: { effect: "firewall", sound: `${fx}ef_firewall` }, // EF_FIREWALL
  27: { drawn: true, sound: `${fx}ef_frostdiver` }, // EF_FROSTDIVER
  28: { drawn: true, sound: `${fx}ef_frostdiver2` }, // EF_FROSTDIVER2
  29: { effect: "lightning", drop: 0 }, // EF_LIGHTBOLT
  30: { effect: "thunderstorm", sound: `${fx}magician_thunderstorm` }, // EF_THUNDERSTORM
  32: { drawn: true, sound: `${fx}ef_napalmbeat` }, // EF_NAPALMBEAT
  34: { builtin: "teleport", sound: `${fx}ef_teleportation` }, // EF_TELEPORTATION
  36: { drawn: true }, // EF_PORTAL
  37: { builtin: "incagi", sound: `${fx}ef_incagility` }, // EF_INCAGILITY
  38: { builtin: "slow", sound: `${fx}ef_decagility` }, // EF_DECAGILITY
  39: { builtin: "aqua_benedicta", sound: `${fx}ef_aqua` }, // EF_AQUA
  40: { effect: "cross", drop: 0, later: signumFlash }, // EF_SIGNUM
  41: { effect: "angelus", drop: 0, sound: `${fx}ef_angelus` }, // EF_ANGELUS
  42: { builtin: "blessing", sound: `${fx}ef_blessing` }, // EF_BLESSING
  44: { drawn: true }, // EF_SMOKE
  47: { drawn: true }, // EF_TORCH
  49: { effect: "firehit1", sound: `${fx}ef_firehit` }, // EF_FIREHIT
  50: { builtin: "fire_ring" }, // EF_FIRESPLASHHIT
  52: { effect: "windhit", sound: `${fx}ef_lightbolt` }, // EF_WINDHIT
  53: { effect: "poison", sound: `${fx}ef_poisonattack` }, // EF_POISONHIT
  54: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL2
  55: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL3
  56: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL4
  57: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL5
  58: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL6
  59: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL7
  60: { drawn: true }, // EF_LOCKON
  62: { builtin: "magnum", sound: `${fx}wizard_sightrasher` }, // EF_SIGHTRASHER
  63: { drawn: true }, // EF_BARRIER
  65: { effect: "invenom", drop: 0, sound: `${fx}thief_invenom` }, // EF_INVENOM
  66: { effect: "cure", drop: 0, sound: `${fx}acolyte_cure` }, // EF_CURE
  67: { effect: "provoke", sound: `${fx}swordman_provoke` }, // EF_PROVOKE
  68: { effect: "mvp", sound: `${fx}st_mvp` }, // EF_MVP (MVP Banner & Fanfare)
  70: { effect: "brandish", drop: 0 }, // EF_BRANDISHSPEAR
  71: { drawn: true }, // EF_CONE
  72: { drawn: true }, // EF_SPHERE
  73: { drawn: true }, // EF_BOWLINGBASH
  75: { effect: "gloria", sound: `${fx}priest_gloria` }, // EF_GLORIA
  76: { effect: "magnificat", sound: `${fx}priest_magnificat` }, // EF_MAGNIFICAT
  77: { effect: "resurrection", sound: `${fx}priest_resurrection` }, // EF_RESURRECTION
  78: { effect: "recovery", sound: `${fx}priest_recovery` }, // EF_RECOVERY
  79: { effect: "earthhit", sound: `${fx}wizard_earthspike` }, // EF_EARTHSPIKE
  81: { effect: "pierce", sound: `${fx}knight_brandish_spear` }, // EF_PIERCE
  83: { effect: "sanctuary", sound: `${fx}priest_sanctuary` }, // EF_SANCTUARY
  84: { effect: "impositio", sound: `${fx}priest_impositio` }, // EF_IMPOSITIO
  85: { effect: "lexaeterna", sound: `${fx}priest_lexaeterna` }, // EF_LEXAETERNA
  86: { effect: "aspersio", sound: `${fx}priest_aspersio` }, // EF_ASPERSIO
  87: { effect: "lexdivina", sound: `${fx}priest_lexdivina` }, // EF_LEXDIVINA
  88: { effect: "suffragium", drop: 0, sound: `${fx}priest_suffragium` }, // EF_SUFFRAGIUM
  89: { effect: "stormgust", sound: `${fx}wizard_stormgust`, quake: 0.22 }, // EF_STORMGUST
  90: { effect: "lord", sound: `${fx}ef_thunderstorm`, quake: 0.28 }, // EF_LORD
  91: { effect: "benedictio", drop: 0, sound: `${fx}priest_benedictio` }, // EF_BENEDICTIO
  92: { effect: ["meteor1", "meteor2", "meteor3", "meteor4"], sound: `${fx}wizard_meteor`, quake: 0.28 }, // EF_METEORSTORM
  94: { drawn: true }, // EF_YUFITELHIT
  96: { effect: "firepillar", sound: `${fx}wizard_fire_pillar_a` }, // EF_FIREPILLAR
  97: { effect: "firepillarbomb", sound: `${fx}wizard_fire_pillar_b` }, // EF_FIREPILLARBOMB
  98: { builtin: "haste_rays", sound: `${fx}black_adrenalinerush_a`, soundsLater: [[500, `${fx}black_adrenalinerush_b`]] }, // EF_HASTEUP
  99: { drawn: true, sound: `${fx}hunter_flasher` }, // EF_FLASHER
  101: { effect: "repairweapon", drop: 0, soundsLater: [[333, `${fx}black_weapon_repair_a`], [917, `${fx}black_weapon_repair_a`]] }, // EF_REPAIRWEAPON
  102: { effect: "crashearth", drop: 0, soundsLater: [[500, `${fx}wizard_fire_pillar_b`]], quake: 0.22, quakeAt: 583 }, // EF_CRASHEARTH
  106: { effect: "blastmine", drop: 0, soundsLater: [[333, `${fx}hunter_blastmine`]] }, // EF_BLASTMINEBOMB
  107: { effect: "claymore", drop: 0, sound: `${fx}hunter_claymoretrap` }, // EF_CLAYMORE
  108: { effect: "freezing", drop: 0, sound: `${fx}hunter_freezingtrap` }, // EF_FREEZING
  109: { drawn: true }, // EF_BUBBLE
  110: { drawn: true }, // EF_GASPUSH
  112: { effect: "kyrie", sound: `${fx}priest_kyrie_eleison_a` }, // EF_KYRIE
  116: { effect: "icecrash", sound: `${fx}wizard_waterball_chulung` }, // EF_WATERBALL
  118: { drawn: true, sound: `${fx}wizard_fire_ivy` }, // EF_FIREIVY
  120: { hidesFor: 4170, sound: `${fx}assasin_cloaking` }, // EF_CLOAKING
  121: { drawn: true, sound: `${fx}ef_stonecurse` }, // EF_SONICBLOW
  122: { drawn: true, sound: `${fx}assasin_sonicblow` }, // EF_SONICBLOWHIT
  124: { effect: "venomdust", drop: 0, sound: `${fx}assasin_poisonreact` }, // EF_VENOMDUST
  125: { builtin: "enchant_poison", sound: `${fx}ef_detoxication` }, // EF_ENCHANTPOISON
  126: { effect: "poisonreact", sound: `${fx}assasin_poisonreact` }, // EF_POISONREACT
  127: { effect: "poisonreact", sound: `${fx}assasin_poisonreact` }, // EF_POISONREACT2
  131: { effect: "autocounter", drop: 0, sound: `${fx}knight_autocounter` }, // EF_AUTOCOUNTER
  133: { effect: "freeze", sound: `${fx}ef_frostdiver` }, // EF_FREEZE
  134: { effect: "freeze", sound: `${fx}ef_frostdiver` }, // EF_FREEZED
  135: { effect: "icecrash", drop: 0 }, // EF_ICECRASH
  136: { effect: "slowp", sound: `${fx}priest_slowpoison` }, // EF_SLOWPOISON
  141: { effect: "pneuma1" }, // EF_PNEUMA
  142: { effect: "earthhit", sound: `${fx}wizard_earthspike` }, // EF_HEAVENSDRIVE
  144: { effect: "brandish2", drop: 0 }, // EF_BRANDISH2
  147: { effect: "earthhit", sound: `${fx}wizard_earthspike` }, // EF_EARTHHIT
  148: { effect: "pierce", sound: `${fx}knight_brandish_spear` }, // EF_PIERCESELF
  152: { effect: "holyhit", sound: `${fx}ef_soulstrike` }, // EF_HOLYHIT
  153: { effect: "concentration", sound: `${fx}ac_concentration` }, // EF_CONCENTRATION
  154: { effect: "bs_refinesuccess", sound: `${fx}bs_refinesuccess` }, // EF_REFINEOK
  155: { effect: "bs_refinefailed", sound: `${fx}bs_refinefailed` }, // EF_REFINEFAIL
  159: { drawn: true }, // EF_TOPRANK
  162: { weather: "snow" }, // EF_SNOW
  163: { weather: "sakura" }, // EF_SAKURA
  169: { effect: "energycoat", sound: `${fx}ef_glasswall` }, // EF_ENERGYCOAT
  171: { drawn: true }, // EF_VENOMDUST2
  172: { effect: "devil", sound: `${fx}ef_devil` }, // EF_CHANGEDARK
  173: { effect: "enc_fire", sound: `${fx}ef_firehit` }, // EF_CHANGEFIRE
  174: { effect: "enc_ice", sound: `${fx}ef_icearrow` }, // EF_CHANGECOLD
  175: { effect: "enc_wind", sound: `${fx}ef_lightbolt` }, // EF_CHANGEWIND
  177: { effect: "enc_earth", sound: `${fx}wizard_earthspike` }, // EF_CHANGEEARTH
  179: { effect: "poison", sound: `${fx}ef_poisonattack` }, // EF_CHANGEPOISON
  181: { effect: "mentalbreak", sound: `${fx}sage_spell breake` }, // EF_MENTALBREAK
  182: { effect: "magical", sound: `${fx}ef_soulstrike` }, // EF_MAGICALATTHIT
  183: { effect: "sui_explosion", sound: `${fx}ef_fireball`, quake: 0.45 }, // EF_SUI_EXPLOSION
  184: { effect: "devil", sound: `${fx}ef_devil` }, // EF_DARKATTACK
  185: { effect: "suicide", sound: `${fx}ef_hit2` }, // EF_SUICIDE
  186: { effect: "yunta_1", drop: 0 }, // EF_COMBOATTACK1
  187: { effect: "yunta_2", drop: 0 }, // EF_COMBOATTACK2
  188: { effect: "yunta_3", drop: 0 }, // EF_COMBOATTACK3
  189: { effect: "yunta_4", drop: 0 }, // EF_COMBOATTACK4
  190: { effect: "yunta_5", drop: 0 }, // EF_COMBOATTACK5
  191: { effect: "homing", sound: `${fx}ef_hit2` }, // EF_GUIDEDATTACK
  192: { effect: "poison", sound: `${fx}ef_poisonattack` }, // EF_POISONATTACK
  193: { effect: "silence", sound: `${fx}_silence` }, // EF_SILENCEATTACK
  194: { effect: "stun", sound: `${fx}_stun` }, // EF_STUNATTACK
  195: { effect: "stonecurse", sound: `${fx}_stone` }, // EF_PETRIFYATTACK
  196: { effect: "devil", sound: `${fx}ef_devil` }, // EF_CURSEATTACK
  197: { effect: "sleep", sound: `${fx}widesleep` }, // EF_SLEEPATTACK
  200: { drawn: true }, // EF_LEVEL99
  203: { drawn: true }, // EF_GUMGANG
  204: { effect: u(0xbe68, 0xac04, 0xd3ec, 0xc158), drop: 0, sound: "_heal_effect" }, // EF_POTION1
  209: { effect: u(0xcd08, 0xb85d, 0xd3ec, 0xc158), drop: 0, sound: `${fx}${monAbsorb}` }, // EF_POTION6
  210: { effect: "fruit", drop: 0, sound: "_heal_effect" }, // EF_POTION7
  212: { builtin: "breath_dark", sound: `${fx}ef_devil` }, // EF_DARKBREATH
  213: { effect: "deffender", sound: `${fx}ef_endure` }, // EF_DEFFENDER
  214: { effect: "keeping", sound: `${fx}ef_endure` }, // EF_KEEPING
  215: { builtin: "summon", sound: `${fx}ef_portal` }, // EF_SUMMONSLAVE
  216: { builtin: "blooddrain", sound: `${fx}ef_hit4` }, // EF_BLOODDRAIN
  217: { builtin: "energydrain", sound: `${fx}ef_soulstrike` }, // EF_ENERGYDRAIN
  220: { builtin: "powerup", sound: `${fx}ef_endure` }, // EF_POTION_BERSERK
  223: { drawn: true, sound: `${fx}ef_firewall` }, // EF_GANBANTEIN
  224: { builtin: "wind_arcs", sound: "_heal_effect" }, // EF_WIND
  225: { drawn: true }, // EF_VOLCANO
  226: { builtin: "grandcross", sound: `${fx}cru_grand cross`, quake: 0.3 }, // EF_GRANDCROSS
  227: { drawn: true, sound: `${fx}ef_bash`, soundsLater: [[583, `${fx}rog_intimidate`]] }, // EF_INTIMIDATE
  231: { drawn: true }, // EF_MAPPILLAR
  233: { drawn: true }, // EF_CLOUD3
  234: { effect: "spell", drop: 0, sound: `${fx}sage_spell breake` }, // EF_SPELLBREAKER
  235: { effect: strDispell, sound: `${fx}sage_spell breake` }, // EF_DISPELL
  244: { effect: strMagicRod, drop: 0, sound: `${fx}sage_magic rod` }, // EF_MAGICROD
  245: { effect: "holy_cross", drop: 0, sound: `${fx}cru_holy cross` }, // EF_HOLYCROSS
  247: { builtin: "blue_pillar" }, // EF_MAPPILLAR2
  251: { effect: "devotion" }, // EF_DEVOTION
  252: { builtin: "reflect_shield" }, // EF_REFLECTSHIELD
  253: { drawn: true, sound: `${fx}\uD761\uAE30` }, // EF_ABSORBSPIRITS
  254: { builtin: "steelbody", sound: `${fx}${monSteel}`, quake: 0.3 }, // EF_STEELBODY
  256: { effect: "enc_ice", drop: 0, soundsLater: [[167, "_enemy_hit_wind1"]] }, // EF_FROSTWEAPON
  258: { effect: "enc_earth", drop: 0, soundsLater: [[167, "_enemy_hit_wind1"]] }, // EF_SEISMICWEAPON
  328: { builtin: "asura_monk", sound: `${fx}ef_beginspell` }, // EF_BEGINASURA
  333: { weather: "leaves" }, // EF_MAPLE
  334: { effect: "mentalbreak", sound: `${fx}_blind` }, // EF_BLIND
  335: { effect: "poison", sound: `${fx}ef_poisonattack` }, // EF_POISON
  336: { builtin: "guard_shield", sound: `${fx}kyrie_guard` }, // EF_AUTOGUARD
  338: { builtin: "goddess" }, // EF_ANGEL2
  342: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_COUPLECASTING
  343: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_HEARTCASTING
  348: { builtin: "light_sphere" }, // EF_LIGHTSPHERE
  359: { drawn: true }, // EF_BAT
  361: { builtin: "soul_destroyer", sound: `${fx}${monCall}` }, // EF_SOULBREAKER
  362: { drawn: true }, // EF_LEVEL99_4
  363: { drawn: true, sound: `${fx}vallentine` }, // EF_VALLENTINE
  364: { drawn: true, sound: `${fx}vallentine` }, // EF_VALLENTINE2
  365: { builtin: "pressure_cross", sound: `${fx}${paPressure}` }, // EF_PRESSURE
  366: { builtin: "red_beams", redAt: 333, redFor: 280, edgeFor: 350, soundsLater: [[367, `${fx}${u(0xc138, 0xd06c, 0xb9ac, 0xd30c, 0xc774, 0xc2a4)}`]] }, // EF_BASH3D
  367: { builtin: "white_pulse", sound: `${fx}${lkAuraBlade}` }, // EF_AURABLADE
  368: { builtin: "fury", sound: `${fx}${lkBerserk}` }, // EF_REDBODY (Frenzy)
  369: { effect: "twohand", sound: `${fx}knight_twohandquicken` }, // EF_LKCONCENTRATION
  372: { effect: "devil", drop: 0 }, // EF_DEVIL
  373: { drawn: true }, // EF_DRAGONSMOKE
  386: { effect: "concentration", sound: `${fx}hunter_detecting` }, // EF_TRUESIGHT
  406: { effect: strSoulBurn }, // EF_SOULBURN
  407: { builtin: "soul_change", sound: `${fx}${pfSoulChange}` }, // EF_SOULCHANGE
  408: { drawn: true, sound: `${fx}ef_blessing` }, // EF_BABY
  474: { builtin: "white_pulse", sound: `${fx}${lkAuraBlade}` }, // EF_AURABLADE2
  488: { drawn: true, edgeFor: 6667, soundsLater: [[83, `${fx}${sgComfort}`]] }, // EF_FLOWERCAST
  493: { builtin: "edp_aura", sound: `${fx}assasin_cloaking` }, // EF_EDP
  500: { tint: { color: [0, 0, 255], lasts: 517, every: 2 } }, // EF_CHEMICALBODY
  503: { drawn: true, sound: `${fx}${slCast}`, soundsLater: [[2417, `${fx}${slSpirit}`]] }, // EF_SOULLINK
  505: { tint: { color: [250, 250, 100], after: 167, lasts: 433, every: 2 }, sound: `${fx}priest_suffragium` }, // EF_MEMORIZE
  515: { drawn: true }, // EF_CLOUD4
  516: { drawn: true }, // EF_CLOUD5
  518: { drawn: true, soundsLater: [[500, `${fx}wizard_fire_pillar_b`]] }, // EF_CARTTER
  521: { tint: { color: [255, 0, 0], after: 167, lasts: 683, every: 2 } }, // EF_DOUBLECASTBODY
  542: { tint: { color: [255, 255, 255], to: [113, 113, 255], lasts: 2517 } }, // EF_BLUEBODY: it deepens up to 50 of 255, which is made as strong as the flicker of Madness Canceller
  543: { drawn: true }, // EF_HATED
  544: { tint: { color: [255, 255, 255], to: [255, 184, 184], lasts: 3333, stays: true } }, // EF_REDLIGHTBODY: 25 of 255, made as strong as the flicker of Madness Canceller
  561: { drawn: true }, // EF_BIG_PORTAL
  563: { quake: 0.25, quakeFor: 1667 }, // EF_SCREEN_QUAKE: twenty jolts, five ticks apart
  567: { effect: "moonlight_3", sound: `${fx}h_moonlight_3` }, // EF_HFLIMOON3
  568: { effect: "h_levelup", drop: 0, sound: "levelup" }, // EF_HO_UP
  572: { drawn: true, soundsLater: [[167, `${fx}${sgWarmth}`]] }, // EF_HATED2
  590: { drawn: true }, // EF_KAIZEL
  599: { tint: { color: [250, 250, 100], after: 83, lasts: 350, every: 2 }, soundsLater: [[83, `${fx}ef_beginspell`]] }, // EF_SHRINK
  608: { effect: "cook_suc", drop: 0, soundsLater: [[750, "_heal_effect"]] }, // EF_COOKING_OK
  609: { effect: "cook_fail", drop: 0, soundsLater: [[833, "caramel_die"]] }, // EF_COOKING_FAIL
  625: madness([198, 198, 255]), // EF_MADNESS_BLUE
  626: madness([255, 198, 198]), // EF_MADNESS_RED
  261: { builtin: "golden_waves_slow", sound: `${fx}${monFury}`, quake: 0.25 }, // EF_GUMGANG2
  276: { drawn: true }, // EF_TEIHIT3
  297: { drawn: true }, // EF_POKJUK
  301: { soundsLater: [[5000, `${fx}${fireworks}`]], soundAgain: 33367 }, // EF_POKJUK_SOUND
  304: { builtin: "teleport", sound: `${fx}ef_teleportation` }, // EF_TELEPORTATION2
  344: { builtin: "arrival", sound: `${fx}ef_portal` }, // EF_ENTRY2
  312: { builtin: "heal", sound: "_heal_effect" }, // EF_HEAL
  313: { builtin: "heal_ring", sound: "_heal_effect" }, // EF_HEAL2
  314: { drawn: true, sound: `${fx}ef_teleportation` }, // EF_EXIT2
  316: { drawn: true, sound: `${fx}ef_readyportal`, soundsLater: [[233, `${fx}ef_readyportal`], [467, `${fx}ef_readyportal`], [700, `${fx}ef_readyportal`], [933, `${fx}ef_readyportal`], [1167, `${fx}ef_readyportal`], [1400, `${fx}ef_readyportal`], [1633, `${fx}ef_readyportal`], [1867, `${fx}ef_readyportal`], [2100, `${fx}ef_readyportal`], [2333, `${fx}ef_readyportal`], [2567, `${fx}ef_readyportal`], [2800, `${fx}ef_readyportal`], [3033, `${fx}ef_readyportal`], [3267, `${fx}ef_readyportal`]] }, // EF_READYPORTAL2
  317: { drawn: true }, // EF_PORTAL2
  320: { builtin: "offensive_heal", sound: "_heal_effect" }, // EF_HEAL3
  322: { drawn: true }, // EF_FORESTLIGHT2
  324: { drawn: true }, // EF_FORESTLIGHT4
  325: { builtin: "heal_tall", sound: "_heal_effect" }, // EF_HEAL4
  33: { ...optionEffects[0x2000], option: 0x2000 }, // EF_RUWACH
  305: { effect: "p_success", sound: `${fx}p_success` }, // EF_PHARMACY_OK
  306: { effect: "p_failed", sound: `${fx}p_failed` }, // EF_PHARMACY_FAIL
  307: { drawn: true }, // EF_FORESTLIGHT
  310: { drawn: true }, // EF_SPRINKLESAND
  375: { effect: "asum", sound: `${fx}${hpAssumptio}` }, // EF_ASSUMPTIO
  377: { drawn: true, soundsLater: [[83, `${fx}mon_\uB9F9\uB8E1\uACFC\uAC15`]] }, // EF_BASH3D2
  379: { tint: { color: [205, 205, 255], to: [5, 5, 255], lasts: 3333 } }, // EF_TRANSBLUEBODY
  409: { builtin: "meteor_assault", sound: `${fx}${ascMeteor}` }, // EF_SOULBREAKER2
  418: { drawn: true }, // EF_DOUBLEGUMGANG
  420: { size: 0.5, sizeFor: 750 }, // EF_BABYBODY: the server makes a character small
  421: { size: 0.5 }, // EF_BABYBODY2: one that is small comes into view
  422: { size: 1.5, sizeFor: 750 }, // EF_GIANTBODY: as much larger as a small one is smaller, which is Bifrost's own measure
  423: { size: 1.5 }, // EF_GIANTBODY2: one that is large comes into view
  427: { edgeFor: 2500 }, // EF_ASURABODY_MONSTER
  438: { drawn: true, sound: `${fx}t_\uB9C8\uBC95\uBC18\uC0AC` }, // EF_ATTACKENERGY2
  440: { effect: "asum", sound: `${fx}${hpAssumptio}` }, // EF_ASSUMPTIO2
  450: { builtin: "granddarkness", sound: `${fx}cru_grand cross`, quake: 0.35 }, // EF_GRANDCROSS2 (Grand Darkness)
  456: { builtin: "powerup", sound: `${fx}${monFury}`, quake: 0.25 }, // EF_AGIUP (MVP Power Up)
  461: { drawn: true }, // EF_STORMKICK3
  462: { drawn: true, soundsLater: [[250, `${fx}t_\uD68C\uD53C`]] }, // EF_STORMKICK4
  467: { drawn: true }, // EF_BEGINASURA1
  468: { drawn: true }, // EF_BEGINASURA2
  469: { drawn: true }, // EF_BEGINASURA3
  470: { drawn: true }, // EF_BEGINASURA4
  471: { drawn: true }, // EF_BEGINASURA5
  472: { drawn: true }, // EF_BEGINASURA6
  473: { drawn: true }, // EF_BEGINASURA7
  666: { builtin: "earthquake", sound: `${fx}earth_quake`, quake: 0.55 }, // EF_NPC_EARTHQUAKE
  668: { effect: "dragon_h", sound: `${fx}dragonfear`, quake: 0.35 }, // EF_DRAGONFEAR
  669: { effect: "wideb", sound: `${fx}wideb`, quake: 0.22 }, // EF_BLEEDING (Wide Bleeding)
  670: { effect: "dfear", sound: `${fx}dragonfear` }, // EF_WIDECONFUSE
  677: { effect: "cwound", sound: `${fx}wideb` }, // EF_CRITICALWOUND
  699: { effect: "flower_leaf" }, // EF_FLOWERLEAF
  709: { effect: "pokjuk_jap", drop: 0 }, // EF_POK_JAP
  840: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N3
  841: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N4
  842: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N5
  843: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N6
  844: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N7
  845: { drawn: true, sound: `${fx}ef_beginspell` }, // EF_BEGINSPELL_N8
  848: { drawn: true, tint: { color: [182, 89, 255], after: 67, lasts: 1450, every: 2 } }, // EF_DANCE2
  1031: { effect: "invincibleoff2", sound: `${fx}sage_spell breake` }, // EF_INVINCIBLEOFF2
}

// What the host found in the game files for the other skills, by their names (server/locale/skillfx.mjs).
// It has the same fields, plus `floor` (an effect lying on the ground under the skill) and `cast` (on
// the caster while casting).
let found = {}
export function useGameEffects(table) {
  found = table ?? {}
}

// The skills of a mercenary that are a player's under another number. The original client shows both alike, as roBrowserLegacy
// has it (src/DB/Skills/SkillEffect.js, its MS_, MA_, ML_ and MER_ skills).
/** @type {Record<number, number>} */
const likePlayers = {
  8201: 5, // Bash
  8202: 7, // Magnum Break
  8203: 62, // Bowling Bash
  8204: 356, // Parrying
  8205: 252, // Reflect Shield
  8206: 359, // Frenzy
  8207: 46, // Double Strafe
  8208: 47, // Arrow Shower
  8210: 116, // Land Mine
  8211: 119, // Sandman
  8212: 121, // Freezing Trap
  8213: 124, // Remove Trap
  8214: 148, // Arrow Repel
  8215: 382, // Focused Arrow Strike
  8216: 56, // Pierce
  8217: 57, // Brandish Spear
  8218: 397, // Spiral Pierce
  8219: 257, // Defending Aura
  8220: 249, // Guard
  8221: 255, // Sacrifice
  8222: 74, // Magnificat
  8223: 60, // Two-Hand Quicken
  8232: 6, // Provoke
  8234: 30, // Decrease AGI
  8236: 76, // Lex Divina
  8238: 73, // Kyrie Eleison
  8239: 34, // Blessing
  8240: 29, // Increase AGI
}

/** How a skill looks and sounds: the table above first, then what the game files have. */
export function skillLook(skill) {
  const known = likePlayers[skill] ?? skill
  return skillEffects[known] ?? found[known]
}

/** The sound file of a skill under data/wav/, if it has one. */
export const skillSound = skill => (skillLook(skill)?.sound ? `${skillLook(skill).sound}.wav` : undefined)

// Skills placed on the ground (ZC_SKILL_ENTRY), by unit id: the effect that loops while the unit is there.
// `circle` draws a glowing circle instead, for units whose look is built into the game program.
const performance = (skill, texture, tint) => ({ builtin: "performance_cell", skill, texture, tint })
const groundField = (tint, extra = {}) => ({ builtin: "ground_field", tint, ...extra })
const trapModel = suffix => ({ model: `\uC678\uBD80\uC18C\uD488/\uD2B8\uB7A9${suffix}.rsm` })

export const unitEffects = {
  0x7e: { loop: "safetywall" },
  0x7f: { loop: "firewall" },
  // Warp Portal in rAthena's skill.cpp: it comes as 0x81 (UNT_WARP_ACTIVE) while it opens, and after two seconds
  // skill_unit_timer_sub changes its look to 0x80 (UNT_WARP_WAITING). `opened` is heard at that moment, `pulse` from the start, as often and as far apart as said.
  0x80: { builtin: "warp_portal", opened: `${fx}ef_portal` },
  0x81: { builtin: "warp_waiting", pulse: { sound: `${fx}ef_readyportal`, every: 233, times: 14 } },
  0x83: { builtin: "sanctuary_cell" },
  0x84: { builtin: "magnus_cell" },
  0x85: { loop: "pneuma1" },
  0x87: { builtin: "fire_pillar_cell" }, // Fire Pillar, waiting
  0x88: { once: "firepillar" },
  0x8d: { builtin: "ice_wall" }, // Ice Wall
  0x8e: { builtin: "quagmire_cell" }, // Quagmire
  0x8f: trapModel("03_3"), // Blast Mine
  0x90: { ...trapModel("02"), triggered: "skidtrap", sound: `${fx}hunter_skidtrap` },
  0x91: trapModel("01"), // Ankle Snare
  0x92: { builtin: "venom_dust" },
  0x93: trapModel("03"), // Land Mine
  0x94: trapModel("03_6"), // Shockwave Trap
  0x95: trapModel("03_4"), // Sandman
  0x96: trapModel("03_5"), // Flasher
  0x97: trapModel("03_2"), // Freezing Trap
  0x98: trapModel("04"), // Claymore Trap
  0x99: trapModel("05"), // Talkie Box
  0x9a: groundField([1, 0.36, 0.14, 0.34], { mote: "fire_a.bmp", moteColor: [1, 0.56, 0.2], moteW: 0.24, moteRise: 1.25 }), // Volcano
  0x9b: groundField([0.38, 0.74, 1, 0.34], { tile: "pond_water.tga", mote: "pok1.tga", moteColor: [0.65, 0.9, 1], moteW: 0.18, moteRise: 1.0 }), // Deluge
  0x9c: groundField([0.36, 0.92, 0.62, 0.3], { mote: "ac_center2.tga", moteColor: [0.65, 1, 0.82], moteW: 0.06, moteH: 0.34, moteAngle: 0.45, moteRise: 1.35 }), // Violent Gale
  0x9d: groundField([0.52, 0.84, 1, 0.28], { mote: "pok1.tga", moteColor: [0.82, 0.94, 1], moteW: 0.15, moteAlpha: 0.3, moteRise: 0.9 }), // Land Protector
  0x9e: performance(306, "zz.bmp", [0.93, 0.62, 1, 0.12]),
  0x9f: performance(307, "pocket.bmp", [0.99, 0.78, 0.78, 0.12]),
  0xa0: performance(308, "lens_g.bmp", [0.5, 1, 0.76, 0.12]),
  0xa1: performance(309, "melody_b.bmp", [0.93, 0.4, 0.99, 0.12]),
  0xa2: performance(310, "twirl.bmp", [0.11, 0.92, 1, 0.12]),
  0xa3: performance(311, "safeline.bmp", [0.86, 0.4, 0.99, 0.12]),
  0xa4: performance(312, ["\uB808\uB4DC", "\uC610\uB85C\uC6B0", "\uBE14\uB8E8"].map(color => color + "\uC82C\uC2A4\uD1A4.bmp"), [1, 1, 1, 0.12]),
  0xa5: performance(313, "lens_b.bmp", [0.28, 0.23, 1, 0.12]),
  0xa6: performance(317, "lens_w.bmp", [1, 1, 1, 0.12]),
  0xa7: performance(319, "melody_b.bmp", [1, 0.75, 0.8, 0.12]),
  0xa8: performance(320, "lens_r.bmp", [1, 0.8, 0.85, 0.25]),
  0xa9: performance(321, Array.from({ length: 8 }, (_, i) => `spell_0${i + 1}.bmp`)),
  0xaa: performance(322, "idun_apple.bmp", [1, 1, 0, 0.12]),
  0xab: performance(325, "lens_w.bmp", [1, 1, 1, 0.12]),
  0xac: performance(327, "melody_a.bmp", [0.9, 0.82, 0.82, 0.12]),
  0xad: performance(328, "lens_g.bmp", [0.11, 1, 0.45, 0.12]),
  0xae: performance(329, "heart_2.bmp", [0.99, 0.44, 0.4, 0.12]),
  0xaf: performance(330, "safeline.bmp", [1, 0.5, 0.72, 0.12]),
  0xb0: { writing: true }, // Graffiti: the Rogue's own words (ZC_SKILL_ENTRY2)
  0xb1: { builtin: "demonstration_cell" }, // Demonstration
  0xb3: performance(0, "cross_old.bmp", [1, 1, 1, 0.05]), // Gospel
  0xb4: { builtin: "basilica_cell" },
  0xb5: performance(395, "water_light.bmp", [0.45, 0.82, 1, 0.12]), // Moonlit Water Mill
  0xb6: { builtin: "fog_wall" }, // Fog Wall
  0xb7: { builtin: "spider_web" }, // Spider Web
  0xb8: { builtin: "gravitation_cell" }, // Gravitation Field
  0xb9: performance(488, "safeline.bmp", [0.75, 0.65, 1, 0.12]), // Wand of Hermode
  0xba: { builtin: "demonstration_cell" }, // Crimson Fire Formation (legacy)
  0xbb: { builtin: "quagmire_cell", water: true }, // Watery Evasion
  0xbd: { builtin: "demonstration_cell" }, // Crimson Fire Formation (UNT_KAEN)
  0xc3: groundField([0.56, 0.24, 0.82, 0.34], { mote: "devil_fire01.bmp", moteColor: [0.75, 0.32, 1], moteW: 0.24, moteAlpha: 0.34 }), // Death Wave
  0xc6: { builtin: "earthquake_cell" }, // Earthquake
  0xc7: groundField([0.58, 0.12, 0.42, 0.38], { mote: "devil_fire01.bmp", moteColor: [0.85, 0.18, 0.48], moteW: 0.26, moteAlpha: 0.36 }), // Evil Land
  0xfd: { builtin: "fog_wall", tint: [0.46, 0.86, 0.32], floorAlpha: 0.9, puffAlpha: 1 }, // Venom Fog
}
