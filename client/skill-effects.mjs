// Which of the game's effect files (data/texture/effect/<name>.str) a skill shows and which sound
// (data/wav/<sound>.wav) it makes. The game program holds this table itself; this one covers the skills
// of the first and second jobs.
//
//   hit     on each target the skill reaches, when the blow lands
//   target  on the target of a supportive skill (Heal, Blessing, ...)
//   self    on the caster
//   ground  on the cell a ground skill was aimed at
//   element the colour of the casting circle while the skill is being cast
//   sound   played once when the skill takes effect: where it lands, or on the cell it was aimed at
//   area    the skill stays on the ground and hurts whoever touches it; its sound belongs to placing it,
//           not to each of those blows
const fx = "effect/"
export const skillEffects = {
  5: { hit: "hit", sound: `${fx}ef_bash` }, // Bash
  6: { target: "provoke", sound: `${fx}swordman_provoke` }, // Provoke
  7: { self: "firehit2", element: "fire", sound: `${fx}ef_magnumbreak` }, // Magnum Break
  8: { self: "concentration", sound: `${fx}ef_endure` }, // Endure
  10: { element: "fire", sound: `${fx}ef_sight` }, // Sight
  11: { hit: "holyhit", element: "ghost", sound: `${fx}ef_napalmbeat` }, // Napalm Beat
  12: { element: "neutral", sound: `${fx}ef_glasswall`, area: true }, // Safety Wall (the wall itself is a ground unit)
  13: { hit: "holyhit", element: "ghost", sound: `${fx}ef_soulstrike` }, // Soul Strike
  14: { hit: "icecrash", element: "water", sound: `${fx}ef_icearrow` }, // Cold Bolt
  15: { hit: "freeze", element: "water", sound: `${fx}ef_frostdiver` }, // Frost Diver
  16: { hit: "stonecurse", element: "earth", sound: `${fx}ef_stonecurse` }, // Stone Curse
  17: { hit: "firehit", element: "fire", sound: `${fx}ef_fireball` }, // Fire Ball
  18: { element: "fire", sound: `${fx}ef_firewall`, area: true }, // Fire Wall
  19: { hit: "firehit1", element: "fire", sound: `${fx}ef_firearrow` }, // Fire Bolt
  20: { hit: "lightning", element: "wind", sound: `${fx}ef_lightbolt` }, // Lightning Bolt
  21: { ground: "thunderstorm", element: "wind", sound: `${fx}magician_thunderstorm`, area: true }, // Thunderstorm
  24: { element: "holy", sound: `${fx}ef_ruwach` }, // Ruwach
  25: { element: "neutral", area: true }, // Pneuma
  26: { sound: `${fx}ef_teleportation` }, // Teleport
  27: { element: "neutral", sound: `${fx}ef_readyportal`, area: true }, // Warp Portal
  28: { target: "recovery", element: "holy", sound: "_heal_effect" }, // Heal
  29: { target: "twohand", element: "holy", sound: `${fx}ef_incagility` }, // Increase AGI
  30: { target: "slowp", element: "holy", sound: `${fx}ef_decagility` }, // Decrease AGI
  31: { element: "holy", sound: `${fx}ef_aqua` }, // Aqua Benedicta
  32: { element: "holy", sound: `${fx}ef_signum` }, // Signum Crucis
  33: { self: "angelus", element: "holy", sound: `${fx}ef_angelus` }, // Angelus
  34: { target: "gloria", element: "holy", sound: `${fx}ef_blessing` }, // Blessing
  35: { target: "cure", element: "holy", sound: `${fx}acolyte_cure` }, // Cure
  42: { hit: "hit" }, // Mammonite
  45: { self: "concentration", sound: `${fx}ac_concentration` }, // Improve Concentration
  46: { hit: "hit" }, // Double Strafe
  47: { ground: "arrowstorm", area: true }, // Arrow Shower
  50: { sound: `${fx}ef_steal` }, // Steal
  51: { sound: `${fx}ef_hiding` }, // Hiding
  52: { hit: "poison", sound: `${fx}thief_invenom` }, // Envenom
  53: { target: "detoxication", sound: `${fx}ef_detoxication` }, // Detoxify
  54: { target: "resurrection", element: "holy", sound: `${fx}priest_resurrection` }, // Resurrection
  56: { hit: "pierce" }, // Pierce
  57: { hit: "brandish", sound: `${fx}knight_brandish_spear` }, // Brandish Spear
  58: { hit: "spearstab" }, // Spear Stab
  59: { hit: "spearboomerang", sound: `${fx}knight_spear_boomerang` }, // Spear Boomerang
  60: { self: "twohand", sound: `${fx}knight_twohandquicken` }, // Two-Hand Quicken
  61: { sound: `${fx}knight_autocounter` }, // Auto Counter
  62: { hit: "bowling", sound: `${fx}knight_bowling_bash` }, // Bowling Bash
  66: { target: "impositio", element: "holy", sound: `${fx}priest_impositio` }, // Impositio Manus
  67: { target: "suffragium", element: "holy", sound: `${fx}priest_suffragium` }, // Suffragium
  68: { target: "aspersio", element: "holy", sound: `${fx}priest_aspersio` }, // Aspersio
  69: { ground: "benedictio", element: "holy", sound: `${fx}priest_benedictio` }, // B.S. Sacramenti
  70: { element: "holy", sound: `${fx}priest_sanctuary`, area: true }, // Sanctuary
  71: { target: "slowp", element: "holy", sound: `${fx}priest_slowpoison` }, // Slow Poison
  72: { target: "recovery", element: "holy", sound: `${fx}priest_recovery` }, // Status Recovery
  73: { target: "kyrie", element: "holy", sound: `${fx}priest_kyrie_eleison_a` }, // Kyrie Eleison
  74: { self: "magnificat", element: "holy", sound: `${fx}priest_magnificat` }, // Magnificat
  75: { self: "gloria", element: "holy", sound: `${fx}priest_gloria` }, // Gloria
  76: { target: "lexdivina", element: "holy", sound: `${fx}priest_lexdivina` }, // Lex Divina
  77: { hit: "holyhit", element: "holy", sound: `${fx}priest_turn_undead` }, // Turn Undead
  78: { target: "lexaeterna", element: "holy", sound: `${fx}priest_lexaeterna` }, // Lex Aeterna
  79: { element: "holy", sound: `${fx}priest_magnus`, area: true }, // Magnus Exorcismus
  80: { element: "fire", sound: `${fx}wizard_fire_pillar_a`, area: true }, // Fire Pillar
  81: { element: "fire", sound: `${fx}wizard_sightrasher` }, // Sightrasher
  83: { ground: "meteor1", element: "fire", sound: `${fx}wizard_meteor`, area: true }, // Meteor Storm
  84: { hit: "lightning", element: "wind" }, // Jupitel Thunder
  85: { ground: "lord", element: "wind", area: true }, // Lord of Vermilion
  86: { hit: "icecrash", element: "water", sound: `${fx}wizard_waterball_chulung` }, // Water Ball
  87: { element: "water", sound: `${fx}wizard_icewall`, area: true }, // Ice Wall
  89: { ground: "stormgust", element: "water", sound: `${fx}wizard_stormgust`, area: true }, // Storm Gust
  90: { hit: "earthhit", element: "earth", sound: `${fx}wizard_earthspike` }, // Earth Spike
  91: { hit: "earthhit", element: "earth", sound: `${fx}wizard_earthspike` }, // Heaven's Drive
  92: { element: "earth", sound: `${fx}wizard_quagmire`, area: true }, // Quagmire
  108: { target: "repairweapon", sound: `${fx}black_weapon_repair` }, // Weapon Repair
  110: { sound: `${fx}black_hammerfall` }, // Hammer Fall
  111: { sound: `${fx}black_adrenalinerush` }, // Adrenaline Rush
  112: { self: "weaponperfection", sound: `${fx}black_weapon_perfection` }, // Weapon Perfection
  113: { sound: `${fx}black_overthrust` }, // Power Thrust
  114: { self: "maximizepower", sound: `${fx}black_maximize_power_sword` }, // Maximize Power
  129: { sound: `${fx}hunter_blitzbeat` }, // Blitz Beat
  135: { sound: `${fx}assasin_cloaking` }, // Cloaking
  136: { hit: "sonicblow", sound: `${fx}assasin_sonicblow` }, // Sonic Blow
  138: { sound: `${fx}assasin_enchantpoison` }, // Enchant Poison
  139: { self: "poisonreact", sound: `${fx}assasin_poisonreact` }, // Poison React
  140: { sound: `${fx}assasin_venomdust`, area: true }, // Venom Dust
  141: { hit: "venomsplasher", sound: `${fx}assasin_venomsplasher` }, // Venom Splasher
  142: { target: "recovery" }, // First Aid
  251: { hit: "hit", sound: `${fx}cru_shield boomerang` }, // Shield Boomerang
  253: { hit: "holyhit", element: "holy", sound: `${fx}cru_holy cross` }, // Holy Cross
  254: { hit: "holyhit", element: "holy", sound: `${fx}cru_grand cross` }, // Grand Cross
  255: { target: "devotion", element: "holy" }, // Devotion
}

