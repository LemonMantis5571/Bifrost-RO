// Which of the game's effect files (data/texture/effect/<name>.str) a skill shows, and where. The game
// program holds this table itself; this one covers the skills of the first and second jobs.
//
//   hit     on each target the skill reaches, when the blow lands
//   target  on the target of a supportive skill (Heal, Blessing, ...)
//   self    on the caster
//   ground  on the cell a ground skill was aimed at
//   element the colour of the casting circle while the skill is being cast
export const skillEffects = {
  5: { hit: "hit" }, // Bash
  6: { target: "provoke" }, // Provoke
  7: { self: "firehit2", element: "fire" }, // Magnum Break
  8: { self: "concentration" }, // Endure
  11: { hit: "holyhit", element: "ghost" }, // Napalm Beat
  12: { element: "neutral" }, // Safety Wall (the wall itself is a ground unit)
  13: { hit: "holyhit", element: "ghost" }, // Soul Strike
  14: { hit: "icecrash", element: "water" }, // Cold Bolt
  15: { hit: "freeze", element: "water" }, // Frost Diver
  16: { hit: "stonecurse", element: "earth" }, // Stone Curse
  17: { hit: "firehit", element: "fire" }, // Fire Ball
  18: { element: "fire" }, // Fire Wall
  19: { hit: "firehit1", element: "fire" }, // Fire Bolt
  20: { hit: "lightning", element: "wind" }, // Lightning Bolt
  21: { ground: "thunderstorm", element: "wind" }, // Thunderstorm
  25: { element: "neutral" }, // Pneuma
  28: { target: "recovery", element: "holy" }, // Heal
  29: { target: "twohand", element: "holy" }, // Increase AGI
  30: { target: "slowp", element: "holy" }, // Decrease AGI
  33: { self: "angelus", element: "holy" }, // Angelus
  34: { target: "gloria", element: "holy" }, // Blessing
  35: { target: "cure", element: "holy" }, // Cure
  42: { hit: "hit" }, // Mammonite
  45: { self: "concentration" }, // Improve Concentration
  46: { hit: "hit" }, // Double Strafe
  47: { ground: "arrowstorm" }, // Arrow Shower
  52: { hit: "poison" }, // Envenom
  53: { target: "detoxication" }, // Detoxify
  54: { target: "resurrection", element: "holy" }, // Resurrection
  56: { hit: "pierce" }, // Pierce
  57: { hit: "brandish" }, // Brandish Spear
  58: { hit: "spearstab" }, // Spear Stab
  59: { hit: "spearboomerang" }, // Spear Boomerang
  60: { self: "twohand" }, // Two-Hand Quicken
  62: { hit: "bowling" }, // Bowling Bash
  66: { target: "impositio", element: "holy" }, // Impositio Manus
  67: { target: "suffragium", element: "holy" }, // Suffragium
  68: { target: "aspersio", element: "holy" }, // Aspersio
  69: { ground: "benedictio", element: "holy" }, // B.S. Sacramenti
  70: { element: "holy" }, // Sanctuary
  71: { target: "slowp", element: "holy" }, // Slow Poison
  72: { target: "recovery", element: "holy" }, // Status Recovery
  73: { target: "kyrie", element: "holy" }, // Kyrie Eleison
  74: { self: "magnificat", element: "holy" }, // Magnificat
  75: { self: "gloria", element: "holy" }, // Gloria
  76: { target: "lexdivina", element: "holy" }, // Lex Divina
  77: { hit: "holyhit", element: "holy" }, // Turn Undead
  78: { target: "lexaeterna", element: "holy" }, // Lex Aeterna
  79: { element: "holy" }, // Magnus Exorcismus
  80: { element: "fire" }, // Fire Pillar
  83: { ground: "meteor1", element: "fire" }, // Meteor Storm
  84: { hit: "lightning", element: "wind" }, // Jupitel Thunder
  85: { ground: "lord", element: "wind" }, // Lord of Vermilion
  86: { hit: "icecrash", element: "water" }, // Water Ball
  89: { ground: "stormgust", element: "water" }, // Storm Gust
  90: { hit: "earthhit", element: "earth" }, // Earth Spike
  91: { hit: "earthhit", element: "earth" }, // Heaven's Drive
  108: { target: "repairweapon" }, // Weapon Repair
  112: { self: "weaponperfection" }, // Weapon Perfection
  114: { self: "maximizepower" }, // Maximize Power
  136: { hit: "sonicblow" }, // Sonic Blow
  139: { self: "poisonreact" }, // Poison React
  141: { hit: "venomsplasher" }, // Venom Splasher
  142: { target: "recovery" }, // First Aid
  254: { hit: "holyhit", element: "holy" }, // Grand Cross
  255: { target: "devotion", element: "holy" }, // Devotion
}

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