// What the host found in the game files for the other skills, by their names (server/locale/skillfx.mjs).
// It has the same fields, plus `floor` (an effect lying on the ground under the skill) and `cast` (on
// the caster while casting).
let found = {}
export function useGameEffects(table) {
  found = table ?? {}
}

/** How a skill looks and sounds: the table above first, then what the game files have. */
export const skillLook = skill => skillEffects[skill] ?? found[skill]

/** The sound file of a skill under data/wav/, if it has one. */
export const skillSound = skill => (skillLook(skill)?.sound ? `${skillLook(skill).sound}.wav` : undefined)

// Skills placed on the ground (ZC_SKILL_ENTRY), by unit id: the effect that loops while the unit is there.
// `circle` draws a glowing circle instead, for units whose look is built into the game program.
export const unitEffects = {
  0x7e: { loop: "safetywall" },
  0x7f: { loop: "firewall" },
  0x80: { circle: "water" }, // Warp Portal, opening
  0x81: { circle: "water", glow: true }, // Warp Portal
  0x83: { loop: "sanctuary" },
  0x84: { loop: "magnus" },
  0x85: { loop: "pneuma1" },
  0x87: { circle: "fire" }, // Fire Pillar, waiting
  0x88: { once: "firepillar" },
  0x8e: { loop: "quagmire" },
  0x8f: { circle: "fire" }, // Blast Mine
  0x90: { circle: "neutral" }, // Skid Trap
  0x91: { circle: "earth" }, // Ankle Snare
  0x92: { loop: "venomdust" },
  0x93: { circle: "earth" }, // Land Mine
  0x94: { circle: "wind" }, // Shockwave Trap
  0x95: { circle: "ghost" }, // Sandman
  0x96: { circle: "holy" }, // Flasher
  0x97: { circle: "water" }, // Freezing Trap
  0x98: { circle: "fire" }, // Claymore Trap
}
